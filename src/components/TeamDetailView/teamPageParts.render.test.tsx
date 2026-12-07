import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TeamMatch } from '@/services/sportmonks/teamOverview';
import RecentMatches, { recentOutcome } from './RecentMatches';
import TeamHeaderCard, { type TeamHeaderCardProps } from './TeamHeaderCard';

function match(i: number, over: Partial<TeamMatch> = {}): TeamMatch {
  return {
    id: 1000 + i,
    status: 'FINISHED',
    time: '',
    date: `2026-09-${String(28 - i).padStart(2, '0')}`,
    scheduled: '17:00',
    home: { id: 34, name: 'Galatasaray' },
    away: { id: 100 + i, name: `Rakip ${i}` },
    scores: { score: '2-1', ft_score: '2-1' },
    competition: i === 2 ? { id: 2, name: 'Champions League', logo: 'ucl.png' } : { id: 600, name: 'Super Lig', logo: 'sl.png' },
    ...over,
  } as TeamMatch;
}

const count = (html: string, re: RegExp) => (html.match(re) ?? []).length;

describe('<RecentMatches /> sonuç rozeti', () => {
  it('bitmiş maçta skor sayfa takımının G/B/M renginde; canlı maç ve teamId yoksa rozet yok', () => {
    expect(recentOutcome(match(0), '34')).toBe('W');
    expect(recentOutcome(match(0, { home: { id: 7, name: 'X' }, away: { id: 34, name: 'Galatasaray' } } as Partial<TeamMatch>), '34')).toBe('L');
    expect(recentOutcome(match(0, { scores: { score: '1-1', ft_score: '1-1' } } as Partial<TeamMatch>), '34')).toBe('D');
    expect(recentOutcome(match(0, { status: 'IN PLAY' }), '34')).toBeNull();
    expect(recentOutcome(match(0), undefined)).toBeNull();
    const html = renderToStaticMarkup(
      <RecentMatches matches={[match(0), match(1, { status: 'IN PLAY', time: '53' })]} loading={false} teamId="34" />,
    );
    expect(count(html, /recentScoreWin/g)).toBe(1);
    expect(count(html, /class="[^"]*recentScore[ _]/g)).toBe(1);
  });
});

