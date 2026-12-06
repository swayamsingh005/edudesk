import Link from 'next/link';
import { ActionForm, Submit } from '@/components/action-form';
import { submitEnquiryAction } from '@/app/actions/public';
import { TEMPLATES, type TemplateKey } from '@/lib/templates';

/**
 * The institute website, rendered once and shared by two callers:
 *   - /site/[slug] — the real public page, published visitors reach
 *   - the owner's website-settings preview — same markup, same data
 *     shape, read directly from website_configs/_sections instead of
 *     the public views, so a draft renders before it is ever published
 *
 * Keeping one component means a preview that looks right is a page that
 * looks right — there is no second copy of this markup to drift from it.
 */

export interface SiteData {
  institute_id: string;
  slug: string;
  name: string;
  template: string;
  headline: string;
  tagline: string;
  about: string;
  logo_url: string | null;
  hero_image_url: string | null;
  primary_color: string;
  accent_color: string;
  font_choice: string;
  contact_phone: string | null;
  contact_email: string | null;
  address: string | null;
  map_embed_url: string | null;
  show_results: boolean;
}

export interface SiteSection {
  kind: string;
  title: string;
  body: string;
  items: { title?: string; detail?: string }[];
  sort_order: number;
}

export function SiteTemplate({
  site,
  sections,
  mode,
}: {
  site: SiteData;
  sections: SiteSection[];
  /** 'public': the real page, with a working enquiry form.
   *  'preview': the owner viewing their own draft — the form is shown
   *  but does not submit, so clicking around doesn't create real
   *  enquiries in the institute's own pipeline. */
  mode: 'public' | 'preview';
}) {
  const key: TemplateKey = (
    Object.keys(TEMPLATES) as TemplateKey[]
  ).includes(site.template as TemplateKey)
    ? (site.template as TemplateKey)
    : 'classic_academic';
  const t = TEMPLATES[key];

  const visible = sections.filter(
    (s) => s.kind !== 'results' || site.show_results,
  );
  const find = (kind: string) => visible.find((s) => s.kind === kind);
  const about = find('about');
  const courses = find('courses');
  const faculty = find('faculty');
  const testimonials = find('testimonials');
  const results = find('results');

  const enquiryFields = (
    <>
      <input type="hidden" name="institute_id" value={site.institute_id} />
      <input type="hidden" name="slug" value={site.slug} />
      <label className="block">
        <span className={t.fieldLabel}>Student&apos;s name</span>
        <input name="student_name" required className={t.input} disabled={mode === 'preview'} />
      </label>
      <label className="block">
        <span className={t.fieldLabel}>Parent&apos;s name</span>
        <input name="guardian_name" className={t.input} disabled={mode === 'preview'} />
      </label>
      <label className="block">
        <span className={t.fieldLabel}>Phone number</span>
        <input name="phone" className={t.input} disabled={mode === 'preview'} />
      </label>
      <label className="block">
        <span className={t.fieldLabel}>Class</span>
        <input name="class_level" placeholder="Class 10" className={t.input} disabled={mode === 'preview'} />
      </label>
      <label className="block">
        <span className={t.fieldLabel}>What are you interested in?</span>
        <textarea name="interested_in" rows={3} className={t.input} disabled={mode === 'preview'} />
      </label>
    </>
  );

  return (
    <div
      className={t.root}
      style={
        {
          '--site-primary': site.primary_color,
          '--site-accent': site.accent_color,
          fontFamily: t.fontStack(site.font_choice),
        } as React.CSSProperties
      }
    >
      {mode === 'preview' && (
        <div className="sticky top-0 z-50 bg-ink px-4 py-2 text-center text-[12.5px] font-medium text-white">
          Preview only — this is not the published page, and the enquiry form here does not send
        </div>
      )}

      <header className={t.header}>
        <div className={t.container}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className={t.wordmark}>{site.name}</p>
            <nav className="flex items-center gap-5 text-[14px]">
              {courses && <a href="#courses" className={t.navLink}>Courses</a>}
              {faculty && <a href="#faculty" className={t.navLink}>Faculty</a>}
              <a href="#enquire" className={t.navLink}>Admissions</a>
              <Link href="/login" className={t.portalLink}>
                Parent &amp; teacher login
              </Link>
            </nav>
          </div>
        </div>
      </header>

      <section className={t.hero}>
        <div className={t.container}>
          <h1 className={t.heroTitle}>{site.headline || site.name}</h1>
          {site.tagline && <p className={t.heroTagline}>{site.tagline}</p>}
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <a href="#enquire" className={t.cta}>
              Enquire about admission
            </a>
            {site.contact_phone && (
              <a href={`tel:${site.contact_phone}`} className={t.ctaSecondary}>
                Call {site.contact_phone}
              </a>
            )}
          </div>
        </div>
      </section>

      {(about?.body || site.about) && (
        <section className={t.section}>
          <div className={t.container}>
            <h2 className={t.sectionTitle}>{about?.title || 'About us'}</h2>
            <p className={t.prose}>{about?.body || site.about}</p>
          </div>
        </section>
      )}

      {courses && (courses.items.length > 0 || courses.body) && (
        <section id="courses" className={t.sectionAlt}>
          <div className={t.container}>
            <h2 className={t.sectionTitle}>{courses.title || 'Our courses'}</h2>
            {courses.body && <p className={t.prose}>{courses.body}</p>}
            {courses.items.length > 0 && (
              <div className={t.grid}>
                {courses.items.map((item, i) => (
                  <article key={i} className={t.card}>
                    <h3 className={t.cardTitle}>{item.title}</h3>
                    {item.detail && <p className={t.cardBody}>{item.detail}</p>}
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {faculty && faculty.items.length > 0 && (
        <section id="faculty" className={t.section}>
          <div className={t.container}>
            <h2 className={t.sectionTitle}>{faculty.title || 'Our faculty'}</h2>
            {faculty.body && <p className={t.prose}>{faculty.body}</p>}
            <div className={t.grid}>
              {faculty.items.map((item, i) => (
                <article key={i} className={t.card}>
                  <h3 className={t.cardTitle}>{item.title}</h3>
                  {item.detail && <p className={t.cardBody}>{item.detail}</p>}
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {results && results.items.length > 0 && (
        <section className={t.sectionAlt}>
          <div className={t.container}>
            <h2 className={t.sectionTitle}>{results.title || 'Results and achievements'}</h2>
            {results.body && <p className={t.prose}>{results.body}</p>}
            <div className={t.grid}>
              {results.items.map((item, i) => (
                <article key={i} className={t.card}>
                  <h3 className={t.cardTitle}>{item.title}</h3>
                  {item.detail && <p className={t.cardBody}>{item.detail}</p>}
                </article>
              ))}
            </div>
            <p className={t.fineprint}>
              Published by the institute with the consent of the families named.
            </p>
          </div>
        </section>
      )}

      {testimonials && testimonials.items.length > 0 && (
        <section className={t.section}>
          <div className={t.container}>
            <h2 className={t.sectionTitle}>{testimonials.title || 'What parents say'}</h2>
            <div className={t.grid}>
              {testimonials.items.map((item, i) => (
                <blockquote key={i} className={t.quote}>
                  {item.detail && <p className={t.quoteText}>{item.detail}</p>}
                  <footer className={t.quoteSource}>{item.title}</footer>
                </blockquote>
              ))}
            </div>
          </div>
        </section>
      )}

      <section id="enquire" className={t.sectionAlt}>
        <div className={t.container}>
          <div className="grid gap-10 lg:grid-cols-2">
            <div>
              <h2 className={t.sectionTitle}>Enquire about admission</h2>
              <p className={t.prose}>
                Leave your details and the institute will call you back. Nothing you enter here is
                shown publicly.
              </p>
              <dl className="mt-6 space-y-3 text-[14.5px]">
                {site.contact_phone && (
                  <div>
                    <dt className={t.contactLabel}>Phone</dt>
                    <dd>
                      <a href={`tel:${site.contact_phone}`} className={t.navLink}>
                        {site.contact_phone}
                      </a>
                    </dd>
                  </div>
                )}
                {site.contact_email && (
                  <div>
                    <dt className={t.contactLabel}>Email</dt>
                    <dd>
                      <a href={`mailto:${site.contact_email}`} className={t.navLink}>
                        {site.contact_email}
                      </a>
                    </dd>
                  </div>
                )}
                {site.address && (
                  <div>
                    <dt className={t.contactLabel}>Address</dt>
                    <dd className="whitespace-pre-line">{site.address}</dd>
                  </div>
                )}
              </dl>
            </div>

            <div className={t.formPanel}>
              {mode === 'public' ? (
                <ActionForm action={submitEnquiryAction} resetOnSuccess>
                  {enquiryFields}
                  <Submit size="lg" pendingLabel="Sending…">
                    Send enquiry
                  </Submit>
                </ActionForm>
              ) : (
                // No onSubmit here: SiteTemplate is a Server Component, which
                // cannot attach interactive handlers to native elements. Not
                // needed anyway — every field plus the submit button itself
                // are disabled, and a type="button" never submits a form.
                <form>
                  {enquiryFields}
                  <button
                    type="button"
                    disabled
                    className={t.cta}
                    style={{ opacity: 0.6, cursor: 'not-allowed' }}
                  >
                    Send enquiry
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>

      <footer className={t.footer}>
        <div className={`${t.container} flex flex-wrap items-center justify-between gap-3`}>
          <p>
            {site.name}
            {site.address ? ` · ${site.address.split('\n')[0]}` : ''}
          </p>
          <p className="opacity-75">
            Runs on EduDesk ·{' '}
            <Link href="/login" className="underline">
              Parent and teacher login
            </Link>
          </p>
        </div>
      </footer>
    </div>
  );
}
