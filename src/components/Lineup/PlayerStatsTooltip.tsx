import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { LineupPlayer, PlayerMatchStats, PlayerRatingBreakdown } from '@/models/domain';
import type { PlayerMatchEvents } from '@/utils/lineupPlayerEvents';
import { useTranslation } from '@/lib/i18n';
import '@/lib/i18nNamespaces/matchState';
import RatingBadge from '@/components/RatingBadge';
import styles from './playerStatsTooltip.module.scss';

type Translate = (key: string, opts?: Record<string, unknown>) => string;

export const STATS_TOOLTIP_ID = 'lineup-player-stats-tip';

/** Kırılım sırası (Sportmonks kategorileri). */
const BREAKDOWN_ORDER: Array<keyof PlayerRatingBreakdown> = [
  'attacking',
  'passing',
  'defending',
  'duels',
  'possession',
  'goalkeeping',
  'discipline',
];

export interface StatRow {
  key: string;
  value: string;
}

/** "a/b" — `a` yoksa 0 (Sportmonks sıfırı göndermez). */
const ratio = (part: number | undefined, total: number) => `${part ?? 0}/${total}`;

/**
 * İpucu satırları — yalnız gelen istatistikler, okuma sırası: skor katkısı → hücum → pas → ikili/savunma → kalecilik →
 * olumsuzlar. Gol/asist maç olaylarından (istatistik yanıtında yok).
 */
export function buildStatRows(
  stats: PlayerMatchStats | undefined,
  ev: PlayerMatchEvents | undefined,
  formatPct: (value: number) => string = (v) => `${v}%`,
  isGoalkeeper = false,
): StatRow[] {
  const s = stats ?? {};
  const rows: StatRow[] = [];
  const push = (key: string, value: string | number | undefined | false) => {
    if (value !== undefined && value !== false && value !== 0 && value !== '') rows.push({ key, value: String(value) });
  };
  const pct = (part: number | undefined, total: number) => formatPct(Math.round(((part ?? 0) / total) * 100));
  // Kalecide "Kalecilik" katkısının kaynağı önce: kurtarış, ceza sahası içi kurtarış, havadan top, yumruk, yenilen gol.
  const keeperRows = () => {
    push('saves', s.saves);
    push('savesInsideBox', s.savesInsideBox);
    push('highClaims', s.highClaims);
    push('punches', s.punches);
    push('goalsConceded', s.goalsConceded);
  };
  if (isGoalkeeper) keeperRows();
  push('goals', ev?.goals);
  push('assists', ev?.assists);
  push('shots', s.shots ? `${s.shots} (${s.shotsOnTarget ?? 0})` : undefined);
  push('keyPasses', s.keyPasses);
  push('bigChancesCreated', s.bigChancesCreated);
  push('bigChancesMissed', s.bigChancesMissed);
  push('dribbles', s.dribbles ? ratio(s.dribblesWon, s.dribbles) : undefined);
  push('passes', s.passes ? `${ratio(s.passesAccurate, s.passes)} · ${pct(s.passesAccurate, s.passes)}` : undefined);
  push('longBalls', s.longBalls ? ratio(s.longBallsWon, s.longBalls) : undefined);
  push('crosses', s.crosses ? ratio(s.crossesAccurate, s.crosses) : undefined);
  push('touches', s.touches);
  // Kalecide gösterilmez: tek tük gelen değer çoğunlukla kazandığı faul (o zaten ayrı satır) — "1/1" kafa karıştırıyordu.
  if (!isGoalkeeper) push('duels', s.duels ? ratio(s.duelsWon, s.duels) : undefined);
  push('aerialsWon', s.aerialsWon);
  push('tackles', s.tackles);
  push('interceptions', s.interceptions);
  push('clearances', s.clearances);
  push('recoveries', s.recoveries);
  if (!isGoalkeeper) keeperRows();
  push('possessionLost', s.possessionLost);
  push('fouls', s.fouls);
  push('foulsDrawn', s.foulsDrawn);
  push('offsides', s.offsides);
  return rows;
}

/** İpucu açılmaya değer mi: reyting, kırılım ya da en az bir istatistik/olay. */
export function hasTooltipContent(player: LineupPlayer, ev?: PlayerMatchEvents): boolean {
  return Boolean(player.rating || player.rating_breakdown || player.match_stats || ev?.goals || ev?.assists);
}

