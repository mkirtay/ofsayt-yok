/**
 * "Son 5 Maç" kutuları: son maçlar listesiyle aynı sıra, kutu = maç bağlantısı, erişilebilir ad, kenar kutularda kart
 * ekran içinde; liste yoksa eski davranış (harf, bağlantısız). Etkileşim (hover/odak/dokunma/Esc) tarayıcıda doğrulandı —
 * projede DOM test ortamı (jsdom) yok.
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import MatchCard from '@/components/MatchCard';
import { FORM_CARD_WIDTH, formCardLeft, formShortDate } from './FormPills';
import { formPillOpponent, formPillsWithMatches, overallFormToPills, type FormPillMatch } from '@/utils/matchForm';
import type { Head2HeadData } from '@/services/liveScoreService';
import type { Match } from '@/models/liveScore';

const rm = (id: number, date: string, home: string, away: string, score: string, result: 'W' | 'D' | 'L', extra: Partial<FormPillMatch> = {}): FormPillMatch => ({
  id: String(id),
  date,
  home_id: home === 'Galatasaray' ? '34' : String(900 + id),
  away_id: away === 'Galatasaray' ? '34' : String(900 + id),
  home_name: home,
  away_name: away,
  score,
  result,
  ...extra,
});

// En yeni önce (overall_form ile aynı sıra)
const RECENT: FormPillMatch[] = [
  rm(6, '2026-11-29', 'Galatasaray', 'Arsenal', '2-1', 'W', { competition_id: 2, away_logo: 'https://cdn.sportmonks.com/images/soccer/teams/19/19.png' }),
  rm(5, '2026-11-24', 'Konyaspor', 'Galatasaray', '1-1', 'D', { competition_id: 600 }),
  rm(4, '2026-11-08', 'Galatasaray', 'Göztepe', '0-1', 'L'),
  rm(3, '2026-11-01', 'Rizespor', 'Galatasaray', '0-3', 'W'),
  rm(2, '2026-10-26', 'Galatasaray', 'Alanyaspor', '2-0', 'W'),
  rm(1, '2026-10-20', 'Kasımpaşa', 'Galatasaray', '2-1', 'L'),
];

describe('formPillsWithMatches', () => {
  it('harfler overallFormToPills ile birebir aynı sırada, her kutu kendi maçını taşır', () => {
    const form = RECENT.map((r) => r.result);
    const withMatches = formPillsWithMatches({ overall_form: form, recent: RECENT });
    expect(withMatches.map((p) => p.letter)).toEqual(overallFormToPills(form).map((p) => p.letter));
    // Solda en eski (5. maç), sağda en yeni
    expect(withMatches.map((p) => p.match?.id)).toEqual(['2', '3', '4', '5', '6']);
  });

  it('liste yoksa (eski önbellek / mobil API) harften kutular, maçsız', () => {
    const p = formPillsWithMatches({ overall_form: ['W', 'L'] });
    expect(p.map((x) => x.letter)).toEqual(['M', 'G']);
    expect(p.every((x) => x.match === undefined)).toBe(true);
  });

  it('rakip ve takım açısından skor (kendi golü önde), E/D', () => {
    expect(formPillOpponent(RECENT[0]!, '34')).toMatchObject({ isHome: true, name: 'Arsenal', score: '2-1' });
    expect(formPillOpponent(RECENT[3]!, 34)).toMatchObject({ isHome: false, name: 'Rizespor', score: '3-0' });
  });
});

describe('kart konumu ve tarih', () => {
  it('kenar kutularda kart ekran içinde kalır (375 px)', () => {
    expect(formCardLeft(12, 375)).toBe(8);
    expect(formCardLeft(370, 375)).toBe(375 - FORM_CARD_WIDTH - 8);
    expect(formCardLeft(187, 375)).toBe(187 - FORM_CARD_WIDTH / 2);
    // Çok dar ekranda kart genişliği ekrana sığar
    expect(formCardLeft(100, 200)).toBe(8);
  });

  it('"29 Kas" / "29 Nov"', () => {
    expect(formShortDate('2026-11-29', 'tr')).toBe('29 Kas');
    expect(formShortDate('2026-11-29', 'en')).toBe('29 Nov');
    expect(formShortDate(undefined, 'tr')).toBe('');
  });
});

const MATCH = { id: 19872596, status: 'NOT STARTED', time: '', date: '2026-12-03', scheduled: '19:00', home: { id: 34, name: 'Galatasaray' }, away: { id: 83, name: 'FC Barcelona' } } as Match;

function render(data: unknown) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MatchCard match={MATCH} initialH2h={data as Head2HeadData} />
    </QueryClientProvider>,
  );
}

describe('MatchCard — Son 5 Maç kutuları', () => {
  it('kutu maç sayfasına bağlantı + "Galibiyet: Arsenal 2-1, 29 Kas" erişilebilir adı', () => {
    const html = render({
      team1: { id: '34', name: 'Galatasaray', overall_form: RECENT.map((r) => r.result), recent: RECENT },
      team2: { id: '83', name: 'FC Barcelona', overall_form: ['W'] },
      h2h: [],
    });
    const links = [...html.matchAll(/<a [^>]*data-testid="form-pill-link"[^>]*>/g)].map((m) => m[0]);
    expect(links).toHaveLength(5);
    expect(links[4]).toContain('href="/matches/6-galatasaray-arsenal"');
    expect(links[4]).toContain('aria-label="Galibiyet: Arsenal 2-1, 29 Kas"');
    expect(links[1]).toContain('aria-label="Galibiyet: Rizespor 3-0, 1 Kas"');
    // Deplasman takımının listesi yok → eski harf kutusu, bağlantısız
    expect(html).toContain('title="Galibiyet"');
  });

  it('liste olmayan eski veride kutu sayısı ve harfler aynı (mobil API şekli bozulmadı)', () => {
    const html = render({ team1: { id: '34', name: 'GS', overall_form: ['W', 'D', 'L'] }, team2: { id: '83', name: 'B', overall_form: [] } });
    expect(html).not.toContain('form-pill-link');
    expect((html.match(/title="(Galibiyet|Beraberlik|Mağlubiyet)"/g) ?? []).length).toBe(3);
  });
});
