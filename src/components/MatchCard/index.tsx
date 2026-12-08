import { useEffect, useRef, useState, type ComponentType } from 'react';
import styles from './matchCard.module.scss';
import { Match } from '@/models/liveScore';
import Link from 'next/link';
import { useI18n, useTranslation } from '@/lib/i18n';
import '@/lib/i18nNamespaces/matchState';
import { useNow } from '@/hooks/useNow';
import { matchDisplayState, specialKeepsData } from '@/utils/matchDisplayState';
import { kickoffInfo, relativeKickoffDay } from '@/utils/kickoff';
import { formatFixtureDate } from '@/utils/fixtureDateLabel';
import { formPillsWithMatches, h2hTeamKey, type FormPillWithMatch } from '@/utils/matchForm';
import FormPills from './FormPills';
import { buildMatchHref } from '@/utils/matchUrl';
import { competitionLogoNeedsBackdrop } from '@/utils/competitionLogo';
import { leagueNameById } from '@/utils/leagueName';
import TeamTierBadge from '@/components/TeamTierBadge';
import RedCardBadge, { redCardCountFor } from '@/components/RedCardBadge';
import { useTurkeyTeamTiers } from '@/hooks/useTurkeyTeamTiers';
import { isTurkishCupMatch } from '@/utils/cupTeamTier';
import { getTeamsHead2Head, type Head2HeadData, type Head2HeadRecentMatch, type Head2HHistoricalMatch } from '@/services/liveScoreService';
import { TEAM_SHORT_NAMES } from '@/config/teamShortNames';
import { withLocative, type StandingsSide } from '@/utils/matchStandingsLine';
import { MatchCardSkeleton } from '@/components/Skeleton';
import TeamLogo from '@/components/TeamLogo';
import { impliedProbabilities } from '@/utils/impliedProbability';
import { isSecondLeg } from '@/utils/aggregateScore';
import { finishedLabelKey } from '@/utils/finishLabel';
import { countryDisplayName } from '@/utils/countryName';
import { h2hFollowedIds, h2hWinner, outcomeForSide } from '@/utils/h2hResult';
import TiePill from './TiePill';
import MatchInfoLine, { CoachLink } from './MatchInfoLine';
import RefereeStatsCard from './RefereeStatsCard';
import { useIsDerby } from '@/hooks/useMatchInfoExtras';
import { liveMinuteLabel } from '@/utils/liveMinute';
import { loadWithRetry, type LoadResult } from '@/utils/loadWithRetry';
import infoStyles from './matchInfo.module.scss';
import { teamHref } from '@/utils/teamUrl';

interface MatchCardProps {
  match: Match | null;
  loading?: boolean;
  /**
   * SSR'da çözülmüş form + karşılaşma geçmişi (kart sonradan uzamasın). `null`: veri yok; verilmezse (undefined)
   * istemci çeker ve yer iskeletle ayrılır.
   */
  initialH2h?: Head2HeadData | null;
  /**
   * Takımların turnuva tablosundaki sırası (SSR, yalnız önbellek; uygunluk `standingsBadgeEligible`). Yoksa rozet
   * çizilmez ve yer de ayrılmaz.
   */
  rankBadges?: MatchRankBadges | null;
}

export type MatchRankBadges = { leagueHref: string | null; home: StandingsSide | null; away: StandingsSide | null };

/** Takım adının yanındaki küçük sıra rozeti ("3."); tıklanınca puan durumu. */
function RankBadge({ side, href, label, className, testId = 'rank-badge' }: { side: StandingsSide; href: string | null; label: string; className: string; testId?: string }) {
  const content = `${side.rank}.`;
  return href ? (
    <Link href={href} prefetch={false} className={className} title={label} aria-label={label} data-testid={testId}>
      {content}
    </Link>
  ) : (
    <span className={className} title={label} aria-label={label} role="img" data-testid={testId}>
      {content}
    </span>
  );
}

function formatTrDate(isoDate: string | undefined): string {
  if (!isoDate?.trim()) return '—';
  const p = isoDate.trim().split('-');
  return p.length === 3 ? `${p[2]}.${p[1]}.${p[0]}` : isoDate;
}

/**
 * H2H tarih hücresi: "02.05.2026"; dar ekranda yüzyıl ("20") CSS ile gizlenir → "02.05.26" (tablo 375 px'e yatay
 * kaydırmasız sığar).
 */
function h2hDateCell(isoDate: string | undefined) {
  const text = formatTrDate(isoDate);
  const m = /^(\d{2}\.\d{2}\.)(\d{2})(\d{2})$/.exec(text);
  if (!m) return text;
  return (
    <>
      {m[1]}
      <span className={styles.h2hYearCentury}>{m[2]}</span>
      {m[3]}
    </>
  );
}

function compactHt(ht: string | undefined): string {
  if (!ht?.trim()) return '—';
  return ht.replace(/\s*-\s*/g, '-').replace(/\s+/g, '');
}

