/**
 * Maç sayfası "puan durumu" satırı (SEO 2026-11-22: "A - B puan durumu" aramaları; başlık/açıklamadaki puan durumu vaadini
 * sayfa metninde karşılar). Saf işlev: tablo satırlarından iki takımın güncel sırası. Veri sunucuda yalnız önbellekten
 * gelir (bkz. server/matchStandingsLine.ts).
 */
import type { CompetitionTableStandingRow } from '@/services/liveScoreService';

export type StandingsSide = { name: string; rank: number; points: number; played: number };
export type MatchStandingsLine = { leagueName: string; leagueHref: string | null; home: StandingsSide | null; away: StandingsSide | null };

function side(rows: CompetitionTableStandingRow[], teamId: number, name: string): StandingsSide | null {
  const r = rows.find((x) => Number(x.team?.id ?? x.team_id) === teamId);
  return r ? { name, rank: r.rank, points: r.points, played: r.matches } : null;
}

/** Aynı tablodaki (grup) iki takım; ikisi de bulunamazsa null. Gruplu turnuvada önce ikisini birlikte içeren grup. */
export function pickStandings(
  blocks: { rows: CompetitionTableStandingRow[] }[],
  home: { id: number; name: string },
  away: { id: number; name: string },
): { home: StandingsSide | null; away: StandingsSide | null } | null {
  let best: { home: StandingsSide | null; away: StandingsSide | null } | null = null;
  for (const b of blocks) {
    const h = side(b.rows, home.id, home.name);
    const a = side(b.rows, away.id, away.name);
    if (h && a) return { home: h, away: a };
    if (!best && (h || a)) best = { home: h, away: a };
  }
  return best;
}

const fmt = (s: StandingsSide) => `${s.name} ${s.rank}. sırada (${s.points} puan, ${s.played} maç)`;

export function standingsSentence(line: MatchStandingsLine): string | null {
  const parts = [line.home, line.away].filter((s): s is StandingsSide => s != null).sort((a, b) => a.rank - b.rank);
  if (!parts.length) return null;
  return `Güncel ${line.leagueName} puan durumunda ${parts.map(fmt).join(', ')}.`;
}

/** Ulusal kupalar ve tek maçlık kupalar (Türkiye Kupası, Copa del Rey, UEFA Süper Kupa): tablosu olsa da rozet yok. */
const NO_RANK_BADGE_LEAGUE_IDS: ReadonlySet<number> = new Set([606, 570, 1328]);
/** Eleme / play-off / ön eleme aşaması (Sportmonks `stage.name`): o turun tablosu yok, rozet yok. */
const KNOCKOUT_STAGE_RE = /final|play-?off|knock-?out|round of|qualif|prelim|elimin/i;

/**
 * Maç kartındaki takım sıra rozeti gösterilebilir mi? Kural: sıra YALNIZ maçın oynandığı turnuvanın tablosundan.
 *  - Lig maçı (normal sezon / lig aşaması): evet.
 *  - UEFA lig aşaması / grup aşaması (tablolu turnuva): evet — tablo `pickStandings` ile grubundan.
 *  - Ulusal kupa (Türkiye Kupası, FA Cup…), eleme turları, hazırlık, milli maç: hayır (kupada lig sırası yanıltır).
 * Tablo yoksa / takım tabloda yoksa rozet zaten çıkmaz (SSR yalnız önbellek).
 */
export function standingsBadgeEligible(match: {
  id?: number | string;
  competition?: { id?: number | string; is_cup?: boolean; is_league?: boolean } | null;
  stage?: string | null;
}): boolean {
  const leagueId = Number(match.competition?.id);
  if (!(leagueId > 0) || leagueId >= 2e9 || Number(match.id) >= 2e9) return false; // milli maç (AF id uzayı)
  return !isKnockoutMatch(match);
}

export function isKnockoutMatch(match: {
  competition?: { id?: number | string; is_cup?: boolean } | null;
  stage?: string | null;
}): boolean {
  const leagueId = Number(match.competition?.id);
  const uefaClub = leagueId === 2 || leagueId === 5 || leagueId === 2286;
  return NO_RANK_BADGE_LEAGUE_IDS.has(leagueId) || Boolean(match.competition?.is_cup && !uefaClub)
    || KNOCKOUT_STAGE_RE.test(match.stage ?? '');
}

const BACK_VOWELS = 'aıou';
const FRONT_VOWELS = 'eiöü';
const HARD_CONSONANTS = 'fstkçşhp';
/** Rakamın Türkçe okunuşunun son ünlüsü ve sertliği ("Ligue 1" → "bir" → 'de, "Ligue 3" → "üç" → 'te). */
const DIGIT_SUFFIX: Record<string, string> = { '0': "'da", '1': "'de", '2': "'de", '3': "'te", '4': "'te", '5': "'te", '6': "'da", '7': "'de", '8': "'de", '9': "'da" };

/**
 * Türkçe bulunma eki ("Premier League'de", "La Liga'da", "Şampiyonlar Ligi'nde", "Ligue 1'de"). Yabancı adlarda
 * okunuşa yakın kural: İngilizce "League" lig diye okunur; "-ship" sert (→ 'te); iyelikli "Ligi"/"Kupası" → 'nde/'nda.
 */
export function withLocative(name: string): string {
  const n = name.trim();
  if (!n) return n;
  const lower = n.toLocaleLowerCase('tr-TR');
  if (/\b(ligi|kupası|kupasi)$/.test(lower)) return `${n}'n${/ligi$/.test(lower) ? 'de' : 'da'}`;
  const last = lower.slice(-1);
  if (/\d/.test(last)) return n + (DIGIT_SUFFIX[last] ?? "'de");
  if (/league$/.test(lower)) return `${n}'de`;
  if (/ship$/.test(lower)) return `${n}'te`;
  const vowel = [...lower].reverse().find((c) => BACK_VOWELS.includes(c) || FRONT_VOWELS.includes(c) || c === 'e' || c === 'ã');
  const v = vowel && (BACK_VOWELS.includes(vowel) || vowel === 'ã') ? 'a' : 'e';
  const c = HARD_CONSONANTS.includes(last) ? 't' : 'd';
  return `${n}'${c}${v}`;
}
