import Link from 'next/link';
import BuyCreditsButton from '@/components/BuyCredits';
import { useTranslation } from '@/lib/i18n';
import { ANALYSIS_COST, type MatchAnalysisState } from '@/hooks/useMatchAnalysis';
import LockedPreview from './LockedPreview';
import { deriveMatchPhase } from '@/utils/matchPhase';
import type { Match } from '@/models/liveScore';
import EmptyState from '@/components/EmptyState';
import DailyFactCard from '@/components/KuralKosesi/DailyFactCard';
import AiLoadingPitch from './AiLoadingPitch';
import AnalysisReport from './AnalysisReport';
import styles from './matchAnalysis.module.scss';

type Props = {
  match: Match | null;
  /** Maç detayı açıldığında üst bileşende başlatılan analiz durumu (bkz. useMatchAnalysis). */
  state: MatchAnalysisState;
  /** Maç artık sağlayıcıda yok (arşiv görünümü) — yalnızca saklı analiz gösterilir. */
  archived?: boolean;
};

export default function MatchAnalysis({ match, state, archived = false }: Props) {
  const { t } = useTranslation('match');
  const {
    analysis,
    preview,
    offer,
    predictionRecord,
    serverPhase,
    loading,
    generating,
    inProgress = false,
    error,
    credits,
    unlimited,
    isAuthenticated,
    generate: generateAnalysis,
  } = state;
  const insufficientCredits = !unlimited && credits < ANALYSIS_COST;

  // Arşiv maçı (sağlayıcıda yok): üretim mümkün değil, maç sonrası gibi davran.
  const phase = archived ? 'POST' : (serverPhase ?? deriveMatchPhase(match?.status));
  const isPostMatch = phase !== 'PRE';

  // Kredi modeli v2: analiz var ama bu kullanıcıya kilitli (ya da SSR'dan gelen önizleme, istemci durumu yüklenirken).
  if (!analysis && preview) {
    return (
      <LockedPreview
        preview={preview}
        offer={offer}
        loading={loading}
        busy={generating}
        error={error}
        isAuthenticated={isAuthenticated}
        onUnlock={(method) => void generateAnalysis(method)}
      />
    );
  }

  if (loading && !analysis) {
    return (
      <div className={styles.card}>
        <div className={styles.headerRow}>
          <h3 className={styles.title}>
            <span className={styles.aiBadge}>AI</span>
            {t('analysis.titleShort')}
          </h3>
        </div>
        <div className={styles.loading}>{t('common:loading')}</div>
      </div>
    );
  }

  // Analiz yok
  if (!analysis) {
    return (
      <div className={styles.card}>
        <div className={styles.headerRow}>
          <h3 className={styles.title}>
            <span className={styles.aiBadge}>AI</span>
            {t('analysis.titleShort')}
          </h3>
        </div>

        {phase !== 'PRE' ? (
          <EmptyState>{t('analysis.matchStartedNoAnalysis')}</EmptyState>
        ) : !isAuthenticated ? (
          // Misafir, analiz henüz yok: ön üretim planlıysa (sunucu `scheduled`) yayın saatini, değilse yalnız "hazırlanmadı" de; sonra üyelik.
          <div className={styles.cta} data-testid="analysis-guest-pending">
            <p className={styles.guestText}>{t(state.scheduled ? 'analysis.guestScheduled' : 'analysis.guestPending')}</p>
            <div className={styles.guestActions}>
              <Link href="/auth/signup?src=ai_tab" className={styles.ctaButton}>
                {t('analysis.guestSignUp')}
              </Link>
              <Link href="/auth/signin" className={styles.ctaButtonSecondary}>
                {t('analysis.signIn')}
              </Link>
            </div>
            <Link href="/pricing" className={styles.guestSample}>
              {t('analysis.guestSample')}
            </Link>
          </div>
        ) : generating || inProgress ? (
          <>
            {/* inProgress: başka bir istek (kullanıcı / maç öncesi üretim) bu maçı üretiyor — hata değil, bekleme. */}
            <AiLoadingPitch label={inProgress ? t('analysis.inProgress') : t('analysis.loading')} />
            <DailyFactCard />
          </>
        ) : insufficientCredits ? (
          <div className={styles.cta}>
            <div className={styles.errorBox}>{t('analysis.insufficientCredits')}</div>
            <BuyCreditsButton className={styles.ctaButton}>{t('analysis.buyCredits')}</BuyCreditsButton>
            <p className={styles.reasoning}>
              {t('analysis.creditBalance', { credits })} · {t('analysis.generateCost', { count: ANALYSIS_COST })}
            </p>
          </div>
        ) : (
          <div className={styles.cta}>
            {error && <div className={styles.errorBox}>{error}</div>}
            <button
              type="button"
              className={styles.ctaButton}
              onClick={() => void generateAnalysis()}
            >
              {t('analysis.generateButton')} {unlimited ? t('analysis.generateUnlimited') : t('analysis.generateCost', { count: ANALYSIS_COST })}
            </button>
            {unlimited ? null : <p className={styles.reasoning}>{t('analysis.creditBalance', { credits })}</p>}
          </div>
        )}
      </div>
    );
  }

  return <AnalysisReport analysis={analysis} predictionRecord={predictionRecord} isPostMatch={isPostMatch} />;
}
