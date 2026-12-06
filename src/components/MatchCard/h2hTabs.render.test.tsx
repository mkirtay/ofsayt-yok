/**
 * Karşılaşma geçmişi sekmeleri: "Karşılaşma Geçmişi" | "{Ev} son maçlar" | "{Deplasman} son maçlar". Takım sekmeleri
 * `recent` listesinden (ek istek yok), aynı tablo düzeni; boş liste → "Son maç verisi yok"; paneller üst üste (zıplama yok).
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import MatchCard, { h2hBoxMode } from '@/components/MatchCard';
import type { Head2HeadData, Head2HeadRecentMatch } from '@/services/liveScoreService';
import type { Match } from '@/models/liveScore';

const MATCH = { id: 555, status: 'NOT STARTED', time: '', date: '2026-12-06', scheduled: '19:00', home: { id: 34, name: 'Galatasaray' }, away: { id: 88, name: 'Fenerbahçe' } } as Match;

const r = (id: number, home: [string, string], away: [string, string], score: string, result: 'W' | 'D' | 'L'): Head2HeadRecentMatch => ({
  id: String(id),
  date: '2026-11-29',
  home_id: home[0],
  home_name: home[1],
  away_id: away[0],
  away_name: away[1],
  score,
  ht_score: '1-0',
  status: 'FINISHED',
  result,
});

const GS_RECENT = [r(11, ['34', 'Galatasaray'], ['19', 'Arsenal'], '2-1', 'W'), r(12, ['2', 'Konyaspor'], ['34', 'Galatasaray'], '2-0', 'L')];

function render(data: Partial<Head2HeadData>) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MatchCard
        match={MATCH}
        initialH2h={{ team1: { id: '34', name: 'Galatasaray' }, team2: { id: '88', name: 'Fenerbahçe' }, ...data } as Head2HeadData}
      />
    </QueryClientProvider>,
  );
}

const panel = (html: string, key: string) => {
  const start = html.indexOf(`data-testid="h2h-panel-${key}"`);
  const open = html.lastIndexOf('<div', start);
  const next = html.indexOf('role="tabpanel"', start + 1);
  return html.slice(open, next > 0 ? html.lastIndexOf('<div', next) : undefined);
};

describe('karşılaşma geçmişi sekmeleri', () => {
  const html = render({
    team1: { id: '34', name: 'Galatasaray', overall_form: ['W', 'L'], recent: GS_RECENT },
    team2: { id: '88', name: 'Fenerbahçe', overall_form: [], recent: [] },
    h2h: [{ id: '900', date: '2025-04-01', home_name: 'Fenerbahçe', away_name: 'Galatasaray', score: '0-3', ht_score: '0-1', status: 'FINISHED' }],
  });

  it('üç sekme, adlarıyla; ilki seçili', () => {
    const tabs = [...html.matchAll(/<button[^>]*role="tab"[^>]*>([\s\S]*?)<\/button>/g)];
    expect(tabs).toHaveLength(3);
    expect(tabs[0]![0]).toContain('aria-selected="true"');
    expect(tabs[1]![0]).toContain('aria-selected="false"');
    expect(tabs[1]![1]).toContain('Galatasaray son maçlar');
    expect(tabs[0]![1]).toContain('Karşılıklı'); // dar ekran kısa etiketi
    expect(tabs[1]![1]).toMatch(/aria-hidden="true">GS</); // dar ekran (kısa takım adı)
    expect(tabs[1]![0]).toContain('aria-label="Galatasaray son maçlar"');
    expect(tabs[2]![1]).toContain('Fenerbahçe son maçlar');
    expect(tabs[2]![1]).toMatch(/aria-hidden="true">FB</);
    expect(html).toContain('role="tablist"');
  });

  it('paneller hep çizilir (aynı ızgara hücresi → sekme değişince yükseklik sabit); seçili olmayanlar gizli ve inert', () => {
    expect(panel(html, 'h2h').slice(0, panel(html, 'h2h').indexOf('>'))).not.toContain('aria-hidden');
    expect(panel(html, 'home')).toContain('aria-hidden="true"');
    expect(panel(html, 'home')).toContain('inert');
    expect(panel(html, 'away')).toContain('aria-hidden="true"');
  });

  it('takım sekmesi: aynı tablo sütunları, maç bağlantısı, skor takımın G/B/M renginde, kazanan yeşil', () => {
    const home = panel(html, 'home');
    expect((home.match(/<th[ >]/g) ?? []).length).toBe(5);
    expect(home).toContain('href="/matches/11-galatasaray-arsenal"');
    expect(home).toMatch(/class="[^"]*h2hResultWin[^"]*"[^>]*aria-label="Galibiyet: Galatasaray 2-1 Arsenal"/);
    expect(home).toMatch(/h2hResultLoss/);
    // Kazanan: 1. satırda ev (Galatasaray), 2. satırda ev (Konyaspor) — H2H ile aynı mantık
    expect((home.match(/h2hTdHome[^"]*h2hWinner/g) ?? []).length).toBe(2);
  });

  it('karşılaşma geçmişi: her takımın yanında kendi G/B/M rozeti, skor nötr', () => {
    const h2h = panel(html, 'h2h');
    // Fenerbahçe 0-3 Galatasaray → ev M, deplasman G
    expect(h2h).toMatch(/h2hSideBadge[^"]*h2hResultLoss[^"]*"[^>]*aria-label="Mağlubiyet"[\s\S]*Fenerbahçe[\s\S]*Galatasaray<\/span><span class="[^"]*h2hSideBadge[^"]*h2hResultWin/);
    expect(h2h).not.toMatch(/class="[^"]*h2hResult [^"]*"[^>]*href/);
    expect(h2h).toContain('h2hScoreLink');
  });

  it('boş liste: "Son maç verisi yok"', () => {
    expect(panel(html, 'away')).toContain('Son maç verisi yok.');
  });

  it('karşılaşma yok ama son maçlar var: sekmeler görünür, ilk sekmede "geçmiş yok" notu', () => {
    const h = render({ team1: { id: '34', name: 'GS', overall_form: ['W'], recent: GS_RECENT.slice(0, 1) }, team2: { id: '88', name: 'FB' }, h2h: [] });
    expect(h).toContain('role="tablist"');
    expect(panel(h, 'h2h')).toContain('data-testid="h2h-none"');
  });

  it('hiçbir liste yoksa eski görünüm: sekme yok', () => {
    const h = render({ team1: { id: '34', name: 'GS', overall_form: ['W'] }, team2: { id: '88', name: 'FB', overall_form: [] }, h2h: [] });
    expect(h).not.toContain('role="tablist"');
    expect(h).toContain('data-testid="h2h-none"');
  });
});

describe('h2hBoxMode — yalnız son maçlar varken de ayrılmış kutu korunur', () => {
  it('istemcide gelen tablo (son maçlar dahil) → reserved', () => {
    expect(h2hBoxMode({ pending: false, error: false, reserve: true, expanded: false, hasTeams: true, hasTable: true, hasForm: true })).toBe('reserved');
  });
});
