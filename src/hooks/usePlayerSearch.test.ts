import { describe, expect, it } from 'vitest';
import { rankPlayerHits } from './usePlayerSearch';

const ph = 'https://cdn.sportmonks.com/images/soccer/placeholder.png';
const img = (id: number) => `https://cdn.sportmonks.com/images/soccer/players/1/${id}.png`;

describe('rankPlayerHits', () => {
  // Sportmonks `players/search/icardi` gerçek sırası (2026-12-03): alt dize eşleşmesi "Ricardinho"ları öne alıyor.
  const rows = [
    { id: 56526, name: 'Ricardinho', photo: img(56526) },
    { id: 129095, name: 'Mauro Icardi', photo: img(129095) },
    { id: 158200, name: 'Ricardinho', photo: ph },
    { id: 335659, name: 'Patricio Matricardi', photo: ph },
    { id: 430133, name: 'Simone Icardi', photo: ph },
  ];

  it('kelime başı eşleşme alt dize eşleşmesinden önce; fotoğraflı önce; aynı ad tek; yer tutucu foto null', () => {
    expect(rankPlayerHits(rows, 'icardi', 5)).toEqual([
      { id: 129095, name: 'Mauro Icardi', photo: img(129095) },
      { id: 430133, name: 'Simone Icardi', photo: null },
      { id: 56526, name: 'Ricardinho', photo: img(56526) },
      { id: 335659, name: 'Patricio Matricardi', photo: null },
    ]);
  });

  it('tam ad en önde, Türkçe karakter duyarsız', () => {
    const r = rankPlayerHits(
      [
        { id: 1, name: 'Kerem Aktürkoğlu', photo: img(1) },
        { id: 2, name: 'Kerem', photo: ph },
      ],
      'kerem',
      5,
    );
    expect(r.map((h) => h.id)).toEqual([2, 1]);
    expect(rankPlayerHits([{ id: 1, name: 'Kerem Aktürkoğlu', photo: img(1) }], 'akturk', 5)).toHaveLength(1);
  });

  it('limit uygulanır', () => {
    expect(rankPlayerHits(rows, 'icardi', 2)).toHaveLength(2);
  });
});
