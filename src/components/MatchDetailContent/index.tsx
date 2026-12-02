import { useSession } from 'next-auth/react';
import { isNationalMatchId } from '@/services/apiFootball/ids';
import { nationalAnalysisTabVisible } from '@/config/nationalMatches';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Router from 'next/router';
import Link from 'next/link';
import { useTranslation } from '@/lib/i18n';
import MatchCard, { type MatchRankBadges } from '@/components/MatchCard';
import EventTimeline from '@/components/EventTimeline';
import Lineup from '@/components/Lineup';
import type { Head2HeadData } from '@/services/liveScoreService';
import type { AnalysisPreview } from '@/utils/analysisPreview';
import MatchStats from '@/components/MatchStats';
import MatchMomentum from '@/components/MatchMomentum';
import MatchTabs, { type MatchTabItem } from '@/components/MatchTabs';
import MatchTrivia from '@/components/MatchTrivia';
import MatchAnalysis from '@/components/MatchAnalysis';
import MatchForumTab from '@/components/MatchForumTab';
import MatchPoll from '@/components/MatchPoll';
import MatchDiscussionCard from '@/components/MatchDiscussionCard';
import MatchCountersBadge from '@/components/MatchCountersBadge';
import { countsFor, useMatchCounters, useMatchViewBeacon } from '@/hooks/useMatchCounters';
import MatchVenueCard from '@/components/MatchVenueCard';
import type { MatchDetailState } from '@/hooks/useMatchDetail';
import { useMatchAnalysis, type AnalysisScopeHint } from '@/hooks/useMatchAnalysis';
import type { Match } from '@/models/liveScore';
import { matchDisplayState } from '@/utils/matchDisplayState';
import { isPollLockedForMatch } from '@/utils/matchPollLock';
import { refereeRatingWindow } from '@/lib/refereeRating';
import { applyTabDeepLink } from './tabDeepLink';
import { trackFrikik } from '@/lib/frikik/analytics';
import type { GameSlot } from '@/server/game/matchSlot';
import { isOnboardSeen, isWelcomeShowing, markOnboardSeen } from '@/components/Onboarding/storage';
import { hintLabels } from '@/components/Onboarding/labels';
import styles from './matchDetailContent.module.scss';

// Yalnız oyundaki maçlarda çizilir → ayrı parça (diğer maç sayfalarının paketine eklenmez).
const MatchGameCard = dynamic(() => import('@/components/Game/MatchGameCard'));
// Anlatım sekmesi açılınca yüklenir (ilk HTML/JS'e girmez); veri de sekmeden istenir.
const MatchCommentary = dynamic(() => import('@/components/MatchCommentary'));
// Hakem puanlama yalnız bitmiş maçta (puanlama süresi içinde) çizilir → ayrı parça.
const RefereeRating = dynamic(() => import('@/components/RefereeRating'));

type Props = {
  detail: MatchDetailState;
  /** URL'den gelen maç id'si — `detail.matchId` çözülene kadar bunu kullanır */
  requestedMatchId: string;
  /** `panel`: split-view; istatistik/olaylar her zaman alt alta */
  variant?: 'page' | 'panel';
  /** SSR'da çözülmüş maç kartı formu + karşılaşma geçmişi (yalnız sayfa); bkz. MatchCard `initialH2h`. */
  initialH2h?: Head2HeadData | null;
  /** SSR'da hazırlanan AI analizi ücretsiz önizlemesi (yalnız sayfa) — AI sekmesi ilk HTML'de gizli çizilir. */
  initialAnalysisPreview?: AnalysisPreview | null;
  /** Takım sıra rozetleri (yalnız sayfa, SSR önbelleği); bkz. MatchCard `rankBadges`. */
  rankBadges?: MatchRankBadges | null;
  /** Maç tahmin oyununda (yalnız sayfa, SSR) → sekmelerin üstünde "skorunu tahmin et" kartı; yer ilk HTML'de (CLS yok). */
  gameSlot?: GameSlot | null;
};

/** Maç detayının DÜZ sekmeleri — sıra = görünüm sırası, alt sekme yok. */
export type MatchTabKey = 'overview' | 'commentary' | 'forum' | 'analysis' | 'trivia';

export const MATCH_TAB_KEYS: readonly MatchTabKey[] = ['overview', 'commentary', 'forum', 'analysis', 'trivia'];

const PRERENDER_ANALYSIS: readonly MatchTabKey[] = ['analysis'];

