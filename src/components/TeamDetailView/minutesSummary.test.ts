import { describe, expect, it } from 'vitest';
import { minutesSummary } from './minutesSummary';

describe('minutesSummary', () => {
  it('yarı skorları ve en yoğun dilimler (eşitlikte ilk ikisi)', () => {
    const r = minutesSummary([2, 5, 7, 4, 7, 6], [2, 2, 5, 0, 2, 3]);
    expect(r.firstHalf).toEqual({ scored: 14, conceded: 9 });
    expect(r.secondHalf).toEqual({ scored: 17, conceded: 5 });
    expect(r.peakScored).toEqual(['30-45', '60-75']);
    expect(r.peakConceded).toEqual(['30-45']);
  });

  it('gol yoksa zirve dilimi yok; eksik dizi sıfır sayılır', () => {
    const r = minutesSummary([], [0, 0, 1]);
    expect(r.peakScored).toEqual([]);
    expect(r.peakConceded).toEqual(['30-45']);
    expect(r.firstHalf).toEqual({ scored: 0, conceded: 1 });
  });
});
