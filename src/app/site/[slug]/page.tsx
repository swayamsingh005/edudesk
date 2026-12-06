import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { supabaseServer } from '@/lib/supabase/server';
import { SiteTemplate, type SiteData, type SiteSection } from '@/components/site-template';

/**
 * The personalised institute website.
 *
 * One route, one shared component (SiteTemplate), four designs. The
 * template name, colours, typeface and every piece of copy come from the
 * institute's own website_configs and website_sections rows, so a new
 * customer needs no new code and no separate deployment.
 *
 * It reads `v_public_sites` and `v_public_site_sections` — two views with
 * a fixed column list, filtered to published sites. An anonymous visitor
 * has no read access to any table at all, so there is no path from this
 * page to a student, a mark, an attendance record or a fee.
 */

async function loadSite(slug: string) {
  const supabase = await supabaseServer();
  const [{ data: site }, { data: sections }] = await Promise.all([
    supabase.from('v_public_sites').select('*').eq('slug', slug).maybeSingle(),
    supabase.from('v_public_site_sections').select('*').eq('slug', slug).order('sort_order'),
  ]);
  return {
    site: site as SiteData | null,
    sections: (sections ?? []) as SiteSection[],
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const { site } = await loadSite(slug);
  if (!site) return { title: 'Institute not found' };
  return {
    title: site.name,
    description: site.tagline || site.about.slice(0, 150) || site.name,
    openGraph: { title: site.name, description: site.tagline },
  };
}

export default async function InstituteSitePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { site, sections } = await loadSite(slug);

  if (!site) notFound();

  return <SiteTemplate site={site} sections={sections} mode="public" />;
}
