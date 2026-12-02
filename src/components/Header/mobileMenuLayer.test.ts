/**
 * Mobil menü katman koruması — "menü açılınca yukarıda yarım görünüyor / sayfa içeriği menünün üstüne çıkıyor" hatası
 * defalarca geri geldi. Kök neden: menü `<header>`'ın içindeydi; header'ın `backdrop-filter` / `transform`'u `fixed`
 * çocuk için kapsayıcı blok + yığın bağlamı kurar → menü header kutusuna hapsolur, z-index'i header'ınkiyle (100) sınırlı.
 *
 * Kalıcı çözüm iki kural; ikisi de burada test edilir:
 *  1. Menü portal ile uygulama köküne çizilir (header'ın içinde DEĞİL).
 *  2. Menünün z-index'i sayfadaki tüm yüzen katmanların üstünde, diyalogların (≥ 1100) altında. Projedeki HER SCSS
 *     taranır: araya (menü ≤ z < 1100) yeni bir katman girerse bu test kırılır — o katmanı ya menünün altına ya da
 *     diyalog bandına taşı.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(__dirname, '../..');
const DIALOG_BAND_MIN = 1100;

const headerTsx = readFileSync(path.join(__dirname, 'index.tsx'), 'utf8');
const headerScss = readFileSync(path.join(__dirname, 'header.module.scss'), 'utf8');

function menuZ(): number {
  const m = /\n\.mobileMenu \{[^}]*?z-index: (\d+);/.exec(headerScss);
  if (!m) throw new Error('.mobileMenu z-index bulunamadı');
  return Number(m[1]);
}

function scssFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) scssFiles(p, out);
    else if (name.endsWith('.scss')) out.push(p);
  }
  return out;
}

describe('mobil menü katmanı', () => {
  it('menü portal ile uygulama köküne çizilir, <header> içinde değil', () => {
    const headerClose = headerTsx.indexOf('</header>');
    const menuAt = headerTsx.indexOf('className={styles.mobileMenu}');
    expect(headerClose).toBeGreaterThan(-1);
    expect(menuAt).toBeGreaterThan(headerClose);
    expect(headerTsx).toMatch(/createPortal\(\s*<div ref=\{menuRef\} className=\{styles\.mobileMenu\}/);
    expect(headerTsx).toMatch(/document\.querySelector\('\[data-app-root\]'\) \?\? document\.body/);
  });

  it('menü ekranın tamamını kaplar (header altından ekranın dibine)', () => {
    expect(headerScss).toMatch(/\n\.mobileMenu \{\s*position: fixed;\s*top: var\(--header-height\);\s*left: 0;\s*right: 0;\s*bottom: 0;/);
  });

  it('menü açıkken gizlenen logo bandı geri gelir', () => {
    expect(headerTsx).toMatch(/setAttribute\('data-mobile-menu-open', ''\)/);
    expect(headerTsx).toMatch(/removeAttribute\('data-mobile-menu-open'\)/);
    expect(headerScss).toMatch(/:global\(html\[data-chrome-hidden\]\[data-mobile-menu-open\]\) \.header \{\s*transform: none;/);
  });

  it('menü z-index: sayfa katmanlarının üstünde, diyalog bandının altında; arada başka katman yok', () => {
    const z = menuZ();
    expect(z).toBeGreaterThan(100); // header
    expect(z).toBeLessThan(DIALOG_BAND_MIN);
    const offenders: string[] = [];
    for (const file of scssFiles(SRC)) {
      const css = readFileSync(file, 'utf8');
      for (const m of css.matchAll(/z-index:\s*(\d+)/g)) {
        const v = Number(m[1]);
        const isMenu = file.endsWith(path.join('Header', 'header.module.scss')) && v === z;
        if (!isMenu && v >= z && v < DIALOG_BAND_MIN) offenders.push(`${path.relative(SRC, file)}: z-index ${v}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
