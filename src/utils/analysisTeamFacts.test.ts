import { describe, expect, it } from 'vitest';
import { buildTeamFacts, readTeamFacts } from './analysisTeamFacts';

const metrics = (n: number) => ({ matchesAnalyzed: n, wins: 6, draws: 1, losses: 2, goalsFor: 20, goalsAgainst: 11 });

describe('takım veri özeti (fullReport.teamFacts)', () => {
  it('sayılar bağlamdan; eksikler en çok oynayana göre en çok 3 ad; null = veri yok', () => {
    const f = buildTeamFacts(
      { metrics: metrics(9), absences: [{ name: 'A', apps: 2 }, { name: 'B', apps: 12 }, { name: 'C', apps: 5 }, { name: 'D' }] },
      { metrics: metrics(9), absences: null },
    )!;
    expect(f.home).toMatchObject({ matches: 9, wins: 6, absences: 4, absentNames: ['B', 'C', 'A'] });
    expect(f.away.absences).toBeNull();
    expect(readTeamFacts(JSON.parse(JSON.stringify(f)))).toEqual(f);
  });

  it('sonuçlu maç yoksa karşılaştırma yok; bozuk/eski kayıt → null', () => {
    expect(buildTeamFacts({ metrics: metrics(0) }, { metrics: metrics(5) })).toBeNull();
    expect(readTeamFacts(undefined)).toBeNull();
    // metrik taşımayan bağlam (ör. eksik bağlam) kaydı düşürmez
    expect(buildTeamFacts({} as never, undefined)).toBeNull();
    expect(readTeamFacts({ home: { matches: '9' }, away: {} })).toBeNull();
  });
});
