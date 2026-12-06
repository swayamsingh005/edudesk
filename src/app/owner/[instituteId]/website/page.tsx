import Link from 'next/link';
import { supabaseServer } from '@/lib/supabase/server';
import {
  Panel, PageHead, Field, Input, Select, Textarea, Badge, Notice, EmptyState,
} from '@/components/ui';
import { ActionForm, Submit } from '@/components/action-form';
import { updateWebsiteAction, updateWebsiteSectionAction } from '@/app/actions/owner';
import { label } from '@/lib/format';
import { WebsitePreviewPane } from '@/components/website-preview-pane';

export const metadata = { title: 'Website' };

const TEMPLATES = [
  ['classic_academic', 'Classic academic — dense, information first'],
  ['royal_premium', 'Royal and premium — serif, formal'],
  ['modern_minimal', 'Modern and minimalist — spacious, plain'],
  ['creative_energetic', 'Creative and energetic — bold colour'],
] as const;

export default async function WebsitePage({
  params,
}: {
  params: Promise<{ instituteId: string }>;
}) {
  const { instituteId } = await params;
  const supabase = await supabaseServer();

  const [{ data: config }, { data: sections }, { data: institute }] = await Promise.all([
    supabase.from('website_configs').select('*').eq('institute_id', instituteId).maybeSingle(),
    supabase
      .from('website_sections')
      .select('id, kind, title, body, items, sort_order, is_visible')
      .eq('institute_id', instituteId)
      .order('sort_order'),
    supabase.from('institutes').select('slug, name').eq('id', instituteId).maybeSingle(),
  ]);

  if (!config) {
    return (
      <>
        <PageHead title="Website" />
        <Panel>
          <EmptyState
            title="No website configured yet"
            body="A website is created with the institute. If you are seeing this, ask EduDesk support to set one up."
          />
        </Panel>
      </>
    );
  }

  const c = config as {
    template: string; is_published: boolean; headline: string; tagline: string; about: string;
    contact_phone: string | null; contact_email: string | null; address: string | null;
    primary_color: string; accent_color: string; font_choice: string; show_results: boolean;
  };
  const inst = institute as { slug: string; name: string } | null;
  const sectionRows = (sections ?? []) as {
    id: string; kind: string; title: string; body: string;
    items: { title?: string; detail?: string }[]; sort_order: number; is_visible: boolean;
  }[];

  return (
    <>
      <PageHead
        title="Website"
        description="Your institute's own public page. Only what you enter here is published."
        actions={
          <>
            <Badge tone={c.is_published ? 'good' : 'neutral'}>
              {c.is_published ? 'Published' : 'Not published'}
            </Badge>
            {inst && (
              <Link
                href={`/site/${inst.slug}`}
                className="rounded-[8px] border border-line bg-surface px-3 py-1.5 text-[13.5px] font-medium text-ink hover:bg-canvas"
              >
                Open public page
              </Link>
            )}
          </>
        }
      />

      <div className="mb-5">
        <Notice tone="neutral">
          Nothing about a student ever appears on this page. Student names, attendance, marks and
          fees are not readable by an anonymous visitor at all — the public page can only read the
          fields on this screen.
        </Notice>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_440px]">
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <Panel title="Page content and design">
          <div className="p-5">
            <ActionForm action={updateWebsiteAction}>
              <input type="hidden" name="institute_id" value={instituteId} />

              <Field label="Design">
                <Select name="template" defaultValue={c.template}>
                  {TEMPLATES.map(([value, text]) => (
                    <option key={value} value={value}>
                      {text}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Headline" hint="The first line a visitor reads.">
                <Input name="headline" defaultValue={c.headline} placeholder={inst?.name ?? ''} />
              </Field>

              <Field label="Tagline">
                <Input name="tagline" defaultValue={c.tagline} placeholder="Admissions open for 2026-27" />
              </Field>

              <Field label="About the institute">
                <Textarea
                  name="about"
                  defaultValue={c.about}
                  className="min-h-32"
                  placeholder="Fifteen years of coaching Class 8 to 12 students in science and mathematics, in small batches."
                />
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Contact phone">
                  <Input name="contact_phone" defaultValue={c.contact_phone ?? ''} />
                </Field>
                <Field label="Contact email">
                  <Input name="contact_email" type="email" defaultValue={c.contact_email ?? ''} />
                </Field>
              </div>

              <Field label="Address">
                <Textarea name="address" defaultValue={c.address ?? ''} />
              </Field>

              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Main colour">
                  <Input name="primary_color" type="color" defaultValue={c.primary_color} className="h-10 py-1" />
                </Field>
                <Field label="Accent colour">
                  <Input name="accent_color" type="color" defaultValue={c.accent_color} className="h-10 py-1" />
                </Field>
                <Field label="Typeface">
                  <Select name="font_choice" defaultValue={c.font_choice}>
                    <option value="inter">Sans serif</option>
                    <option value="poppins">Rounded sans</option>
                    <option value="serif">Serif</option>
                    <option value="merriweather">Bookish serif</option>
                  </Select>
                </Field>
              </div>

              <div className="rounded-[8px] border border-line bg-canvas p-3.5">
                <label className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    name="is_published"
                    defaultChecked={c.is_published}
                    className="mt-0.5 h-4 w-4 rounded border-line"
                  />
                  <span className="text-[13.5px] text-ink">
                    Publish this website
                    <span className="mt-0.5 block text-[12.5px] text-muted">
                      While unpublished, the address returns nothing and the enquiry form is closed.
                    </span>
                  </span>
                </label>
              </div>

              <Submit pendingLabel="Saving…">Save website</Submit>
            </ActionForm>
          </div>
        </Panel>

        <div className="space-y-5">
          {sectionRows.map((s) => (
            <Panel
              key={s.id}
              title={label(s.kind)}
              description={
                s.kind === 'courses'
                  ? 'One course per line, as “Name | description”.'
                  : s.kind === 'faculty'
                    ? 'One teacher per line, as “Name | qualification”.'
                    : s.kind === 'testimonials'
                      ? 'One quote per line, as “Person | what they said”.'
                      : undefined
              }
            >
              <div className="p-5">
                <ActionForm action={updateWebsiteSectionAction}>
                  <input type="hidden" name="institute_id" value={instituteId} />
                  <input type="hidden" name="section_id" value={s.id} />
                  <Field label="Heading">
                    <Input name="title" defaultValue={s.title} />
                  </Field>
                  <Field label="Introduction">
                    <Textarea name="body" defaultValue={s.body} />
                  </Field>
                  {['courses', 'faculty', 'testimonials', 'results', 'gallery', 'custom'].includes(
                    s.kind,
                  ) && (
                    <Field label="Items">
                      <Textarea
                        name="items"
                        className="min-h-28 font-mono text-[13px]"
                        defaultValue={(s.items ?? [])
                          .map((i) => [i.title, i.detail].filter(Boolean).join(' | '))
                          .join('\n')}
                        placeholder={
                          s.kind === 'courses'
                            ? 'Class 10 Science | Small batches, weekly tests\nClass 12 Physics | Board and entrance preparation'
                            : 'Name | detail'
                        }
                      />
                    </Field>
                  )}
                  <label className="flex items-center gap-2 text-[13.5px] text-ink">
                    <input
                      type="checkbox"
                      name="is_visible"
                      defaultChecked={s.is_visible}
                      className="h-4 w-4 rounded border-line"
                    />
                    Show this section
                  </label>
                  <Submit variant="secondary" size="sm" pendingLabel="Saving…">
                    Save section
                  </Submit>
                </ActionForm>
              </div>
            </Panel>
          ))}
        </div>
      </div>

        <WebsitePreviewPane instituteId={instituteId} />
      </div>

      <p className="mt-4 text-[13px] text-faint">
        Photograph uploads and a custom domain are not built in Phase 1. Results and achievements
        are only published when you turn that section on, and you are responsible for having the
        consent of the families named.
      </p>
    </>
  );
}
