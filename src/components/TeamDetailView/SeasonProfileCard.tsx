import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { SkeletonBlock } from '@/components/Skeleton';
import { useI18n, useTranslation } from '@/lib/i18n';
import '@/lib/i18nNamespaces/team';
import type { ProfileMetric } from '@/services/sportmonks/teamSeasonProfile';
import styles from './teamDetailView.module.scss';

/** Bundan az metrik gelen kapsamda (ör. ayrıntılı veri olmayan ligler) kart gösterilmez. */
export const MIN_PROFILE_METRICS = 3;
/** İskelet hücre sayısı (tam veri gelen kapsamda: 5 grafikli hücre + 1 liste hücresi). */
const SKELETON_CELLS = 6;
/** "İki yarıda da gol" noktaları bu maç sayısına kadar tek tek çizilir; üstünde çubuk. */
const MAX_DOTS = 20;
/** Sarı kart simgesi tavanı (maç başı ortalama yuvarlanıp bu kadar simge). */
const MAX_CARD_PIPS = 4;

type Props = {
  loading: boolean;
  error: boolean;
  metrics: ProfileMetric[];
  /** Kapsam (Sezon Özeti'nde seçili sekme). */
  scope: string;
  /** "Tümü"nde en yüksek puanlı oyuncunun turnuvası (puan sezon ortalaması, toplanamaz). */
  bestPlayerScope?: string | null;
};

type MetricOf<K extends ProfileMetric['key']> = Extract<ProfileMetric, { key: K }>;
const find = <K extends ProfileMetric['key']>(ms: ProfileMetric[], key: K) => ms.find((m) => m.key === key) as MetricOf<K> | undefined;
const clampPct = (v: number) => Math.max(0, Math.min(100, Math.round(v)));

/** Halka (conic-gradient, SVG yok). */
function Ring({ pct }: { pct: number }) {
  return <span className={styles.profileRing} style={{ '--p': clampPct(pct) } as CSSProperties} aria-hidden="true" />;
}

/** Yatay oran çubuğu. */
function Bar({ pct }: { pct: number }) {
  return (
    <span className={styles.profileBar} aria-hidden="true">
      <span className={styles.profileBarFill} style={{ width: `${clampPct(pct)}%` }} />
    </span>
  );
}

/**
 * Sezon Profili: Sezon Özeti ile aynı istatistik isteğinden. Grafikli hücreler (topa sahip olma halkası, şut isabet
 * çubuğu, iki yarıda gol noktaları, penaltı halkası, kart simgeleri) + kalanlar tek liste hücresinde + en yüksek
 * puanlı oyuncu alt satırda. Grafikler yalnız CSS. Veri yoksa / çok azsa kart hiç yok; hata "veri yok" sayılmaz.
 */
