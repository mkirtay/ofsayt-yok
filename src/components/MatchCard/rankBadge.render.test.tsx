/**
 * Maç kartı takım sıra rozeti: ev sahibinde adın solunda, deplasmanda sağında; title/aria "Premier League'de 3. sırada
 * (28 puan)"; tıklanınca puan durumu. Veri yoksa rozet ve yeri yok.
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import MatchCard, { type MatchRankBadges } from '@/components/MatchCard';
import type { Match } from '@/models/liveScore';

const MATCH = {
  id: 19722081,
  status: 'NOT STARTED',
  time: '',
  date: '2026-12-06',
  scheduled: '19:00',
  competition: { id: 8, name: 'Premier League' },
  home: { id: 236, name: 'Brentford' },
  away: { id: 19, name: 'Arsenal' },
} as Match;

const render = (rankBadges?: MatchRankBadges | null) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MatchCard match={MATCH} initialH2h={null} rankBadges={rankBadges} />
    </QueryClientProvider>,
  );

describe('MatchCard — sıra rozeti', () => {
  const html = render({
    leagueHref: '/lig/premier-league',
    home: { name: 'Brentford', rank: 6, points: 20, played: 13 },
    away: { name: 'Arsenal', rank: 1, points: 29, played: 13 },
  });

  it('iki rozet, puan durumuna bağlantı, title/aria-label', () => {
    const badges = [...html.matchAll(/<a [^>]*data-testid="rank-badge"[^>]*>([^<]*)<\/a>/g)];
    expect(badges.map((b) => b[1])).toEqual(['6.', '1.']);
    expect(badges[0]![0]).toContain('href="/lig/premier-league"');
    expect(badges[0]![0]).toContain('title="Premier League&#x27;de 6. sırada (20 puan)"');
    expect(badges[1]![0]).toContain('aria-label="Premier League&#x27;de 1. sırada (29 puan)"');
  });

  it('ev sahibinde adın solunda, deplasmanda sağında (masaüstü); dar ekran için armada ikinci kopya', () => {
    const at = (rank: string) => html.search(new RegExp(`data-testid="rank-badge"[^>]*>${rank.replace('.', '\\.')}<`));
    expect(at('6.')).toBeGreaterThan(0);
    expect(at('6.')).toBeLessThan(html.indexOf('>Brentford<'));
    expect(at('1.')).toBeGreaterThan(html.indexOf('>Arsenal<'));
    // ≤ 479 px: armanın dış köşesindeki kopya (CSS ile biri görünür)
    expect((html.match(/data-testid="rank-badge-logo"/g) ?? []).length).toBe(2);
  });

  it('veri yoksa rozet yok (yer de ayrılmaz)', () => {
    expect(render(null)).not.toContain('rank-badge');
    expect(render(undefined)).not.toContain('rankBadge');
    // Tek taraf tabloda yoksa yalnız diğeri
    const one = render({ leagueHref: null, home: null, away: { name: 'Arsenal', rank: 1, points: 29, played: 13 } });
    expect((one.match(/data-testid="rank-badge"/g) ?? []).length).toBe(1);
  });

  it('takım adı ve logo hâlâ takım sayfasına bağlantı (Tab için tek bağlantı: ad)', () => {
    expect((html.match(/href="\/teams\/236[^"]*"/g) ?? []).length).toBe(2);
    expect(html).toMatch(/<a [^>]*tabindex="-1"[^>]*aria-hidden="true"[^>]*href="\/teams\/236[^"]*"/);
  });
});