function formatHtScoreDisplay(ht: string | undefined): string {
  if (!ht?.trim()) return '';
  return ht.trim().replace(/\s*-\s*/g, ' - ');
}

/** Parses a score string into home/away parts. */
function parseDisplayScore(raw: string): { home: string; away: string } {
  const s = raw.trim();
  const m = s.match(/^(.+?)\s*[-–—]\s*(.+)$/);
  if (m) return { home: m[1].trim(), away: m[2].trim() };
  return { home: s || '—', away: '' };
}

/** Form + karşılaşma geçmişi iskeleti (form satırı + thead + 5 satır). `className`: ayrılmış kutuda görünmez ölçü olarak. */
/** Karşılaşma geçmişi hatasında tek otomatik yeniden deneme gecikmesi. */
export const H2H_RETRY_DELAY_MS = 1500;

export type H2hLoadResult = LoadResult<Head2HeadData | null>;

/** Karşılaşma geçmişini çeker; hata "veri yok" sayılmaz (bkz. `loadWithRetry`). Boş sonuç `{ data: null }`. */
export function loadH2hWithRetry(
  fetcher: () => Promise<Head2HeadData | null>,
  opts: { retries?: number; delayMs?: number; isCancelled?: () => boolean } = {},
): Promise<H2hLoadResult> {
  return loadWithRetry(fetcher, { delayMs: H2H_RETRY_DELAY_MS, ...opts });
}

/** "Yüklenemedi" kutusu (hata ≠ veri yok). */
export function H2hError({ message, retryLabel, onRetry }: { message: string; retryLabel: string; onRetry: () => void }) {
  return (
    <div className={styles.h2hError} role="status" data-testid="h2h-error">
      <p className={styles.h2hNone}>{message}</p>
      <button type="button" className={styles.h2hRetry} onClick={onRetry}>
        {retryLabel}
      </button>
    </div>
  );
}

export type H2hTab = 'h2h' | 'home' | 'away';
const H2H_TABS: readonly H2hTab[] = ['h2h', 'home', 'away'];

export type H2hBoxMode = 'skeleton' | 'error' | 'reserved' | 'none' | 'sections';

/**
 * Form + karşılaşma geçmişi bölümünün görünümü. `reserve`: SSR veri vermedi (bütçe aşıldı / panel) → bölüm iskelet
 * yüksekliğinde ayrılmış kutuda (veri gelince kart uzamasın). Ayrılmış kutu YALNIZ geçmiş tablosu geldiyse kalır: tablo
 * yoksa (yalnız form + "karşılaşma yok" notu ya da yalnız not) içerik kısa, iskelet yüksekliği büyük boşluk bırakıyordu.
 */
export function h2hBoxMode(s: {
  pending: boolean;
  error: boolean;
  reserve: boolean;
  expanded: boolean;
  hasTeams: boolean;
  hasTable: boolean;
  hasForm: boolean;
}): H2hBoxMode {
  if (s.pending) return 'skeleton';
  if (s.error) return 'error';
  const clientLoaded = s.reserve && s.hasTeams;
  if (clientLoaded && s.hasTable && !s.expanded) return 'reserved';
  // İstemcide gelen tamamen boş sonuç: kısa not (SSR'daki boş sonuçta bölüm hiç çizilmez).
  if (clientLoaded && !s.hasTable && !s.hasForm) return 'none';
  return 'sections';
}

// "İlk karşılaşma" sahnesi ayrı parçada; kutu (96 px, düz yeşil) baştan yer tutar, sahne gelince kayma olmaz.
const loadFirstMeetingScene = () => import('@/components/PitchScenes/FirstMeetingScene');

