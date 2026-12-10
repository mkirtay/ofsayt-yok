import { gzipSync, gunzipSync } from 'node:zlib';
import { cacheKeyPrefix } from '@/lib/cacheNamespace';
import { readCache, writeCache } from '@/lib/livescoreCache';
import { buildSectionXml, sectionCacheSeconds, type SitemapSection } from './sections';

export async function sectionResponse(section: SitemapSection, now: number) {
  const key = `${cacheKeyPrefix()}sitemap:last-good:${section}`;
  try {
    const xml = await buildSectionXml(section, now);
    if (!xml.includes('<url>')) throw new Error('Sitemap bölümü boş');
    await writeCache(key, gzipSync(xml).toString('base64'), 30 * 86400);
    return { xml, status: 200, maxAge: sectionCacheSeconds(section) };
  } catch {
    const saved = await readCache(key);
    if (typeof saved === 'string') {
      return { xml: gunzipSync(Buffer.from(saved, 'base64')).toString(), status: 200, maxAge: 60 };
    }
    return { xml: null, status: 503, maxAge: 60 };
  }
}