export default function SeasonProfileCard({ loading, error, metrics, scope, bestPlayerScope }: Props) {
  const { t } = useTranslation('team');
  const { locale } = useI18n();
  if (!loading && !error && metrics.length < MIN_PROFILE_METRICS) return null;

  const nf = new Intl.NumberFormat(locale === 'en' ? 'en-GB' : 'tr-TR', { maximumFractionDigits: 2 });
  const n = (v: number) => nf.format(v);

  /** Hücre: etiket · değer (halkalı hücrede halka değerin solunda) · grafik · alt satır. */
  const cell = (key: string, label: string, value: ReactNode, sub: ReactNode, viz: ReactNode, ring = false) => (
    <div key={key} className={styles.profileCell}>
      <dt className={styles.profileLabel}>{label}</dt>
      <dd className={`${styles.profileValue} ${ring ? styles.profileValueRing : ''}`.trim()}>
        {ring ? viz : null}
        {value}
      </dd>
      {ring ? null : <dd className={styles.profileViz}>{viz}</dd>}
      <dd className={styles.profileSub}>{sub ?? ' '}</dd>
    </div>
  );

  const cells: ReactNode[] = [];
  const possession = find(metrics, 'possession');
  if (possession) {
    cells.push(
      cell('possession', t('profile.possession'), t('profile.percent', { n: n(possession.value) }), t('profile.perMatchAvg'), <Ring pct={possession.value} />, true),
    );
  }
  const shots = find(metrics, 'shots');
  if (shots) {
    const acc = shots.onTarget != null && shots.value > 0 ? (shots.onTarget / shots.value) * 100 : null;
    cells.push(
      cell(
        'shots',
        t('profile.shots'),
        n(shots.value),
        shots.onTarget != null ? `${t('profile.onTarget', { n: n(shots.onTarget) })}${acc != null ? ` · ${t('profile.percent', { n: Math.round(acc) })}` : ''}` : null,
        acc != null ? <Bar pct={acc} /> : null,
      ),
    );
  }
  const both = find(metrics, 'scoredBothHalves');
  if (both) {
    const viz =
      both.games > 0 && both.games <= MAX_DOTS ? (
        <span className={styles.profileDots} aria-hidden="true">
          {Array.from({ length: both.games }, (_, i) => (
            <span key={i} className={styles.profileDot} data-on={i < both.value ? '' : undefined} />
          ))}
        </span>
      ) : both.games > 0 ? (
        <Bar pct={(both.value / both.games) * 100} />
      ) : null;
    cells.push(cell('scoredBothHalves', t('profile.scoredBothHalves'), n(both.value), t('profile.ofMatches', { count: both.games }), viz));
  }
  const pen = find(metrics, 'penalties');
  if (pen) {
    cells.push(
      cell(
        'penalties',
        t('profile.penalties'),
        `${n(pen.scored)}/${n(pen.attempts)}`,
        t('profile.penaltiesSub'),
        <Ring pct={pen.attempts > 0 ? (pen.scored / pen.attempts) * 100 : 0} />,
        true,
      ),
    );
  }
  const yellow = find(metrics, 'yellow');
  if (yellow) {
    const pips = Math.min(MAX_CARD_PIPS, Math.ceil(yellow.value));
    const frac = yellow.value - Math.floor(yellow.value);
    cells.push(
      cell(
        'yellow',
        t('profile.yellow'),
        n(yellow.value),
        yellow.red != null ? t('profile.red', { count: yellow.red }) : t('profile.perMatch'),
        <span className={styles.profileCards} aria-hidden="true">
          {Array.from({ length: pips }, (_, i) => (
            <span key={i} className={styles.profileCardYellow} data-part={i === pips - 1 && frac > 0 && yellow.value < MAX_CARD_PIPS ? '' : undefined} />
          ))}
          {yellow.red ? <span className={styles.profileCardRed} /> : null}
        </span>,
      ),
    );
  }

  // Grafiksiz göstergeler tek hücrede satır satır.
  const rows: { key: string; label: string; value: string; note?: string }[] = [];
  const corners = find(metrics, 'corners');
  if (corners) rows.push({ key: 'corners', label: t('profile.corners'), value: n(corners.value) });
  const passes = find(metrics, 'passes');
  if (passes) rows.push({ key: 'passes', label: t('profile.passes'), value: n(passes.value) });
  const mpg = find(metrics, 'minutesPerGoal');
  if (mpg) rows.push({ key: 'minutesPerGoal', label: t('profile.minutesPerGoal'), value: t('profile.minutes', { n: n(mpg.value) }) });
  const fts = find(metrics, 'failedToScore');
  if (fts) {
    rows.push({
      key: 'failedToScore',
      label: t('profile.failedToScore'),
      value: n(fts.value),
      note: t('profile.homeAway', { home: n(fts.home), away: n(fts.away) }),
    });
  }
  if (rows.length > 0) {
    cells.push(
      <div key="list" className={`${styles.profileCell} ${styles.profileCellList}`}>
        <dt className={styles.profileLabel}>{t('profile.other')}</dt>
        <dd className={styles.profileRows}>
          <ul>
            {rows.map((r) => (
              <li key={r.key} className={styles.profileRow} title={r.note}>
                <span>{r.label}</span>
                <b>{r.value}</b>
              </li>
            ))}
          </ul>
        </dd>
      </div>,
    );
  }

  const best = find(metrics, 'bestPlayer');

  return (
    <section className={styles.statsCard} aria-busy={loading || undefined}>
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle}>{t('profile.title')}</h2>
        <span className={styles.cardScope}>{scope}</span>
      </div>

      {error && !loading ? (
        <div className={styles.summaryFoot}>
          <span>{t('profile.error')}</span>
        </div>
      ) : (
        <>
          <dl className={styles.profileGrid}>
            {loading
              ? Array.from({ length: SKELETON_CELLS }, (_, i) => (
                  <div key={i} className={styles.profileCell}>
                    <SkeletonBlock width={72} height={11} />
                    <SkeletonBlock width={40} height={20} />
                    <SkeletonBlock width={96} height={8} />
                    <SkeletonBlock width={56} height={11} />
                  </div>
                ))
              : cells}
          </dl>
          <p className={styles.profileBest}>
            {loading ? null : best ? (
              <>
                {t('profile.bestPlayer')} <b>{n(best.value)}</b>
                {' · '}
                <Link href={`/players/${best.playerId}`} prefetch={false} className={styles.profileLink}>
                  {best.name}
                </Link>
                {bestPlayerScope ? ` · ${bestPlayerScope}` : null}
              </>
            ) : null}
          </p>
        </>
      )}
    </section>
  );
}
