# AI Analiz — "Isı Haritası & Saha Hakimiyeti" veri denetimi (2026-12-07)

## Sonuç

Eski bileşendeki renk yoğunluğu **tamamen AI üretimiydi**; Sportmonks'tan, geçmiş maç agregasyonundan ya da sabit bir
yedekten gelmiyordu. Karşılaştırılabilir gerçek konum verisi olmadığı için sayısal yoğunluk katmanı kaldırıldı. Yerine
AI'nın maç öncesi analizde yazdığı koridor cümlesinden (`homeZones` / `awayZones`) türetilen "Hücum koridorları" sahası
geldi: "AI taktik öngörüsü" etiketli, yalnız ok + koridor, ölçek/yoğunluk yok; maç bitince "Maç öncesi öngörü".
Metinde koridor adı yoksa saha çizilmez.

## Eski veri akışı (kanıt)

| Adım | Yer |
|---|---|
| Model çıktısı: `heatmapAnalysis.zoneGrid.{home,away}` (15 tam sayı, bölge*5+kolon) | `src/config/analysisPrompt.ts` kural 9 + `OUTPUT_SCHEMA_DESCRIPTION`; katı şema `src/config/analysisJsonSchema.ts` (`grid`) |
| Üretim | `src/services/aiAnalysisService.ts` (OpenAI, `ANALYSIS_RESPONSE_FORMAT`) — bağlamda konum verisi YOK (`buildMatchAnalysisContext.ts`: form, H2H, sıralama, eksikler, hakem, hava) |
| Kayıt | `src/server/saveMatchAnalysis.ts` → `MatchAnalysis.fullReport.heatmapAnalysis` |
| API | `toPublicAnalysis` (`src/utils/analysisScenarios.ts`) alanı aynen geçirir |
| Çizim | silinen `src/components/MatchAnalysis/HeatmapPitch.tsx` + `heatmapScale.ts` (iki takımın gridi ortak min–max ile göreli ölçek) |

Referans maç 19746536 kaydı (`createdAt` 2026-12-07T07:28:58Z, `v8-2026-11-openai:gpt-6-luna`): ev sahibi grid
`[12,25,30,35,18, 20,38,48,55,32, 28,55,88,72,45]`. Deplasman metni "kanat bekleriyle genişleyip merkezde Juan'ı besler"
derken grid hücum satırında kanatları en zayıf veriyor (35/55) → grid metinle bile tutarsız; koridorlar bu yüzden
metinden türetilir (`src/components/MatchAnalysis/corridors.ts`).

## Sportmonks gerçek payload kontrolü

Kontrol zamanı: **2026-12-07 07:39 UTC**, aktif anahtar (`SPORTMONKS_API_KEY`), 3 istek.

| Fixture | Durum | İstek | Sonuç |
|---|---|---|---|
| 19746536 Kasımpaşa–Göztepe (referans) | NS, başlama 2026-12-07 17:00 UTC | `fixtures/19746536?include=state` | Maç oynanmadı → maç sonrası kontrol **bekliyor** |
| 19746535 İstanbul Başakşehir–Fenerbahçe (Süper Lig, 2026-12-05, FT 2-2) | bitmiş | `fixtures/19746535?include=events.type;ballCoordinates;statistics.type;lineups.details.type` | aşağıda |
| — | — | `my/enrichments` | konumla ilgili tek erişim: "Access Ball Coordinates" |

19746535'te bulunan konumsal veri:

- `ballcoordinates`: 690 örnek `{period_id, timer, x, y}` (x, y ∈ 0–1). **Topun** konumu; takım, oyuncu, topa sahip olma
  bilgisi ve hücum yönü yok. Önceki ölçümler (2026-10-22, 7 maç, 4 lig): dakikalarca donuk, gol/korner anlarıyla
  şanstan kötü örtüşüyor → güvenilmez.
- `events`: 20 olay (GOAL, OWNGOAL, MISSED_PENALTY, SUBSTITUTION, VAR, YELLOWCARD) — koordinat alanı yok.
- `statistics`: yalnız sayımlar (`SHOTS_INSIDEBOX`, `SHOTS_OUTSIDEBOX`, `BALL_POSSESSION`, `DANGEROUS_ATTACKS`…) —
  şut koordinatı yok, bu yüzden "Şut haritası" da çıkarılamaz.
- `lineups.details`: oyuncu başı sayımlar (`TOUCHES`, `SHOTS_TOTAL`…) — konum yok.
- Kapalı (403): xG / pressure eklentileri.

Dokümantasyonda geçen ama bu hesapta takıma bağlı konum vermeyen kaynaklar: ball coordinates (yalnız top), xG (kapalı).

## Karar

- Tahmin (AI grid) ile gerçekleşen karşılaştırılamaz: aynı metrik (takıma bağlı aktivite yoğunluğu), bölgeler ve hücum
  yönü gerçek veride yok. Eşleştirme yapılmadı.
- Sayısal yoğunluk katmanı kaldırıldı; "Isı Haritası & Saha Hakimiyeti" adı kullanılmıyor.
- `zoneGrid` üretimde ve kayıtta duruyor (prompt sözleşmesi değişmedi); arayüz kullanmıyor.

## Bekleyen kontrol

19746536 bittikten sonra (2026-12-07 ~19:00 UTC sonrası) aynı istekle `ballcoordinates` / olay / istatistik kapsamına
bakılmalı; beklenen sonuç 19746535 ile aynı (takıma bağlı konum yok).
