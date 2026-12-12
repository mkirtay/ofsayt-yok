export type Favorites = { favoriteTeamIds: number[]; favoriteLeagueIds: number[] };
export const favoritesKey = (id?: string) => ['favorites-me', id] as const;
export type TeamChange = { add: number[]; remove: number[] };

export function changeTeams(ids: number[], { add, remove }: TeamChange) {
  return [...new Set([...ids.filter((id) => !remove.includes(id)), ...add])];
}

export async function favoritesRequest(userId: string, patch?: TeamChange | { favoriteLeagueIds: number[] }) {
  const res = await fetch('/api/user/favorites', {
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json', 'X-Scor3-Account': userId },
    method: patch ? 'PATCH' : 'GET',
    body: patch && JSON.stringify(patch),
  });
  if (!res.ok) throw new Error('favorites');
  return res.json() as Promise<Favorites>;
}