/** Varsayılan sekme: Genel Bakış (veri hazır, AI kredisi harcamaz). */
const NATIONAL_ANALYSIS_TAB = nationalAnalysisTabVisible();
const NATIONAL_HIDDEN_TABS: ReadonlySet<MatchTabKey> = new Set(NATIONAL_ANALYSIS_TAB ? ['commentary', 'trivia'] : ['commentary', 'analysis', 'trivia']);
// Piyasa oranları kartı: yalnız milli maç + oturumda `comboAccess` (ADMIN + COMBO_TOOL_USER_IDS) → diğerlerine ek JS / istek yok.
/** Başlamamış, saati belli maçın lig/takım/başlama bilgisi (ön üretim "planlı mı" sorusu için); yoksa null. */
export function analysisScopeOf(m: Pick<Match, 'status' | 'date' | 'scheduled' | 'time_tbd' | 'home' | 'away' | 'competition' | 'competition_id'> | null | undefined): AnalysisScopeHint | null {
  if (!m || m.status !== 'NOT STARTED' || m.time_tbd || !m.date || !m.scheduled) return null;
  const kickoffMs = Date.parse(`${m.date}T${m.scheduled}:00Z`);
  const leagueId = Number(m.competition?.id ?? m.competition_id);
  const homeId = Number(m.home?.id);
  const awayId = Number(m.away?.id);
  if (![kickoffMs, leagueId, homeId, awayId].every((n) => Number.isFinite(n) && n > 0)) return null;
  return { leagueId, homeId, awayId, kickoffMs };
}

const MatchOddsCard = dynamic(() => import('@/components/MatchOddsCard'), { ssr: false });

export const DEFAULT_MATCH_TAB: MatchTabKey = 'overview';

export { tabFromSearch } from './tabDeepLink';

/**
 * Maç detayının ANA içeriği — sayfa ve split-view paneli AYNI IA: kart + beş eşit sekme
 * (Genel Bakış | Anlatım | Forum | AI Analiz | Trivia). "Genel Bakış" = Maç İstatistikleri → Maç Olayları → İlk 11 (panelde → Stadyum).
 * `/matches/[slug]` sayfası ile split-view paneli aynı bileşeni kullanır; yükleme
 * durumlarında alt bileşenler kendi iskeletlerini (skeleton) gösterir.
 */
