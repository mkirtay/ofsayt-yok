import type { Match } from '@/models/liveScore';
import type { MatchEvent, MatchLineupData, MatchStatsData } from '@/models/domain';
import type { SportmonksFixtureLookup } from '@/services/liveScoreService';
import { isUnambiguousSportmonksId } from '@/services/sportmonks/fixtureIdRange';
import { matchSlugMatches } from '@/utils/matchUrl';
import { resolveSportmonksMatch } from '@/lib/resolveLiveMatch';
import { isNationalMatchId } from '@/services/apiFootball/ids';
import { nationalMatchesEnabled } from '@/config/nationalMatches';
import { lookupNationalMatch, type NationalLookup } from '@/server/apiFootball/nationalMatch';
import { findStoredMatchInfo, type StoredMatchInfo } from '@/server/storedMatch';

/**
 * `/matches/[slug]` SSR kararı (Sportmonks).
 * - `match`: gerçek maç sayfası.
 * - `archived`: sağlayıcıda yok ama DB'de saklı içerik var → arşiv görünümü, istemci sağlayıcıya gitmez.
 * - `gone`: 410 — ölü eski URL ya da aynı id'li başka bir maça ait slug.
 * - `missing`: kesin Sportmonks id'si ama Sportmonks "yok" diyor → istemcinin "bulunamadı" akışı.
 * - `error`: geçici hata → cache'lenmez, istemci tekrar dener.
 */
export type MatchPageResolution =
  /** `stats` / `lineups`: maçı çözen aynı `fixtures/{id}` yanıtından (yoksa `undefined` → sayfa ayrıca ister). */
  | {
      kind: 'match';
      match: Match;
      events: MatchEvent[];
      stats?: MatchStatsData | null;
      lineups?: MatchLineupData | null;
      /** Çekirdek veri hafif yedekten (birleşik istek geçici hata verdi): istatistik / kadro yok, sayfa CDN'de kısa. */
      partial?: true;
    }
  | { kind: 'archived'; label?: string }
  | { kind: 'gone' }
  | { kind: 'missing' }
  | { kind: 'error' };

export type ResolveMatchPageDeps = {
  findStored: (matchId: string) => Promise<StoredMatchInfo | null>;
  resolve: (matchId: string, opts: { lookupAmbiguous?: boolean }) => Promise<SportmonksFixtureLookup>;
  /** Milli maç (id >= 2e9, API-Football); bayrak kapalıyken çağrılmaz. */
  resolveNational: (matchId: string) => Promise<NationalLookup>;
  nationalEnabled: () => boolean;
};

function found(lookup: Extract<SportmonksFixtureLookup, { kind: 'found' }>): MatchPageResolution {
  return {
    kind: 'match',
    match: lookup.match,
    events: lookup.events,
    ...(lookup.stats !== undefined ? { stats: lookup.stats } : {}),
    ...(lookup.lineups !== undefined ? { lineups: lookup.lineups } : {}),
    ...(lookup.partial ? { partial: true as const } : {}),
  };
}

const defaultDeps: ResolveMatchPageDeps = {
  findStored: findStoredMatchInfo,
  resolve: resolveSportmonksMatch,
  resolveNational: lookupNationalMatch,
  nationalEnabled: nationalMatchesEnabled,
};

/**
 * @param urlSlug URL'de id'den sonraki kısım ("" = slug'sız URL).
 *
 * Belirsiz bölgede (eski livescore id'leri ile eski UEFA sezonlarının Sportmonks id'leri çakışıyor,
 * bkz. fixtureIdRange.ts) URL slug'ı, sitenin o maç için ürettiği slug ile BİREBİR karşılaştırılır
 * (`matchSlugMatches`, bulanık eşleştirme yok):
 * 1. DB'de saklı içerik var → slug takım adlarıyla uyuşuyorsa (ya da ad/slug yoksa) arşiv; uyuşmuyorsa
 *    URL aynı id'li başka bir maça ait olabilir → 2'ye düş.
 * 2. Tek `fixtures/{id}` isteği (negatif cache 24 sa): bulundu + slug uyuşuyor (ya da slug yok) → maç;
 *    bulundu ama slug başka takımların → eski livescore URL'si → 410; yok → 410.
 */
export async function resolveMatchPage(
  matchId: string,
  urlSlug: string,
  deps: ResolveMatchPageDeps = defaultDeps,
): Promise<MatchPageResolution> {
  // Milli maç (API-Football, id >= 2e9): ayrı dal — aşağıdaki Sportmonks yolu DEĞİŞMEZ. Bayrak kapalıysa "yok".
  if (isNationalMatchId(matchId)) {
    if (!deps.nationalEnabled()) return { kind: 'missing' };
    const r = await deps.resolveNational(matchId);
    if (r.kind === 'found') {
      const { match, events, stats, lineups } = r.bundle;
      return { kind: 'match', match, events, stats, lineups };
    }
    return r.kind === 'error' ? { kind: 'error' } : { kind: 'missing' };
  }

  if (isUnambiguousSportmonksId(matchId)) {
    const lookup = await deps.resolve(matchId, {});
    if (lookup.kind === 'found') return found(lookup);
    return lookup.kind === 'missing' ? { kind: 'missing' } : { kind: 'error' };
  }

  const stored = await deps.findStored(matchId);
  if (stored) {
    const hasNames = Boolean(stored.homeTeamName || stored.awayTeamName);
    if (
      !hasNames ||
      !urlSlug ||
      matchSlugMatches(urlSlug, { home_name: stored.homeTeamName ?? '', away_name: stored.awayTeamName ?? '' })
    ) {
      const label = [stored.homeTeamName, stored.awayTeamName].filter(Boolean).join(' - ');
      return { kind: 'archived', ...(label ? { label } : {}) };
    }
  }

  const lookup = await deps.resolve(matchId, { lookupAmbiguous: true });
  if (lookup.kind === 'error') return { kind: 'error' };
  if (lookup.kind !== 'found') return { kind: 'gone' };
  if (!urlSlug || matchSlugMatches(urlSlug, lookup.match)) return found(lookup);
  return { kind: 'gone' };
}
