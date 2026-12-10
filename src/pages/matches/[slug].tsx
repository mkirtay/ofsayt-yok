import type { GetServerSideProps } from 'next';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { useCallback, useMemo, useState } from 'react';
import Container from '@/components/Container';
import MatchDetailContent from '@/components/MatchDetailContent';
import { toStandingsCompetitionId } from '@/services/sportmonksProviderFlag';
import MatchCompetitionStandings from '@/components/MatchCompetitionStandings';
import MatchVenueCard from '@/components/MatchVenueCard';
import MatchChatPanelSlot from '@/components/MatchChatPanel';
import MatchArchivedTabs from '@/components/MatchArchivedTabs';
import { breadcrumbJsonLd } from '@/utils/breadcrumbJsonLd';
import { leagueHubByLeagueId } from '@/config/leagueHubs';
import Link from 'next/link';
import { refereeHref } from '@/utils/personUrl';
import JsonLd from '@/components/JsonLd';
import { useMatchDetail } from '@/hooks/useMatchDetail';
import type { Match } from '@/models/liveScore';
import { buildMatchHref, buildMatchSlug, parseMatchIdFromParam, parseMatchSlugFromParam } from '@/utils/matchUrl';
import { matchOgImagePath } from '@/utils/matchOgImage';
import { useTranslation } from '@/lib/i18n';
import { reduceStandingsToTeamGroup, standingsGroupCount, titleStandings, withoutStandingsForm } from '@/utils/nationalStandings';
import { standingsGroupHeading } from '@/components/MatchCompetitionStandings/groupHeading';
import { leagueNameById } from '@/utils/leagueName';
import { resolveMatchPage } from '@/server/resolveMatchPage';
import { loadAnalysisPreviewForPage, loadPostMatchAnalysisForPage, type PostMatchAnalysisText } from '@/server/analysisPreviewForPage';
import { loadMatchStandingsLine } from '@/server/matchStandingsLine';
import { standingsBadgeEligible, standingsSentence, type MatchStandingsLine } from '@/utils/matchStandingsLine';
import type { AnalysisPreview } from '@/utils/analysisPreview';
import { analysisPaywallJsonLd } from '@/utils/analysisPaywall';
import { defaultMatchPageOptionalDeps, loadMatchPageOptionalSections } from '@/server/matchPageOptional';
import { SPORTMONKS_TIMEOUT_MS, withSportmonksCacheOnly, withSportmonksTimeout } from '@/server/sportmonks/cachedFetch';
import { isPoolInReserve, poolForPath } from '@/server/sportmonks/poolGuard';
import type { Head2HeadData } from '@/services/liveScoreService';
import type { MatchEvent, MatchLineupData, MatchStatsData } from '@/models/domain';
import {
  LIGHT_BOT_PAGE_CACHE,
  matchPageCacheControl,
  matchPageCacheControlForPage,
  matchPageCacheKindForStatus,
  TRANSIENT_ERROR_RETRY_AFTER_SECONDS,
  type MatchPageCacheKind,
} from '@/server/matchPageCache';
import { isLightPageBot } from '@/config/crawlers';
import styles from './matchDetail.module.scss';
import { siteBaseUrl } from '@/lib/siteUrl';
import { brandTitle } from '@/config/brand';
import { buildMatchSeo, matchStartDateIso } from '@/utils/matchSeo';
import { teamHref } from '@/utils/teamUrl';
import { useLiveStandings } from '@/hooks/useLiveStandings';
import { afterMatchDeadline, isLiveMatchStatus, standingsMatchesInLeague } from '@/services/liveStandings';
import { useHomeHubMatches } from '@/hooks/useHomeHubMatches';
import { todayIsoIstanbul } from '@/utils/dateStrip';
import { isNationalMatchId } from '@/services/apiFootball/ids';
import { loadGameSlotForFixture, type GameSlot } from '@/server/game/matchSlot';
import { postMatchVerdicts } from '@/utils/postMatchVerdict';
import type { TopPick } from '@/utils/analysisTopPicks';

