import { useTranslation } from '@/lib/i18n';
import '@/lib/i18nNamespaces/team';
import { MINUTE_BUCKETS } from '@/services/sportmonks/teamSeasonStats';
import { minutesSummary } from './minutesSummary';
import styles from './teamDetailView.module.scss';

type Props = {
  loading: boolean;
  error: boolean;
  scored: number[];
  conceded: number[];
  /** Kapsam (Sezon Özeti'nde seçili sekme). */
  scope: string;
};

/**
 * Gollerin 15 dakikalık dağılımı — kümelenmiş sütun grafik (dilim başına yan yana atılan / yenilen, yuvarlak köşeli
 * çubuklar); 45'te devre arası çizgisi, her dilimde net fark; üstte yarı skorları ve en yoğun dilimler. Yalnız CSS (grafik kütüphanesi yok). Alan
 * sabit yükseklikte; yüklenirken çubuklar sıfır → veri gelince kart boyu değişmez.
 */
export default function ScoringMinutesCard({ loading, error, scored, conceded, scope }: Props) {
  const { t } = useTranslation('team');
  const empty = loading || error;
  const max = Math.max(1, ...scored, ...conceded);
  const total = scored.reduce((a, b) => a + b, 0) + conceded.reduce((a, b) => a + b, 0);
  const pct = (v: number) => `${Math.round((v / max) * 100)}%`;
  const sum = minutesSummary(scored, conceded);
  const showSummary = !empty && total > 0;

  return (
    <section className={styles.statsCard} aria-busy={loading || undefined}>
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle}>{t('minutes.title')}</h2>
        <span className={styles.cardScope}>{scope}</span>
      </div>

      <ul className={styles.minutesChips} aria-hidden={showSummary ? undefined : true}>
        {showSummary ? (
          <>
            <li className={styles.minutesChip}>
              {t('minutes.firstHalf')} <b>{`${sum.firstHalf.scored}–${sum.firstHalf.conceded}`}</b>
            </li>
            <li className={styles.minutesChip}>
              {t('minutes.secondHalf')} <b>{`${sum.secondHalf.scored}–${sum.secondHalf.conceded}`}</b>
            </li>
            {sum.peakScored.length > 0 ? (
              <li className={`${styles.minutesChip} ${styles.minutesChipWin}`}>
                {t('minutes.peakScored')} <b>{sum.peakScored.join(' · ')}</b>
              </li>
            ) : null}
            {sum.peakConceded.length > 0 ? (
              <li className={`${styles.minutesChip} ${styles.minutesChipLoss}`}>
                {t('minutes.peakConceded')} <b>{sum.peakConceded.join(' · ')}</b>
              </li>
            ) : null}
          </>
        ) : null}
      </ul>

      <div className={styles.minutesChart} role="img" aria-label={t('minutes.aria', { scope })}>
        {MINUTE_BUCKETS.map((bucket, i) => {
          const s = empty ? 0 : (scored[i] ?? 0);
          const c = empty ? 0 : (conceded[i] ?? 0);
          const net = s - c;
          const half = i === MINUTE_BUCKETS.length / 2;
          return (
            <div key={bucket} className={`${styles.minutesGroup} ${half ? styles.minutesGroupHalf : ''}`.trim()}>
              {half ? <span className={styles.minutesHalfLabel}>{t('minutes.halfTime')}</span> : null}
              <div className={styles.minutesBars}>
                <div className={styles.minutesBarCol}>
                  <span className={styles.minutesValue}>{empty ? '' : s}</span>
                  <span className={`${styles.minutesBar} ${styles.minutesBarScored}`} style={{ height: pct(s) }} />
                </div>
                <div className={styles.minutesBarCol}>
                  <span className={styles.minutesValue}>{empty ? '' : c}</span>
                  <span className={`${styles.minutesBar} ${styles.minutesBarConceded}`} style={{ height: pct(c) }} />
                </div>
              </div>
              <span className={styles.minutesLabel}>{bucket}</span>
              <span className={styles.minutesNet} data-sign={net > 0 ? 'pos' : net < 0 ? 'neg' : 'zero'}>
                {empty || total === 0 ? '' : net > 0 ? `+${net}` : net}
              </span>
            </div>
          );
        })}
      </div>

      <div className={styles.summaryFoot}>
        {loading ? null : error ? (
          <span>{t('summary.error')}</span>
        ) : total === 0 ? (
          <span>{t('minutes.empty')}</span>
        ) : (
          <span className={styles.minutesLegend}>
            <span className={`${styles.minutesSwatch} ${styles.minutesBarScored}`} aria-hidden="true" />
            {t('minutes.scored')}
            <span className={`${styles.minutesSwatch} ${styles.minutesBarConceded}`} aria-hidden="true" />
            {t('minutes.conceded')}
            <span className={styles.minutesNote}>{t('minutes.note')}</span>
          </span>
        )}
      </div>
    </section>
  );
}
