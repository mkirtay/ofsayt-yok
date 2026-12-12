import { expect, it, vi } from 'vitest';
import { changeTeams, favoritesKey, favoritesRequest } from './accountFavorites';
it('rebases team intents without overwriting a concurrent addition or repeating an import', () => {
  expect(changeTeams([1, 2, 3], { remove: [1], add: [2, 4] })).toEqual([2, 3, 4]);
  expect(favoritesKey('A')).not.toEqual(favoritesKey('B'));
});
it('binds requests to the current account and reports conflicts', async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: false, status: 409 });
  vi.stubGlobal('fetch', fetch);
  await expect(favoritesRequest('A', { add: [2], remove: [] })).rejects.toThrow();
  expect(fetch.mock.calls[0][1].headers['X-Scor3-Account']).toBe('A');
  vi.unstubAllGlobals();
});