type MatchDetailProps = {
  initialMatch: Match | null;
  /**
   * Maç kartı formu + karşılaşma geçmişi (SSR, 400 ms bütçe): null = veri yok; alan yoksa bütçe aşıldı → istemci
   * çeker. Kart sonradan uzamasın diye (CLS).
   */
  initialH2h?: Head2HeadData | null;
  /**
   * Genel Bakış verisi (SSR): olaylar maçı çözen istekte gelir; istatistik 400 ms bütçeyle; kadro yalnız "yok" (null)
   * ise. Alan yoksa istemci çeker. Kartlar ilk boyamada gerçek boyunda → altlarındaki kadro kutusu sonradan
   * itilmez (CLS).
   */
  initialEvents?: MatchEvent[];
  initialStats?: MatchStatsData | null;
  initialLineups?: MatchLineupData | null;
  /** Ölü eski URL (ya da aynı id'li başka maçın slug'ı) → 410; istemci hiç veri çekmez. */
  gone?: boolean;
  /** Sağlayıcıda yok, DB'de saklı içerik var → doğrudan arşiv görünümü; istemci sağlayıcıya gitmez. */
  archived?: boolean;
  archivedLabel?: string;
  /** AI analizi ücretsiz önizlemesi (kredi modeli v2; analiz yoksa alan yok) — SEO için HTML'de. */
  initialAnalysisPreview?: AnalysisPreview;
  /** Biten maç: maç öncesi AI analizinin herkese açık özeti (SSR HTML; "Maç bilgisi" bölümünde). */
  postMatchAnalysis?: PostMatchAnalysisText;
  /** İki takımın güncel lig sırası (SSR, yalnız önbellekten; yoksa alan yok). */
  standingsLine?: MatchStandingsLine;
  /** Maç tahmin oyununun bu haftaki / bugünkü listesinde ve başlamamış (oyun herkese açıkken) → "skorunu tahmin et" kartı. */
  gameSlot?: GameSlot;
};

/**
 * Twitter/Facebook gibi sosyal paylaşım botları sayfayı JS çalıştırmadan
 * kırpar — bu yüzden maç verisini SSR'da da çekiyoruz. Böylece paylaşım
 * kartında jenerik "Maç Detayı" yerine gerçek takım isimleri/skor görünür
 * ve kullanıcı ilk açılışta da boş bir sayfa görmez.
 */
