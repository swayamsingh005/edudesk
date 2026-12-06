import { notFound } from 'next/navigation';
import { requireMembership } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabase/server';
import { SiteTemplate, type SiteData, type SiteSection } from '@/components/site-template';

export const metadata = { title: 'Website preview' };

/**
 * The owner's own preview of their institute website — same markup as
 * the public page (SiteTemplate), but read straight from the live
 * tables rather than the public, published-only views. That is the
 * whole point of it: a draft that is not published yet still has to be
 * reviewable, and the public route (/site/[slug]) will correctly 404 on
 * anything unpublished.
 *
 * Deliberately a top-level route (not under /owner/[instituteId]/...):
 * that tree's layout wraps every page in the dashboard shell (sidebar,
 * nav), which this page must not have — it is meant to be embedded in
 * an iframe from the website settings page, as the site itself, nothing
 * else. Access is still owner-only; it is just not nested under that
 * layout.
 */
export default async function WebsitePreviewPage({
  params,
}: {
  params: Promise<{ instituteId: string }>;
}) {
  const { instituteId } = await params;
  await requireMembership(instituteId, 'owner');

  const supabase = await supabaseServer();
  const [{ data: institute }, { data: config }, { data: sections }] = await Promise.all([
    supabase.from('institutes').select('id, slug, name').eq('id', instituteId).maybeSingle(),
    supabase.from('website_configs').select('*').eq('institute_id', instituteId).maybeSingle(),
    supabase
      .from('website_sections')
      .select('kind, title, body, items, sort_order')
      .eq('institute_id', instituteId)
      .eq('is_visible', true)
      .order('sort_order'),
  ]);

  if (!institute || !config) notFound();

  const site: SiteData = {
    institute_id: instituteId,
    slug: institute.slug,
    name: institute.name,
    template: config.template,
    headline: config.headline,
    tagline: config.tagline,
    about: config.about,
    logo_url: config.logo_url,
    hero_image_url: config.hero_image_url,
    primary_color: config.primary_color,
    accent_color: config.accent_color,
    font_choice: config.font_choice,
    contact_phone: config.contact_phone,
    contact_email: config.contact_email,
    address: config.address,
    map_embed_url: config.map_embed_url,
    show_results: config.show_results,
  };

  return (
    <SiteTemplate
      site={site}
      sections={(sections ?? []) as SiteSection[]}
      mode="preview"
    />
  );
}
