/**
 * Açılmış AI analizinin okuma görünümü (2026-12-07 yeniden tasarım).
 *
 * Sıra (2026-12-08): başlık + en olası skor → tek cümle özet → 1–X–2 çubuğu → en çok 2 belirleyici faktör → takım
 * karşılaştırması (gerçek veri özeti, renkli G/B/M; takım detayları açık) → riskler → gol olasılıkları (grup; senaryo
 * gerekçesi ilgili metriğin altında) → taktik → AI koridor öngörüsü → analist yorumu. Her yüzde bir kez görünür: karttaki metrikle aynı olayı anlatan senaryo (API `market`)
 * yüzdesini tekrar etmez. Model serbest "güven" puanı (`confidenceScore`, tanımsız) gösterilmez.
 */
import type { ReactNode } from 'react';
import { useI18n, useTranslation } from '@/lib/i18n';
import type { AnalysisScenario } from '@/utils/analysisScenarios';
import type { TopPickKey } from '@/utils/analysisTopPicks';
import { pickTopPredictions } from '@/utils/analysisTopPicks';
import { readTeamFacts, type TeamFactsSide } from '@/utils/analysisTeamFacts';
import { splitSentences } from '@/utils/analysisSanitize';
import { scenarioMarket } from '@/utils/probabilityCalibration';
import type { ApiAnalysis, ApiPredictionRecord } from './types';
import { corridorsFromText } from './corridors';
import CorridorPitch from './CorridorPitch';
import styles from './analysisReport.module.scss';

type Props = {
  analysis: ApiAnalysis;
  predictionRecord: ApiPredictionRecord | null | undefined;
  isPostMatch: boolean;
};

function hasText(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== '';
}

function firstSentence(v: unknown): string | null {
  if (!hasText(v)) return null;
  return splitSentences(v.trim())[0] ?? v.trim();
}

function HitBadge({ hit }: { hit: boolean | null | undefined }) {
  const { t } = useTranslation('match');
  if (hit === null || hit === undefined) return <span className={`${styles.hit} ${styles.hitPending}`}>{t('analysis.pendingResult')}</span>;
  return <span className={`${styles.hit} ${hit ? styles.hitYes : styles.hitNo}`}>{hit ? `✓ ${t('analysis.hit')}` : `✗ ${t('analysis.miss')}`}</span>;
}

/** Açılır gerekçe — yerel <details>/<summary>: klavye (Enter/Space) ve ekran okuyucu desteği tarayıcıdan. */
function Reason({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className={styles.reason}>
      <summary className={styles.reasonToggle}>{label}</summary>
      <div className={styles.reasonBody}>{children}</div>
    </details>
  );
}

type GoalKey = Exclude<TopPickKey, 'home' | 'draw' | 'away'>;
const GOAL_GROUPS: ReadonlyArray<{ id: 'total' | 'firstHalf' | 'teams'; keys: GoalKey[] }> = [
  { id: 'total', keys: ['over15', 'over25', 'over35', 'btts'] },
  { id: 'firstHalf', keys: ['htOver05', 'htOver15', 'bttsFirstHalf'] },
  { id: 'teams', keys: ['homeToScore', 'awayToScore'] },
];
const HIT_KEY: Partial<Record<GoalKey, string>> = {
  over25: 'over25Hit',
  over35: 'over35Hit',
  btts: 'bttsHit',
  htOver05: 'htOver05Hit',
  htOver15: 'htOver15Hit',
  homeToScore: 'homeToScoreHit',
  awayToScore: 'awayToScoreHit',
  bttsFirstHalf: 'bttsFirstHalfHit',
};

