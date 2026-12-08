import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { findGamblingTerms } from '@/utils/gamblingTerms';
import type { ApiAnalysis, ApiPredictionRecord } from './types';
import AnalysisReport from './AnalysisReport';
// Gerçek kayıtlar (API biçimi, toPublicAnalysis çıktısı; 2026-12-07 prod DB'den okundu).
import ref536 from './__fixtures__/analysis-19746536.json';
import fin535 from './__fixtures__/analysis-19746535.json';
import rec535 from './__fixtures__/record-19746535.json';
import v1 from './__fixtures__/analysis-707311.json';
import v5 from './__fixtures__/analysis-19722146.json';

const render = (a: unknown, rec: unknown = null, post = false) =>
  renderToStaticMarkup(<AnalysisReport analysis={a as ApiAnalysis} predictionRecord={rec as ApiPredictionRecord} isPostMatch={post} />);
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

describe('AI analiz okuma görünümü — referans maç 19746536 (Kasımpaşa–Göztepe, maç öncesi)', () => {
  const html = render(ref536);
  const t = text(html);

  it('üstte tek cümle özet, adlı ve yüzdeli 1–X–2, en çok 2 belirleyici faktör', () => {
    expect(t).toMatch(/%45 Kasımpaşa %21 Beraberlik %34 Göztepe/);
    expect(html).toContain('aria-label="Maç sonucu olasılıkları: Kasımpaşa kazanır %45, beraberlik %21, Göztepe kazanır %34"');
    expect(html.match(/<ul class="[^"]*factorList[^"]*">(.*?)<\/ul>/)![1]!.match(/<li>/g)).toHaveLength(2);
  });

  it('%45/%49 tutarsızlığı yok: "Kasımpaşa kazanır" yüzdesi bir kez, senaryo gerekçesi çubuğun altında', () => {
    expect(t).not.toContain('%49');
    expect(t.match(/%45/g)).toHaveLength(1);
    expect(t).toContain('Senaryo gerekçesi: Kasımpaşa kazanır');
  });

  it('güven puanı (tanımsız model alanı) gösterilmez; "Gol beklentisi"/"Isı haritası" yok', () => {
    expect(t).not.toMatch(/Güven|%52/);
    expect(t).not.toMatch(/Gol Beklentisi|Isı Haritası|Saha Hakimiyeti/);
    expect(t).toContain('Gol olasılıkları');
  });

  it('gol olasılıkları grupları; her metrik yüzdesi bir kez', () => {
    expect(t).toMatch(/Toplam gol 1\.5\+ gol %81/);
    expect(t).toContain('İlk yarı');
    expect(t).toMatch(/Takım golleri Kasımpaşa gol bulur Öne çıkan %81 .*Göztepe gol bulur %70/);
    expect(t.match(/%58/g)).toHaveLength(1);
  });

  it('koridor sahası yalnız AI metninden ve "AI taktik öngörüsü" etiketiyle; yoğunluk sayısı yok', () => {
    expect(t).toContain('AI taktik öngörüsü');
    expect(html).toContain('role="img" aria-label="AI taktik öngörüsü — Kasımpaşa hücum koridorları: merkez, sağ iç; Göztepe: sol kanat, merkez, sağ kanat"');
    expect(t).not.toMatch(/\b(88|82)\b/); // zoneGrid sayıları çizilmez
  });

  it('en olası skor başlık satırında, özetten önce', () => {
    expect(t).toMatch(/^\s*AI Maç Analizi En olası skor 2-1 /);
    expect(html).toContain('data-testid="likely-score"');
  });

  it('diziliş "Muhtemel" etiketli; takım detayları açık, gol olasılıklarından önce; riskler hemen altında', () => {
    expect(t).toMatch(/Muhtemel 4-2-3-1/);
    expect(html).not.toMatch(/<summary[^>]*>Takım detayları/);
    const order = ['Takım karşılaştırması', 'Takım detayları', 'Riskler', 'Gol olasılıkları'].map((s) => t.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(findGamblingTerms(t)).toEqual([]);
  });

  it('eski kayıtta teamFacts yok → AI form özeti, kaynağı belirtilerek', () => {
    expect(t).toContain('Son 9 maçta 6G-1B-2M, maç başına 2,22 gol');
    expect(t).toContain("AI'nın maç öncesi veriden yazdığı form özeti.");
  });
});

describe('bitmiş maç 19746535 + değerlendirme kaydı', () => {
  const t = text(render(fin535, rec535, true));
  it('maç öncesi damgası, gerçek skor, isabet satırları; koridor "Maç öncesi öngörü"', () => {
    expect(t).toContain('Maç Öncesi Üretildi');
    expect(t).toMatch(/Skor 2-2/);
    expect(t).toMatch(/Maç sonucu ✗ Yanlış/);
    expect(t).toContain('Maç öncesi öngörü');
    expect(t).not.toContain('AI taktik öngörüsü');
  });
});

describe('eski biçimler', () => {
  it('v1 (707311): eksik gol alanları, taktik ve koridor yok — bozulmadan çizilir', () => {
    const t = text(render(v1, null, true));
    expect(t).toMatch(/%10 Adana 01 %5 Beraberlik %85 Elazigspor/);
    expect(t).not.toContain('İlk yarıda gol');
    expect(t).not.toContain('Hücum koridorları');
    expect(t).not.toContain('NaN');
  });

  it('v5 (19722146): senaryo yüzdeleri kart değerinden', () => {
    const t = text(render(v5, null, true));
    expect(t).toContain('Senaryo gerekçesi: Manchester City kazanır');
    expect(t).not.toContain('NaN');
  });

  it('teamFacts varsa gerçek sayılarla karşılaştırma + veri kapsamı', () => {
    const a = {
      ...ref536,
      fullReport: {
        ...(ref536 as { fullReport: object }).fullReport,
        teamFacts: {
          home: { matches: 9, wins: 6, draws: 1, losses: 2, goalsFor: 20, goalsAgainst: 11, absences: 1, absentNames: ['Ali Yavuz Kol'] },
          away: { matches: 9, wins: 6, draws: 1, losses: 2, goalsFor: 17, goalsAgainst: 10, absences: null, absentNames: [] },
        },
      },
    };
    const h = render(a);
    const t = text(h);
    expect(t).toMatch(/Form G 6 B 1 M 2 son 9 maç G 6 B 1 M 2 son 9 maç/);
    expect(h).toContain('aria-label="6 galibiyet, 1 beraberlik, 2 mağlubiyet"');
    expect(t).toMatch(/Attığı gol 2,22 \/ maç toplam 20 1,89 \/ maç toplam 17/);
    expect(t).toMatch(/Sakat \/ cezalı 1 oyuncu Ali Yavuz Kol Veri alınamadı/);
    expect(t).toContain('Kaynak: son maçlar (tüm turnuvalar)');
  });
});