/** Gerçekten boş karşılaşma geçmişi: kısa saha animasyonu + not (boş kutu yerine). */
export function H2hNone({ message }: { message: string }) {
  const [Scene, setScene] = useState<ComponentType | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadFirstMeetingScene().then(
      (mod) => {
        if (!cancelled) setScene(() => mod.default);
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return (
    <div className={styles.h2hEmpty} data-testid="h2h-none">
      <div className={styles.h2hEmptyPitch}>{Scene ? <Scene /> : null}</div>
      <p className={styles.h2hEmptyText} role="status">
        {message}
      </p>
    </div>
  );
}

function H2hSkeleton({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={className}>
      <div className={styles.formRow}>
        {[styles.formSide, `${styles.formSide} ${styles.formSideAway}`].map((sideClass) => (
          <div key={sideClass} className={sideClass}>
            <span className={`${styles.formLabel} ${styles.skeletonText}`}>&nbsp;</span>
            <div className={styles.formPills}>
              {[0, 1, 2, 3, 4].map((i) => (
                <span key={i} className={`${styles.formPill} ${styles.formPillSkeleton}`} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className={styles.h2hTableWrap}>
        <div className={`${styles.h2hTableTitle} ${styles.skeletonText}`}>&nbsp;</div>
        <div className={styles.h2hSkeletonRows}>
          {/* "Karşılıklı son 5" satırı kalktı (≈ 2 tablo satırı): toplam yükseklik aynı kalsın diye thead + 5 satır */}
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span key={i} className={styles.h2hSkeletonRow} />
          ))}
        </div>
      </div>
    </div>
  );
}

export default function MatchCard({ match, loading, initialH2h, rankBadges }: MatchCardProps) {
  const { t } = useTranslation('match');
  const { t: tl } = useTranslation('leagues');
  // Form + karşılaşma geçmişi tek state'te, takım çiftine bağlı. SSR verdiyse onunla başlar (istek yok, kart uzamaz).
  const teamKey = h2hTeamKey(match);
  // `data: null` = gerçekten boş (karşılaşma yok); `error` = yüklenemedi (hata/zaman aşımı) — ayrı gösterilir.
  const [h2h, setH2h] = useState<{ key: string; data: Head2HeadData | null; error?: false } | { key: string; data?: undefined; error: true } | null>(() =>
    teamKey && initialH2h !== undefined ? { key: teamKey.key, data: initialH2h } : null,
  );
  // SSR vermediyse (bütçe aşıldı / panel) bölüm iskelet yüksekliğinde kalır: veri gelince kart uzamaz ya da kısalmaz
  // (CLS). Satır sayısı 0–5 arası değişir; taşan içerik "Tümünü göster" ile açılır (kullanıcı girdisi → CLS sayılmaz).
  const [reserveH2h] = useState(() => initialH2h === undefined);
  const [h2hExpanded, setH2hExpanded] = useState(false);
  const [h2hClipped, setH2hClipped] = useState(false);
  const [h2hTab, setH2hTab] = useState<H2hTab>('h2h');
  const reservedRef = useRef<HTMLDivElement>(null);

  function minuteBadgeLabel(status: string, time: string): string | null {
    const minute = liveMinuteLabel(time);
    if (status === 'IN PLAY') return minute || null;
    if (status === 'FINISHED') return t(match ? finishedLabelKey(match) : 'fullTime');
    if (status === 'HALF TIME BREAK') return minute || null;
    return null;
  }

  useEffect(() => {
    if (!teamKey || h2h?.key === teamKey.key) return;
    let cancelled = false;
    const { key, team1Id, team2Id } = teamKey;
    // Hata "veri yok" DEĞİL: bir kez kendiliğinden yeniden denenir, yine olmazsa "yüklenemedi" + Tekrar dene.
    void loadH2hWithRetry(() => getTeamsHead2Head(team1Id, team2Id), { isCancelled: () => cancelled }).then((r) => {
      if (cancelled) return;
      setH2h('error' in r ? { key, error: true } : { key, data: r.data });
    });
    return () => {
      cancelled = true;
    };
    // teamKey her render'da yeni nesne; anahtar dizesi yeterli.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamKey?.key, h2h?.key]);

  // undefined = bu takım çifti için henüz gelmedi (iskelet), null = veri yok; hata ayrı (h2hError).
  const h2hCurrent = teamKey && h2h?.key === teamKey.key ? h2h : null;
  const h2hError = h2hCurrent?.error === true;
  const h2hData = h2hError ? null : h2hCurrent ? (h2hCurrent.data ?? null) : teamKey ? undefined : null;
  const h2hPending = h2hData === undefined && !h2hError;
  // Tablo alanı: karşılaşma geçmişi ya da takımlardan birinin son maçları (sekmeler) varsa.
  const h2hHasTable = Boolean(
    h2hData &&
      ((Array.isArray(h2hData.h2h) && h2hData.h2h.length > 0) ||
        (h2hData.team1.recent?.length ?? 0) > 0 ||
        (h2hData.team2.recent?.length ?? 0) > 0),
  );
  const h2hHasForm = Boolean(
    h2hData && ((h2hData.team1.overall_form?.length ?? 0) > 0 || (h2hData.team2.overall_form?.length ?? 0) > 0),
  );
  const h2hMode = h2hBoxMode({
    pending: h2hPending,
    error: h2hError,
    reserve: reserveH2h,
    expanded: h2hExpanded,
    hasTeams: teamKey != null,
    hasTable: h2hHasTable,
    hasForm: h2hHasForm,
  });
  const h2hReserved = h2hMode === 'reserved';
  useEffect(() => {
    const el = reservedRef.current;
    if (!el) return setH2hClipped(false);
    // Sekmeler üst üste (en uzun panel kutuyu doldurur): yalnız SEÇİLİ panelin sonu kutuyu aşıyorsa "Tümünü göster".
    const active = el.querySelector<HTMLElement>('[data-active-panel="true"]');
    const bottom = active ? active.getBoundingClientRect().bottom - el.getBoundingClientRect().top : el.scrollHeight;
    setH2hClipped(bottom > el.clientHeight + 1);
  }, [h2hReserved, h2hData, h2hTab]);
  const team1IsHome = h2hData ? Number(h2hData.team1.id) === match?.home?.id : true;
  const homeBrief = h2hData ? (team1IsHome ? h2hData.team1 : h2hData.team2) : undefined;
  const awayBrief = h2hData ? (team1IsHome ? h2hData.team2 : h2hData.team1) : undefined;
  // Kutular son maçlar listesinden (her kutu kendi maçına bağlantı + hover kartı); liste yoksa harften.
  const homeForm: FormPillWithMatch[] = formPillsWithMatches(homeBrief, 5);
  const awayForm: FormPillWithMatch[] = formPillsWithMatches(awayBrief, 5);
  const h2hHistory: Head2HHistoricalMatch[] = h2hData && Array.isArray(h2hData.h2h) ? h2hData.h2h : [];
  const h2hFollowed = h2hFollowedIds(h2hHistory);

  // Kupa maçında takım kademe rozeti için harita (yalnızca Türkiye Kupası maçında istenir).
  const cupTiers = useTurkeyTeamTiers(isTurkishCupMatch(match)).data ?? null;

  // Maç öncesi: skor yerine başlama saati + gün. "Bugün/Yarın" saate bağlı → yalnız mount sonrası (SSR'da tarih).
  const { t: ts } = useTranslation('matchState');
  const { locale } = useI18n();
  const displayState = matchDisplayState(match);
  const kickoff = displayState.phase === 'PRE' ? kickoffInfo(match) : null;
  const now = useNow(60_000, kickoff != null);
  // Derbi rozeti (takım rakip listeleri, 24 sa cache) ve hakem istatistik kartı (yalnız açılınca çekilir).
  const derby = useIsDerby(match?.home?.id, match?.away?.id).data === true;
  const [refStatsOpen, setRefStatsOpen] = useState(false);

  if (loading) {
    return <MatchCardSkeleton />;
  }

  if (!match) {
    return <div className={styles.matchCard}>{t('noMatchInfo')}</div>;
  }

  const compName = leagueNameById(match.competition?.id, match.competition?.name, tl, 'full');
  const compLogo = match.competition?.logo;
  const country = match.country;
  const countryName = country?.name ? countryDisplayName(country, locale) : '';
  // Lig logosu yoksa Sportmonks ülke bayrağı (`league.country.image_path`); o da yoksa görsel yok.
  const countryFlag = compLogo ? null : country?.flag || null;
  const homeName = match.home?.name || '';
  const awayName = match.away?.name || '';
  const homeLogo = match.home?.logo;
  const awayLogo = match.away?.logo;
  const score = match.scores?.score || '? - ?';
  const { home: scoreHome, away: scoreAway } = parseDisplayScore(score);
  const htScore = match.scores?.ht_score;
  const matchStatus = match.status || '';
  const matchTime = match.time || '';
  const location = match.location || '';
  const refereeName = match.referee?.trim() || '';

  const htTrimmed = htScore?.trim() ?? '';
  const showIyBadge = Boolean(htTrimmed) || matchStatus === 'HALF TIME BREAK';
  const { phase, special } = displayState;
  // Yarıda kaldı / durduruldu / hükmen: skor kalır, dakika rozetinin yerine durum.
  const minuteBadgeText = special && specialKeepsData(special) ? ts(`short.${special}`) : minuteBadgeLabel(matchStatus, matchTime);
  const showScoreMeta = showIyBadge || Boolean(minuteBadgeText);
  const isPre = phase === 'PRE';
  // Skor yokken: ertelendi / iptal / tarih belirsiz / gecikti → kısa durum; başlamadı → saat + gün.
  const noScore = !match.scores?.score;
  const scoreStateLabel = noScore && special && !specialKeepsData(special) ? ts(`short.${special}`) : null;
  const showKickoff = noScore && isPre && !scoreStateLabel && kickoff != null;
  const relativeDay = showKickoff && now != null ? relativeKickoffDay(kickoff.dayIso, now) : null;
  // Tarih her zaman çizilir; "Bugün/Yarın" üstüne biner (tarih görünmez kalır) → kutunun genişliği SSR ile aynı.
  const kickoffDateText = showKickoff ? formatFixtureDate(kickoff.dayIso, locale) : '';
  const kickoffRelativeText = relativeDay ? ts(`day.${relativeDay}`) : null;
  // Başlamamış maçta tarih saatin altında; diğerlerinde (canlı / bitmiş / ertelenmiş) skorun altında küçük satır.
  // Ertelendi / iptal / tarih belirsiz: eski tarih soluk ve üstü çizili (geçerli gibi görünmesin).
  const dayInfo = showKickoff ? null : kickoffInfo(match);
  // Kısa biçim (gg.aa.yyyy · ss:dd): uzun gün adı dar skor sütununu genişletip mobilde takım adlarını sıkıştırıyordu.
  const matchDayText = dayInfo ? `${formatTrDate(dayInfo.dayIso)} · ${dayInfo.time}` : '';
  // Ertelendi / iptal / tarih belirsiz: eski tarih geçerli gibi görünmesin → soluk, üstü çizili (durum skor yerinde).
  const headerDateState = special === 'postponed' || special === 'cancelled' || special === 'tba' ? special : null;
  // Hakem yoksa: başlamamış maçta "Açıklanmadı", diğerlerinde hücre yok.
  const refereeText = refereeName || (isPre && !special ? ts('refereeTba') : '');
  const refereeStatsAvailable = Boolean(refereeName && match.referee_id && match.season_id);
  const refStatsId = `referee-stats-${match.id}`;
  // Sıra rozeti: "Premier League'de 3. sırada (28 puan)" — kısa lig adı (kart başlığındaki tam ad değil).
  const rankLeague = leagueNameById(match.competition?.id, match.competition?.name, tl);
  const rankLabel = (s: StandingsSide) =>
    t('rankBadge', { league: locale === 'en' ? rankLeague : withLocative(rankLeague), rank: s.rank, points: s.points });
  const teamBlock = (sideKey: 'home' | 'away') => {
    const team = sideKey === 'home' ? match.home : match.away;
    const name = sideKey === 'home' ? homeName : awayName;
    const logo = sideKey === 'home' ? homeLogo : awayLogo;
    const href = teamHref(team?.id || '', name);
    const rank = rankBadges?.[sideKey] ?? null;
    // Masaüstünde adın dış yanında; dar ekranda (≤ 479 px) takım sütunu ~70 px, ad zaten taşıyor → armanın dış üst
    // köşesinde (aynı rozet, CSS ile biri gizli; gizli olan erişilebilirlik ağacında yok).
    const badgeFor = (where: 'name' | 'logo') =>
      rank && rankLeague ? (
        <RankBadge
          side={rank}
          href={rankBadges?.leagueHref ?? null}
          label={rankLabel(rank)}
          className={`${styles.rankBadge} ${where === 'logo' ? `${styles.rankBadgeLogo} ${sideKey === 'home' ? styles.rankBadgeLogoHome : styles.rankBadgeLogoAway}` : styles.rankBadgeName}`}
          testId={where === 'logo' ? 'rank-badge-logo' : 'rank-badge'}
        />
      ) : null;
    const badge = badgeFor('name');
    return (
      <div className={styles.team}>
        <div className={styles.teamLink}>
          {/* Logo ve ad aynı takım sayfasına; ekran okuyucu / Tab için tek bağlantı (ad), sıra rozeti ayrı bağlantı. */}
          <div className={styles.teamLogoWrap}>
            <Link href={href} className={styles.teamLogoLink} tabIndex={-1} aria-hidden="true">
              {logo ? (
                <TeamLogo src={logo} alt="" className={styles.logo} width={56} height={56} priority />
              ) : (
                <div className={styles.logoPlaceholder}>{name.charAt(0)}</div>
              )}
            </Link>
            {badgeFor('logo')}
          </div>
          <div className={styles.teamName}>
            <span className={styles.teamNameText}>
              {sideKey === 'home' ? badge : null}
              <Link href={href} className={styles.teamNameLink}>
                {name}
              </Link>
              {sideKey === 'away' ? badge : null}
              <RedCardBadge
                count={redCardCountFor(match, sideKey)}
                size="md"
                className={sideKey === 'home' ? styles.redCardHome : styles.redCardAway}
              />
            </span>
          </div>
          <TeamTierBadge match={match} teamId={team?.id} tiers={cupTiers} />
        </div>
        <CoachLink
          name={sideKey === 'home' ? match.coaches?.home : match.coaches?.away}
          id={sideKey === 'home' ? match.coaches?.homeId : match.coaches?.awayId}
          full={sideKey === 'home' ? match.coaches?.homeFull : match.coaches?.awayFull}
        />
      </div>
    );
  };

  const showFormRow = homeForm.length > 0 || awayForm.length > 0;
  const homeRecent: Head2HeadRecentMatch[] = homeBrief?.recent ?? [];
  const awayRecent: Head2HeadRecentMatch[] = awayBrief?.recent ?? [];
  // Dar ekranda (≤ 479 px) kısa etiket: "Karşılıklı" | kısa takım adı (teamShortNames, yoksa ad); tam ad aria-label'da.
  // Sekmeler: karşılaşma geçmişi + iki takımın son maçları (aynı yanıttan, ek istek yok). Hiçbirinde veri yoksa eski
  // davranış: formun altında "geçmiş yok" notu.
  const showH2hTable = h2hHistory.length > 0 || homeRecent.length > 0 || awayRecent.length > 0;
  const tabDefs: { key: H2hTab; full: string; short: string }[] = [
    { key: 'h2h', full: t('h2hHistory'), short: ts('h2h.tabShort') },
    {
      key: 'home',
      full: ts('h2h.teamRecent', { team: homeName }),
      short: TEAM_SHORT_NAMES[Number(match.home?.id)] ?? homeName,
    },
    {
      key: 'away',
      full: ts('h2h.teamRecent', { team: awayName }),
      short: TEAM_SHORT_NAMES[Number(match.away?.id)] ?? awayName,
    },
  ];
  const tabIdBase = `h2h-${match.id}`;
  const onTabKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const i = H2H_TABS.indexOf(h2hTab);
    const next = e.key === 'ArrowRight' ? (i + 1) % 3 : e.key === 'ArrowLeft' ? (i + 2) % 3 : e.key === 'Home' ? 0 : e.key === 'End' ? 2 : -1;
    if (next < 0) return;
    e.preventDefault();
    setH2hTab(H2H_TABS[next]!);
    (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
  };

  /** Karşılaşma geçmişinde takım adının yanındaki küçük G/B/M rozeti (Son 5 Maç kutularıyla aynı harf ve renk). */
  const sideBadge = (o: 'W' | 'D' | 'L' | null) =>
    o ? (
      <span
        className={`${styles.h2hSideBadge} ${o === 'W' ? styles.h2hResultWin : o === 'L' ? styles.h2hResultLoss : styles.h2hResultDraw}`}
        role="img"
        aria-label={o === 'W' ? t('formWin') : o === 'L' ? t('formLoss') : t('formDraw')}
        title={o === 'W' ? t('formWin') : o === 'L' ? t('formLoss') : t('formDraw')}
      >
        <span aria-hidden="true">{o === 'W' ? 'G' : o === 'L' ? 'M' : 'B'}</span>
      </span>
    ) : null;

  const h2hTableHead = (
    <>
      <colgroup>
        <col className={styles.h2hColDate} />
        <col className={styles.h2hColHome} />
        <col className={styles.h2hColScore} />
        <col className={styles.h2hColAway} />
        <col className={styles.h2hColHt} />
      </colgroup>
      <thead>
        <tr>
          <th>{t('h2hDate')}</th>
          <th className={styles.h2hThHome}>{t('h2hHome')}</th>
          <th>{t('h2hScore')}</th>
          <th className={styles.h2hThAway}>{t('h2hAway')}</th>
          <th>{t('h2hHt')}</th>
        </tr>
      </thead>
    </>
  );

  /** Takım sekmesi tablosu: H2H ile aynı düzen; kazanan yeşil (aynı mantık), skor takımın G/B/M renginde. */
  const recentTable = (rows: Head2HeadRecentMatch[]) =>
    rows.length === 0 ? (
      <p className={styles.h2hNone} data-testid="recent-none">{ts('h2h.recentNone')}</p>
    ) : (
      <div className={styles.h2hTableScroll}>
        <table className={styles.h2hTable}>
          {h2hTableHead}
          <tbody>
            {rows.map((row) => {
              const winner = h2hWinner(row.score, row.ps_score);
              const finishKey = row.finish ? finishedLabelKey(row) : null;
              const resultCls =
                row.result === 'W' ? styles.h2hResultWin : row.result === 'L' ? styles.h2hResultLoss : styles.h2hResultDraw;
              const resultText = row.result === 'W' ? t('formWin') : row.result === 'L' ? t('formLoss') : t('formDraw');
              return (
                <tr key={row.id} className={styles.h2hTr}>
                  <td className={styles.h2hTdDate}>{h2hDateCell(row.date)}</td>
                  <td className={`${styles.h2hTdHome} ${winner === 'home' ? styles.h2hWinner : ''}`.trim()}>{row.home_name || '—'}</td>
                  <td className={styles.h2hTdScore}>
                    <Link
                      href={buildMatchHref({ id: Number(row.id), home_name: row.home_name, away_name: row.away_name })}
                      className={`${styles.h2hResult} ${resultCls}`}
                      prefetch={false}
                      rel="nofollow"
                      aria-label={`${resultText}: ${row.home_name ?? ''} ${row.score ?? ''} ${row.away_name ?? ''}`}
                    >
                      {row.score?.trim() || '—'}
                    </Link>
                    {finishKey ? <span className={styles.h2hFinishTag}>{t(finishKey)}</span> : null}
                  </td>
                  <td className={`${styles.h2hTdAway} ${winner === 'away' ? styles.h2hWinner : ''}`.trim()}>{row.away_name || '—'}</td>
                  <td>{compactHt(row.ht_score)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );

  const h2hSections = (
    <>
      {showFormRow ? (
        <div className={styles.formRow}>
          <div className={styles.formSide}>
            <span className={styles.formLabel}>{t('last5')}</span>
            <FormPills pills={homeForm} teamId={homeBrief?.id ?? match.home?.id ?? ''} />
          </div>
          <div className={`${styles.formSide} ${styles.formSideAway}`}>
            <span className={styles.formLabel}>{t('last5')}</span>
            <FormPills pills={awayForm} teamId={awayBrief?.id ?? match.away?.id ?? ''} />
          </div>
        </div>
      ) : null}

      {showH2hTable ? (
        <div className={styles.h2hTableWrap}>
          <div className={styles.h2hTabs} role="tablist" aria-label={ts('h2h.tabsLabel')}>
            {tabDefs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                id={`${tabIdBase}-tab-${tab.key}`}
                aria-controls={`${tabIdBase}-panel-${tab.key}`}
                aria-selected={h2hTab === tab.key}
                tabIndex={h2hTab === tab.key ? 0 : -1}
                className={`${styles.h2hTab} ${h2hTab === tab.key ? styles.h2hTabActive : ''}`.trim()}
                onClick={() => setH2hTab(tab.key)}
                onKeyDown={onTabKey}
                title={tab.full}
                aria-label={tab.full}
              >
                <span className={styles.h2hTabFull}>{tab.full}</span>
                <span className={styles.h2hTabShort} aria-hidden="true">{tab.short}</span>
              </button>
            ))}
          </div>
          {/* Üç panel aynı ızgara hücresinde üst üste: yükseklik en uzununa göre, sekme değişince kart zıplamaz. */}
          <div className={styles.h2hPanels}>
            {H2H_TABS.map((key) => (
              <div
                key={key}
                role="tabpanel"
                id={`${tabIdBase}-panel-${key}`}
                aria-labelledby={`${tabIdBase}-tab-${key}`}
                className={`${styles.h2hPanel} ${h2hTab === key ? '' : styles.h2hPanelHidden}`.trim()}
                data-testid={`h2h-panel-${key}`}
                data-active-panel={h2hTab === key}
                {...(h2hTab === key ? {} : { 'aria-hidden': true, inert: true })}
              >
                {key === 'h2h' ? (
                  h2hHistory.length > 0 ? (
                    <div className={styles.h2hTableScroll}>
                      <table className={styles.h2hTable}>
                        {h2hTableHead}
                        <tbody>
                          {h2hHistory.map((row) => {
                            // Kazanan kalın ve vurgulu; beraberlikte ikisi nötr. Uzatma / penaltı: skorun yanında küçük etiket.
                            const winner = h2hWinner(row.score, row.ps_score);
                            const finishKey = row.finish ? finishedLabelKey(row) : null;
                            // Her takımın yanında kendi sonucu (G/B/M) — tablo iki taraftan birini tutmaz; skor nötr.
                            const homeOutcome = outcomeForSide(row.score, 'home');
                            const awayOutcome = outcomeForSide(row.score, 'away');
                            return (
                              <tr key={row.id} className={styles.h2hTr}>
                                <td className={styles.h2hTdDate}>{h2hDateCell(row.date)}</td>
                                <td className={`${styles.h2hTdHome} ${winner === 'home' ? styles.h2hWinner : ''}`.trim()}>
                                  <span className={`${styles.h2hSide} ${styles.h2hSideHome}`}>
                                    {sideBadge(homeOutcome)}
                                    <span className={styles.h2hSideName}>{row.home_name || '—'}</span>
                                  </span>
                                </td>
                                <td className={styles.h2hTdScore}>
                                  <Link
                                    href={buildMatchHref({ id: Number(row.id), home_name: row.home_name, away_name: row.away_name })}
                                    className={styles.h2hScoreLink}
                                    prefetch={false}
                                    {...(h2hFollowed.has(row.id) ? {} : { rel: 'nofollow' })}
                                  >
                                    {row.score?.trim() || '—'}
                                  </Link>
                                  {finishKey ? <span className={styles.h2hFinishTag}>{t(finishKey)}</span> : null}
                                </td>
                                <td className={`${styles.h2hTdAway} ${winner === 'away' ? styles.h2hWinner : ''}`.trim()}>
                                  <span className={styles.h2hSide}>
                                    <span className={styles.h2hSideName}>{row.away_name || '—'}</span>
                                    {sideBadge(awayOutcome)}
                                  </span>
                                </td>
                                <td>{compactHt(row.ht_score)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <H2hNone message={ts('h2h.none')} />
                  )
                ) : (
                  recentTable(key === 'home' ? homeRecent : awayRecent)
                )}
              </div>
            ))}
          </div>
        </div>
      ) : showFormRow ? (
        // Form var, karşılaşma geçmişi yok: formun altında not (Son 5 Maç kaybolmaz).
        <H2hNone message={ts('h2h.none')} />
      ) : null}
    </>
  );

  // Oran sayıları gösterilmez (AdSense kumar politikası): yalnız oranlardan türetilen piyasa beklentisi (yüzde).
  const expectation = impliedProbabilities(match.odds?.pre);

  return (
    <div className={styles.matchCard}>
      <header className={styles.cardHeader}>
        <div className={styles.cardHeaderLeft}>
          {compLogo ? (
            <TeamLogo
              src={compLogo}
              alt=""
              className={`${styles.cardHeaderLogo} ${
                competitionLogoNeedsBackdrop(match.competition?.id) ? styles.logoBackdrop : ''
              }`.trim()}
              width={22}
              height={22}
            />
          ) : countryFlag ? (
            <TeamLogo
              src={countryFlag}
              alt=""
              className={styles.cardHeaderFlag}
              width={22}
              height={16}
            />
          ) : null}
          <span className={styles.cardHeaderTitle}>
            {countryName ? (
              <>
                <strong className={styles.cardHeaderCountry}>{countryName}</strong>
                <span className={styles.cardHeaderSep}> - </span>
              </>
            ) : null}
            <span className={styles.cardHeaderLeague}>{compName}</span>
          </span>
          {derby ? <span className={infoStyles.derbyBadge}>{t('matchInfo.derby')}</span> : null}
        </div>
      </header>

      <div className={styles.teamsContainer}>
        <div className={styles.teamsTopRow}>
          {teamBlock('home')}

          <div className={styles.scoreContainer}>
            {minuteBadgeText ? (
              <span
                className={`${styles.minuteBadge} ${
                  matchStatus === 'IN PLAY'
                    ? styles.minuteBadgeLive
                    : matchStatus === 'FINISHED'
                      ? styles.minuteBadgeFinished
                      : ''
                }`}
              >
                {minuteBadgeText}
              </span>
            ) : null}
            {showKickoff ? (
              <div className={styles.kickoff}>
                <span className={styles.kickoffTime}>{kickoff.time}</span>
                <span className={styles.kickoffDay}>
                  <span className={kickoffRelativeText ? styles.kickoffDayHidden : undefined}>{kickoffDateText}</span>
                  {kickoffRelativeText ? <span>{kickoffRelativeText}</span> : null}
                </span>
              </div>
            ) : scoreStateLabel ? (
              <div className={styles.scoreState}>{scoreStateLabel}</div>
            ) : (
              <div className={styles.score} aria-label={score}>
                <span className={styles.scoreHome}>{scoreHome}</span>
                {scoreAway !== '' ? (
                  <>
                    <span className={styles.scoreSep} aria-hidden>
                      –
                    </span>
                    <span className={styles.scoreAway}>{scoreAway}</span>
                  </>
                ) : null}
              </div>
            )}
            {matchDayText ? (
              <span className={styles.matchDay}>
                {headerDateState ? <s className={styles.headerDateOld}>{matchDayText}</s> : matchDayText}
              </span>
            ) : null}
            {showScoreMeta ? (
              <div className={styles.scoreMeta}>
                {showIyBadge ? <span className={styles.htBadge}>{t('halfTime')} : {formatHtScoreDisplay(htScore)}</span> : null}
              </div>
            ) : null}
          </div>

          {teamBlock('away')}
        </div>

        {isSecondLeg(match) ? <TiePill match={match} /> : null}

        <MatchInfoLine
          match={match}
          phase={phase}
          location={location}
          refereeText={refereeText}
          refereeToggle={
            refereeStatsAvailable ? { open: refStatsOpen, controlsId: refStatsId, onToggle: () => setRefStatsOpen((v) => !v) } : null
          }
        />

        {expectation ? (
          <p className={styles.oddsStrip}>
            <span className={styles.oddsTitle}>{t('marketExpectation.label')}:</span>{' '}
            <span className={styles.oddsValue}>{t('marketExpectation.home', { p: expectation.home })}</span>
            <span className={styles.oddsSep} aria-hidden="true"> · </span>
            <span className={styles.oddsValue}>{t('marketExpectation.draw', { p: expectation.draw })}</span>
            <span className={styles.oddsSep} aria-hidden="true"> · </span>
            <span className={styles.oddsValue}>{t('marketExpectation.away', { p: expectation.away })}</span>
          </p>
        ) : null}
      </div>

      {refereeStatsAvailable && refStatsOpen ? (
        <RefereeStatsCard
          id={refStatsId}
          refereeId={match.referee_id!}
          refereeName={refereeName}
          seasonId={match.season_id!}
          leagueId={match.competition?.id}
        />
      ) : null}

      {h2hMode === 'skeleton' ? (
        <H2hSkeleton />
      ) : h2hMode === 'error' ? (
        <H2hError message={ts('h2h.loadError')} retryLabel={ts('h2h.retry')} onRetry={() => setH2h(null)} />
      ) : h2hMode === 'reserved' ? (
        <div className={styles.h2hReserved}>
          <H2hSkeleton className={styles.h2hReservedSizer} />
          <div ref={reservedRef} className={styles.h2hReservedContent}>
            {h2hSections}
          </div>
          {h2hClipped ? (
            <button type="button" className={styles.h2hShowAll} onClick={() => setH2hExpanded(true)}>
              {ts('h2h.showAll')}
            </button>
          ) : null}
        </div>
      ) : h2hMode === 'none' ? (
        <H2hNone message={ts('h2h.none')} />
      ) : (
        h2hSections
      )}
    </div>
  );
}