function pct(v: unknown): number | null {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

/** Karşılaştırma satırı ikonları (14 px, satır içi SVG; renk SCSS'te satır türüne göre). */
const ROW_ICON: Record<'form' | 'goals' | 'conceded' | 'absences', ReactNode> = {
  form: <polyline points="3 17 9 11 13 15 21 7" />,
  goals: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5l4 2.9-1.5 4.7h-5L8 10.4z" />
    </>
  ),
  conceded: (
    <>
      <path d="M3 20V6h18v14" />
      <path d="M7 6v14M12 6v14M17 6v14M3 11h18M3 16h18" strokeWidth="1" />
    </>
  ),
  absences: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
};

function RowIcon({ row }: { row: keyof typeof ROW_ICON }) {
  return (
    <svg
      className={`${styles.rowIcon} ${styles[`rowIcon_${row}`] ?? ''}`}
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ROW_ICON[row]}
    </svg>
  );
}

function fmtAvg(total: number, matches: number, locale: string): string {
  return (total / matches).toLocaleString(locale === 'en' ? 'en-GB' : 'tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function AnalysisReport({ analysis, predictionRecord, isPostMatch }: Props) {
  const { t } = useTranslation('match');
  const { locale } = useI18n();
  const fmtPct = (v: number | null | undefined) => (locale === 'en' ? `${v}%` : `%${v}`);
  const { matchPrediction: mp, goalExpectation: ge, teamAnalyses, fullReport } = analysis;
  const home = analysis.homeTeamName;
  const away = analysis.awayTeamName;
  // API okuma anında `market` ekler (utils/analysisScenarios.ts alignScenarios); eksikse burada da eşlenir.
  const scenarios: AnalysisScenario[] = (analysis.scenarios ?? []).map((s) =>
    s.market ? s : { ...s, market: scenarioMarket(s.metric, { home, away }) ?? undefined },
  );
  const hits = predictionRecord?.extendedHits ?? {};
  const isEvaluated = Boolean(predictionRecord?.evaluatedAt);
  const topKeys = new Set(pickTopPredictions(analysis).map((p) => p.key));

  // ── Özet ──
  const summary = firstSentence(mp.reasoning) ?? firstSentence(fullReport?.analystComment);
  const why = (fullReport?.why ?? []).filter(hasText);
  const ms = fullReport?.matchSummary;
  const factorPool = why.length > 0 ? why : [ms?.dominantSide, ms?.homeAwayImpact, ms?.tempo].filter(hasText);
  const factors = factorPool.filter((f) => f.trim() !== summary).slice(0, 2);

  const outcomes = [
    { key: 'home' as const, name: home, value: pct(mp.home) },
    { key: 'draw' as const, name: t('analysis.draw'), value: pct(mp.draw) },
    { key: 'away' as const, name: away, value: pct(mp.away) },
  ];
  const validOutcomes = outcomes.every((o) => o.value != null);
  const lead = validOutcomes ? outcomes.reduce((b, o) => ((o.value ?? 0) > (b.value ?? 0) ? o : b)) : null;
  const resultScenarios = scenarios.filter((s) => s.market === 'home' || s.market === 'draw' || s.market === 'away');
  const scenarioFor = (key: TopPickKey) => scenarios.find((s) => s.market === key);
  const otherScenarios = scenarios.filter((s) => !s.market);

  const goalLabel = (k: GoalKey) =>
    k === 'homeToScore'
      ? t('analysis.report.teamScores', { team: home })
      : k === 'awayToScore'
        ? t('analysis.report.teamScores', { team: away })
        : t(`analysis.pick.${k}`);

  // ── Takımlar ──
  const facts = readTeamFacts(fullReport?.teamFacts);
  const factCell = (f: TeamFactsSide, row: 'form' | 'goals' | 'conceded' | 'absences'): ReactNode => {
    switch (row) {
      case 'form':
        return (
          <>
            <span
              className={styles.formBadges}
              role="img"
              aria-label={t('analysis.report.formAria', { w: f.wins, d: f.draws, l: f.losses })}
            >
              {(
                [
                  ['w', f.wins, styles.formWin],
                  ['d', f.draws, styles.formDraw],
                  ['l', f.losses, styles.formLoss],
                ] as const
              ).map(([k, n, cls]) => (
                <span key={k} className={`${styles.formItem} ${n === 0 ? styles.formItemZero : ''}`.trim()} aria-hidden="true">
                  <span className={`${styles.formBadge} ${cls}`}>{t(`analysis.report.formLetter.${k}`)}</span>
                  <span className={styles.formCount}>{n}</span>
                </span>
              ))}
            </span>
            <span className={styles.cellMeta}>{t('analysis.report.inMatches', { count: f.matches })}</span>
          </>
        );
      case 'goals':
        return (
          <>
            <span className={styles.cellMain}>{t('analysis.report.perMatch', { avg: fmtAvg(f.goalsFor, f.matches, locale) })}</span>
            <span className={styles.cellMeta}>{t('analysis.report.goalsTotal', { count: f.goalsFor })}</span>
          </>
        );
      case 'conceded':
        return (
          <>
            <span className={styles.cellMain}>{t('analysis.report.perMatch', { avg: fmtAvg(f.goalsAgainst, f.matches, locale) })}</span>
            <span className={styles.cellMeta}>{t('analysis.report.goalsTotal', { count: f.goalsAgainst })}</span>
          </>
        );
      case 'absences':
        if (f.absences == null) return <span className={styles.cellMeta}>{t('analysis.report.noData')}</span>;
        if (f.absences === 0) return <span className={styles.cellMain}>{t('analysis.report.noAbsences')}</span>;
        return (
          <>
            <span className={styles.cellMain}>{t('analysis.report.players', { count: f.absences })}</span>
            {f.absentNames.length > 0 && <span className={styles.cellMeta}>{f.absentNames.join(', ')}</span>}
          </>
        );
    }
  };
  const formFallback = !facts && (hasText(teamAnalyses.home.formSummary) || hasText(teamAnalyses.away.formSummary));

  // ── Taktik ──
  const tac = fullReport?.tacticalAnalysis;
  const hasTactics = Boolean(tac && (hasText(tac.home?.formation) || hasText(tac.away?.formation) || hasText(tac.home?.pressLevel)));

  // ── Koridorlar ──
  const hm = fullReport?.heatmapAnalysis;
  const homeZones = hasText(hm?.homeZones) ? (hm!.homeZones as string) : null;
  const awayZones = hasText(hm?.awayZones) ? (hm!.awayZones as string) : null;
  const homeLanes = corridorsFromText(homeZones);
  const awayLanes = corridorsFromText(awayZones);
  const hasCorridors = homeLanes.length > 0 || awayLanes.length > 0;

  const riskFactors = (fullReport?.riskFactors ?? []).filter(hasText);

  return (
    <div className={styles.report}>
      <header className={styles.head}>
        <div className={styles.headMain}>
          <h3 className={styles.title}>
            <span className={styles.aiMark}>AI</span>
            {t('analysis.titleShort')}
          </h3>
          {isPostMatch && <span className={styles.stamp}>{t('analysis.preGeneratedTag')}</span>}
        </div>
        {hasText(analysis.scorePrediction?.mostLikely) && (
          <div className={styles.likely}>
            <span className={styles.likelyLabel}>{t('analysis.report.likelyScore')}</span>
            <strong className={styles.likelyScore} data-testid="likely-score">
              {analysis.scorePrediction.mostLikely}
            </strong>
          </div>
        )}
      </header>

      {/* ── 1. Özet + 1–X–2 ── */}
      <section className={styles.hero} aria-label={t('analysis.resultPrediction')}>
        {summary && <p className={styles.lede}>{summary}</p>}

        {validOutcomes && (
          <div className={styles.outcome}>
            <div
              className={styles.outcomeBar}
              role="img"
              aria-label={t('analysis.report.outcomeAria', { home, away, h: mp.home, d: mp.draw, a: mp.away })}
            >
              {outcomes.map((o) => (
                <span key={o.key} className={`${styles.seg} ${styles[`seg_${o.key}`]}`} style={{ flexGrow: Math.max(o.value ?? 0, 1) }} />
              ))}
            </div>
            <ul className={styles.outcomeLegend} aria-hidden="true">
              {outcomes.map((o) => (
                <li key={o.key} className={`${styles.legendCell} ${o === lead ? styles.legendLead : ''}`}>
                  <span className={styles.legendPct}>{fmtPct(o.value)}</span>
                  <span className={styles.legendName}>{o.key === 'draw' ? t('analysis.report.drawShort') : o.name}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {isEvaluated && (
          <div className={styles.heroMeta}>
            {hasText(predictionRecord?.actualScore) && (
              <span>
                {t('analysis.report.finalScore')} <strong className={styles.num}>{predictionRecord!.actualScore}</strong>
              </span>
            )}
            <span className={styles.heroHit}>
              {t('analysis.market.result1x2')} <HitBadge hit={predictionRecord?.result1x2Hit} />
            </span>
          </div>
        )}

        {resultScenarios.map((s, i) => (
          <Reason key={i} label={t('analysis.report.scenarioReason', { metric: s.metric })}>
            {s.reasoning}
          </Reason>
        ))}

        {factors.length > 0 && (
          <div className={styles.factors}>
            <h4 className={styles.kicker}>{t('analysis.report.factors')}</h4>
            <ul className={styles.factorList}>
              {factors.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* ── 2. Takım karşılaştırması ── */}
      <section className={styles.section}>
        <h4 className={styles.sectionTitle}>{t('analysis.report.teams')}</h4>
        {(facts || formFallback) && (
          <div className={styles.compare}>
            <div className={styles.compareHead}>
              <span className={styles.compareTeam}>{home}</span>
              <span className={styles.compareTeam}>{away}</span>
            </div>
            {facts
              ? (['form', 'goals', 'conceded', 'absences'] as const).map((row) => (
                  <div key={row} className={styles.compareRow}>
                    <span className={styles.compareLabel}>
                      <RowIcon row={row} />
                      {t(`analysis.report.row.${row}`)}
                    </span>
                    <span className={styles.compareCell}>{factCell(facts.home, row)}</span>
                    <span className={styles.compareCell}>{factCell(facts.away, row)}</span>
                  </div>
                ))
              : (
                  <div className={styles.compareRow}>
                    <span className={styles.compareLabel}>{t('analysis.report.row.form')}</span>
                    <span className={styles.compareCell}>{hasText(teamAnalyses.home.formSummary) ? teamAnalyses.home.formSummary : '—'}</span>
                    <span className={styles.compareCell}>{hasText(teamAnalyses.away.formSummary) ? teamAnalyses.away.formSummary : '—'}</span>
                  </div>
                )}
            <p className={styles.coverage}>{t(facts ? 'analysis.report.coverageFacts' : 'analysis.report.coverageAi')}</p>
          </div>
        )}
        <div className={styles.teamDetails}>
          <h5 className={styles.kicker}>{t('analysis.report.teamDetails')}</h5>
          <div className={styles.teamDetailGrid}>
            {(['home', 'away'] as const).map((side) => {
              const team = teamAnalyses[side];
              const keyFactors = (team.keyFactors ?? []).filter(hasText);
              return (
                <div key={side} className={styles.teamDetail}>
                  <h5 className={styles.groupTitle}>{side === 'home' ? home : away}</h5>
                  {hasText(team.narrative) && <p className={styles.body}>{team.narrative}</p>}
                  {keyFactors.length > 0 && (
                    <ul className={styles.bullets}>
                      {keyFactors.map((f, i) => (
                        <li key={i}>{f}</li>
                      ))}
                    </ul>
                  )}
                  {(hasText(team.firstHalfNote) || hasText(team.secondHalfNote)) && (
                    <dl className={styles.halfNotes}>
                      {hasText(team.firstHalfNote) && (
                        <>
                          <dt>{t('analysis.report.firstHalf')}</dt>
                          <dd>{team.firstHalfNote}</dd>
                        </>
                      )}
                      {hasText(team.secondHalfNote) && (
                        <>
                          <dt>{t('analysis.report.secondHalf')}</dt>
                          <dd>{team.secondHalfNote}</dd>
                        </>
                      )}
                    </dl>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── 3. Riskler (takımların hemen altında) ── */}
      {(hasText(analysis.riskReasoning) || riskFactors.length > 0) && (
        <section className={styles.section}>
          <div className={styles.sectionHeadRow}>
            <h4 className={styles.sectionTitle}>{t('analysis.report.risks')}</h4>
            <span className={`${styles.riskLevel} ${styles[`risk_${analysis.riskLevel}`] ?? ''}`}>{t(`analysis.risk.${analysis.riskLevel}`)}</span>
          </div>
          {hasText(analysis.riskReasoning) && <p className={styles.body}>{analysis.riskReasoning}</p>}
          {riskFactors.length > 0 && (
            <ul className={styles.bullets}>
              {riskFactors.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* ── 4. Gol olasılıkları ── */}
      <section className={styles.section}>
        <h4 className={styles.sectionTitle}>{t('analysis.report.goals')}</h4>
        {hasText(ge.reasoning) && <p className={styles.sectionLede}>{ge.reasoning}</p>}
        <div className={styles.goalGroups}>
          {GOAL_GROUPS.map((g) => {
            const rows = g.keys.map((k) => ({ k, v: pct(ge[k]) })).filter((r) => r.v != null);
            if (rows.length === 0) return null;
            return (
              <div key={g.id} className={styles.goalGroup}>
                <h5 className={styles.groupTitle}>{t(`analysis.report.group.${g.id}`)}</h5>
                <ul className={styles.metricList}>
                  {rows.map(({ k, v }) => {
                    const sc = scenarioFor(k);
                    const hitKey = HIT_KEY[k];
                    return (
                      <li key={k} className={styles.metric}>
                        <div className={styles.metricRow}>
                          <span className={styles.metricLabel}>
                            {goalLabel(k)}
                            {topKeys.has(k) && <span className={styles.topMark}>{t('analysis.report.topPick')}</span>}
                          </span>
                          <span className={styles.meter} aria-hidden="true">
                            <span className={styles.meterFill} style={{ width: `${v}%` }} />
                          </span>
                          <span className={styles.metricPct}>{fmtPct(v)}</span>
                        </div>
                        {isEvaluated && hitKey && (
                          <div className={styles.metricHit}>
                            <HitBadge hit={hits[hitKey]} />
                          </div>
                        )}
                        {sc && hasText(sc.reasoning) && <Reason label={t('analysis.report.reason')}>{sc.reasoning}</Reason>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
        {otherScenarios.length > 0 && (
          <div className={styles.goalGroup}>
            <h5 className={styles.groupTitle}>{t('analysis.report.otherScenarios')}</h5>
            <ul className={styles.metricList}>
              {otherScenarios.map((s, i) => (
                <li key={i} className={styles.metric}>
                  <div className={styles.metricRow}>
                    <span className={styles.metricLabel}>{s.metric}</span>
                    <span className={styles.meter} aria-hidden="true">
                      <span className={styles.meterFill} style={{ width: `${s.probability}%` }} />
                    </span>
                    <span className={styles.metricPct}>{fmtPct(s.probability)}</span>
                  </div>
                  {hasText(s.reasoning) && <Reason label={t('analysis.report.reason')}>{s.reasoning}</Reason>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* ── 5. Taktik ── */}
      {hasTactics && tac && (
        <section className={styles.section}>
          <h4 className={styles.sectionTitle}>{t('analysis.tacticalAnalysis')}</h4>
          {hasText(tac.keyBattleZones) && (
            <p className={styles.battle}>
              <span className={styles.kickerInline}>{t('analysis.report.keyBattle')}</span> {tac.keyBattleZones}
            </p>
          )}
          <div className={styles.tacticGrid}>
            {(['home', 'away'] as const).map((side) => {
              const p = tac[side];
              if (!p) return null;
              return (
                <div key={side} className={styles.tacticTeam}>
                  <div className={styles.tacticHead}>
                    <span className={styles.tacticName}>{side === 'home' ? home : away}</span>
                    {hasText(p.formation) && (
                      <span className={styles.formation}>
                        <span className={styles.formationTag}>{t('analysis.report.likelyFormation')}</span>
                        <strong className={styles.num}>{p.formation}</strong>
                      </span>
                    )}
                  </div>
                  <dl className={styles.tacticList}>
                    {hasText(p.pressLevel) && (
                      <>
                        <dt>{t('analysis.report.press')}</dt>
                        <dd>{p.pressLevel}</dd>
                      </>
                    )}
                    {(hasText(p.transitionStrength) || hasText(p.wingUsage)) && (
                      <>
                        <dt>{t('analysis.report.attack')}</dt>
                        <dd>{[p.transitionStrength, p.wingUsage].filter(hasText).join(' · ')}</dd>
                      </>
                    )}
                  </dl>
                </div>
              );
            })}
          </div>
          {(['home', 'away'] as const).some((s) => hasText(tac[s]?.setPieceThreat) || hasText(tac[s]?.defensiveWeakness)) ||
          hasText(ms?.tempo) ? (
            <Reason label={t('analysis.report.tacticDetails')}>
              {hasText(ms?.tempo) && (
                <p className={styles.body}>
                  <span className={styles.kickerInline}>{t('analysis.report.tempo')}</span> {ms!.tempo}
                </p>
              )}
              <dl className={styles.stackList}>
                {(['home', 'away'] as const).map((s) => {
                  const p = tac[s];
                  const name = s === 'home' ? home : away;
                  return (
                    <div key={s} className={styles.tacticDetailGroup}>
                      {hasText(p?.setPieceThreat) && (
                        <>
                          <dt>{t('analysis.report.setPiece', { team: name })}</dt>
                          <dd>{p.setPieceThreat}</dd>
                        </>
                      )}
                      {hasText(p?.defensiveWeakness) && (
                        <>
                          <dt>{t('analysis.report.weakness', { team: name })}</dt>
                          <dd>{p.defensiveWeakness}</dd>
                        </>
                      )}
                    </div>
                  );
                })}
              </dl>
            </Reason>
          ) : null}
        </section>
      )}

      {/* ── 6. AI koridor öngörüsü (eski "Isı Haritası & Saha Hakimiyeti") ── */}
      {hasCorridors && (
        <section className={styles.section}>
          <div className={styles.sectionHeadRow}>
            <h4 className={styles.sectionTitle}>{t('analysis.report.corridors')}</h4>
            <span className={styles.stamp}>{t(isPostMatch ? 'analysis.report.preMatchForecast' : 'analysis.report.aiForecast')}</span>
          </div>
          <CorridorPitch homeName={home} awayName={away} homeLanes={homeLanes} awayLanes={awayLanes} />
          <ul className={styles.bullets}>
            {homeLanes.length > 0 && homeZones && <li>{homeZones}</li>}
            {awayLanes.length > 0 && awayZones && <li>{awayZones}</li>}
          </ul>
          <p className={styles.coverage}>{t('analysis.report.corridorsNote')}</p>
        </section>
      )}

      {/* ── 7. Analist yorumu ── */}
      {hasText(fullReport?.analystComment) && (
        <section className={styles.section}>
          <h4 className={styles.sectionTitle}>{t('analysis.analystComment')}</h4>
          <p className={styles.body}>{fullReport!.analystComment}</p>
        </section>
      )}

      <p className={styles.disclaimer}>{t('analysis.disclaimer')}</p>
    </div>
  );
}
