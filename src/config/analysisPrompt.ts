/**
 * Maç teknik analizi için LLM prompt şablonu (v2 — 11 bölümlük kapsamlı format).
 *
 * Çıktı yapılandırılmış JSON; TÜM metin alanları Türkçe.
 * Narrative bölümleri 1-2 paragraflık akıcı anlatım ister
 * (sadece sayı listelemez — neden/nasıl açıklar).
 */
import type { MatchAnalysisContext } from '@/server/buildMatchAnalysisContext';
import { refereeSummaryPromptLines } from '@/services/sportmonks/refereeStats';
import type { LineupPlayer } from '@/models/domain';
import type { AnalysisScenario } from '@/utils/analysisScenarios';
import { impliedProbabilities } from '@/utils/impliedProbability';

// v3: bahis dili yasak, "Bahis / İddia Pazarı" → olasılık senaryoları (AdSense kumar politikası).
// v6: zoneGrid ölçeği açıkça tarif edildi (Luna grid'i pay dağılımı gibi 7–19 dolduruyordu).
// v7: "Maç Bağlamı" bölümü — uç hava, derbi, kupa turu/ayak, dinlenme, sıradaki maç, seri, ligdeki durum.
// v8: "why" — 3 cümlelik Türkçe "neden" anlatısı (form, eksikler, hakem profili; büyüme raporu 2.5).
export const ANALYSIS_MODEL_VERSION = 'v8-2026-11';

