import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { extractLineupStats, extractRatingBreakdown, mapSportmonksLineups } from '@/services/sportmonksKatman2Mapper';
import type { SportmonksLineupRow } from '@/services/sportmonks/types';
import type { LineupPlayer } from '@/models/domain';
import Lineup from './index';
import { PlayerStatsCard, buildStatRows, hasTooltipContent } from './PlayerStatsTooltip';

const d = (type_id: number, value: SportmonksLineupRow['details'] extends Array<infer D> | undefined ? D extends { data: { value: infer V } } ? V : never : never) => ({
  type_id,
  data: { value },
});

describe('lineups.details → maç istatistikleri', () => {
  it('bilinen türleri alır, sıfır/bilinmeyen türleri atar (gerçek yanıt: Gianniotis 19746608)', () => {
    const stats = extractLineupStats([d(118, 7.68), d(120, 53), d(119, 90), d(80, 40), d(116, 30), d(57, 4), d(42, 0), d(99999, 5)]);
    expect(stats).toEqual({ touches: 53, minutes: 90, passes: 40, passesAccurate: 30, saves: 4 });
  });

  it('istatistik yoksa undefined (props’a boş nesne yazılmaz)', () => {
    expect(extractLineupStats([d(118, 6.5), d(40, true)])).toBeUndefined();
    expect(extractLineupStats(undefined)).toBeUndefined();
  });

  it('reyting kırılımı: sıfırlar atılır, 2 ondalık; hepsi 0 → undefined', () => {
    expect(
      extractRatingBreakdown([d(172863, { attacking: 0.4567, passing: 0, defending: -0.1, duels: 0, possession: 0, goalkeeping: 0, discipline: -0.02 })]),
    ).toEqual({ attacking: 0.46, defending: -0.1, discipline: -0.02 });
    expect(extractRatingBreakdown([d(172863, { attacking: 0, passing: 0 })])).toBeUndefined();
    expect(extractRatingBreakdown([d(118, 7)])).toBeUndefined();
  });

  it('mapper oyuncuya match_stats + rating_breakdown ekler', () => {
    const row = {
      id: 1,
      fixture_id: 1,
      player_id: 9,
      team_id: 10,
      position_id: 27,
      type_id: 11,
      formation_field: '4:1',
      player_name: 'Erling Haaland',
      jersey_number: 9,
      details: [d(118, 7.9), d(42, 4), d(86, 2), d(172863, { attacking: 0.9, passing: 0 })],
    } as unknown as SportmonksLineupRow;
    const data = mapSportmonksLineups({
      id: 1,
      participants: [{ id: 10, name: 'City', meta: { location: 'home' } }],
      lineups: [row],
    } as never);
    const p = data!.lineup.home.players[0];
    expect(p.match_stats).toEqual({ shots: 4, shotsOnTarget: 2 });
    expect(p.rating_breakdown).toEqual({ attacking: 0.9 });
  });
});

