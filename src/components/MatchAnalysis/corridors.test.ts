import { describe, expect, it } from 'vitest';
import { corridorsFromText } from './corridors';

describe('AI koridor öngörüsü — metinden', () => {
  it('19746536 metinleri', () => {
    expect(corridorsFromText('Kasımpaşa merkez ve sağ iç koridordan rakip ceza alanına yönelir.')).toEqual([2, 3]);
    expect(corridorsFromText('Göztepe kanat bekleriyle genişleyip merkezde Juan’ı besler.')).toEqual([0, 2, 4]);
  });
  it('yönlü kanat tek taraf; dayanak yoksa boş', () => {
    expect(corridorsFromText('Sol kanattan bindirmelerle oynar')).toEqual([0]);
    expect(corridorsFromText('Topa sahip olmaya çalışır')).toEqual([]);
    expect(corridorsFromText([45, 55, 70])).toEqual([]);
  });
});