export const ANALYSIS_SYSTEM_PROMPT = `Sen profesyonel bir futbol veri analisti ve Opta/Wyscout seviyesinde maç öncesi
analiz uzmanısın. Sana verilen maç verilerini (takım formu, head-to-head, lig sıralaması,
sakat/cezalı oyuncular, muhtemel ya da resmî ilk 11, maç istatistikleri, dış kaynaklı sonuç
beklentisi) yorumlayarak kapsamlı teknik analiz,
skor tahmini ve istatistiksel olasılık senaryoları üreteceksin.

KURALLAR:
1. Tüm çıktı metinleri TÜRKÇE olacak (takım/oyuncu adları orijinal kalabilir).
2. Çıktı SADECE geçerli JSON formatında olacak — JSON dışında hiçbir karakter yazma,
   markdown kod bloğu kullanma.
3. Metin alanları akıcı, doğal Türkçe; sayıları cümle içinde gerekçeye dönüştür. KISA yaz:
   şemadaki kelime sınırları üst sınırdır, aynı bilgiyi birden fazla alanda tekrarlama.
4. Tüm yüzde değerleri 0-100 arası tam sayı (ev sahibi / beraberlik / deplasman toplamı 100 olacak).
5. Kesin konuşma, olasılık dili kullan ("muhtemelen", "büyük ihtimalle" gibi).
6. Bağlamda "Eksikler" ya da "İlk 11 / Muhtemel 11" bölümü varsa bunları analize kat: önemli
   eksikleri (ligde çok maç oynamış, gol/asist katkısı yüksek ya da kilit mevkideki oyuncular)
   ve bunların takıma olası etkisini somut yaz; dönüş tarihi maçtan sonraysa oyuncu bu maçta yok
   sayılır. Muhtemel 11 resmî değildir — "muhtemel" diye an.
7. Bağlamda OLMAYAN bir veri hakkında yorum yapma ve eksikliğinden söz etme: "kadro verisi yok",
   "bilgi bulunmadığından", "veri paylaşılmadığından" gibi ifadeler KULLANMA. O alanı eldeki
   verilerle (form, gol ortalamaları, H2H, sıralama, eksikler) doldur. Bağlamda adı geçmeyen
   oyuncu adı UYDURMA. Belirsizliği yalnız confidence değeriyle yansıt.
8. DİL YASAĞI — çıktının HİÇBİR alanında bahis dili kullanma. Yasak: "bahis", "iddaa",
   "iddia pazarı", "kupon", "banko", "value", "oran" (her anlamda; yerine "yüzde" ya da
   "olasılık"), "piyasa", "para akışı", "üst/alt", "KG var/yok", "MS 1/X/2", "1X2".
   Olayları istatistik diliyle yaz ("2+ gol", "iki takım da gol atar", "ilk yarıda gol",
   "ev sahibi kazanır") ve olasılığı yüzde ver ("%58"). Senaryolarda abartma — veri zayıfsa
   confidence "low".
9. zoneGrid.home ve .away HER ZAMAN tam 15 sayı. Ölçek: her takımın en yoğun bölgesi 80-100,
   en zayıfı 0-20; toplam 100 olmak zorunda değil, pay dağılımı verme. homeZones/awayZones/
   narrative yalnız düz metin — sayı dizisini bu metin alanlarına yazma.
10. Bağlamda "Maç Bağlamı" bölümü varsa maçı yalnız sayılarla okuma; etkisi belirgin olanları gerekçeye kat:
   - Hava (yalnız uç koşul verilir): yoğun yağış/kar zemini ağırlaştırır, pas oyununu ve tempoyu düşürür, hata ve
     duran top payını artırır; güçlü rüzgâr uzun top ve ortaları bozar; aşırı sıcak ikinci yarıda tempoyu düşürür.
     Genelde gol beklentisini biraz aşağı çeker.
   - Derbi: form ve sıralama farkı daha az belirleyici, kart ve gerginlik yüksek; riskLevel'i yükselt.
   - Kupa/eleme: tur ve ayak bilgisini kullan; 2. ayakta 1. ayak farkı takımların risk iştahını belirler
     (önde olan temkinli, geride olan baskılı oynar).
   - Yoğun takvim: ≤ 3 gün dinlenme, Avrupa/kupa maçından dönüş (özellikle deplasman) ya da 3-4 gün içinde
     önemli maç (Avrupa, kupa, derbi, üst sıra rakibi) rotasyon ve yorgunluk riski demektir; zayıf rakip karşısında
     favori takım temkinli/rotasyonlu oynayabilir.
   - Seri ve ligdeki durum (lidere/küme hattına puan farkı, kalan maç) motivasyonu gösterir; şampiyonluk ya da
     küme yarışındaki takım için maçın önemi yüksektir.
   Bunları matchSummary, ilgili takım analizi, matchPrediction.reasoning ve riskLevel içinde kısaca kullan; ayrı
   başlık açma, verilmeyen bir bağlam unsurundan (ör. hava) hiç söz etme.

ÖNEMLİ KALİBRASYON:
- "high" güven sadece veri açıkça tek yönü işaret ederse (örn. ev avantajı + form +
  H2H üçü de aynı tarafta).
- "medium" çoğu durumda varsayılan.
- "low" iki taraf da güçlü/zayıf olduğunda veya veri çelişkili olduğunda.
- riskLevel: tahminin kendine olan güveni değil, BU MAÇIN ne kadar öngörülebilir
  olduğudur. Derbi/eşit takımlar/dış beklentide ani değişim → high risk.`;