/** schema.org SportsTeam — kulüp sayfası bağlantısıyla (varlık eşleştirme); milli takımda id kulüp sayfasına gitmez. */
function sportsTeamJsonLd(name: string, id: number | string | null | undefined) {
  return {
    '@type': 'SportsTeam',
    name,
    ...(id != null && id !== '' ? { url: `${siteBaseUrl()}${teamHref(id, name)}` } : {}),
  };
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export const getServerSideProps: GetServerSideProps<MatchDetailProps> = async (context) => {
  const slugParam = context.params?.slug;
  const slug = Array.isArray(slugParam) ? slugParam[0] : slugParam;
  const matchId = slug ? parseMatchIdFromParam(slug) : '';

  const setCache = (kind: MatchPageCacheKind) =>
    context.res.setHeader('Cache-Control', matchPageCacheControl(kind));

  if (!/^[1-9]\d{0,11}$/.test(matchId)) {
    // Id'siz / bozuk URL (bot taramaları): her istekte SSR olmasın.
    setCache('missing');
    return { notFound: true };
  }

  // Sportmonks bütçesi sayfa render'ı için kısa (zaman aşımı → 'error' → istemci çeker; bkz. cachedFetch).
  const withPageTimeout = <T,>(fn: () => Promise<T>) => withSportmonksTimeout(SPORTMONKS_TIMEOUT_MS.page, fn);
  // AI / kazıyıcı bot (bkz. config/crawlers.ts): maç + olaylar + meta tam, H2H/form/istatistik/kadro sunucuda çekilmez ve
  // maç verisi YALNIZ önbellekten gelir (Sportmonks'a sıfırdan istek yok); önbellekte yoksa 503 + Retry-After.
  const lightBot = isLightPageBot(context.req?.headers?.['user-agent']);
  // Geçici hata: HTML isteğine 503 (bkz. TRANSIENT_ERROR_RETRY_AFTER_SECONDS); istemci gezinmesinin veri isteği
  // (`x-nextjs-data`) 200 kalır — Next 5xx veri yanıtında sayfayı baştan yükler.
  const transientError = () => {
    if (context.req?.headers?.['x-nextjs-data']) return { props: { initialMatch: null } };
    context.res.statusCode = 503;
    context.res.setHeader('Retry-After', String(TRANSIENT_ERROR_RETRY_AFTER_SECONDS));
    context.res.setHeader('Cache-Control', 'no-store');
    return { props: { initialMatch: null } };
  };
  try {
    // Havuz rezervi (Fixture kalan < %30, bkz. poolGuard.isPoolInReserve): maç yalnız Redis'ten; yoksa geçici hata → HTML 503
    // + Retry-After (bot sonra gelir), sayfa kabuğu istemcide maçı kendisi çeker. Kalan kota canlı uçlara ve ana sayfaya.
    const reserve = await isPoolInReserve(poolForPath('football/fixtures'), Date.now()).catch(() => false);
    const resolve = () => resolveMatchPage(matchId, parseMatchSlugFromParam(slug ?? ''));
    const page = await withPageTimeout(() => (reserve || lightBot ? withSportmonksCacheOnly({ misses: 0 }, resolve) : resolve()));
    switch (page.kind) {
      case 'match': {
        // Slug kanonik değilse (yalnız id, eski slug kuralı "s-o-paulo-santos", ad değişikliği) sunucuda 301; sorgu korunur.
        // Site slug üretemiyorsa (takım adı yok) yönlendirme yok.
        const canonical = buildMatchHref(page.match);
        const requested = `/matches/${decodeSafe(slug ?? '')}`;
        if (buildMatchSlug(page.match) && requested !== canonical) {
          setCache(matchPageCacheKindForStatus(page.match.status));
          const resolved = context.resolvedUrl ?? '';
          const qIdx = resolved.indexOf('?');
          return { redirect: { destination: qIdx >= 0 ? canonical + resolved.slice(qIdx) : canonical, statusCode: 301 } };
        }
        const apiMatchId = String(page.match.id);
        // H2H/form + istatistik/kadro: Fixture havuzu baskı altındaysa sunucuda atlanır, istemci çeker (bkz. matchPageOptional).
        // İstatistik/kadro maçı çözen aynı `fixtures/{id}` yanıtında geldiyse (normal yol) ek istek yok ve baskıda da verilir;
        // hafif bot sürümünde yok.
        const pageSeed = page.stats !== undefined && page.lineups !== undefined ? { stats: page.stats, lineups: page.lineups } : null;
        const [optional, analysisPreview, gameSlot, postAnalysis, standingsLine] = await Promise.all([
          loadMatchPageOptionalSections(page.match, apiMatchId, {
            ...defaultMatchPageOptionalDeps,
            // Milli maçta H2H / form yok (takım id'leri AF uzayında; Sportmonks'a gidilmez) → "veri yok".
            loadH2h: (m) => (isNationalMatchId(m.id) ? Promise.resolve(null) : withPageTimeout(() => defaultMatchPageOptionalDeps.loadH2h(m))),
            // Çekirdek veri hafif yedekten geldiyse (birleşik istek geçici hata) tohum yeniden denenmez: istemci çeker, sayfa
            // CDN'de geçici hata süresi kadar (≤ 60 sn) tutulur.
            loadSeed: (id) =>
              page.partial
                ? Promise.resolve({ stats: undefined, lineups: undefined, failed: true })
                : pageSeed
                  ? Promise.resolve(pageSeed)
                  : withPageTimeout(() => defaultMatchPageOptionalDeps.loadSeed(id)),
            ...(lightBot ? { underPressure: async () => true } : {}),
          }),
          // Kredi modeli v2: AI analizi ücretsiz önizlemesi (tek DB sorgusu; hata → null, sayfa yine çizilir).
          loadAnalysisPreviewForPage(apiMatchId),
          // Tahmin oyunu kartı (oyun herkese açıkken; tek indeksli sorgu, hata → null).
          lightBot ? Promise.resolve(null) : loadGameSlotForFixture(apiMatchId),
          // Biten maç: analiz herkese açık → kalıcı metin HTML'de (tek DB sorgusu; SEO/GEO).
          page.match.status === 'FINISHED' ? loadPostMatchAnalysisForPage(apiMatchId) : Promise.resolve(null),
          // "Maç bilgisi" puan durumu satırı: lig tablosu yalnız önbellekten (yeni Sportmonks isteği yok).
          loadMatchStandingsLine(page.match),
        ]);
        const { h2h } = optional;
        const transientError = optional.transientError || page.partial === true;
        const seed = optional.skipped && !lightBot && pageSeed ? pageSeed : optional.seed;
        const complete = h2h !== undefined && seed.stats !== undefined && seed.lineups !== undefined;
        // Bütçe aşıldıysa (undefined) bölüm iskeletle gider → CDN bu kopyayı ≤1 sa tutar; geçici hatada ≤60 sn; bot kopyası
        // hiç saklanmaz.
        context.res.setHeader(
          'Cache-Control',
          lightBot ? LIGHT_BOT_PAGE_CACHE : matchPageCacheControlForPage(page.match, complete, Date.now(), transientError),
        );
        return {
          props: {
            initialMatch: page.match,
            initialEvents: page.events,
            ...(h2h !== undefined ? { initialH2h: h2h } : {}),
            ...(seed.stats !== undefined ? { initialStats: seed.stats } : {}),
            // Kadro yalnız "yok" ise taşınır (boş durum baştan çizilir, kutu sonradan çökmez). Varsa istemci çeker:
            // Genel Bakış'ın en altında, büyümesi yalnız ekran dışındaki footer'ı iter; kadro HTML'i (~90 KB, gzip ~5,5 KB; büyük
            // DOM) mobilde FCP/LCP'yi ~130/370 ms geciktiriyordu.
            ...(seed.lineups === null ? { initialLineups: null } : {}),
            ...(analysisPreview ? { initialAnalysisPreview: analysisPreview } : {}),
            ...(postAnalysis ? { postMatchAnalysis: postAnalysis } : {}),
            ...(standingsLine ? { standingsLine } : {}),
            ...(gameSlot ? { gameSlot } : {}),
          },
        };
      }
      case 'archived':
        setCache('archived');
        return { props: { initialMatch: null, archived: true, ...(page.label ? { archivedLabel: page.label } : {}) } };
      case 'gone':
        context.res.statusCode = 410;
        setCache('gone');
        return { props: { initialMatch: null, gone: true } };
      case 'missing':
        setCache('missing');
        return { notFound: true };
      default:
        return transientError();
    }
  } catch {
    return transientError();
  }
};

export default function MatchDetail({
  initialMatch,
  initialH2h,
  initialEvents,
  initialStats,
  initialLineups,
  gone = false,
  archived = false,
  archivedLabel,
  initialAnalysisPreview,
  postMatchAnalysis,
  standingsLine: initialStandingsLine,
  gameSlot,
}: MatchDetailProps) {
  const router = useRouter();
  const slugParam = router.query.slug;
  const slugFromPath = router.asPath.match(/^\/matches\/([^/?#]+)/)?.[1] ?? '';
  const slug =
    typeof slugParam === 'string'
      ? slugParam
      : Array.isArray(slugParam)
        ? slugParam[0] ?? slugFromPath
        : slugFromPath;
  const routeMatchId = slug ? parseMatchIdFromParam(slug) : '';
  // 410 ve SSR'ın arşiv dediği sayfada istemci sağlayıcıya hiç gitmez (aynı id'li başka maç gelmesin).
  const requestedMatchId = gone || archived ? '' : routeMatchId;

  const initialDetail = useMemo(
    () => ({ events: initialEvents, stats: initialStats, lineups: initialLineups }),
    [initialEvents, initialStats, initialLineups],
  );
  const detail = useMatchDetail(requestedMatchId, {
    initialMatch,
    initialDetail,
    // Slug canonical değilse (yalnızca id / eski slug) adres çubuğunu düzelt
    onMatchFound: useCallback(
      (found: Match) => {
        const canonical = buildMatchHref(found);
        if (slug && router.asPath !== canonical) {
          void router.replace(canonical, undefined, { shallow: true });
        }
      },
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [slug],
    ),
  });
  const {
    matchId,
    match,
    standings,
    seasons,
    selectedSeasonId,
    matchLoading,
    standingsLoading,
    standingsError,
    retryStandings,
    notFound,
    isArchivedMatch,
    handleSeasonChange,
  } = detail;

  const canonicalPath = useMemo(() => {
    if (match) return buildMatchHref(match);
    if (routeMatchId) return `/matches/${slug || routeMatchId}`;
    return '/matches';
  }, [match, routeMatchId, slug]);

  const { t: tl } = useTranslation('leagues');
  const { t: tm } = useTranslation('match');
  const [showAllGroups, setShowAllGroups] = useState(false);
  const compId = match?.competition?.id ?? match?.competition_id;
  const standingsCompId = toStandingsCompetitionId(compId);
  // Canlı puan durumu katmanı: YALNIZ bu maç canlıyken (durum canlı güncellemeyle tazelenir) ve maç bitince maç sonu
  // penceresinde (resmî tablo sonucu sayana kadar sağlayıcının tablosu); pencere kapanınca istek durur.
  const liveStandings = useLiveStandings(
    standingsCompId,
    isLiveMatchStatus(match?.status),
    match ? afterMatchDeadline(match) : null,
  );
  // Aynı ligde aynı anda oynanan / bugün biten diğer maçlar (şerit, takım altında skor/dakika, doğrulanmış O/Av): ana
  // sayfanın günlük listesi (CDN'li normalize uç nokta, Sportmonks'a ek istek yok) — yalnız canlı katman açıkken. Bu maç
  // önce: detayın kendi (daha taze) verisi.
  const leagueDay = useHomeHubMatches(todayIsoIstanbul(), liveStandings != null);
  const standingsLiveMatches = useMemo(() => {
    if (!liveStandings || !match) return undefined;
    const day = leagueDay.data;
    return standingsMatchesInLeague([match, ...(day?.liveMatches ?? []), ...(day?.allMatches ?? [])], standingsCompId);
  }, [liveStandings, match, leagueDay.data, standingsCompId]);

  const showArchived =
    archived || (router.isReady && Boolean(requestedMatchId) && isArchivedMatch && !match);
  const showNotFound =
    router.isReady && Boolean(requestedMatchId) && notFound && !showArchived;
  const showLayout = !showNotFound && !showArchived;

  const homeName = match?.home?.name || '';
  const awayName = match?.away?.name || '';
  // Görünen (Türkçe) lig adı: SEO başlığı/H1/JSON-LD breadcrumb ile aynı olsun ("Super Lig" değil "Süper Lig").
  const apiCompName = match?.competition?.name || match?.competition_name || '';
  const compName = leagueNameById(compId, apiCompName, tl) || apiCompName;
  // SEO / GEO: durumuna göre başlık ("ne zaman, saat kaçta" / "canlı skor" / "maç sonucu"), açıklama, H1, maç bilgisi özeti.
  const refereeLink = match?.referee && match.referee_id ? refereeHref(match.referee_id, match.referee) : null;
  const standingsLine = match && standingsBadgeEligible(match) ? initialStandingsLine : null;
  const standingsText = standingsLine ? standingsSentence(standingsLine) : null;
  const seo = buildMatchSeo(match, brandTitle, {
    events: initialEvents,
    omitReferee: Boolean(refereeLink),
    competitionName: compName,
    fallbackLabel: archivedLabel || (routeMatchId ? `Maç #${routeMatchId}` : undefined),
    hasStandings: Boolean(standingsText),
  });
  const startDateIso = matchStartDateIso(match);
  const pageTitle = seo.title;
  const pageDescription = seo.description;
  // Paylaşım metni (og / twitter): maçın resmî hashtag'i varsa sonuna (Sportmonks metadata, ör. "#GALKAS").
  const shareDescription = match?.hashtag ? `${pageDescription} ${match.hashtag}` : pageDescription;
  const canonicalUrl = `${siteBaseUrl()}${canonicalPath}`;
  // Kimlik tabanlı paylaşım görseli: içerik sunucudaki maç verisinden, `v` yalnız önbellek anahtarı (bkz. utils/matchOgImage.ts).
  const ogImageUrl = match && homeName && awayName
    ? `${siteBaseUrl()}${matchOgImagePath(match)}`
    : null;
  const effectiveMatchId = matchId || requestedMatchId || (archived ? routeMatchId : '');
  const homeTeamId = match?.home?.id ?? match?.home_id;
  const awayTeamId = match?.away?.id ?? match?.away_id;
  // Milli maçta tablo olmayan turnuva (hazırlık) → boş kutu çizilmez; yüklenemedi (hata) ise kutu "tekrar dene" gösterir.
  const nationalWithoutTable = isNationalMatchId(match?.id) && !standingsLoading && !standingsError && standings == null;
  const showStandingsBlock = (compId != null || matchLoading) && !nationalWithoutTable;
  // Milli turnuvada (ör. Uluslar Ligi 14 grup) varsayılan: yalnız maçın grubu; "Tüm grupları göster" ile hepsi.
  const nationalGroupCount = isNationalMatchId(match?.id) ? standingsGroupCount(standings) : 0;
  const nationalReduced =
    standings && nationalGroupCount > 1 && !showAllGroups
      ? reduceStandingsToTeamGroup(standings, [Number(homeTeamId), Number(awayTeamId)])
      : null;
  const nationalTitled = nationalReduced?.groupName
    ? titleStandings(nationalReduced.data, standingsGroupHeading(nationalReduced.groupName, tm))
    : null;
  const standingsRaw = nationalTitled?.data ?? standings;
  const standingsData = standingsRaw && isNationalMatchId(match?.id) ? withoutStandingsForm(standingsRaw) : standingsRaw;

  if (gone) {
    return (
      <Container>
        <Head>
          <title>{brandTitle('Maç bulunamadı')}</title>
          <meta name="robots" content="noindex" />
        </Head>
        <div className={styles.notFound}>Bu maç artık mevcut değil.</div>
      </Container>
    );
  }

  if (showNotFound) {
    return (
      <Container>
        <div className={styles.notFound}>Maç bulunamadı.</div>
      </Container>
    );
  }

  if (showArchived) {
    return (
      <>
        <Head>
          <title>{pageTitle}</title>
          <meta name="description" content={pageDescription} />
          <link rel="canonical" href={canonicalUrl} />
        </Head>
        <Container>
          <div className={styles.archivedNotice}>
            Bu maç artık canlı veri sağlayıcısında bulunmuyor. Aşağıda bu maç için
            daha önce üretilmiş/saklanmış içerikler (varsa) gösteriliyor.
          </div>
          {effectiveMatchId ? <MatchArchivedTabs matchId={effectiveMatchId} /> : null}
        </Container>
      </>
    );
  }

  return (
    <>
      <Head>
        <title>{pageTitle}</title>
        <meta name="description" content={pageDescription} />
        <link rel="canonical" href={canonicalUrl} />
        <meta property="og:title" content={pageTitle} />
        <meta property="og:description" content={shareDescription} />
        <meta property="og:type" content="article" key="og:type" />
        <meta property="og:url" content={canonicalUrl} />
        {ogImageUrl && (
          <>
            <meta property="og:image" content={ogImageUrl} key="og:image" />
            <meta property="og:image:width" content="1200" key="og:image:width" />
            <meta property="og:image:height" content="630" key="og:image:height" />
            <meta property="og:image:alt" content={`${homeName} – ${awayName}${compName ? ` · ${compName}` : ''}`} key="og:image:alt" />
            <meta name="twitter:image" content={ogImageUrl} key="twitter:image" />
            <meta name="twitter:image:alt" content={`${homeName} – ${awayName}${compName ? ` · ${compName}` : ''}`} key="twitter:image:alt" />
            <meta name="twitter:card" content="summary_large_image" key="twitter:card" />
          </>
        )}
        <meta name="twitter:title" content={pageTitle} />
        <meta name="twitter:description" content={shareDescription} />
        {match ? (
          <JsonLd
            schema={{
              '@context': 'https://schema.org',
              '@type': 'SportsEvent',
              '@id': `${canonicalUrl}#event`,
              name: homeName && awayName ? `${homeName} - ${awayName}` : pageTitle,
              url: canonicalUrl,
              sport: 'Soccer',
              ...(startDateIso ? { startDate: startDateIso } : {}),
              homeTeam: homeName ? sportsTeamJsonLd(homeName, isNationalMatchId(match.id) ? null : homeTeamId) : undefined,
              awayTeam: awayName ? sportsTeamJsonLd(awayName, isNationalMatchId(match.id) ? null : awayTeamId) : undefined,
              // Lig: SportsOrganization; lig sayfası varsa ona bağlanır (/lig/{slug}).
              ...(compName
                ? {
                    organizer: {
                      '@type': 'SportsOrganization',
                      name: compName,
                      ...(leagueHubByLeagueId(Number(compId)) ? { url: `${siteBaseUrl()}/lig/${leagueHubByLeagueId(Number(compId))!.slug}` } : {}),
                    },
                  }
                : {}),
              description: pageDescription,
              eventStatus:
                match.state_code === 'POSTPONED'
                  ? 'https://schema.org/EventPostponed'
                  : match.state_code === 'CANCELLED' || match.state_code === 'ABANDONED'
                    ? 'https://schema.org/EventCancelled'
                    : 'https://schema.org/EventScheduled',
              ...(match.venue_info?.name || match.location
                ? {
                    location: {
                      '@type': 'Place',
                      name: match.venue_info?.name || match.location,
                      ...(match.venue_info?.city
                        ? { address: { '@type': 'PostalAddress', addressLocality: match.venue_info.city } }
                        : {}),
                    },
                  }
                : {}),
              ...(ogImageUrl ? { image: ogImageUrl } : {}),
            }}
          />
        ) : null}
        {/* Büyüme raporu 1.7: "hangi kanalda" — Türkiye yayıncıları (başlamamış / canlı maçta gelir) BroadcastEvent olarak. */}
        {match && match.tv_stations?.length && homeName && awayName ? (
          <JsonLd
            schema={{
              '@context': 'https://schema.org',
              '@type': 'BroadcastEvent',
              name: `${homeName} - ${awayName} canlı yayın`,
              isLiveBroadcast: true,
              inLanguage: 'tr',
              ...(startDateIso ? { startDate: startDateIso } : {}),
              broadcastOfEvent: { '@id': `${canonicalUrl}#event` },
              publishedOn: match.tv_stations.map((name) => ({
                '@type': 'BroadcastService',
                name,
                broadcastDisplayName: name,
                areaServed: { '@type': 'Country', name: 'Türkiye' },
              })),
            }}
          />
        ) : null}
        {match && homeName && awayName ? (
          <JsonLd
            schema={(() => {
              const hub = leagueHubByLeagueId(Number(compId));
              return breadcrumbJsonLd([
                ...(hub ? [{ name: hub.name, url: `${siteBaseUrl()}/lig/${hub.slug}` }] : []),
                { name: `${homeName} - ${awayName}`, url: canonicalUrl },
              ]);
            })()}
          />
        ) : null}
        {initialAnalysisPreview && match && match.status !== 'FINISHED' ? (
          // Kredi modeli v2: AI analizinin tamamı kilitli → Google'ın ücretli içerik işaretlemesi. Kilitli bölüm HTML'de
          // yalnız başlıklarla (`.ai-analysis-locked`); Googlebot kullanıcıyla aynı içeriği görür (cloaking değil).
          <JsonLd
            schema={analysisPaywallJsonLd({
              homeTeamName: initialAnalysisPreview.homeTeamName,
              awayTeamName: initialAnalysisPreview.awayTeamName,
              url: canonicalUrl,
            })}
          />
        ) : null}
      </Head>
      <Container>
        <h1 className={styles.srOnly}>{seo.h1}</h1>
        {showLayout ? (
          <div className="layout-split">
            <div className="layout-left">
              <MatchDetailContent
                key={requestedMatchId}
                detail={detail}
                requestedMatchId={requestedMatchId}
                initialH2h={initialH2h}
                // Sıra rozeti yalnız maçın kendi turnuva tablosundan (kupa/eleme/milli maç: yok) — SSR önbelleği, ek istek yok.
                rankBadges={
                  standingsLine && standingsText
                    ? { leagueHref: standingsLine.leagueHref, home: standingsLine.home, away: standingsLine.away }
                    : null
                }
                initialAnalysisPreview={initialAnalysisPreview ?? null}
                gameSlot={gameSlot ?? null}
              />
            </div>
            <div className="layout-right">
              {showStandingsBlock ? (
                <MatchCompetitionStandings
                  data={standingsData}
                  loading={standingsLoading || matchLoading}
                  error={standingsError}
                  onRetry={retryStandings}
                  competitionName={leagueNameById(compId, match?.competition?.name ?? match?.competition_name, tl, 'full')}
                  homeTeamId={homeTeamId}
                  awayTeamId={awayTeamId}
                  seasons={seasons}
                  selectedSeasonId={selectedSeasonId}
                  live={liveStandings}
                  liveMatches={standingsLiveMatches}
                  currentMatchId={match?.id}
                  competitionLogo={match?.competition?.logo}
                  onSeasonChange={
                    standingsCompId != null ? (sid) => handleSeasonChange(sid, String(standingsCompId)) : undefined
                  }
                />
              ) : null}
              {showStandingsBlock && nationalGroupCount > 1 ? (
                <button type="button" className={styles.groupsToggle} onClick={() => setShowAllGroups((v) => !v)}>
                  {tm(showAllGroups ? 'standings.showOwnGroup' : 'standings.showAllGroups')}
                </button>
              ) : null}
              {/* Puan durumunun altı: sütunda boş yer var, fotoğraf tembel (ilk görünüme / LCP'ye girmez). */}
              <MatchVenueCard venue={match?.venue_info} />
              {/* SEO / GEO: sunucuda üretilen kısa maç bilgisi (ne zaman, nerede, kim yayınlıyor, sonuç) — ek istek yok. */}
              {seo.summary.length ? (
                <section className={styles.seoSummary} aria-labelledby="mac-bilgisi">
                  <h2 id="mac-bilgisi" className={styles.seoSummaryTitle}>Maç bilgisi</h2>
                  <p className={styles.seoSummaryText}>
                    {seo.summary.join(' ')}
                    {refereeLink ? (
                      <>
                        {' '}Hakem: <Link href={refereeLink}>{match?.referee}</Link> (kart ve penaltı istatistikleri).
                      </>
                    ) : null}
                    {homeTeamId && awayTeamId && Number(homeTeamId) > 0 && Number(awayTeamId) > 0 ? (
                      <>
                        {' '}
                        <Link href={`/compare/${homeTeamId}-vs-${awayTeamId}`} prefetch={false}>
                          {homeName} - {awayName} aralarındaki maçlar ve karşılaştırma
                        </Link>
                        .
                      </>
                    ) : null}
                  </p>
                  {standingsLine && standingsText ? (
                    <p className={styles.seoSummaryText}>
                      {standingsText}
                      {standingsLine.leagueHref ? (
                        <>
                          {' '}
                          <Link href={standingsLine.leagueHref} prefetch={false}>
                            {standingsLine.leagueName} puan durumu →
                          </Link>
                        </>
                      ) : null}
                    </p>
                  ) : null}
                  {postMatchAnalysis && match?.status === 'FINISHED' ? (
                    <>
                      <h3 className={styles.seoSummaryTitle}>Maç öncesi yapay zekâ analizi</h3>
                      {postMatchAnalysis.sentences.length ? (
                        <p className={styles.seoSummaryText}>{postMatchAnalysis.sentences.join(' ')}</p>
                      ) : null}
                      {postMatchAnalysis.picks.length ? (
                        (() => {
                          // Büyüme raporu 1.8: "AI ne dedi, ne oldu" — aynı URL maç sonunda tazelenir.
                          const verdicts = postMatchVerdicts(postMatchAnalysis.picks as TopPick[], match.scores);
                          const known = verdicts.filter((v) => v.hit != null);
                          return (
                            <>
                              <h3 className={styles.seoSummaryTitle}>AI ne dedi, ne oldu?</h3>
                              <ul className={styles.verdictList}>
                                {verdicts.map((v) => (
                                  <li key={v.key} className={v.hit == null ? undefined : v.hit ? styles.verdictHit : styles.verdictMiss}>
                                    <span aria-hidden="true">{v.hit == null ? '•' : v.hit ? '✓' : '✗'}</span> {tm(`analysis.pick.${v.key}`)} (%
                                    {Math.round(v.pct)}){v.hit == null ? '' : v.hit ? ' — tuttu' : ' — tutmadı'}
                                  </li>
                                ))}
                              </ul>
                              <p className={styles.seoSummaryText}>
                                {known.length
                                  ? `Sonuç: ${known.length} tahminden ${known.filter((v) => v.hit).length} tanesi tuttu. `
                                  : ''}
                                <Link href="/ai-istatistikleri">Tüm tahminlerin isabet oranı</Link>
                              </p>
                            </>
                          );
                        })()
                      ) : null}
                    </>
                  ) : null}
                </section>
              ) : null}
              {/* Masaüstü (≥ BP_SPLIT) "Maç sohbeti": sütunun sonunda yapışkan; istemcide yüklenir, dar ekranda yok. */}
              {effectiveMatchId ? <MatchChatPanelSlot matchId={effectiveMatchId} match={match ?? null} /> : null}
            </div>
          </div>
        ) : null}
      </Container>
    </>
  );
}
