/**
 * Gündem "1. sıra" (krediyle sabitleme) arayüzü şimdilik gizli (2026-12-07): trafik az, boş "1. sıra boş" kartı yer kaplıyordu.
 * Trafik artınca `true` yapmak yeter — 1. sıra kartı (ana sayfa paneli + /gundem) ve gönderi kartındaki "Sabitle" düğmesi geri gelir.
 * Arka uç (teklif/settle API'leri, cron) olduğu gibi duruyor.
 */
export const GUNDEM_PIN_VISIBLE = false;