export default function MatchDetailContent({ detail, requestedMatchId, variant = 'page', initialH2h, initialAnalysisPreview = null, gameSlot = null, rankBadges = null }: Props) {
  const { t } = useTranslation('match');
  const { match, matchLoading, statsLoading, eventsLoading, lineupsLoading } = detail;
  const effectiveMatchId = detail.matchId || requestedMatchId;
  // Milli maç (API-Football, id >= 2e9): Anlatım, AI Analiz, Trivia sekmeleri ile baskı şeridi ve hakem puanı yok (veri
  // sağlayıcıda yok / Sportmonks'a bağlı) → sessizce gizlenir; sade sayfa: kart + istatistik + olaylar + kadro + forum.
  const national = isNationalMatchId(effectiveMatchId);
  const comboAccess = Boolean(useSession().data?.user?.comboAccess);
  const [active, setActive] = useState<MatchTabKey>(DEFAULT_MATCH_TAB);
  const contentRef = useRef<HTMLDivElement>(null);
  const { t: tc } = useTranslation('common');
  // İlk maç: AI Analiz sekmesi görünür alana girince üstünde bir kez ipucu (katman o an yüklenir). Sekme şeritte
  // ekran dışındaysa / zaten seçiliyse / karşılama kartı açıksa gösterilmez — sonraki maçta yeniden denenir.
  useEffect(() => {
    if (!effectiveMatchId || isOnboardSeen('aiTab') || typeof IntersectionObserver === 'undefined') return;
    const tab = contentRef.current?.querySelector<HTMLElement>('[role="tab"][data-tab-key="analysis"]');
    if (!tab) return;
    let timer: number | undefined;
    const io = new IntersectionObserver((entries) => {
      window.clearTimeout(timer);
      if (!entries.some((e) => e.isIntersecting)) return;
      timer = window.setTimeout(() => {
        if (isOnboardSeen('aiTab') || isWelcomeShowing() || tab.getAttribute('aria-selected') === 'true') return;
        import('@/components/Onboarding/hintLayer').then(
          ({ showHint }) => {
            if (isOnboardSeen('aiTab')) return;
            const shown = showHint({
              anchors: [tab],
              body: tc('onboarding.aiTabHint'),
              placement: 'above',
              labels: hintLabels(tc),
              onShow: () => markOnboardSeen('aiTab'),
            });
            if (shown) io.disconnect();
          },
          () => {},
        );
      }, 1200);
    });
    io.observe(tab);
    return () => {
      window.clearTimeout(timer);
      io.disconnect();
    };
  }, [effectiveMatchId, tc]);
  // Derin bağlantı (`?sekme=ai-analiz`, yalnız sayfa varyantı): açılışta, sayfa içi geçişte ve geri/ileride sekmeyi
  // seçer + şeride kaydırır. Mount sonrası çalışır (SSR/CDN HTML'i sorgudan bağımsız). YALNIZ sekme açar — üretim /
  // kredi harcama buradan tetiklenemez (bkz. tabDeepLink.ts).
  useEffect(() => {
    if (variant !== 'page') return;
    const scrollToTabs = () =>
      window.requestAnimationFrame(() => {
        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        contentRef.current?.querySelector('[role="tablist"]')?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
      });
    const apply = (url: string) => applyTabDeepLink(url, { selectTab: setActive, scrollToTabs });
    apply(window.location.search);
    Router.events.on('routeChangeComplete', apply);
    return () => Router.events.off('routeChangeComplete', apply);
  }, [variant]);
  // Görüntülenme sayımı (sayfa + split-view paneli; istemciden, boşta) + yalnız yetkiliye sayı rozeti.
  useMatchViewBeacon(effectiveMatchId);
  const counterIds = useMemo(() => (effectiveMatchId ? [effectiveMatchId] : []), [effectiveMatchId]);
  const myCounts = countsFor(useMatchCounters(counterIds), effectiveMatchId);
  // "Tartışmaya katıl": Forum sekmesini aç + sekme şeridine kaydır (yazma kutusu ve giriş akışı orada).
  const openForum = useCallback(() => {
    setActive('forum');
    window.requestAnimationFrame(() => {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      contentRef.current?.querySelector('[role="tablist"]')?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
    });
  }, []);
  // AI analiz/kredi durumu sayfa açılışında çekilir — sekmeye girince beklemeden hazır olsun.
  // Analiz yoksa "ön üretim planlı mı" (misafir metni) — yalnız başlamamış, saati belli maçta.
  const analysisScope = useMemo(() => analysisScopeOf(match), [match]);
  const analysisState = useMatchAnalysis(national && !NATIONAL_ANALYSIS_TAB ? '' : effectiveMatchId, initialAnalysisPreview, analysisScope);

  const tabs = useMemo<MatchTabItem<MatchTabKey>[]>(
    () => ([
      {
        key: 'overview',
        label: t('tabs.overview'),
        render: () => (
          <>
            {effectiveMatchId ? (
              // Sayfada geniş ekranda (≥ BP_SPLIT) sağdaki "Maç sohbeti" paneli aynı içeriği gösterir → kart CSS ile gizli
              // (gizliyken görünür olmadığından veri de istenmez).
              // "Kim Kazanır?" anketi tartışma kartının hemen üstünde; aynı sarmalayıcı → geniş sayfada ikisi de CSS ile gizli, sağ
              // panel (MatchChatPanel) anketi gösterir. Forum sekmesinde anket yok (showPoll=false) → hiçbir yerde mükerrer değil.
              <div className={variant === 'page' ? styles.discussionCardPage : undefined}>
                <div className={styles.pollCard}>
                  <MatchPoll key={`poll-${effectiveMatchId}`} matchId={effectiveMatchId} locked={!!match && isPollLockedForMatch(match)} home={match?.home} away={match?.away} />
                </div>
                <MatchDiscussionCard key={effectiveMatchId} matchId={effectiveMatchId} onJoin={openForum} />
              </div>
            ) : null}
            {national ? null : <MatchMomentum matchId={effectiveMatchId} match={match} events={detail.events} />}
            {!national && effectiveMatchId && match && refereeRatingWindow(match) === 'open' ? (
              <RefereeRating key={effectiveMatchId} matchId={effectiveMatchId} refereeName={match.referee} live={matchDisplayState(match).phase !== 'POST'} />
            ) : null}
            <div
              className={[
                styles.statsEventsRow,
                variant === 'panel' ? styles.stacked : '',
                match && matchDisplayState(match).phase === 'PRE' ? styles.preMatch : '',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              <div className={styles.col}>
                <MatchStats
                  stats={detail.stats}
                  loading={matchLoading || statsLoading}
                  match={match}
                  error={detail.statsError}
                  onRetry={detail.retryStats}
                />
              </div>
              <div className={styles.col}>
                <EventTimeline
                  events={detail.events}
                  homeName={match?.home?.name}
                  awayName={match?.away?.name}
                  loading={matchLoading || eventsLoading}
                  match={match}
                  error={detail.eventsError}
                  onRetry={detail.retryEvents}
                />
              </div>
            </div>
            {national && comboAccess && effectiveMatchId ? <MatchOddsCard key={effectiveMatchId} matchId={effectiveMatchId} /> : null}
            <Lineup
              lineups={detail.lineups}
              events={detail.events}
              loading={matchLoading || lineupsLoading}
              match={match}
              error={detail.lineupsError}
              onRetry={detail.retryLineups}
            />
            {/* Sayfada Stadyum kartı yan sütunda (puan durumunun altı); yan sütunu olmayan split-view panelinde İlk 11'in altında. */}
            {variant === 'panel' ? <MatchVenueCard venue={match?.venue_info} /> : null}
          </>
        ),
      },
      {
        key: 'commentary',
        label: t('tabs.commentary'),
        render: () => (effectiveMatchId ? <MatchCommentary key={effectiveMatchId} matchId={effectiveMatchId} match={match} /> : null),
      },
      {
        key: 'forum',
        label: t('tabs.forum'),
        render: () =>
          effectiveMatchId ? (
            <MatchForumTab
              key={effectiveMatchId}
              matchId={effectiveMatchId}
              pollLocked={!!match && isPollLockedForMatch(match)}
              home={match?.home}
              away={match?.away}
              showPoll={false}
            />
          ) : null,
      },
      {
        key: 'analysis',
        label: t('tabs.analysis'),
        render: () =>
          effectiveMatchId ? (
            <>
              {national ? <p className={styles.nationalNote}>{t('analysis.nationalNote')}</p> : null}
              <MatchAnalysis key={effectiveMatchId} match={match} state={analysisState} />
            </>
          ) : null,
      },
      {
        key: 'trivia',
        label: t('tabs.trivia'),
        render: () =>
          effectiveMatchId ? <MatchTrivia key={effectiveMatchId} matchId={effectiveMatchId} match={match} /> : null,
      },
    ] as MatchTabItem<MatchTabKey>[]).filter((tab) => !(national && NATIONAL_HIDDEN_TABS.has(tab.key))),
    [
      national,
      comboAccess,
      t,
      variant,
      detail.stats,
      detail.events,
      detail.lineups,
      detail.statsError,
      detail.eventsError,
      detail.lineupsError,
      detail.retryStats,
      detail.retryEvents,
      detail.retryLineups,
      match,
      matchLoading,
      statsLoading,
      eventsLoading,
      lineupsLoading,
      effectiveMatchId,
      analysisState,
      openForum,
    ],
  );

  return (
    <div ref={contentRef} className={`${styles.content} ${variant === 'panel' ? styles.contentPanel : ''}`.trim()}>
      <MatchCard match={match} loading={matchLoading} initialH2h={initialH2h} rankBadges={rankBadges} />
      {myCounts ? (
        <div className={styles.countersLine}>
          <MatchCountersBadge counts={myCounts} variant="header" />
        </div>
      ) : null}
      {variant === 'page' && match && matchDisplayState(match).phase === 'POST' ? (
        // Bitmiş maç: sakin, bağlamsal "Sen de at" bağlantısı (yalnız sayfa; panelde yok).
        <p className={styles.frikikCta}>
          <Link href="/frikik?src=match_cta" onClick={() => trackFrikik('frikik_card_click', { entry: 'match_cta' })}>
            ⚽ {t('frikikCta.label')}
          </Link>
          <span>{t('frikikCta.hint')}</span>
        </p>
      ) : null}
      {variant === 'page' && gameSlot && match ? <MatchGameCard slot={gameSlot} match={match} /> : null}
      <MatchTabs
        tabs={tabs}
        active={active}
        onChange={setActive}
        ariaLabel={t('tabs.label')}
        prerender={initialAnalysisPreview ? PRERENDER_ANALYSIS : undefined}
      />
    </div>
  );
}