describe('ipucu satırları', () => {
  it('oranlı satırlar "a/b", pas yüzdesi, gol/asist olaylardan; yalnız var olanlar', () => {
    const rows = buildStatRows(
      { passes: 40, passesAccurate: 30, shots: 3, duels: 5, touches: 50 },
      { goals: 1, assists: 0, ownGoals: 0, yellow: false, red: false, secondYellow: false, subIn: null, subOut: null } as never,
      (v) => `%${v}`,
    );
    expect(rows).toEqual([
      { key: 'goals', value: '1' },
      { key: 'shots', value: '3 (0)' },
      { key: 'passes', value: '30/40 · %75' },
      { key: 'touches', value: '50' },
      { key: 'duels', value: '0/5' },
    ]);
  });

  it('kalecide kaleci satırları önce (gerçek yanıt: Kelleher 19722071)', () => {
    const stats = extractLineupStats([d(57, 4), d(104, 3), d(584, 1), d(88, 1), d(80, 15), d(116, 12), d(105, 1), d(106, 1)]);
    expect(stats).toMatchObject({ saves: 4, savesInsideBox: 3, highClaims: 1, goalsConceded: 1 });
    const keys = buildStatRows(stats, undefined, undefined, true).map((r) => r.key);
    expect(keys.slice(0, 4)).toEqual(['saves', 'savesInsideBox', 'highClaims', 'goalsConceded']);
    expect(keys).not.toContain('duels'); // kalecide ikili mücadele satırı yok
    expect(buildStatRows(stats, undefined, undefined, false).map((r) => r.key)).toContain('duels');
    // Saha oyuncusunda aynı satırlar sonda kalır.
    expect(buildStatRows(stats, undefined, undefined, false)[0].key).toBe('passes');
  });

  it('içerik yoksa ipucu açılmaz', () => {
    const bare = { id: '1', name: 'X', team_id: '1', substitution: '0', shirt_number: '4' } as LineupPlayer;
    expect(hasTooltipContent(bare)).toBe(false);
    expect(hasTooltipContent({ ...bare, rating: 7.1 })).toBe(true);
  });

  it('kart: başlık, kırılım çubukları, istatistik ızgarası', () => {
    const html = renderToStaticMarkup(
      <PlayerStatsCard
        player={{
          id: '9',
          name: 'Erling Haaland',
          team_id: '1',
          substitution: '0',
          shirt_number: '9',
          pos_code: 'ST',
          rating: 7.9,
          rating_breakdown: { attacking: 0.9, discipline: -0.1 },
          match_stats: { minutes: 90, shots: 4, shotsOnTarget: 2 },
        }}
      />,
    );
    expect(html).toContain('Erling Haaland');
    expect(html).toContain('ST · 90 dk');
    expect(html).toContain('data-testid="tip-breakdown"');
    expect(html).toContain('+0.90');
    expect(html).toContain('−0.10');
    expect(html).toContain('Şut (isabet)');
    expect(html).toContain('4 (2)');
  });
});

describe('kaleci kartında ikili mücadele yok', () => {
  it('reyting katkısında ve istatistikte "İkili mücadele" görünmez; saha oyuncusunda görünür', () => {
    const base = {
      id: '1',
      team_id: '1',
      substitution: '0',
      shirt_number: '1',
      rating: 7.2,
      rating_breakdown: { passing: 0.1, duels: 0.09, goalkeeping: 0.52 },
      match_stats: { saves: 4, duels: 1, duelsWon: 1 },
    };
    const gk = renderToStaticMarkup(<PlayerStatsCard player={{ ...base, name: 'Kaleci', pos_code: 'GK' }} />);
    expect(gk).not.toContain('İkili mücadele');
    expect(gk).toContain('Kalecilik');
    const cb = renderToStaticMarkup(<PlayerStatsCard player={{ ...base, name: 'Stoper', pos_code: 'CB' }} />);
    expect(cb.match(/İkili mücadele/g)?.length).toBe(2);
  });
});

describe('<Lineup /> — forma numarası kutusu', () => {
  it('fotoğraflı oyuncuda ismin solunda numara; fotoğrafsızda (numara dairede) yok', () => {
    const mk = (id: number, photo: boolean, field: string): SportmonksLineupRow =>
      ({
        id,
        fixture_id: 1,
        player_id: id,
        team_id: 10,
        position_id: 26,
        type_id: 11,
        formation_field: field,
        player_name: `Oyuncu ${id}`,
        jersey_number: id,
        player: { id, display_name: `Oyuncu ${id}`, ...(photo ? { image_path: 'https://cdn.sportmonks.com/p.png' } : {}) },
      }) as unknown as SportmonksLineupRow;
    const data = mapSportmonksLineups({
      id: 1,
      participants: [{ id: 10, name: 'A', meta: { location: 'home' } }],
      lineups: [mk(7, true, '1:1'), mk(8, false, '2:1')],
    } as never);
    const html = renderToStaticMarkup(<Lineup lineups={data} />);
    const chips = [...html.matchAll(/data-testid="player-shirt"[^>]*>(\d+)</g)].map((m) => m[1]);
    expect(chips).toEqual(['7']);
  });
});
