/**
 * AI analizinin "Olasılık Senaryoları" bölümü. Eskiden "Bahis / İddia Pazarı Analizi" (`bettingTips`: market,
 * pick, valueBet, avoid) idi; AdSense kumar politikası için istatistik diline çekildi.
 *
 * Depolama: DB'de aynı `MatchAnalysis.bettingTips` Json sütunu (migration yok). Yeni kayıtlar senaryo biçiminde
 * (`metric` + `probability`), eskiler bahis biçiminde — biçimden ayırt edilir; eski maddeler hiç gösterilmez/dönmez.
 */
import { sanitizeLegacyAnalysis } from './analysisSanitize';
import type { TopPickKey } from './analysisTopPicks';
import { marketValue, scenarioMarket, type ScenarioTeams } from './probabilityCalibration';

export type ScenarioConfidence = 'low' | 'medium' | 'high';

export type AnalysisScenario = {
  /** İstatistik dilinde olay: "2+ gol", "İki takım da gol atar", "Ev sahibi kazanır"… */
  metric: string;
  /** 0–100 */
  probability: number;
  confidence: ScenarioConfidence;
  reasoning: string;
  /**
   * Senaryonun karttaki karşılığı (ör. "Kasımpaşa kazanır" → `home`). Yalnız API yanıtında (okuma anında türetilir,
   * DB'ye yazılmaz); varsa yüzde kartın o metriğindeki yetkili değerdir ve arayüz yüzdeyi tekrar göstermez.
   */
  market?: TopPickKey;
};

const CONFIDENCES: readonly ScenarioConfidence[] = ['low', 'medium', 'high'];

export function isAnalysisScenario(v: unknown): v is AnalysisScenario {
  if (!v || typeof v !== 'object') return false;
  const s = v as Record<string, unknown>;
  return (
    typeof s.metric === 'string' &&
    s.metric.trim() !== '' &&
    typeof s.probability === 'number' &&
    Number.isFinite(s.probability) &&
    s.probability >= 0 &&
    s.probability <= 100 &&
    CONFIDENCES.includes(s.confidence as ScenarioConfidence) &&
    typeof s.reasoning === 'string'
  );
}

/** Saklı sütundan yalnız senaryo biçimindeki maddeler (eski bahis maddeleri → boş). */
export function scenariosFromStored(stored: unknown): AnalysisScenario[] {
  if (!Array.isArray(stored)) return [];
  return stored.filter(isAnalysisScenario).map((s) => ({ ...s, probability: Math.round(s.probability) }));
}

type ProbRow = { matchPrediction?: unknown; goalExpectation?: unknown };

/**
 * Senaryoyu karttaki metriğe bağlar: aynı olay (koşulsuz "X kazanır", "2+ gol"…) kartın yetkili alanından beslenir
 * (`matchPrediction` / `goalExpectation`). 2026-12-07 öncesi kayıtlarda takım adıyla yazılmış sonuç senaryosu global
 * eğriden geçmişti (Kasımpaşa–Göztepe: ham %38 → kart %45, senaryo %49); burada ortalama/tahmin yok, kart değeri.
 */
export function alignScenarios(scenarios: readonly AnalysisScenario[], row: ProbRow, teams: ScenarioTeams): AnalysisScenario[] {
  const final = {
    matchPrediction: (row.matchPrediction && typeof row.matchPrediction === 'object' ? row.matchPrediction : null) as Record<string, unknown> | null,
    goalExpectation: (row.goalExpectation && typeof row.goalExpectation === 'object' ? row.goalExpectation : null) as Record<string, unknown> | null,
  };
  return scenarios.map((s) => {
    const market = scenarioMarket(s.metric, teams);
    const value = market ? marketValue(final, market) : null;
    return market && value != null ? { ...s, market, probability: value } : s;
  });
}

/**
 * API yanıtı: satır + `scenarios`; `bettingTips` her zaman boş dizi (eski istemciler alanı bekliyorsa kırılmasın,
 * bahis maddeleri dışarı çıkmasın). Eski sürüm analizlerin serbest metinlerinde bahis dili geçen cümleler çıkarılır
 * (bkz. analysisSanitize.ts; DB'ye yazılmaz).
 */
export function toPublicAnalysis<
  T extends { bettingTips?: unknown; modelVersion?: string | null; homeTeamName?: string | null; awayTeamName?: string | null },
>(
  row: T,
): Omit<T, 'bettingTips'> & { bettingTips: never[]; scenarios: AnalysisScenario[] } {
  const clean = sanitizeLegacyAnalysis(row) as T & { fullReport?: unknown };
  // Kalibrasyon iç verisi (ham olasılıklar, tablo sürümü) yanıta çıkmaz; öne çıkan seçim (`topPickKeys`) kalır.
  const fr = clean.fullReport;
  const fullReport =
    fr && typeof fr === 'object' && ('rawProbabilities' in fr || 'calibrationVersion' in fr)
      ? Object.fromEntries(Object.entries(fr).filter(([k]) => k !== 'rawProbabilities' && k !== 'calibrationVersion'))
      : fr;
  return {
    ...clean,
    ...(fr !== undefined ? { fullReport } : {}),
    bettingTips: [],
    scenarios: alignScenarios(scenariosFromStored(row.bettingTips), clean as ProbRow, { home: row.homeTeamName, away: row.awayTeamName }),
  };
}