describe('<RecentMatches />', () => {
  it('ilk 10 satır + "Daha fazla"; bitmiş maçta tarih, satırda turnuva etiketi (aria-label + title)', () => {
    const html = renderToStaticMarkup(<RecentMatches matches={Array.from({ length: 25 }, (_, i) => match(i))} loading={false} />);
    expect(count(html, /href="\/matches\//g)).toBe(10);
    expect(html).toContain('Daha fazla');
    expect(html).toContain('>28.09<');
    expect(html).not.toContain('>MS<');
    expect(html).toMatch(/role="img" aria-label="Champions League" title="Champions League"/);
  });

  it('hizalama: her satır aynı 5 ızgara hücresi (tarih | ev | skor | deplasman | turnuva); uzun etiket ve etiketsiz satırda da', () => {
    const html = renderToStaticMarkup(
      <RecentMatches
        matches={[match(0), match(2), match(3, { competition: undefined })]}
        loading={false}
      />,
    );
    const rows = html.match(/<a class="_matchRow_\w+ _recentRow_\w+"[\s\S]*?<\/a>/g) ?? [];
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      // Satırın ızgara hücreleri sırasıyla (iç içe matchTeamName / matchTeamLogo sayılmaz).
      const cells = [...row.matchAll(/class="_(matchTime|matchTeam|matchScore|recentComp)_[0-9a-f]+["\s]/g)].map((m) => m[1]);
      expect(cells).toEqual(['matchTime', 'matchTeam', 'matchScore', 'matchTeam', 'recentComp']);
    }
    expect(rows[1]).toMatch(/_recentComp_\w+" role="img" aria-label="Champions League" title="Champions League"/);
    expect(rows[2]).toMatch(/_recentComp_\w+" aria-hidden="true"><\/span>/); // etiketsiz satırda da kolon var
  });

  it('sezon ayracı: geçen sezona geçilen yerde "2025-2026 sezonu", ilk sayfa 9 maç + ayraç', () => {
    const cur = Array.from({ length: 7 }, (_, i) => match(i, { season_id: 28203 }));
    const prev = Array.from({ length: 10 }, (_, i) => match(10 + i, { season_id: 25682, date: '2026-05-17' }));
    const html = renderToStaticMarkup(
      <RecentMatches
        matches={[...cur, ...prev]}
        loading={false}
        seasonOf={(m) => (m.season_id === 28203 ? '2026/2027' : '2025/2026')}
        currentSeason="2026/2027"
      />,
    );
    const order = [...html.matchAll(/(href="\/matches\/(\d+)|role="separator")/g)].map((m) => (m[2] ? m[2] : 'AYRAÇ'));
    expect(order.slice(6, 9)).toEqual(['1006', 'AYRAÇ', '1010']);
    expect(order.filter((x) => x !== 'AYRAÇ')).toHaveLength(9);
    expect(html).toContain('aria-label="2025-2026 sezonu"');
    expect(html).toContain('Daha fazla');
  });

  it('10 ya da daha az maçta düğme yok', () => {
    const html = renderToStaticMarkup(<RecentMatches matches={Array.from({ length: 7 }, (_, i) => match(i))} loading={false} />);
    expect(count(html, /href="\/matches\//g)).toBe(7);
    expect(html).not.toContain('Daha fazla');
  });

  it('yüklenirken aynı kutu, 10 iskelet satırı', () => {
    const html = renderToStaticMarkup(<RecentMatches matches={[]} loading />);
    expect(html).toMatch(/class="_recentList_\w+" aria-busy="true"/);
    expect(count(html, /_recentRow_/g)).toBe(10);
  });
});

describe('<TeamHeaderCard />', () => {
  const base: TeamHeaderCardProps = {
    loading: false,
    name: 'Galatasaray',
    logo: 'gs.png',
    standing: { competition: 'Süper Lig', competitionLogo: 'sl.png', rank: 2, points: 13 },
    standingLoading: false,
    next: {
      href: '/matches/19746594-galatasaray-kasimpasa',
      opponent: 'Kasımpaşa',
      day: '9 Ekim Cuma',
      time: '20:00',
      competition: 'Süper Lig',
      countdown: 'Bugün 20:00',
      isHome: true,
    },
    live: null,
    form: [
      { result: 'L', match: match(0) },
      { result: 'W', match: match(1) },
      { result: 'D', match: match(2) },
    ],
    coach: 'Okan Buruk',
    venue: { name: 'Rams Park', city: 'İstanbul' },
    compareOpen: false,
    onToggleCompare: () => {},
  };
  // Sabit yükseklikli satırlar (iskelet ile dolu kart aynı kapları kullanmalı).
  const rows = (html: string) => html.match(/_(nameRow|formRow|note|facts|next)_/g);

  it('iskelet ile dolu kart aynı sabit satırları ve sıradaki maç kutusunu kullanır', () => {
    const loading = renderToStaticMarkup(<TeamHeaderCard {...base} loading form={[]} next={null} />);
    const loaded = renderToStaticMarkup(<TeamHeaderCard {...base} />);
    expect(rows(loading)).toEqual(rows(loaded));
    expect(loaded).toContain('<h1');
    expect(loading).not.toContain('_badgeRow_'); // ad gelmeden rozet çizilmez (yatay kayma olmasın)
  });

  it('identityReady: veri yüklenirken de ad (H1) ve logo çizilir; rozet ve kartın kalanı iskelet (LCP öğesi SSR\'da)', () => {
    const html = renderToStaticMarkup(<TeamHeaderCard {...base} loading identityReady form={[]} next={null} />);
    expect(html).toContain(`>${base.name}</h1>`);
    expect(html).toMatch(/<img[^>]*alt="Galatasaray"[^>]*loading="eager"/);
    expect(html).not.toContain('>13 P<');
    expect(rows(html)).toEqual(rows(renderToStaticMarkup(<TeamHeaderCard {...base} />)));
  });

  it('ad yanında lig rozeti, sıra hapı ve puan; eski metin satırı yok', () => {
    const html = renderToStaticMarkup(<TeamHeaderCard {...base} />);
    expect(html).toContain('Süper Lig');
    expect(html).toMatch(/_rank_\w+"[^>]*>2\.</);
    expect(html).toContain('>13 P<');
    expect(html).not.toContain('2. sıra · 13 puan');
  });

  it('sıradaki maç: maç sayfasına link, "Bugün 20:00", rakip ve iç saha', () => {
    const html = renderToStaticMarkup(<TeamHeaderCard {...base} />);
    expect(html).toContain('href="/matches/19746594-galatasaray-kasimpasa"');
    expect(html).toContain('Bugün 20:00');
    expect(html).toContain('Kasımpaşa');
    expect(html).toContain('İç saha');
    expect(html).toContain('9 Ekim Cuma · 20:00');
  });

  it('canlı maç: kırmızı tonlu kutu, "Canlı · 67\'", skor ve canlı maçın linki', () => {
    const html = renderToStaticMarkup(
      <TeamHeaderCard
        {...base}
        live={{
          href: '/matches/19746594-galatasaray-kasimpasa',
          minute: "67'",
          home: { name: 'Galatasaray' },
          away: { name: 'Kasımpaşa' },
          score: '2-1',
        }}
      />,
    );
    expect(html).toMatch(/class="_next_\w+ _nextLive_\w+"/);
    expect(html).toContain('_liveDot_');
    expect(html).toMatch(/_nextLabel_\w+"><span class="_liveDot_\w+" aria-hidden="true"><\/span>Canlı · 67&#x27;</);
    expect(html).toMatch(/_liveNumbers_\w+">2-1</);
    expect(html).toContain('href="/matches/19746594-galatasaray-kasimpasa"');
    expect(html).not.toContain('Bugün 20:00'); // canlıyken sıradaki maç gösterilmez
  });

  it('form: en yeni solda, en son maç halkalı; harfler ve erişilebilir etiket', () => {
    const html = renderToStaticMarkup(<TeamHeaderCard {...base} />);
    const pills = html.match(/<button[^>]*_pill_[^>]*>[GBM]<\/button>/g) ?? [];
    expect(pills.map((p) => p.slice(-10, -9))).toEqual(['M', 'G', 'B']);
    expect(pills[0]).toContain('_latest_');
    expect(pills[1]).not.toContain('_latest_');
    expect(pills[0]).toMatch(/aria-label="En son maç\. Mağlubiyet: Galatasaray 2-1 Rakip 0, 28\.09\.2026"/);
    expect(html).toContain('Son 3 maç · tüm turnuvalar');
  });

  it('ikonlar aria-hidden; stadyumun şehri title ve aria-label\'da', () => {
    const html = renderToStaticMarkup(<TeamHeaderCard {...base} />);
    expect((html.match(/<svg[^>]*aria-hidden="true"/g) ?? []).length).toBe(2);
    expect(html).toContain('aria-label="Stadyum: Rams Park, İstanbul"');
    expect(html).toContain('title="Rams Park, İstanbul"');
  });

  it('resmî X hesabı: dış bağlantı nofollow + yeni sekme, erişilebilir ad; iskelette ve hesap yokken çizilmez', () => {
    const social = { handle: 'GalatasaraySK', url: 'https://x.com/GalatasaraySK' };
    const html = renderToStaticMarkup(<TeamHeaderCard {...base} social={social} />);
    expect(html).toMatch(/<a href="https:\/\/x\.com\/GalatasaraySK" class="_social_\w+" target="_blank" rel="noopener noreferrer nofollow"/);
    expect(html).toContain('aria-label="Galatasaray resmî X hesabı: @GalatasaraySK (yeni sekmede açılır)"');
    expect(html).toContain('>@GalatasaraySK<');
    // Mutlak konumlu: sabit satır kapları değişmez (CLS).
    expect(rows(html)).toEqual(rows(renderToStaticMarkup(<TeamHeaderCard {...base} />)));
    expect(renderToStaticMarkup(<TeamHeaderCard {...base} social={social} loading />)).not.toContain('x.com');
    expect(renderToStaticMarkup(<TeamHeaderCard {...base} />)).not.toContain('_social_');
  });
});

describe('<SeasonSummaryCard /> ve <TeamScorersCard />', async () => {
  const { default: SeasonSummaryCard } = await import('./SeasonSummaryCard');
  const { default: TeamScorersCard } = await import('./TeamScorersCard');
  const line = { played: 6, won: 4, drawn: 1, lost: 1, goalsFor: 13, goalsAgainst: 10, cleanSheets: 2 };
  const stats = { seasonId: 1, finished: false, total: line, home: line, away: line, scoredByMinute: [], concededByMinute: [] };
  const tabs = [{ key: 'all', label: 'Tümü' }, { key: '28203', label: 'Süper Lig' }];
  const rows = (html: string) => (html.match(/<tr>/g) ?? []).length;

  it('Sezon Özeti: iskelet ve dolu kart aynı satır sayısı ve alt satır', () => {
    const loading = renderToStaticMarkup(<SeasonSummaryCard loading error={false} tabs={tabs} selected="all" onSelect={() => {}} stats={null} />);
    const loaded = renderToStaticMarkup(
      <SeasonSummaryCard loading={false} error={false} tabs={tabs} selected="all" onSelect={() => {}} stats={stats} footer="Süper Lig: 2. sıra" />,
    );
    expect(rows(loading)).toBe(4);
    expect(rows(loaded)).toBe(4);
    expect(loaded).toContain('>13<');
    expect(loaded).toContain('Süper Lig: 2. sıra');
    expect(loading).toMatch(/_summaryFoot_/);
  });

  it('Takım Krallığı: hep 5 satır (boşlar yer tutar)', () => {
    const html = renderToStaticMarkup(
      <TeamScorersCard loading={false} error={false} scope="Tüm turnuvalar" players={[{ playerId: 1, name: 'Osimhen', goals: 6, assists: 2, apps: 6 }]} />,
    );
    expect((html.match(/_scorerRow_/g) ?? []).length).toBe(5);
    expect(html).toContain('href="/players/1"');
    const loading = renderToStaticMarkup(<TeamScorersCard loading error={false} scope="" players={[]} />);
    expect((loading.match(/_scorerRow_/g) ?? []).length).toBe(5);
  });
});

describe('<ScoringMinutesCard /> ve <SidelinedCard />', async () => {
  const { default: ScoringMinutesCard } = await import('./ScoringMinutesCard');
  const { default: SidelinedCard } = await import('./SidelinedCard');

  it('dakika grafiği: 6 dilim kümelenmiş sütun + net fark + yarı özeti, yalnız CSS; iskelette aynı 6 dilim, özet yok', () => {
    const html = renderToStaticMarkup(
      <ScoringMinutesCard loading={false} error={false} scored={[1, 2, 2, 2, 3, 3]} conceded={[1, 1, 2, 1, 3, 2]} scope="Süper Lig" />,
    );
    expect((html.match(/_minutesGroup_/g) ?? []).length).toBe(6);
    expect(html).toContain('height:100%'); // en yüksek dilim
    expect(html).not.toMatch(/<svg|<canvas/);
    expect(html).toContain('1. yarı <b>5–4</b>');
    expect(html).toContain('2. yarı <b>8–6</b>');
    expect(html).toContain('En golcü <b>60-75 · 75-90</b>');
    expect(html).toContain('devre arası');
    expect(html).toContain('data-sign="pos">+1<');
    const loading = renderToStaticMarkup(<ScoringMinutesCard loading error={false} scored={[]} conceded={[]} scope="" />);
    expect((loading.match(/_minutesGroup_/g) ?? []).length).toBe(6);
    expect(loading).not.toContain('1. yarı');
  });

  it('sakat/cezalı: 5 sabit satır, UEFA notu ayrı; 5\'ten fazlasında "Tümü"', () => {
    const p = (id: number, cat: 'injury' | 'suspended') => ({
      playerId: id,
      name: `Oyuncu ${id}`,
      reasons: [{ category: cat, code: cat === 'injury' ? 'MUSCLE_INJURY' : 'RED_CARD_SUSPENSION', name: 'x' }],
      until: '2026-10-14',
    });
    const html = renderToStaticMarkup(
      <SidelinedCard loading={false} error={false} data={{ players: [p(1, 'injury'), p(2, 'suspended')], notInUefaSquad: 6 }} />,
    );
    expect((html.match(/_scorerRow_/g) ?? []).length).toBe(5);
    expect(html).toContain('UEFA kadrosunda değil: 6 oyuncu');
    expect(html).toContain('Kas sakatlığı');
    expect(html).toContain('14.10');
    expect(html).not.toContain('Tümü (');
    const many = renderToStaticMarkup(
      <SidelinedCard loading={false} error={false} data={{ players: [1, 2, 3, 4, 5, 6, 7].map((i) => p(i, 'injury')), notInUefaSquad: 0 }} />,
    );
    expect(many).toContain('Tümü (7)');
    expect((many.match(/href="\/players\//g) ?? []).length).toBe(5);
  });
});

describe('<LoanedPlayers />', async () => {
  const { default: LoanedPlayers } = await import('./LoanedPlayers');
  const loan = (id: number, until?: string) => ({
    id,
    name: `Oyuncu ${id}`,
    detailedPositionId: 151,
    club: { id: 1041, name: 'Rizespor', logo: 'https://cdn.sportmonks.com/images/soccer/teams/17/1041.png' },
    since: '2026-07-19',
    ...(until ? { until } : {}),
  });

  it('satır oyuncu sayfasına gider; kulüp adı + logosu, mevki ve dönüş tarihi', () => {
    const html = renderToStaticMarkup(<LoanedPlayers players={[loan(1, '2027-06-30'), loan(2)]} error={false} onRetry={() => {}} />);
    expect(html).toContain('Kiralıktaki oyuncular (2)');
    expect(count(html, /href="\/players\/\d+"/g)).toBe(2);
    expect(html).toContain('Rizespor');
    expect(count(html, /<img /g)).toBe(2);
    expect(html).toContain('Santrfor');
    expect(html).toContain('Haz 2027');
    expect(html).toContain('title="30.06.2027"');
  });

  it('liste boşken ya da yüklenirken bölüm yok; hata "kiralık yok" sayılmaz', () => {
    expect(renderToStaticMarkup(<LoanedPlayers players={[]} error={false} onRetry={() => {}} />)).toBe('');
    expect(renderToStaticMarkup(<LoanedPlayers players={null} error={false} onRetry={() => {}} />)).toBe('');
    const err = renderToStaticMarkup(<LoanedPlayers players={null} error onRetry={() => {}} />);
    expect(err).toContain('Kiralıktaki oyuncular yüklenemedi.');
    expect(err).toContain('<button');
  });
});

describe('<SeasonProfileCard />', async () => {
  const { default: SeasonProfileCard } = await import('./SeasonProfileCard');
  const { mapTeamSeasonProfiles, seasonProfileMetrics } = await import('@/services/sportmonks/teamSeasonProfile');
  const { findGamblingTerms } = await import('@/utils/gamblingTerms');
  const trTeam = (await import('../../../public/locales/tr/team.json')).default;
  const enTeam = (await import('../../../public/locales/en/team.json')).default;
  const fixture = (await import('@/services/sportmonks/__fixtures__/teamStatistics.profile.gs-2026-10-21.json')).default;
  const sl = mapTeamSeasonProfiles(fixture).find((p) => p.seasonId === 28203)!;
  const cells = (html: string) => (html.match(/_profileCell_/g) ?? []).length;

  it('dolu kart: 5 grafikli hücre + liste hücresi + oyuncu satırı, TR biçimi (ondalık virgül, %60), oyuncu bağlantısı', () => {
    const html = renderToStaticMarkup(
      <SeasonProfileCard loading={false} error={false} metrics={seasonProfileMetrics(sl)} scope="2026/27 · Süper Lig" />,
    );
    expect(cells(html)).toBe(6);
    expect((html.match(/_profileRing_/g) ?? []).length).toBe(2);
    expect(html).toContain('Diğer göstergeler');
    expect(html).toContain('Sezon Profili');
    expect(html).toContain('>%60<');
    expect(html).toContain('>22,4<');
    expect(html).toContain('İsabetli 7,6');
    expect(html).toContain('>42 dk<');
    expect(html).toContain('İç saha 0 · Dep. 1');
    expect(html).toContain('>1/1<');
    expect(html).toContain('Kırmızı kart: 2');
    expect(html).toContain('href="/players/455805"');
    expect(html).toContain('>7,72<');
    expect(html).not.toMatch(/<svg|<canvas/);
  });

  it('iskelet 6 hücre; veri yok/az → kart yok; hata "veri yok" sayılmaz', () => {
    expect(cells(renderToStaticMarkup(<SeasonProfileCard loading error={false} metrics={[]} scope="" />))).toBe(6);
    expect(renderToStaticMarkup(<SeasonProfileCard loading={false} error={false} metrics={[]} scope="" />)).toBe('');
    const two = seasonProfileMetrics(sl).slice(0, 2);
    expect(renderToStaticMarkup(<SeasonProfileCard loading={false} error={false} metrics={two} scope="" />)).toBe('');
    const err = renderToStaticMarkup(<SeasonProfileCard loading={false} error metrics={[]} scope="" />);
    expect(err).toContain('Sezon profili yüklenemedi.');
    expect(cells(err)).toBe(0);
  });

  it('"Tümü"nde oyuncunun turnuvası yazılır', () => {
    const html = renderToStaticMarkup(
      <SeasonProfileCard loading={false} error={false} metrics={seasonProfileMetrics(sl)} scope="" bestPlayerScope="Süper Lig" />,
    );
    expect(html).toContain('Victor Osimhen</a> · Süper Lig');
  });

  it('metinlerde bahis dili yok (TR/EN)', () => {
    const texts = [...Object.values(trTeam.profile), ...Object.values(enTeam.profile)];
    expect(texts.flatMap((s) => findGamblingTerms(s))).toEqual([]);
  });
});
