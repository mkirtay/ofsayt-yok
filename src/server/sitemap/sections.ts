/**
 * Sitemap bölümleri (SEO raporu 2026-11-16: türlere böl + lastmod + sezonun bütün Süper Lig / 1. Lig maçları).
 * `/sitemap.xml` dizin; bölümler `/sitemaps/{ad}.xml`. Her bölüm CDN'de 1 gün (üretim günde ~1 kez / bölge).
 * Üretim hatasında son başarılı bölüm sunulur. İstek kaynakları: maç listesi (±3 gün, ana sayfayla aynı önbellek), League / Round /
 * Stage havuzları (sezon programı, haftalar) — sezon maçları için Fixture havuzuna sitemap'ten istek gitmez.
 */
import { readCache, writeCache } from '@/lib/livescoreCache';
import { cacheKeyPrefix } from '@/lib/cacheNamespace';
import { siteBaseUrl } from '@/lib/siteUrl';
import { listArchivedNewsForSitemap, newsPath } from '@/server/news/newsArchive';
import { gameSitemapRoutes } from '@/config/gameFlag';
import { hubHasWeeks, LEAGUE_HUBS } from '@/config/leagueHubs';
import { UEFA_CLUB_IDS } from '@/config/leaguePriority';
import { TURKEY_TIER_LEAGUE_IDS, TURKISH_CUP_LEAGUE_ID } from '@/config/turkeyTiers';
import { RULE_ARTICLES, RULES_HUB, ruleArticlePath } from '@/content/futbolKurallari';
import { buildMatchSlug } from '@/utils/matchUrl';
import { teamHref } from '@/utils/teamUrl';

export type SitemapUrl = { loc: string; lastmod?: string; indexNowDate?: string; changefreq?: string; priority?: string };
export const SITEMAP_SECTIONS = ['sayfalar', 'maclar', 'takimlar', 'kisiler', 'haberler'] as const;
export type SitemapSection = (typeof SITEMAP_SECTIONS)[number];

/**
 * Sezonun bütün maçları (oynanmış + 7 gün içindekiler) sitemap'te kalıcı olan ligler: Süper Lig, 1. Lig ve Avrupa kupaları
 * (Şampiyonlar Ligi 2, Avrupa Ligi 5, Konferans Ligi 2286 — 2026-11-22: kupalar ±3 gün listesinden sonra sitemap'ten
 * düşüyordu). Kaynak `schedules/seasons/{id}` (Stage havuzu, lig başına tek istek; kupa yanıtı 0,44–0,82 MB). Kupalarda
 * yalnız tur (round) içindeki maçlar alınır = lig aşaması; eleme turlarının aşama düzeyindeki maçları girmez.
 */
export const SEASON_SITEMAP_LEAGUE_IDS = [600, 603, 2, 5, 2286] as const;

/**
 * ±7 gün maç listesine yalnız bu turnuvaların maçları girer: Türk ligleri + kupa, lig sayfası olan ligler, UEFA kulüp
 * turnuvaları. GSC 2026-12-10: "keşfedildi, dizine eklenmedi" örneğindeki 485 maçın ~311'i yabancı alt/uzak lig maçıydı
 * (hiç taranmamış; tarama sırasını değerli sayfalardan alıyor). Diğer maç sayfaları yayında, yalnız haritada yok.
 */
export const DATE_SITEMAP_LEAGUE_IDS: ReadonlySet<number> = new Set([
  ...TURKEY_TIER_LEAGUE_IDS,
  TURKISH_CUP_LEAGUE_ID,
  ...LEAGUE_HUBS.map((h) => h.leagueId),
  ...UEFA_CLUB_IDS,
]);

const day = (t: number) => new Date(t).toISOString().slice(0, 10);

function isoDateOffset(now: number, days: number): string {
  return day(now + days * 86_400_000);
}

export function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

