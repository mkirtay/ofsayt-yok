import { describe, expect, it } from 'vitest';
import { SEASON_SITEMAP_LEAGUE_IDS, aiReportMonths, buildIndexXml, buildUrlsetXml, SITEMAP_SECTIONS } from './sections';

describe('sitemap', () => {
  it('dizin bütün bölümleri değişim tarihi uydurmadan listeler', () => {
    const xml = buildIndexXml('https://x.com');
    for (const s of SITEMAP_SECTIONS) expect(xml).toContain(`<loc>https://x.com/sitemaps/${s}.xml</loc>`);
    expect(xml).not.toContain('<lastmod>');
    expect(xml).toContain('<sitemapindex');
  });

  it('urlset: tekrar eden adres bir kez, lastmod / kaçış', () => {
    const xml = buildUrlsetXml([
      { loc: 'https://x.com/a?b=1&c=2', lastmod: '2026-11-01' },
      { loc: 'https://x.com/a?b=1&c=2', lastmod: '2026-11-02' },
    ]);
    expect(xml.match(/<url>/g)).toHaveLength(1);
    expect(xml).toContain('<loc>https://x.com/a?b=1&amp;c=2</loc>');
    expect(xml).toContain('<lastmod>2026-11-01</lastmod>');
  });

  it('AI rapor ayları: 2026-10 → bu ay, yıl geçişi', () => {
    expect(aiReportMonths(Date.parse('2027-01-05T00:00:00Z'))).toEqual(['2026-10', '2026-11', '2026-12', '2027-01']);
  });

  it('sezon maçları kalıcı: Süper Lig, 1. Lig ve Avrupa kupaları (ŞL, AL, Konferans)', () => {
    expect([...SEASON_SITEMAP_LEAGUE_IDS].sort((a, b) => a - b)).toEqual([2, 5, 600, 603, 2286]);
  });
});
