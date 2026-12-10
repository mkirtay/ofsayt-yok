import { sectionResponse } from '@/server/sitemap/sectionResponse';
import type { GetServerSideProps } from 'next';
import { SITEMAP_SECTIONS, type SitemapSection } from '@/server/sitemap/sections';

/** Sitemap bölümü: /sitemaps/{ad}.xml (bkz. server/sitemap/sections.ts). CDN'de 1 gün + 1 gün eski kopya (haberler 15 dk). */
export default function SitemapSectionXml() {
  return null;
}

export const getServerSideProps: GetServerSideProps = async ({ params, res }) => {
  const name = String(params?.name ?? '').replace(/\.xml$/, '');
  if (!(SITEMAP_SECTIONS as readonly string[]).includes(name)) return { notFound: true };
  const { xml, status, maxAge } = await sectionResponse(name as SitemapSection, Date.now());
  res.statusCode = status;
  if (status === 503) res.setHeader('Retry-After', String(maxAge));
  res.setHeader('Content-Type', 'text/xml; charset=utf-8');
  res.setHeader('Cache-Control', `public, s-maxage=${maxAge}, stale-while-revalidate=${maxAge}`);
  res.end(xml ?? undefined);
  return { props: {} };
};