export function buildUrlsetXml(urls: SitemapUrl[]): string {
  const seen = new Set<string>();
  const entries = urls
    .filter((u) => (seen.has(u.loc) ? false : (seen.add(u.loc), true)))
    .map(
      (u) =>
        `  <url>\n    <loc>${escapeXml(u.loc)}</loc>${u.lastmod ? `\n    <lastmod>${u.lastmod}</lastmod>` : ''}${
          u.changefreq ? `\n    <changefreq>${u.changefreq}</changefreq>` : ''
        }${u.priority ? `\n    <priority>${u.priority}</priority>` : ''}\n  </url>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>`;
}

export function buildIndexXml(baseUrl: string): string {
  const entries = SITEMAP_SECTIONS.map((s) => `  <sitemap>\n    <loc>${baseUrl}/sitemaps/${s}.xml</loc>\n  </sitemap>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</sitemapindex>`;
}

const STATIC_ROUTES: { path: string; priority: string; changefreq: string; daily?: boolean }[] = [
  { path: '/', priority: '1.0', changefreq: 'hourly', daily: true },
  { path: '/bugun', priority: '0.7', changefreq: 'hourly', daily: true },
  { path: '/lig', priority: '0.7', changefreq: 'weekly' },
  { path: '/hakemler', priority: '0.7', changefreq: 'daily', daily: true },
  { path: '/ai-istatistikleri', priority: '0.6', changefreq: 'daily', daily: true },
  { path: '/hakkimizda', priority: '0.4', changefreq: 'monthly' },
  { path: '/yontem', priority: '0.4', changefreq: 'monthly' },
  { path: '/gundem', priority: '0.5', changefreq: 'hourly', daily: true },
  { path: '/frikik', priority: '0.4', changefreq: 'weekly' },
  { path: '/mini-saha', priority: '0.4', changefreq: 'monthly' },
  { path: '/pricing', priority: '0.7', changefreq: 'monthly' },
  { path: '/hesap-silme', priority: '0.3', changefreq: 'yearly' },
];

/** Aylık AI isabet raporları: güncel model ailesinin ilk ayından (2026-10) bu aya. */
export function aiReportMonths(now: number, first = '2026-10'): string[] {
  const out: string[] = [];
  const end = day(now).slice(0, 7);
  let [y, m] = first.split('-').map(Number) as [number, number];
  for (let i = 0; i < 240; i++) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (key > end) break;
    out.push(key);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** Sabit sayfalar + lig sayfaları + hafta sayfaları (bitmiş hafta lastmod = bitiş günü). */
export async function pagesSection(now: number): Promise<SitemapUrl[]> {
  const base = siteBaseUrl();
  const today = day(now);
  const out: SitemapUrl[] = [
    ...STATIC_ROUTES.map((r) => ({ loc: `${base}${r.path}`, priority: r.priority, changefreq: r.changefreq, ...(r.daily ? { indexNowDate: today } : {}) })),
    ...gameSitemapRoutes().map((r) => ({ loc: `${base}${r.path}`, priority: r.priority, changefreq: r.changefreq })),
    ...LEAGUE_HUBS.map((h) => ({ loc: `${base}/lig/${h.slug}`, priority: '0.8', changefreq: 'daily', indexNowDate: today })),
    ...[RULES_HUB, ...RULE_ARTICLES].map((a) => ({ loc: `${base}${ruleArticlePath(a)}`, priority: '0.6', changefreq: 'monthly', lastmod: a.updatedIso })),
    ...aiReportMonths(now).map((m) => ({ loc: `${base}/ai-istatistikleri/rapor/${m}`, priority: '0.5', changefreq: m === today.slice(0, 7) ? 'daily' : 'monthly' })),
  ];
  {
    const { loadCurrentSeason, loadSeasonRounds } = await import('@/server/leagueWeeks');
    const weekLists = await Promise.all(
      LEAGUE_HUBS.filter(hubHasWeeks).map(async (h) => {
        const season = await loadCurrentSeason(h.leagueId);
        const rounds = season ? await loadSeasonRounds(season.id) : [];
        // Yalnız başlamış haftalar + sıradaki bir hafta (uzak gelecek hafta ince sayfa).
        const started = rounds.filter((r) => r.start != null && r.start <= isoDateOffset(now, 7));
        return started.map((r) => ({
          loc: `${base}/lig/${h.slug}/hafta/${r.week}`,
          priority: '0.6',
          changefreq: r.finished ? 'monthly' : 'daily',
          ...(r.finished && r.end ? { lastmod: r.end.slice(0, 10) } : { indexNowDate: today }),
        }));
      }),
    );
    if (!weekLists.flat().length) throw new Error('Hafta listesi boş');
    out.push(...weekLists.flat());
  }
  return out;
}

type MatchLike = Parameters<typeof buildMatchSlug>[0] & { id: number | string; status?: string; date?: string };

function matchUrl(base: string, m: MatchLike, indexNowDate: string): SitemapUrl {
  const slug = buildMatchSlug(m);
  return { loc: `${base}${slug ? `/matches/${m.id}-${slug}` : `/matches/${m.id}`}`, indexNowDate, changefreq: 'daily', priority: '0.6' };
}

/** ±7 gün maç listesi (öncelikli turnuvalar) + milli maçlar + Süper Lig / 1. Lig sezonunun bütün maçları. */
async function collectMatches(now: number): Promise<{ matches: SitemapUrl[]; teams: Map<number, string> }> {
  const base = siteBaseUrl();
  const today = day(now);
  // Büyüme raporu 1.7: maç sayfaları 7 gün önceden haritada ("X - Y maçı ne zaman, hangi kanalda" araması erkenden).
  const dates = [-3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7].map((o) => isoDateOffset(now, o));
  const matches: SitemapUrl[] = [];
  // Takım id → ad (kanonik /teams/{id}-{ad} adresi için).
  const teams = new Map<number, string>();
  const addTeam = (id: unknown, name: unknown) => {
    const n = Number(id);
    if (n > 0 && !teams.has(n)) teams.set(n, typeof name === 'string' ? name : '');
  };
  {
    const { sportmonksFetchFixturesByDate } = await import('@/services/liveScoreService');
    const lists = await Promise.all(dates.map((d) => sportmonksFetchFixturesByDate(d)));
    for (const list of lists) {
      for (const m of list) {
        if (!DATE_SITEMAP_LEAGUE_IDS.has(Number(m.competition?.id ?? m.competition_id))) continue;
        matches.push(matchUrl(base, m as MatchLike, m.date && m.date < today ? m.date : today));
        addTeam(m.home?.id ?? m.home_id, m.home?.name);
        addTeam(m.away?.id ?? m.away_id, m.away?.name);
      }
    }
  }
  {
    const { nationalMatchesEnabled } = await import('@/config/nationalMatches');
    if (nationalMatchesEnabled()) {
      const { loadNationalDay } = await import('@/server/apiFootball/nationalDay');
      const days = await Promise.all(dates.map((d) => loadNationalDay(d)));
      for (const d of days) {
        if (!d.ok) continue; // AF ikincil kaynak: düşerse bölüm milli maçsız üretilir (son başarılıya düşmez)
        for (const m of d.matches) {
          matches.push(matchUrl(base, m as unknown as MatchLike, today));
          for (const t of [m.home, m.away]) if (t?.id != null) addTeam(t.id, t.name);
        }
      }
    }
  }
  {
    const { loadCurrentSeason, loadSeasonFixtureHrefs } = await import('@/server/leagueWeeks');
    const seasons = await Promise.all(SEASON_SITEMAP_LEAGUE_IDS.map((id) => loadCurrentSeason(id)));
    const lists = await Promise.all(seasons.map((s) => (s ? loadSeasonFixtureHrefs(s.id) : [])));
    for (const list of lists) {
      for (const f of list) {
        for (const t of f.teams) addTeam(t.id, t.name);
        // Gelecek maçlar sitemap'e ±3 gün listesiyle girer; sezon listesinden yalnız oynanmış ya da 7 gün içindekiler.
        if (f.kickoff != null && f.kickoff > now + 7 * 86_400_000) continue;
        matches.push({ loc: `${base}${f.href}`, indexNowDate: f.kickoff != null && f.kickoff < now ? day(f.kickoff + 3 * 3_600_000) : today, changefreq: 'weekly', priority: '0.5' });
      }
    }
  }
  // Tarih listesi ile sezon listesi aynı maçı verebilir: adres başına tek satır (ilk gelen; tarih listesinin bildirim günü).
  const seen = new Set<string>();
  const unique = matches.filter((u) => (seen.has(u.loc) ? false : (seen.add(u.loc), true)));
  return { matches: unique, teams };
}

type MatchInventory = { matches: SitemapUrl[]; teams: [number, string][] };
const pending = new Map<string, Promise<MatchInventory>>();

async function matchInventory(now: number): Promise<MatchInventory> {
  const key = `${cacheKeyPrefix()}sitemap:inventory:${day(now)}`;
  const cached = await readCache(key) as MatchInventory | null;
  if (cached) return cached;
  const running = pending.get(key);
  if (running) return running;
  const build = collectMatches(now).then(async ({ matches, teams }) => {
    if (!matches.length || !teams.size) throw new Error('Maç veya takım listesi boş');
    const inventory = { matches, teams: [...teams] };
    await writeCache(key, inventory, 86400);
    return inventory;
  }).finally(() => pending.delete(key));
  pending.set(key, build);
  return build;
}

export async function matchesSection(now: number) {
  const { matches, teams } = await matchInventory(now);
  return { matches, teams: new Map(teams) };
}

export async function teamsSection(now: number): Promise<SitemapUrl[]> {
  const { teams } = await matchInventory(now);
  return teams.map(([id, name]) => ({ loc: `${siteBaseUrl()}${teamHref(id, name)}`, changefreq: 'daily', priority: '0.5' }));
}

/** Oyuncu sayfaları: lig sayfalarındaki gol krallığı (ilk 15; lig sayfasıyla aynı önbellekli istek). */
async function topScorerPlayerPaths(): Promise<string[]> {
  const { fetchTopScorersWithAppearances } = await import('@/services/competitionTopScorers');
  const lists = await Promise.all(LEAGUE_HUBS.map((h) => fetchTopScorersWithAppearances(String(h.leagueId))));
  const ids = new Set<number>();
  for (const l of lists) for (const e of (l?.topscorers ?? []).slice(0, 15)) if (e.player?.id) ids.add(e.player.id);
  if (!ids.size) throw new Error('Golcü listesi boş');
  return [...ids].map((id) => `/players/${id}`);
}

export async function peopleSection(): Promise<SitemapUrl[]> {
  const base = siteBaseUrl();
  const out: SitemapUrl[] = [];
  {
    const { loadSitemapPeoplePaths, refereeTableSitemapPaths } = await import('@/server/people/sitemapPeople');
    out.push(
      ...refereeTableSitemapPaths().map((p) => ({ loc: `${base}${p}`, priority: '0.6', changefreq: 'daily' })),
      ...(await loadSitemapPeoplePaths()).map((p) => ({ loc: `${base}${p}`, priority: '0.4', changefreq: 'weekly' })),
    );
  }
  {
    out.push(...(await topScorerPlayerPaths()).map((p) => ({ loc: `${base}${p}`, priority: '0.4', changefreq: 'weekly' })));
  }
  return out;
}

export async function buildSectionXml(section: SitemapSection, now: number): Promise<string> {
  switch (section) {
    case 'sayfalar':
      return buildUrlsetXml(await pagesSection(now));
    case 'maclar':
      return buildUrlsetXml((await matchesSection(now)).matches);
    case 'takimlar':
      return buildUrlsetXml(await teamsSection(now));
    case 'kisiler':
      return buildUrlsetXml(await peopleSection());
    case 'haberler':
      return buildUrlsetXml(await newsSection());
  }
}

/** CDN önbelleği (sn): haber bölümü yeni haberler için kısa, diğerleri 1 gün. */
export function sectionCacheSeconds(section: SitemapSection): number {
  return section === 'haberler' ? 900 : 86_400;
}

/** AI haber arşivi (kalıcı, server/news/newsArchive.ts) + /news listesi. lastmod tam zaman damgası (yayın anı). */
export async function newsSection(): Promise<SitemapUrl[]> {
  const base = siteBaseUrl();
  const rows = await listArchivedNewsForSitemap();
  if (!rows.length) throw new Error('Haber listesi boş');
  return [
    { loc: `${base}/news`, changefreq: 'hourly', priority: '0.7', ...(rows[0] ? { lastmod: rows[0].publishedAt.toISOString() } : {}) },
    ...rows.map((r) => ({ loc: `${base}${newsPath(r.id)}`, lastmod: r.publishedAt.toISOString(), priority: '0.6' })),
  ];
}
