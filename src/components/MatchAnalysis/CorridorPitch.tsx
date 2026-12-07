import { useTranslation } from '@/lib/i18n';
import type { Lane } from './corridors';
import styles from './analysisReport.module.scss';

type Props = {
  homeName: string;
  awayName: string;
  homeLanes: Lane[];
  awayLanes: Lane[];
};

// Yatay saha: ev sahibi soldan sağa, deplasman sağdan sola hücum eder (hücum yönü oklarla).
const W = 600;
const H = 360;
const PAD = 12;
// Takımın sol kanadı: sağa hücum edenin üstte, sola hücum edenin altta.
const HOME_LANE_Y = [48, 114, 180, 246, 312];
const AWAY_LANE_Y = [312, 246, 180, 114, 48];
// Aynı koridorda iki takımın okları üst üste binmesin.
const SHARED_OFFSET = 14;

function arrows(lanes: Lane[], other: Lane[], side: 'home' | 'away') {
  const ys = side === 'home' ? HOME_LANE_Y : AWAY_LANE_Y;
  const otherYs = side === 'home' ? AWAY_LANE_Y : HOME_LANE_Y;
  const otherSet = new Set(other.map((l) => otherYs[l]));
  return lanes.map((lane) => {
    const base = ys[lane]!;
    const y = otherSet.has(base) ? base + (side === 'home' ? -SHARED_OFFSET : SHARED_OFFSET) : base;
    const [x1, x2] = side === 'home' ? [W / 2 - 40, W - PAD - 70] : [W / 2 + 40, PAD + 70];
    return { lane, y, x1, x2 };
  });
}

/** AI'nın öngördüğü hücum koridorları — yoğunluk/ölçek yok, yalnız yön ve koridor. */
export default function CorridorPitch({ homeName, awayName, homeLanes, awayLanes }: Props) {
  const { t } = useTranslation('match');
  const laneName = (l: Lane) => t(`analysis.report.lane.${l}`);
  const label = t('analysis.report.corridorsAria', {
    home: homeName,
    homeLanes: homeLanes.map(laneName).join(', ') || '—',
    away: awayName,
    awayLanes: awayLanes.map(laneName).join(', ') || '—',
  });
  const home = arrows(homeLanes, awayLanes, 'home');
  const away = arrows(awayLanes, homeLanes, 'away');

  return (
    <figure className={styles.pitchFigure}>
      <svg viewBox={`0 0 ${W} ${H}`} className={styles.pitch} role="img" aria-label={label}>
        <defs>
          <marker id="ai-arrow-home" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className={styles.headHome} />
          </marker>
          <marker id="ai-arrow-away" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className={styles.headAway} />
          </marker>
        </defs>
        <rect x={PAD} y={PAD} width={W - PAD * 2} height={H - PAD * 2} rx="6" className={styles.pitchField} />
        <g className={styles.pitchLines}>
          <rect x={PAD} y={PAD} width={W - PAD * 2} height={H - PAD * 2} rx="6" />
          <line x1={W / 2} y1={PAD} x2={W / 2} y2={H - PAD} />
          <circle cx={W / 2} cy={H / 2} r="44" />
          <rect x={PAD} y={H / 2 - 88} width="84" height="176" />
          <rect x={W - PAD - 84} y={H / 2 - 88} width="84" height="176" />
          <rect x={PAD} y={H / 2 - 40} width="30" height="80" />
          <rect x={W - PAD - 30} y={H / 2 - 40} width="30" height="80" />
        </g>
        {home.map((a) => (
          <line key={`h${a.lane}`} x1={a.x1} y1={a.y} x2={a.x2} y2={a.y} className={styles.arrowHome} markerEnd="url(#ai-arrow-home)" />
        ))}
        {away.map((a) => (
          <line key={`a${a.lane}`} x1={a.x1} y1={a.y} x2={a.x2} y2={a.y} className={styles.arrowAway} markerEnd="url(#ai-arrow-away)" />
        ))}
      </svg>
      <figcaption className={styles.pitchLegend}>
        {homeLanes.length > 0 && (
          <span className={styles.legendItem}>
            <svg width="28" height="10" aria-hidden="true" className={styles.legendSwatch}>
              <line x1="1" y1="5" x2="27" y2="5" className={styles.arrowHome} />
            </svg>
            <span>
              <strong>{homeName}</strong> → {homeLanes.map(laneName).join(', ')}
            </span>
          </span>
        )}
        {awayLanes.length > 0 && (
          <span className={styles.legendItem}>
            <svg width="28" height="10" aria-hidden="true" className={styles.legendSwatch}>
              <line x1="1" y1="5" x2="27" y2="5" className={styles.arrowAway} />
            </svg>
            <span>
              <strong>{awayName}</strong> ← {awayLanes.map(laneName).join(', ')}
            </span>
          </span>
        )}
      </figcaption>
    </figure>
  );
}
