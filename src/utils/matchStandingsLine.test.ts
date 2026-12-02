import { describe, expect, it } from 'vitest';
import { pickStandings, standingsBadgeEligible, standingsSentence, withLocative } from './matchStandingsLine';

const row = (id: number, rank: number, points: number) => ({ rank, points, matches: 12, goal_diff: 0, won: 0, drawn: 0, lost: 0, team: { id, name: `T${id}` } });

describe('matchStandingsLine', () => {
  it('iki takım aynı tabloda: sıraya göre cümle', () => {
    const p = pickStandings([{ rows: [row(1, 9, 16), row(2, 6, 19)] }], { id: 1, name: 'Gaziantep F.K.' }, { id: 2, name: 'Kasımpaşa' })!;
    expect(standingsSentence({ leagueName: 'Süper Lig', leagueHref: '/lig/super-lig', ...p })).toBe(
      'Güncel Süper Lig puan durumunda Kasımpaşa 6. sırada (19 puan, 12 maç), Gaziantep F.K. 9. sırada (16 puan, 12 maç).',
    );
  });
  it('gruplu turnuva: ikisini birlikte içeren grup seçilir; tek takım bulunursa yalnız o', () => {
    const p = pickStandings([{ rows: [row(1, 1, 9)] }, { rows: [row(1, 2, 7), row(2, 3, 5)] }], { id: 1, name: 'A' }, { id: 2, name: 'B' })!;
    expect(p.home!.rank).toBe(2);
    const only = pickStandings([{ rows: [row(1, 1, 9)] }], { id: 1, name: 'A' }, { id: 3, name: 'C' })!;
    expect(standingsSentence({ leagueName: 'X', leagueHref: null, ...only })).toBe('Güncel X puan durumunda A 1. sırada (9 puan, 12 maç).');
    expect(pickStandings([{ rows: [row(5, 1, 1)] }], { id: 1, name: 'A' }, { id: 2, name: 'B' })).toBeNull();
  });
});


describe('standingsBadgeEligible — sıra yalnız maçın kendi turnuva tablosundan', () => {
  const lig = (id: number, extra: Record<string, unknown> = {}) => ({ id: 1, competition: { id, is_league: true, is_cup: false }, ...extra });
  const kupa = (id: number, extra: Record<string, unknown> = {}) => ({ id: 1, competition: { id, is_league: false, is_cup: true }, ...extra });

  it('lig maçı (normal sezon): evet', () => {
    expect(standingsBadgeEligible(lig(600, { stage: 'Regular Season' }))).toBe(true);
    expect(standingsBadgeEligible(lig(8))).toBe(true);
  });

  it('UEFA lig / grup aşaması: evet; eleme turları: hayır', () => {
    expect(standingsBadgeEligible(kupa(2, { stage: 'League Stage' }))).toBe(true);
    expect(standingsBadgeEligible(kupa(5, { stage: 'Group Stage' }))).toBe(true);
    for (const stage of ['Knockout Round Play-offs', '8th Finals', 'Quarter-finals', 'Semi-finals', 'Final', '3rd Qualifying Round', 'Play-offs']) {
      expect(standingsBadgeEligible(kupa(2, { stage }))).toBe(false);
    }
  });

  it('ulusal kupa (grup aşaması olsa bile), Süper Kupa, milli maç: hayır', () => {
    expect(standingsBadgeEligible(kupa(606, { stage: 'Group Stage' }))).toBe(false); // Türkiye Kupası
    expect(standingsBadgeEligible(lig(606))).toBe(false); // sub_type bilinmese de id listesinden
    expect(standingsBadgeEligible(kupa(24, { stage: '3rd Round' }))).toBe(false); // FA Cup (plan dışı, sub_type cup)
    expect(standingsBadgeEligible(kupa(1328))).toBe(false);
    expect(standingsBadgeEligible({ id: 2001528905, competition: { id: 2000000010, is_cup: true } })).toBe(false);
    expect(standingsBadgeEligible({ id: 1, competition: null })).toBe(false);
  });

  it('lig içi play-off aşaması: hayır', () => {
    expect(standingsBadgeEligible(lig(9, { stage: 'Play-offs' }))).toBe(false);
  });
});

describe('withLocative — "Premier League\'de 3. sırada"', () => {
  it.each([
    ['Süper Lig', "Süper Lig'de"],
    ['Premier League', "Premier League'de"],
    ['La Liga', "La Liga'da"],
    ['Bundesliga', "Bundesliga'da"],
    ['Serie A', "Serie A'da"],
    ['Ligue 1', "Ligue 1'de"],
    ['Şampiyonlar Ligi', "Şampiyonlar Ligi'nde"],
    ['Avrupa Ligi', "Avrupa Ligi'nde"],
    ['Championship', "Championship'te"],
    ['Eredivisie', "Eredivisie'de"],
    ['1. Lig', "1. Lig'de"],
    ['2. Lig Kırmızı', "2. Lig Kırmızı'da"],
  ])('%s → %s', (name, expected) => {
    expect(withLocative(name)).toBe(expected);
  });
});
