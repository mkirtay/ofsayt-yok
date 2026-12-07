/**
 * "AI taktik öngörüsü" — hücum koridorları. Kaynak: analizin `heatmapAnalysis.homeZones / awayZones` metni (AI'nın
 * maç öncesi yazdığı koridor cümlesi). Sayısal `zoneGrid` kullanılmaz: o da AI üretimi, gerçek konum verisi değil ve
 * referans maçta metinle çelişiyor (Göztepe "kanat bekleriyle genişler" derken grid kanatları en zayıf veriyor).
 * Sportmonks'ta takıma bağlı konum verisi yok (yalnız sahipsiz, güvenilmez `ballCoordinates`; bkz.
 * docs/AI_ANALIZ_ISI_HARITASI.md). Metinde koridor adı geçmiyorsa → koridor yok → saha çizilmez.
 */

export type Lane = 0 | 1 | 2 | 3 | 4; // 0 sol kanat … 4 sağ kanat (takımın kendi hücum yönüne göre)

const RULES: ReadonlyArray<[RegExp, Lane[]]> = [
  [/sol\s+kanat|sol\s+bek|sol\s+çizgi/, [0]],
  [/sağ\s+kanat|sağ\s+bek|sağ\s+çizgi/, [4]],
  [/sol\s+iç|sol\s+yarı\s*alan/, [1]],
  [/sağ\s+iç|sağ\s+yarı\s*alan/, [3]],
  [/merkez|orta\s+koridor|ortadan|göbek/, [2]],
];
/** Yönsüz kanat/genişlik ifadesi ("kanatlardan", "kanat bekleriyle genişler") → iki kanat. */
const GENERIC_WIDE = /kanat|genişlik|genişle|geniş\s+alan|çizgiye/;
const SIDED_WIDE = /(sol|sağ)\s+(kanat|bek|çizgi)/;

/** Metinden koridorlar (soldan sağa sıralı); tanınmazsa boş dizi. */
export function corridorsFromText(text: unknown): Lane[] {
  if (typeof text !== 'string' || !text.trim()) return [];
  const m = text.toLocaleLowerCase('tr-TR');
  const lanes = new Set<Lane>();
  for (const [re, ls] of RULES) if (re.test(m)) ls.forEach((l) => lanes.add(l));
  if (GENERIC_WIDE.test(m) && !SIDED_WIDE.test(m)) {
    lanes.add(0);
    lanes.add(4);
  }
  return [...lanes].sort((a, b) => a - b);
}
