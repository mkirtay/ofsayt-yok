import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { MatchAnalysisState } from '@/hooks/useMatchAnalysis';
import type { ApiAnalysis, ApiPredictionRecord } from './types';
import { findGamblingTerms } from '@/utils/gamblingTerms';
import { toPublicAnalysis } from '@/utils/analysisScenarios';
import trMatch from '../../../public/locales/tr/match.json';
import enMatch from '../../../public/locales/en/match.json';
import trAi from '../../../public/locales/tr/ai.json';
import enAi from '../../../public/locales/en/ai.json';

vi.mock('@/components/KuralKosesi/DailyFactCard', () => ({ default: () => null }));
vi.mock('next-auth/react', () => ({ useSession: () => ({ status: 'unauthenticated', data: null }) }));

import MatchAnalysis from './index';

const analysis = (over: Partial<ApiAnalysis> = {}): ApiAnalysis =>
  ({
    id: 'a1',
    matchId: '19746609',
    matchStatus: 'PRE',
    homeTeamName: 'Trabzonspor',
    awayTeamName: 'Galatasaray',
    matchPrediction: { home: 30, draw: 25, away: 45, reasoning: 'Form farkı.' },
    scorePrediction: { mostLikely: '1-2', alternatives: [], reasoning: '' },
    goalExpectation: {
      over15: 70, over25: 55, over35: 30, btts: 65, htOver05: 60, htOver15: 40, homeToScore: 75, awayToScore: 80,
      bttsFirstHalf: 20, reasoning: 'İki takım da gol buluyor.',
    },
    bettingTips: [],
    teamAnalyses: {
      home: { narrative: 'n', keyFactors: [], formSummary: '', vsOpponentHistory: '' },
      away: { narrative: 'n', keyFactors: [], formSummary: '', vsOpponentHistory: '' },
    },
    fullReport: null,
    riskLevel: 'medium',
    riskReasoning: 'Dengeli.',
    confidenceScore: 75,
    ...over,
  }) as unknown as ApiAnalysis;

const record = {
  id: 'p1', actualResult: 'HOME', actualScore: '4-0', result1x2Hit: false, scoreExactHit: false, evaluatedAt: '2026-09-19T20:00:00Z',
  extendedHits: { over25Hit: true, bttsHit: false },
} as ApiPredictionRecord;

const render = (a: ApiAnalysis) => {
  const state = {
    analysis: a, predictionRecord: record, serverPhase: 'POST', loading: false, generating: false, error: null,
    credits: 0, unlimited: false, isAuthenticated: false, generate: async () => {},
  } as MatchAnalysisState;
  return renderToStaticMarkup(<MatchAnalysis match={null} state={state} />);
};
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

const scenario = { metric: '3+ gol', probability: 55, confidence: 'medium' as const, reasoning: 'İki takım da son 5 maçta ortalama 3 gol.' };

describe('AI analizi — olasılık senaryoları ve istatistik etiketleri', () => {
  it('karttaki metrikle aynı olaydaki senaryo: yüzde bir kez, gerekçe metriğin altında açılır', () => {
    const html = render(analysis({ scenarios: [scenario] }));
    const t = text(html);
    expect(t).toMatch(/2\.5\+ gol %55 ✓ Doğru Gerekçe İki takım da son 5 maçta/);
    expect(t.match(/%55/g)).toHaveLength(1);
    expect(t).not.toContain('Diğer senaryolar');
    expect(html).toMatch(/<details[^>]*><summary[^>]*>Gerekçe<\/summary>/);
    expect(t).not.toMatch(/Value Bet|Kaçın|Bahis|İddia/);
  });

  it('kartta karşılığı olmayan senaryo "Diğer senaryolar"da yüzdesiyle', () => {
    const t = text(render(analysis({ scenarios: [{ ...scenario, metric: '9+ korner', probability: 48 }] })));
    expect(t).toMatch(/Diğer senaryolar 9\+ korner %48 Gerekçe/);
  });

  it('takım adıyla yazılmış sonuç senaryosu: yüzdesi tekrarlanmaz, gerekçe çubuğun altında', () => {
    const t = text(render(analysis({ scenarios: [{ ...scenario, metric: 'Galatasaray kazanır', probability: 49 }] })));
    expect(t).not.toContain('%49');
    expect(t).toContain('Senaryo gerekçesi: Galatasaray kazanır');
  });

  it('eski kayıt (senaryo yok): özet, 1–X–2 ve gol olasılıkları çizilir; güven puanı gösterilmez', () => {
    const t = text(render(analysis({ scenarios: [] })));
    expect(t).not.toContain('Diğer senaryolar');
    expect(t).toMatch(/%30 Trabzonspor %25 Beraberlik %45 Galatasaray/);
    expect(t).toContain('Gol olasılıkları');
    expect(t).not.toMatch(/Güven|%75 güven/);
  });

  it('çipler, sonuç kartları, isabet satırları ve uyarı istatistik dilinde; bahis terimi yok', () => {
    const t = text(render(analysis({ scenarios: [scenario] })));
    for (const label of ['Beraberlik', '1.5+ gol', 'İki takım da gol atar', 'İlk yarıda gol', 'Trabzonspor gol bulur', 'Maç sonucu', 'Doğru', 'Yanlış', 'Bilgi amaçlı istatistiksel tahmindir; kesin sonuç vaat etmez. 18+']) {
      expect(t).toContain(label);
    }
    expect(t).not.toMatch(/MS [12X]|1X2|Üst [0-9]|[0-9] Üst|KG Var|Tuttu|Tutmadı|Ev Gol Atar/);
    expect(findGamblingTerms(t)).toEqual([]);
  });
});