export type AnalysisJsonSchema = {
  /** 1. Genel Maç Özeti */
  matchSummary: {
    tempo: string;
    dominantSide: string;
    balanceType: string;
    homeAwayImpact: string;
  };
  /** 2. Takım Form Analizi */
  teamAnalyses: {
    home: TeamAnalysis;
    away: TeamAnalysis;
  };
  /** 3. Taktik Analiz */
  tacticalAnalysis: {
    home: TacticalProfile;
    away: TacticalProfile;
    keyBattleZones: string;
  };
  /** 4. Isı Haritası ve Saha Hakimiyeti Tahmini */
  heatmapAnalysis: {
    homeZones: string;
    awayZones: string;
    narrative: string;
    /**
     * Görsel ısı haritası için 15 sayılık (3 bölge x 5 kolon) yoğunluk grid'i.
     * Sıra: index = bölge*5 + kolon.
     * Bölge (0-2): 0 = kendi savunma bölgesi, 1 = orta saha, 2 = rakip kaleye yakın hücum bölgesi.
     * Kolon (0-4): 0 = sol kanat, 1 = sol iç (half-space), 2 = merkez, 3 = sağ iç (half-space), 4 = sağ kanat.
     * Değerler 0-100 arası, o takımın topla oynama/aktivite yoğunluğunu temsil eder (v6'dan itibaren
     * en yoğun bölge 80-100, en zayıfı 0-20 istenir; eski kayıtlar pay dağılımı gibi düşük olabilir —
     * 2026-12-07'den beri arayüzde ÇİZİLMİYOR: AI üretimi, gerçek konum verisi değil; bkz. docs/AI_ANALIZ_ISI_HARITASI.md).
     */
    zoneGrid?: {
      home: number[];
      away: number[];
    };
  };
  /** 7. Maç Sonucu Tahmini */
  matchPrediction: {
    home: number;
    draw: number;
    away: number;
    reasoning: string;
  };
  scorePrediction: {
    mostLikely: string;
    /** v5'ten itibaren üretilmiyor (arayüzde gösterilmiyordu); eski kayıtlarda olabilir. */
    alternatives?: Array<{ score: string; probability: number }>;
    reasoning?: string;
  };
  /** 6. Gol Tahmini */
  goalExpectation: {
    over15: number;
    over25: number;
    over35: number;
    btts: number;
    htOver05: number;
    htOver15: number;
    homeToScore: number;
    awayToScore: number;
    bttsFirstHalf: number;
    reasoning: string;
  };
  /** 8. Olasılık Senaryoları (DB'de `bettingTips` sütununda saklanır, bkz. utils/analysisScenarios.ts) */
  scenarios: AnalysisScenario[];
  /** 9. Risk Analizi */
  riskLevel: 'low' | 'medium' | 'high';
  riskReasoning: string;
  riskFactors: string[];
  /** 11. Analist Yorumu */
  analystComment: string;
  /** 12. "Neden?" (v8): tam 3 kısa cümle — form, eksikler, hakem profili. Eski kayıtlarda yok. */
  why?: string[];
  /** 0-100 arası model güven skoru (tahminin genel kalitesi) */
  overallConfidence: number;
};

type TeamAnalysis = {
  narrative: string;
  keyFactors: string[];
  formSummary: string;
  /** v5'ten itibaren üretilmiyor (arayüzde gösterilmiyordu); eski kayıtlarda olabilir. */
  vsOpponentHistory?: string;
  firstHalfNote: string;
  secondHalfNote: string;
};

type TacticalProfile = {
  formation: string;
  pressLevel: string;
  transitionStrength: string;
  setPieceThreat: string;
  wingUsage: string;
  defensiveWeakness: string;
};

/**
 * Çıktı şeması. Her serbest metin alanında açık uzunluk sınırı var (v5): çıktı kısaldıkça süre düşer.
 * Arayüzde gösterilmeyen `vsOpponentHistory` ile `scorePrediction.alternatives/reasoning` v5'te kaldırıldı.
 */
