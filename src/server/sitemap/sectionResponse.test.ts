import { beforeEach, expect, it, vi } from 'vitest';
import { sectionResponse } from './sectionResponse';
import { buildSectionXml } from './sections';

const cache = vi.hoisted(() => new Map<string, unknown>());
vi.mock('@/lib/livescoreCache', () => ({
  readCache: (key: string) => cache.get(key),
  writeCache: (key: string, value: unknown) => cache.set(key, value),
}));
vi.mock('./sections', () => ({ buildSectionXml: vi.fn(), sectionCacheSeconds: () => 86400 }));
beforeEach(() => cache.clear());

it('son başarılı XML boş veya hatalı üretimle değişmez', async () => {
  const xml = '<urlset><url><loc>https://x.test</loc></url></urlset>';
  vi.mocked(buildSectionXml).mockResolvedValueOnce(xml).mockResolvedValueOnce('<urlset/>').mockRejectedValueOnce(Error());
  expect(await sectionResponse('maclar', 0)).toEqual({ xml, status: 200, maxAge: 86400 });
  for (let i = 0; i < 2; i++) expect(await sectionResponse('maclar', 1)).toEqual({ xml, status: 200, maxAge: 60 });
});

it('yedek yoksa kısa 503', async () => {
  vi.mocked(buildSectionXml).mockRejectedValueOnce(Error());
  expect(await sectionResponse('takimlar', 0)).toEqual({ xml: null, status: 503, maxAge: 60 });
});