const formatDelta = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}`;

function Breakdown({ breakdown, t, isGoalkeeper }: { breakdown: PlayerRatingBreakdown; t: Translate; isGoalkeeper: boolean }) {
  // Kalecide "İkili mücadele" kategorisi gösterilmez: kaleci için anlamı belirsiz (ikili mücadelesi olmayan kalecide de
  // pozitif geliyor), kullanıcıyı yanıltıyordu. Diğer kategoriler olduğu gibi.
  const entries = BREAKDOWN_ORDER.filter((k) => breakdown[k] != null && !(isGoalkeeper && k === 'duels')).map(
    (k) => [k, breakdown[k] as number] as const,
  );
  if (entries.length === 0) return null;
  // Ölçek: oyuncunun en büyük katkısı yarım çubuğu doldurur; en az 1 puan (küçük katkılar dev çubuk olmasın).
  const scale = Math.max(1, ...entries.map(([, v]) => Math.abs(v)));
  return (
    <section className={styles.section} data-testid="tip-breakdown">
      <h4 className={styles.sectionTitle}>{t('lineup.stats.breakdown')}</h4>
      <ul className={styles.breakdown}>
        {entries.map(([k, v]) => (
          <li key={k} className={styles.breakdownRow}>
            <span className={styles.breakdownLabel}>{t(`lineup.stats.cat.${k}`)}</span>
            <span className={styles.bar} aria-hidden="true">
              <span
                className={`${styles.barFill} ${v >= 0 ? styles.barPos : styles.barNeg}`}
                style={{ '--w': `${(Math.abs(v) / scale) * 50}%` } as CSSProperties}
              />
            </span>
            <span className={`${styles.breakdownValue} ${v >= 0 ? styles.valuePos : styles.valueNeg}`}>{formatDelta(v)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PlayerStatsCard({
  player,
  ev,
  touchHint,
}: {
  player: LineupPlayer;
  ev?: PlayerMatchEvents;
  touchHint?: boolean;
}) {
  const { t } = useTranslation('matchState');
  const isGoalkeeper = player.pos_code === 'GK' || player.position === 'GK';
  const rows = buildStatRows(player.match_stats, ev, (value) => t('lineup.stats.pct', { value }), isGoalkeeper);
  const minutes = player.match_stats?.minutes;
  const meta = [player.pos_code, minutes ? t('lineup.stats.minutes', { value: minutes }) : null].filter(Boolean).join(' · ');
  return (
    <>
      <header className={styles.head}>
        {player.shirt_number ? <span className={styles.number}>{player.shirt_number}</span> : null}
        <span className={styles.headText}>
          <span className={styles.name}>{player.name}</span>
          {meta ? <span className={styles.meta}>{meta}</span> : null}
        </span>
        <RatingBadge rating={player.rating} size="md" />
      </header>
      {player.rating_breakdown ? <Breakdown breakdown={player.rating_breakdown} t={t} isGoalkeeper={isGoalkeeper} /> : null}
      {rows.length > 0 ? (
        <section className={styles.section}>
          <h4 className={styles.sectionTitle}>{t('lineup.stats.title')}</h4>
          <dl className={styles.grid} data-testid="tip-stats">
            {rows.map((r) => (
              <div key={r.key} className={`${styles.cell} ${r.key === 'passes' ? styles.cellWide : ''}`.trim()}>
                <dt className={styles.cellLabel}>{t(`lineup.stats.row.${r.key}`)}</dt>
                <dd className={styles.cellValue}>{r.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : !player.rating_breakdown ? (
        <p className={styles.empty}>{t('lineup.stats.noData')}</p>
      ) : null}
      {touchHint && player.id ? <p className={styles.hint}>{t('lineup.stats.openProfile')}</p> : null}
    </>
  );
}

// ── Açma/kapama + konum ──────────────────────────────────────────────────────

type Via = 'hover' | 'focus' | 'touch';
interface TipState {
  player: LineupPlayer;
  ev?: PlayerMatchEvents;
  rect: DOMRect;
  via: Via;
}

export interface TipBindings {
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerEnter: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerLeave: (e: React.PointerEvent<HTMLElement>) => void;
  onFocus: (e: React.FocusEvent<HTMLElement>) => void;
  onBlur: () => void;
  onClick: (e: React.MouseEvent<HTMLElement>) => void;
  'aria-describedby'?: string;
  'data-tip-anchor': string;
}

export type BindTip = (player: LineupPlayer, ev?: PlayerMatchEvents) => TipBindings | undefined;

/**
 * Sahadaki / yedekteki oyuncu için istatistik ipucu. Fare: üstüne gelince açılır, ayrılınca kapanır. Klavye: odak
 * (focus-visible) açar. Dokunmatik: ilk dokunuş ipucunu açar (profile gitmez), aynı oyuncuya ikinci dokunuş profile gider;
 * başka yere dokunmak / kaydırmak kapatır.
 */
export function useStatsTooltip(): { bind: BindTip; tooltip: React.ReactNode } {
  const [tip, setTip] = useState<TipState | null>(null);
  const lastPointer = useRef<string | null>(null);
  const openAtDown = useRef(false);
  // Olay dinleyicileri (document / pointer) en güncel ipucunu okusun; render sırasında ref yazılmaz.
  const tipRef = useRef<TipState | null>(null);
  useLayoutEffect(() => {
    tipRef.current = tip;
  }, [tip]);

  const close = useCallback(() => setTip(null), []);

  useEffect(() => {
    if (!tip) return;
    const onScroll = () => close();
    const onDown = (e: PointerEvent) => {
      if (tipRef.current?.via === 'touch' && !(e.target as Element | null)?.closest?.('[data-tip-anchor]')) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', onScroll);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', onScroll);
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [tip, close]);

  const bind: BindTip = (player, ev) => {
    if (!hasTooltipContent(player, ev)) return undefined;
    const open = (el: HTMLElement, via: Via) => setTip({ player, ev, rect: el.getBoundingClientRect(), via });
    const isOpen = tip?.player.id === player.id;
    return {
      'data-tip-anchor': player.id,
      ...(isOpen ? { 'aria-describedby': STATS_TOOLTIP_ID } : {}),
      onPointerDown: (e) => {
        lastPointer.current = e.pointerType;
        openAtDown.current = tipRef.current?.player.id === player.id;
      },
      onPointerEnter: (e) => {
        if (e.pointerType === 'mouse') open(e.currentTarget, 'hover');
      },
      onPointerLeave: (e) => {
        if (e.pointerType === 'mouse' && tipRef.current?.via === 'hover') close();
      },
      onFocus: (e) => {
        if (e.currentTarget.matches(':focus-visible')) {
          lastPointer.current = null;
          open(e.currentTarget, 'focus');
        }
      },
      onBlur: () => {
        if (tipRef.current?.via === 'focus') close();
      },
      onClick: (e) => {
        // Dokunmatikte ilk dokunuş yalnız ipucunu açar; açıkken (dokunuş başında) ikinci dokunuş normal bağlantı.
        if (e.detail !== 0 && lastPointer.current === 'touch' && !openAtDown.current) {
          e.preventDefault();
          open(e.currentTarget, 'touch');
        }
      },
    };
  };

  const tooltip = tip ? <FloatingTip key={tip.player.id} tip={tip} /> : null;
  return { bind, tooltip };
}

const GAP = 8;
const EDGE = 8;

function FloatingTip({ tip }: { tip: TipState }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width: w, height: h } = el.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const r = tip.rect;
    // Önce yan (sahada üst/alt komşu oyuncuları örtmesin): sağ, sığmazsa sol; ikisi de sığmazsa üst/alt.
    let left: number;
    let top: number;
    if (r.right + GAP + w <= vw - EDGE) {
      left = r.right + GAP;
      top = r.top + r.height / 2 - h / 2;
    } else if (r.left - GAP - w >= EDGE) {
      left = r.left - GAP - w;
      top = r.top + r.height / 2 - h / 2;
    } else {
      left = r.left + r.width / 2 - w / 2;
      top = r.top - GAP - h >= EDGE ? r.top - GAP - h : r.bottom + GAP;
    }
    left = Math.min(Math.max(EDGE, left), vw - EDGE - w);
    top = Math.min(Math.max(EDGE, top), vh - EDGE - h);
    setPos({ top, left });
  }, [tip]);

  const root = typeof document !== 'undefined' ? (document.querySelector('[data-app-root]') ?? document.body) : null;
  if (!root) return null;
  return createPortal(
    <div
      ref={ref}
      id={STATS_TOOLTIP_ID}
      role="tooltip"
      className={styles.tip}
      data-testid="player-stats-tooltip"
      style={pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0, visibility: 'hidden' }}
    >
      <PlayerStatsCard player={tip.player} ev={tip.ev} touchHint={tip.via === 'touch'} />
    </div>,
    root,
  );
}