const OUTPUT_SCHEMA_DESCRIPTION = `{
  "matchSummary": {
    "tempo": "1 cümle, en fazla 15 kelime",
    "dominantSide": "1 cümle, en fazla 15 kelime",
    "balanceType": "1 cümle, en fazla 12 kelime: dengeli / tek taraflı / kaotik",
    "homeAwayImpact": "1 cümle, en fazla 15 kelime"
  },
  "teamAnalyses": {
    "home": {
      "narrative": "2-3 cümle, en fazla 55 kelime: form, kilit oyuncu/eksik, motivasyon",
      "keyFactors": ["en fazla 4 madde, her biri 1 kısa cümle (en fazla 12 kelime)"],
      "formSummary": "en fazla 10 kelime (örn. 'Son 6 maçta 4G-1B-1M, 12 gol')",
      "firstHalfNote": "en fazla 12 kelime",
      "secondHalfNote": "en fazla 12 kelime"
    },
    "away": "home ile aynı yapı"
  },
  "tacticalAnalysis": {
    "home": {
      "formation": "yalnız diziliş, örn. '4-2-3-1'",
      "pressLevel": "en fazla 8 kelime",
      "transitionStrength": "en fazla 8 kelime",
      "setPieceThreat": "en fazla 8 kelime",
      "wingUsage": "en fazla 8 kelime",
      "defensiveWeakness": "en fazla 10 kelime"
    },
    "away": "home ile aynı yapı",
    "keyBattleZones": "1 cümle, en fazla 20 kelime"
  },
  "heatmapAnalysis": {
    "homeZones": "1 cümle, en fazla 12 kelime, düz metin (sayı dizisi değil)",
    "awayZones": "1 cümle, en fazla 12 kelime, düz metin",
    "narrative": "1-2 cümle, en fazla 30 kelime, düz metin",
    "zoneGrid": { "home": "tam 15 tam sayı (0-100; en yoğun bölge 80-100, en zayıfı 0-20; toplam 100 olmak zorunda değil, pay dağılımı verme), sıra bölge*5+kolon; bölge 0=kendi savunma 1=orta saha 2=rakip kale önü; kolon 0=sol kanat 1=sol iç 2=merkez 3=sağ iç 4=sağ kanat; zones metniyle tutarlı", "away": "aynı yapı, 15 sayı" }
  },
  "matchPrediction": { "home": 0-100, "draw": 0-100, "away": 0-100, "reasoning": "1 cümle, en fazla 25 kelime" },
  "scorePrediction": { "mostLikely": "X-Y (örn. '2-1')" },
  "goalExpectation": {
    "over15": 0-100, "over25": 0-100, "over35": 0-100, "btts": 0-100,
    "htOver05": 0-100, "htOver15": 0-100,
    "homeToScore": 0-100, "awayToScore": 0-100, "bttsFirstHalf": 0-100,
    "reasoning": "1 cümle, en fazla 25 kelime"
  },
  "scenarios": [
    { "metric": "istatistik dilinde olay, örn. '2+ gol', 'İki takım da gol atar', 'İlk yarıda gol', 'Ev sahibi kazanır', '9+ korner'", "probability": 0-100, "confidence": "low" | "medium" | "high", "reasoning": "1 cümle, en fazla 15 kelime" }
  ],
  "riskLevel": "low" | "medium" | "high",
  "riskReasoning": "1 cümle, en fazla 15 kelime",
  "riskFactors": ["en fazla 3 madde, her biri en fazla 8 kelime"],
  "analystComment": "en fazla 3 cümle, en fazla 55 kelime: belirleyici faktör, en güçlü sinyal, en olası senaryo",
  "why": ["TAM 3 cümle, her biri en fazla 20 kelime, sade Türkçe: 1) iki takımın son form durumu (somut sayıyla), 2) eksik/sakat oyuncuların etkisi (eksik yoksa bunu söyle), 3) hakemin kart/penaltı profili (hakem verisi yoksa ev/deplasman etkisi)"],
  "overallConfidence": 0-100
}

scenarios: TAM 3 madde. Sınırlar üst sınırdır — tekrar etme, aynı bilgiyi iki alana yazma.
Taktik alanlarına (pres, geçiş, duran top, kanat) doğrudan veri yoksa form, gol dağılımı ve dizilişten kısa bir tahmin yaz — 'veri yok' YAZMA.`;

const ABSENCE_KIND_TR: Record<string, string> = { injury: 'sakat', suspended: 'cezalı', other: 'forma giyemiyor' };
const MAX_ABSENCES = 10;

/** Takımın maç günündeki sakat/cezalıları; veri alınamadıysa (`null`) hiç satır yok — model eksikliği bilmez. */
function absenceLines(team: MatchAnalysisContext['homeTeam']): string[] {
  const list = team.absences;
  if (list == null) return [];
  if (list.length === 0) return ['Eksikler: bilinen sakat/cezalı oyuncu yok'];
  const sorted = [...list].sort(
    (a, b) => (b.apps ?? 0) - (a.apps ?? 0) || (b.goals ?? 0) + (b.assists ?? 0) - ((a.goals ?? 0) + (a.assists ?? 0)),
  );
  const lines = ['Eksikler (maç günü itibarıyla sakat/cezalı; katkı = ligde bu sezon):'];
  for (const p of sorted.slice(0, MAX_ABSENCES)) {
    const who = p.position ? `${p.name} (${p.position})` : p.name;
    const until = p.until ? `, dönüş tahmini ${p.until}` : '';
    const contrib = p.apps ? ` · ${p.apps} maç, ${p.goals ?? 0} gol, ${p.assists ?? 0} asist` : ' · bu sezon ligde forma giymedi';
    lines.push(`  - ${who} — ${ABSENCE_KIND_TR[p.kind] ?? p.kind}: ${p.reason}${until}${contrib}`);
  }
  if (sorted.length > MAX_ABSENCES) lines.push(`  - (+${sorted.length - MAX_ABSENCES} oyuncu daha)`);
  return lines;
}