describe('eski analiz (v2) — okuma anında temizlenmiş metinler', () => {
  it('bahis cümlesi çıkar; boş kalan analist yorumu ve risk metni hiç çizilmez', () => {
    const legacy = toPublicAnalysis({
      ...analysis(),
      modelVersion: 'v2-2026-07-anthropic:claude',
      bettingTips: [{ market: '1X2', pick: '2', confidence: 'medium', reasoning: 'r', valueBet: true, avoid: false }],
      riskReasoning: 'Oranlar düşüyor, para akışı deplasmandan yana.',
      matchPrediction: { home: 30, draw: 25, away: 45, reasoning: 'Deplasman formda, ligde lider ve deplasmanda istikrarlı. Bahislerde deplasman galibiyeti makul.' },
      fullReport: {
        matchSummary: { tempo: 'Tempo yüksek olacak gibi görünüyor, iki takım da hücumcu.', dominantSide: 'Banko kupon maçı.', balanceType: '', homeAwayImpact: '' },
        tacticalAnalysis: undefined,
        heatmapAnalysis: undefined,
        riskFactors: ['Erken gol senaryosu', 'İddia pazarında value var.'],
        analystComment: 'Bahislerde deplasman galibiyeti ve üst gol seçenekleri makul görünüyor.',
      },
    } as never) as unknown as ApiAnalysis;
    const html = render(legacy);
    const t = text(html);
    expect(t).toContain('Deplasman formda, ligde lider ve deplasmanda istikrarlı.');
    expect(t).toContain('Tempo yüksek olacak gibi görünüyor');
    expect(t).toContain('Erken gol senaryosu');
    expect(t).not.toContain('Analist Yorumu');
    expect(html).not.toMatch(/<li><\/li>|<p class="[^"]*"><\/p>/);
    expect(findGamblingTerms(t)).toEqual([]);
  });
});

describe('metin katalogları (TR/EN): AI analizi ve AI İstatistikleri bahis dilinden arınmış', () => {
  it.each([
    ['tr match.analysis', trMatch.analysis],
    ['en match.analysis', enMatch.analysis],
    ['tr ai', trAi],
    ['en ai', enAi],
  ])('%s', (_name, ns) => {
    const all = JSON.stringify(ns);
    expect(findGamblingTerms(all)).toEqual([]);
    expect(all).not.toMatch(/1X2|Üst [0-9]|KG Var|Value Bet|\bBTTS\b|\bOver [0-9]/);
  });
});

describe('misafir, analiz henüz yok (maç öncesi)', () => {
  const state = {
    analysis: null, predictionRecord: null, serverPhase: 'PRE', loading: false, generating: false, error: null,
    credits: 0, unlimited: false, isAuthenticated: false, generate: async () => {},
  } as unknown as MatchAnalysisState;
  const html = renderToStaticMarkup(<MatchAnalysis match={null} state={state} />);
  it('hazırlanmadığını söyler (yayın saati sözü yok); üye ol + giriş + örnek analiz bağlantısı', () => {
    expect(html).toContain('data-testid="analysis-guest-pending"');
    expect(text(html)).toContain('henüz hazırlanmadı');
    expect(text(html)).not.toMatch(/saat önce/);
    expect(html).toContain('href="/auth/signup?src=ai_tab"');
    expect(html).toContain('href="/auth/signin"');
    expect(html).toContain('href="/pricing"');
    expect(findGamblingTerms(text(html))).toEqual([]);
  });
});

describe('misafir, analiz yok, ön üretim planlı', () => {
  const state = {
    analysis: null, predictionRecord: null, serverPhase: 'PRE', loading: false, generating: false, error: null,
    credits: 0, unlimited: false, isAuthenticated: false, scheduled: true, generate: async () => {},
  } as unknown as MatchAnalysisState;
  const html = renderToStaticMarkup(<MatchAnalysis match={null} state={state} />);
  it('yalnız planlıysa yayın saatini söyler', () => {
    expect(text(html)).toContain('yaklaşık 3 saat önce yayınlanacak');
    expect(html).toContain('href="/auth/signup?src=ai_tab"');
  });
});
