import { useEffect, useState } from 'react';
import { sportmonksClientRequest } from '@/services/sportmonksRuntimeClient';
import { mapPlayerHits, PLAYER_SEARCH_MIN_CHARS, type EntitySearchPlayer } from '@/lib/gundem/entitySearch';
import { normalizeSearchText } from '@/utils/searchText';

export type PlayerHit = EntitySearchPlayer;

const DEBOUNCE_MS = 300;

const isPlaceholderPhoto = (url: string | null) => !url || /\/placeholder\.png$/i.test(url);

/**
 * Başlık araması sıralaması (Sportmonks alt dize eşleşmesi: "icardi" → önce "Ricardinho"lar gelir):
 * tam ad → bir kelimesi sorguyla başlayan ("Mauro Icardi") → diğerleri; her kademede gerçek fotoğraflı olan önce.
 * Aynı ad tek satır (bağlam olmadan ayırt edilemeyen "Ricardinho" ×8 listeyi doldurmasın); yer tutucu foto → null.
 */
export function rankPlayerHits(hits: PlayerHit[], q: string, limit: number): PlayerHit[] {
  const nq = normalizeSearchText(q);
  const tier = (h: PlayerHit) => {
    const n = normalizeSearchText(h.name);
    if (n === nq) return 0;
    if (n.split(/[\s.'’-]+/).some((w) => w.startsWith(nq)) || n.startsWith(nq)) return 1;
    return 2;
  };
  const seen = new Set<string>();
  return hits
    .map((h, i) => ({ h, i, t: tier(h), p: isPlaceholderPhoto(h.photo) ? 1 : 0 }))
    .sort((a, b) => a.t - b.t || a.p - b.p || a.i - b.i)
    .filter(({ h }) => {
      const key = normalizeSearchText(h.name);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit)
    .map(({ h }) => (isPlaceholderPhoto(h.photo) ? { ...h, photo: null } : h));
}

/**
 * Başlık araması oyuncu grubu: Sportmonks `/players/search/{q}` (proxy; sunucu önbelleği paylaşımlı, asistan ve Gündem
 * seçicisiyle aynı istek). En az 3 harf (2 harfte binlerce isim döner). Tam ad eşleşmesi öne (`mapPlayerHits`).
 */
export function usePlayerSearch(query: string, limit = 5): { players: PlayerHit[]; loading: boolean; active: boolean } {
  const [players, setPlayers] = useState<PlayerHit[]>([]);
  const [settled, setSettled] = useState('');
  const trimmed = query.trim();
  const active = trimmed.length >= PLAYER_SEARCH_MIN_CHARS;

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const handle = setTimeout(async () => {
      try {
        const env = await sportmonksClientRequest<Parameters<typeof mapPlayerHits>[0]>(
          'football',
          `/players/search/${encodeURIComponent(trimmed)}`,
        );
        if (!cancelled) setPlayers(rankPlayerHits(mapPlayerHits(env.data ?? [], trimmed, 100), trimmed, limit));
      } catch {
        if (!cancelled) setPlayers([]);
      } finally {
        if (!cancelled) setSettled(trimmed);
      }
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [active, trimmed, limit]);

  return { players: active ? players : [], loading: active && settled !== trimmed, active };
}