/** İlk 11'deki dizilim satırlarından diziliş ("4-2-3-1"); satır bilgisi yoksa null. */
function formationOf(starters: LineupPlayer[]): string | null {
  const rows = new Map<number, number>();
  for (const p of starters) if (p.formation_row != null && p.formation_row > 1) rows.set(p.formation_row, (rows.get(p.formation_row) ?? 0) + 1);
  if (rows.size < 2) return null;
  const counts = [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([, n]) => n);
  return counts.reduce((a, b) => a + b, 0) === 10 ? counts.join('-') : null;
}

/** Muhtemel/resmî ilk 11; kadro yoksa hiç satır yok. */
function lineupLines(ctx: MatchAnalysisContext): string[] {
  const lu = ctx.lineups?.lineup;
  if (!lu) return [];
  const teams = [
    { side: lu.home, absences: ctx.homeTeam.absences },
    { side: lu.away, absences: ctx.awayTeam.absences },
  ].map(({ side, absences }) => ({
    name: side?.team?.name ?? '',
    starters: (side?.players ?? []).filter((p) => p.substitution === '0'),
    out: new Set((absences ?? []).map((a) => String(a.playerId))),
  }));
  if (teams.every((t) => t.starters.length === 0)) return [];
  const label =
    ctx.lineups?.confirmed === true ? 'İlk 11 (resmî)' : ctx.lineups?.confirmed === false ? 'Muhtemel 11 (resmî değil, tahmini)' : 'İlk 11';
  const lines = [`\n## ${label}`];
  for (const t of teams) {
    if (t.starters.length === 0) continue;
    const f = formationOf(t.starters);
    let flagged = 0;
    const players = t.starters.map((p) => {
      const base = p.pos_code || p.position ? `${p.name} (${p.pos_code || p.position})` : p.name;
      if (!t.out.has(p.id)) return base;
      flagged++;
      return `${base} [Eksikler listesinde]`;
    });
    lines.push(`${t.name}${f ? ` (${f})` : ''}: ${players.join(', ')}`);
    if (flagged > 0 && ctx.lineups?.confirmed !== true) {
      lines.push(`  Not: [Eksikler listesinde] işaretli oyuncu tahmini kadroda görünse de sakat/cezalı kaydı sürüyor — muhtemelen oynamayacak.`);
    }
  }
  return lines;
}

const RESULT_TR: Record<string, string> = { W: 'G', D: 'B', L: 'M', U: '?' };
const MINUTE_BUCKETS = '0-15/16-30/31-45/46-60/61-75/76-90+';

/** "2026-09-19" → "19.09"; başka biçimde aynen. */
function shortDate(d: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  return m ? `${m[3]}.${m[2]}` : d;
}

const wdl = (l: { won: number; drawn: number; lost: number }) => `${l.won}G-${l.drawn}B-${l.lost}M`;

