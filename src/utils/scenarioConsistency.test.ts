import { describe, expect, it } from 'vitest';
import { calibrateScenarios, scenarioMarket, type CalibrationMap } from './probabilityCalibration';
import { alignScenarios, toPublicAnalysis } from './analysisScenarios';

const teams = { home: 'Kasımpaşa', away: 'Göztepe' };

describe('senaryo ↔ kart metriği eşleşmesi (takım adıyla yazılmış olaylar)', () => {
  it('takım adı + kazanır/gol atar tanınır; koşullu ifade tanınmaz', () => {
    expect(scenarioMarket('Kasımpaşa kazanır', teams)).toBe('home');
    expect(scenarioMarket('GÖZTEPE KAZANIR', teams)).toBe('away');
    expect(scenarioMarket('Göztepe gol atar', teams)).toBe('awayToScore');
    expect(scenarioMarket('Kasımpaşa ilk yarıyı önde kapatır', teams)).toBeNull();
    expect(scenarioMarket('Kasımpaşa kazanır')).toBeNull(); // takım adı verilmezse eski davranış
  });

  it('kayıt anında: tanınan senaryo kalibre + normalize edilmiş kart değerini alır (ortalama yok)', () => {
    const map: CalibrationMap = { version: 't', generatedAt: '', matches: 0, baseRates: {}, curves: {}, global: [[38, 49]] };
    const [s] = calibrateScenarios([{ metric: 'Kasımpaşa kazanır', probability: 38 }], map, {
      teams,
      final: { matchPrediction: { home: 45, draw: 21, away: 34 }, goalExpectation: {} },
    });
    expect(s!.probability).toBe(45);
  });

  it('okuma anında (eski kayıt 19746536): senaryo %49 → kartın %45 değeri, market=home', () => {
    const row = { matchPrediction: { home: 45, draw: 21, away: 34 }, goalExpectation: { over15: 81, btts: 58 } };
    const out = alignScenarios(
      [
        { metric: '2+ gol', probability: 81, confidence: 'medium', reasoning: 'r' },
        { metric: 'Kasımpaşa kazanır', probability: 49, confidence: 'low', reasoning: 'r' },
        { metric: '9+ korner', probability: 52, confidence: 'low', reasoning: 'r' },
      ],
      row,
      teams,
    );
    expect(out.map((s) => [s.market, s.probability])).toEqual([
      ['over15', 81],
      ['home', 45],
      [undefined, 52],
    ]);
  });

  it('toPublicAnalysis takım adlarını satırdan alır', () => {
    const pub = toPublicAnalysis({
      homeTeamName: 'Kasımpaşa',
      awayTeamName: 'Göztepe',
      modelVersion: 'v8-2026-11',
      matchPrediction: { home: 45, draw: 21, away: 34, reasoning: '' },
      goalExpectation: {},
      bettingTips: [{ metric: 'Kasımpaşa kazanır', probability: 49, confidence: 'low', reasoning: 'r' }],
    });
    expect(pub.scenarios[0]).toMatchObject({ market: 'home', probability: 45 });
  });
});
