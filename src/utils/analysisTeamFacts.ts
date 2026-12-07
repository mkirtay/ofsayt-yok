/**
 * AI analizinin "Takım karşılaştırması" için analiz anındaki GERÇEK veri özeti (AI metni değil). Kayıtta
 * `fullReport.teamFacts`; analiz bağlamıyla (buildMatchAnalysisContext) aynı sayılar: son maçlar (tüm turnuvalar)
 * ve maç günü sakat/cezalı listesi. 2026-12-07'den önceki kayıtlarda yok → arayüz AI'nın form özetine düşer.
 */

export type TeamFactsSide = {
  /** Sonucu bilinen son maç sayısı (veri kapsamı). */
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  /** Maç günü sakat/cezalı sayısı; `null` = veri alınamadı (0 ile karıştırma). */
  absences: number | null;
  /** Ligde en çok oynamış eksikler (en çok 3). */
  absentNames: string[];
};

export type TeamFacts = { home: TeamFactsSide; away: TeamFactsSide };

type TeamSource = {
  metrics?: { matchesAnalyzed: number; wins: number; draws: number; losses: number; goalsFor: number; goalsAgainst: number };
  absences?: ReadonlyArray<{ name: string; apps?: number; goals?: number; assists?: number }> | null;
};

const MAX_NAMES = 3;

function side(t: TeamSource): TeamFactsSide {
  const list = t.absences;
  const absentNames =
    list == null
      ? []
      : [...list]
          .sort((a, b) => (b.apps ?? 0) - (a.apps ?? 0) || (b.goals ?? 0) + (b.assists ?? 0) - ((a.goals ?? 0) + (a.assists ?? 0)))
          .slice(0, MAX_NAMES)
          .map((p) => p.name);
  const m = t.metrics!;
  return {
    matches: m.matchesAnalyzed,
    wins: m.wins,
    draws: m.draws,
    losses: m.losses,
    goalsFor: m.goalsFor,
    goalsAgainst: m.goalsAgainst,
    absences: list == null ? null : list.length,
    absentNames,
  };
}

/**
 * Kayıt için özet; metrik yoksa ya da iki takımdan biri hiç sonuçlu maç içermiyorsa → null. Analiz kaydını asla
 * düşürmez (kayıt yolunda çağrılır).
 */
export function buildTeamFacts(home: TeamSource | null | undefined, away: TeamSource | null | undefined): TeamFacts | null {
  const ok = (t: TeamSource | null | undefined) => {
    const n = t?.metrics?.matchesAnalyzed;
    return typeof n === 'number' && Number.isInteger(n) && n >= 1;
  };
  if (!ok(home) || !ok(away)) return null;
  return { home: side(home!), away: side(away!) };
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

function readSide(v: unknown): TeamFactsSide | null {
  if (!v || typeof v !== 'object') return null;
  const s = v as Record<string, unknown>;
  const nums = ['matches', 'wins', 'draws', 'losses', 'goalsFor', 'goalsAgainst'] as const;
  if (!nums.every((k) => isCount(s[k])) || (s.matches as number) < 1) return null;
  if (s.absences !== null && !isCount(s.absences)) return null;
  return {
    matches: s.matches as number,
    wins: s.wins as number,
    draws: s.draws as number,
    losses: s.losses as number,
    goalsFor: s.goalsFor as number,
    goalsAgainst: s.goalsAgainst as number,
    absences: s.absences as number | null,
    absentNames: Array.isArray(s.absentNames) ? s.absentNames.filter((n): n is string => typeof n === 'string' && n.trim() !== '').slice(0, MAX_NAMES) : [],
  };
}

/** Kayıttan güvenli okuma (eski kayıt / bozuk alan → null). */
export function readTeamFacts(v: unknown): TeamFacts | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const home = readSide(o.home);
  const away = readSide(o.away);
  return home && away ? { home, away } : null;
}