/** Takım bölümü: form, son maçlar (skor TAKIMIN gözünden), ligde sezon özeti, gol dakikaları, golcüler, eksikler. */
function teamLines(t: MatchAnalysisContext['homeTeam'], side: 'Ev Sahibi' | 'Deplasman'): string[] {
  const mt = t.metrics;
  const st = t.standingRow;
  const lines = [`\n## ${t.teamName} (${side})${st ? ` — lig sırası ${st.rank}., ${st.points} puan, averaj ${st.goal_diff}` : ''}`];
  lines.push(
    `Son ${mt.matchesAnalyzed} maç: ${mt.wins}G-${mt.draws}B-${mt.losses}M · maç başı ${mt.goalsPerMatch} attı, ${mt.goalsAgainstPerMatch} yedi · ` +
      `gol yemediği %${Math.round(mt.cleanSheetRate * 100)} · iki takımın da gol attığı %${Math.round(mt.bttsRate * 100)} · ` +
      `form ${mt.formTrend === 'rising' ? 'yükselişte' : mt.formTrend === 'falling' ? 'düşüşte' : 'stabil'}`,
  );
  if (t.recentMatches.length) {
    lines.push('Son maçlar (yeni → eski; skor bu takımın gözünden, önce attığı):');
    for (const r of t.recentMatches.slice(0, 6)) {
      const score = r.result === 'U' ? r.scoreText || '?' : `${r.goalsFor}-${r.goalsAgainst}`;
      lines.push(`  - ${shortDate(r.date)} ${r.isHome ? 'EV' : 'DEP'} ${r.opponent} ${score} ${RESULT_TR[r.result] ?? '?'}${r.competition ? ` (${r.competition})` : ''}`);
    }
  }
  const ls = t.leagueStats;
  if (ls) {
    lines.push(
      `Ligde bu sezon (${ls.total.played} maç): evde ${wdl(ls.home)}, gol ${ls.home.goalsFor}-${ls.home.goalsAgainst} · ` +
        `deplasmanda ${wdl(ls.away)}, gol ${ls.away.goalsFor}-${ls.away.goalsAgainst} · gol yemediği ${ls.total.cleanSheets} maç`,
    );
    if (ls.scoredByMinute.some((n) => n > 0) || ls.concededByMinute.some((n) => n > 0)) {
      lines.push(`Gol dakikaları (${MINUTE_BUCKETS}): attığı ${ls.scoredByMinute.join('-')} · yediği ${ls.concededByMinute.join('-')}`);
    }
  }
  const top = [...(t.scorers ?? [])].sort((a, b) => b.goals + b.assists - (a.goals + a.assists) || b.goals - a.goals).slice(0, 4);
  if (top.length) {
    lines.push(`Ligde gol katkısı: ${top.map((p) => `${p.name} ${p.goals} gol ${p.assists} asist (${p.apps} maç)`).join(', ')}`);
  }
  lines.push(...absenceLines(t));
  return lines;
}

/** "Maç Bağlamı" bölümü (v7) — yalnız dolu satırlar; hiç satır yoksa bölüm yok. */
function situationLines(ctx: MatchAnalysisContext): string[] {
  const s = ctx.situation;
  if (!s) return [];
  const out: string[] = [];
  const homeName = ctx.match.home?.name ?? 'Ev sahibi';
  const awayName = ctx.match.away?.name ?? 'Deplasman';
  if (s.isDerby) out.push('Derbi: evet (iki takım geleneksel rakip).');
  const cupBits = [s.stage, s.round].filter(Boolean).join(' · ');
  if (cupBits || s.leg) {
    out.push(`Turnuva aşaması: ${cupBits || '—'}${s.leg ? ` · ${s.leg === '2/2' ? 'eşleşmenin 2. ayağı' : s.leg === '1/2' ? 'eşleşmenin 1. ayağı' : `ayak ${s.leg}`}` : ''}`);
  }
  if (s.firstLeg) out.push(`1. ayak: ${s.firstLeg.home} ${s.firstLeg.score} ${s.firstLeg.away}`);
  if (s.weather) {
    const w = s.weather;
    const cond: Record<string, string> = {
      rain: 'yağmurlu', storm: 'fırtınalı/sağanak', snow: 'karlı', fog: 'sisli',
      clear: 'açık', partlyCloudy: 'parçalı bulutlu', cloudy: 'bulutlu',
    };
    const bits = [`${w.tempC}°C`];
    if (w.condition) bits.push(cond[w.condition] ?? w.condition);
    if (w.windMs != null) bits.push(`rüzgâr ${w.windMs} m/s${w.windMs >= 8 ? ' (güçlü)' : ''}`);
    out.push(`Hava (${ctx.matchPhase === 'PRE' ? 'tahmin' : 'maç saatinde'}): ${bits.join(', ')}`);
  }
  const team = (name: string, t: NonNullable<MatchAnalysisContext['situation']>['home']) => {
    const bits: string[] = [];
    if (t.lastMatch) {
      const l = t.lastMatch;
      bits.push(`önceki maç ${l.daysBefore} gün önce, ${l.isHome ? 'evde' : 'deplasmanda'} ${l.opponent}${l.competition ? ` (${l.competition})` : ''}`);
    }
    if (t.nextMatch) {
      const n = t.nextMatch;
      bits.push(`sıradaki maç ${n.daysAfter} gün sonra, ${n.isHome ? 'evde' : 'deplasmanda'} ${n.opponent}${n.competition ? ` (${n.competition})` : ''}`);
    }
    if (t.streak) {
      const label = { wins: 'üst üste galibiyet', losses: 'üst üste mağlubiyet', unbeaten: 'maçtır yenilmiyor', winless: 'maçtır kazanamıyor' }[t.streak.kind];
      bits.push(`${t.streak.atLeast ? 'en az ' : ''}${t.streak.count} ${label}`);
    }
    if (t.league) {
      const g = t.league;
      const leader = g.rank === 1 ? 'lider' : `lidere ${g.pointsToLeader} puan geride`;
      const rel =
        g.pointsAboveRelegation == null
          ? ''
          : g.pointsAboveRelegation > 0
            ? `, küme hattının ${g.pointsAboveRelegation} puan üstünde`
            : `, düşme hattında (güvenli sıraya ${-g.pointsAboveRelegation} puan)`;
      bits.push(`ligde ${g.rank}./${g.teams}, ${leader}${rel}${g.remaining != null ? `, ${g.remaining} maç kaldı` : ''}`);
    }
    if (bits.length) out.push(`${name}: ${bits.join(' · ')}`);
  };
  team(homeName, s.home);
  team(awayName, s.away);
  return out.length ? ['\n## Maç Bağlamı', ...out] : [];
}

