export type FormPill = { letter: string; variant: 'win' | 'draw' | 'loss' };

/**
 * `overall_form` / `h2h_form`: en güncel genelde dizinin başında; son `count` maç alınır, ters çevrilir
 * (solda en eski, sağda en yeni). W→G, D→B, L→M
 */
export function overallFormToPills(form: string[] | undefined, count = 5): FormPill[] {
  if (!form?.length) return [];
  return [...form.slice(0, count)].reverse().map((raw) => {
    const k = String(raw).toUpperCase();
    if (k === 'W') return { letter: 'G', variant: 'win' as const };
    if (k === 'D') return { letter: 'B', variant: 'draw' as const };
    if (k === 'L') return { letter: 'M', variant: 'loss' as const };
    return { letter: '?', variant: 'draw' as const };
  });
}

/**
 * Maç kartının form/karşılaşma verisi için takım çifti (SSR ve istemci aynı çifti kullansın): ev/deplasman id'leri.
 * Takımlar bilinmiyorsa null.
 */
export function h2hTeamKey(
  match: { home?: { id?: number }; away?: { id?: number } } | null | undefined,
): { team1Id: string; team2Id: string; key: string } | null {
  if (!match?.home?.id || !match?.away?.id) return null;
  const team1Id = String(match.home.id);
  const team2Id = String(match.away.id);
  return { team1Id, team2Id, key: `${team1Id}:${team2Id}` };
}


/** Kutunun bağlı olduğu maç (son maçlar listesinden) — hover kartı ve bağlantı için. */
export type FormPillMatch = {
  id: string;
  date?: string;
  home_name?: string;
  away_name?: string;
  home_id: string;
  away_id: string;
  home_logo?: string;
  away_logo?: string;
  score?: string;
  competition_id?: number;
  competition_name?: string;
  result: 'W' | 'D' | 'L';
};

export type FormPillWithMatch = FormPill & { match?: FormPillMatch };

const RESULT_PILL: Record<'W' | 'D' | 'L', FormPill> = {
  W: { letter: 'G', variant: 'win' },
  D: { letter: 'B', variant: 'draw' },
  L: { letter: 'M', variant: 'loss' },
};

/**
 * Son maçlar listesinden kutular: `overallFormToPills` ile AYNI kural (ilk `count` maç, ters → solda en eski) ve
 * her kutu kendi maçını taşır. Liste yoksa (eski önbellek / mobil API) harften kutular, maçsız.
 */
export function formPillsWithMatches(
  team: { overall_form?: string[]; recent?: readonly FormPillMatch[] } | undefined,
  count = 5,
): FormPillWithMatch[] {
  if (!team) return [];
  if (team.recent?.length) {
    return [...team.recent.slice(0, count)].reverse().map((m) => ({ ...RESULT_PILL[m.result], match: m }));
  }
  return overallFormToPills(team.overall_form, count);
}

/** Takım açısından rakip, ev/deplasman ve kendi golü önde skor ("2-1" galibiyet). */
export function formPillOpponent(m: FormPillMatch, teamId: string | number) {
  const isHome = m.home_id === String(teamId);
  const parts = /^\s*(\d+)\s*[-–]\s*(\d+)\s*$/.exec(m.score ?? '');
  const score = parts ? (isHome ? `${parts[1]}-${parts[2]}` : `${parts[2]}-${parts[1]}`) : (m.score ?? '').trim();
  return {
    isHome,
    name: (isHome ? m.away_name : m.home_name) ?? '',
    logo: isHome ? m.away_logo : m.home_logo,
    score,
  };
}