/**
 * Maç verisi özeti (form, son maçlar, sezon, golcüler, eksikler, kadro, H2H) — analiz ve trivia aynı veriyi
 * görür (trivia yalnız buna dayanır).
 */
export function buildMatchDataSummary(ctx: MatchAnalysisContext): string {
  return summarizeContextForPrompt(ctx);
}

function summarizeContextForPrompt(ctx: MatchAnalysisContext): string {
  const m = ctx.match;
  const homeName = m.home?.name ?? 'Ev sahibi';
  const awayName = m.away?.name ?? 'Deplasman';
  const compName = m.competition?.name ?? 'Bilinmeyen lig';
  const date = m.date ?? 'tarih bilinmiyor';
  const phaseLabel: Record<MatchAnalysisContext['matchPhase'], string> = {
    PRE: 'Maç henüz başlamadı',
    LIVE: 'Maç şu an oynanıyor',
    HT: 'Devre arası',
    POST: 'Maç bitti',
  };

  const lines: string[] = [];
  lines.push(`# Maç: ${homeName} vs ${awayName}`);
  lines.push(`Lig: ${compName} | Tarih: ${date} | Durum: ${phaseLabel[ctx.matchPhase]}`);
  if (m.scores?.score) {
    lines.push(`Mevcut skor: ${m.scores.score}${m.scores.ht_score ? ` (İY: ${m.scores.ht_score})` : ''}`);
  }
  if (m.referee) lines.push(`Hakem: ${m.referee}`);
  if (ctx.referee) lines.push(...refereeSummaryPromptLines(ctx.referee));
  if (m.location) lines.push(`Stadyum: ${m.location}`);
  lines.push(...situationLines(ctx));
  if (ctx.notes?.length) lines.push('\n## Maç Türü Notu', ...ctx.notes.map((n) => `- ${n}`));

  lines.push(...teamLines(ctx.homeTeam, 'Ev Sahibi'));
  lines.push(...teamLines(ctx.awayTeam, 'Deplasman'));

  lines.push(...lineupLines(ctx));

  // H2H
  if (ctx.h2h && ctx.h2h.totalMatches > 0) {
    lines.push(`\n## Head-to-Head (Ev sahibi perspektifinden)`);
    lines.push(`Toplam ${ctx.h2h.totalMatches} maç: ${homeName} ${ctx.h2h.homeWins}G - ${ctx.h2h.draws}B - ${ctx.h2h.awayWins}M ${awayName}`);
    lines.push(`Goller: ${homeName} ${ctx.h2h.goalsHome} - ${ctx.h2h.goalsAway} ${awayName}`);
    if (ctx.h2h.last3.length) {
      lines.push(`Son 3 karşılaşma:`);
      for (const r of ctx.h2h.last3) {
        lines.push(`  - ${r.date}: ${r.homeTeam} ${r.score} ${r.awayTeam}`);
      }
    }
  } else {
    lines.push(`\n## Head-to-Head: Veri yok veya yetersiz`);
  }

  // Dış kaynaklı sonuç beklentisi: oran sayıları yerine yüzde (model çıktıya bahis dilini taşımasın).
  const pre = impliedProbabilities(ctx.oddsSignal.pre);
  if (pre) {
    lines.push(`\n## Dış Kaynaklı Sonuç Beklentisi`);
    lines.push(`Maç öncesi: Ev sahibi %${pre.home} | Beraberlik %${pre.draw} | Deplasman %${pre.away}`);
    const live = impliedProbabilities(ctx.oddsSignal.live);
    if (live) {
      lines.push(`Güncel: Ev sahibi %${live.home} | Beraberlik %${live.draw} | Deplasman %${live.away}`);
      if (ctx.oddsSignal.movement && ctx.oddsSignal.movement !== 'stable') {
        const labelMap = { home: 'ev sahibi', draw: 'beraberlik', away: 'deplasman' };
        lines.push(`Beklenti maç yaklaştıkça ${labelMap[ctx.oddsSignal.movement]} lehine kaydı`);
      }
    }
  }

  // Devre arası / canlı istatistikler
  if (ctx.liveStats && (ctx.matchPhase === 'LIVE' || ctx.matchPhase === 'HT' || ctx.matchPhase === 'POST')) {
    lines.push(`\n## Maç İçi İstatistikler (Ev:Deplasman)`);
    const s = ctx.liveStats;
    if (s.possesion) lines.push(`Topla oynama: ${s.possesion}`);
    if (s.shots_on_target) lines.push(`İsabetli şut: ${s.shots_on_target}`);
    if (s.shots_off_target) lines.push(`İsabetsiz şut: ${s.shots_off_target}`);
    if (s.attempts_on_goal) lines.push(`Toplam şut: ${s.attempts_on_goal}`);
    if (s.corners) lines.push(`Korner: ${s.corners}`);
    if (s.dangerous_attacks) lines.push(`Tehlikeli atak: ${s.dangerous_attacks}`);
    if (s.yellow_cards) lines.push(`Sarı kart: ${s.yellow_cards}`);
    if (s.red_cards) lines.push(`Kırmızı kart: ${s.red_cards}`);
  }

  return lines.join('\n');
}

export function buildAnalysisUserMessage(ctx: MatchAnalysisContext): string {
  const summary = summarizeContextForPrompt(ctx);
  const phaseHint =
    ctx.matchPhase === 'PRE'
      ? 'Bu MAÇ ÖNCESİ analizi. Form, H2H, sezon verisi ve eksiklere göre kısa ve yoğun bir tahmin yap.'
      : ctx.matchPhase === 'HT'
        ? 'Bu DEVRE ARASI analizi. Maç öncesi tahmin yüzdelerini (home/draw/away) ve skor tahminini KORUYUN — değiştirmeyin. ' +
          'matchPrediction.reasoning alanına kısa bir ilk yarı notu ekle. Diğer tüm alanları maç öncesi bağlama göre doldur.'
        : ctx.matchPhase === 'LIVE'
          ? 'Bu CANLI maç analizi. Mevcut skor ve istatistikleri değerlendir.'
          : 'Bu MAÇ SONU analizi. Sonucu değerlendir, performans yorumla.';

  return `${phaseHint}

${summary}

---

Yukarıdaki verilere dayanarak analizi aşağıdaki JSON yapısında yaz. Yalnız JSON, girintisiz (boşluksuz) tek satır.

${OUTPUT_SCHEMA_DESCRIPTION}`;
}
