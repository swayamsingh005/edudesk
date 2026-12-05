/**
 * The four website designs.
 *
 * Each is a set of class names applied to the same markup, so one
 * component renders every institute's site and a new template is a new
 * entry here rather than a new page. Institute colours arrive as the CSS
 * variables --site-primary and --site-accent, set on the root element.
 *
 * The four differ in type, density and how colour is used — not in which
 * sections exist, because every institute gets the same content model.
 */

export type TemplateKey =
  | 'classic_academic'
  | 'royal_premium'
  | 'modern_minimal'
  | 'creative_energetic';

export interface Template {
  root: string;
  container: string;
  header: string;
  wordmark: string;
  navLink: string;
  portalLink: string;
  hero: string;
  heroTitle: string;
  heroTagline: string;
  cta: string;
  ctaSecondary: string;
  section: string;
  sectionAlt: string;
  sectionTitle: string;
  prose: string;
  grid: string;
  card: string;
  cardTitle: string;
  cardBody: string;
  quote: string;
  quoteText: string;
  quoteSource: string;
  contactLabel: string;
  formPanel: string;
  fieldLabel: string;
  input: string;
  footer: string;
  fineprint: string;
  fontStack: (choice: string) => string;
}

const FONTS: Record<string, string> = {
  inter:
    "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', 'Noto Sans Devanagari', sans-serif",
  poppins:
    "'Trebuchet MS', 'Segoe UI', ui-rounded, system-ui, 'Noto Sans Devanagari', sans-serif",
  serif: "'Iowan Old Style', Georgia, 'Times New Roman', 'Noto Serif Devanagari', serif",
  merriweather: "Georgia, 'Iowan Old Style', 'Noto Serif Devanagari', serif",
};

function stack(preferred: string) {
  return (choice: string) => FONTS[choice] ?? FONTS[preferred] ?? FONTS.inter;
}

const baseInput =
  'mt-1 w-full rounded-[8px] border px-3 py-2.5 text-[15px] focus:outline-none focus:ring-2';

export const TEMPLATES: Record<TemplateKey, Template> = {
  /* ---------------------------------------------------------------
     Classic academic — information first, dense, a printed-prospectus
     feel. Rules rather than shadows.
     --------------------------------------------------------------- */
  classic_academic: {
    root: 'min-h-dvh bg-white text-[#1a1a1a]',
    container: 'mx-auto w-full max-w-4xl px-5',
    header: 'border-b-2 py-4 [border-color:var(--site-primary)]',
    wordmark: 'text-[20px] font-bold tracking-tight [color:var(--site-primary)]',
    navLink: 'underline decoration-1 underline-offset-2 hover:no-underline',
    portalLink:
      'rounded-[4px] px-3 py-1.5 text-[13.5px] font-semibold text-white [background:var(--site-primary)]',
    hero: 'border-b py-12 border-[#ddd]',
    heroTitle: 'max-w-3xl text-[32px] leading-[1.2] font-bold sm:text-[38px]',
    heroTagline: 'mt-3 max-w-2xl text-[17px] text-[#444]',
    cta:
      'rounded-[4px] px-5 py-2.5 text-[15px] font-semibold text-white [background:var(--site-accent)]',
    ctaSecondary: 'text-[15px] font-semibold underline [color:var(--site-primary)]',
    section: 'py-11',
    sectionAlt: 'border-y py-11 border-[#ddd] bg-[#fafafa]',
    sectionTitle:
      'mb-4 border-b pb-2 text-[22px] font-bold border-[#ddd] [color:var(--site-primary)]',
    prose: 'max-w-2xl text-[15.5px] leading-[1.7] text-[#333]',
    grid: 'mt-6 grid gap-5 sm:grid-cols-2',
    card: 'border-l-4 pl-4 [border-color:var(--site-accent)]',
    cardTitle: 'text-[16px] font-semibold',
    cardBody: 'mt-1 text-[14.5px] leading-relaxed text-[#555]',
    quote: 'border-l-4 pl-4 border-[#ccc]',
    quoteText: 'text-[15px] italic leading-relaxed text-[#333]',
    quoteSource: 'mt-2 text-[13.5px] font-semibold not-italic',
    contactLabel: 'font-semibold',
    formPanel: 'space-y-3 border p-5 border-[#ddd] bg-white',
    fieldLabel: 'block text-[13.5px] font-semibold',
    input: `${baseInput} border-[#bbb] bg-white focus:ring-[color:var(--site-accent)]`,
    footer: 'border-t-2 py-6 text-[13.5px] [border-color:var(--site-primary)]',
    fineprint: 'mt-4 text-[12.5px] text-[#777]',
    fontStack: stack('serif'),
  },

  /* ---------------------------------------------------------------
     Royal and premium — serif display, deep field of colour, gold
     hairlines, generous leading. Formal and old-established.
     --------------------------------------------------------------- */
  royal_premium: {
    root: 'min-h-dvh bg-[#fdfcf9] text-[#241f1a]',
    container: 'mx-auto w-full max-w-5xl px-6',
    header: 'py-5 text-white [background:var(--site-primary)]',
    wordmark: 'text-[22px] font-semibold tracking-wide',
    navLink: 'text-white/85 hover:text-white',
    portalLink:
      'rounded-full border border-white/40 px-4 py-1.5 text-[13.5px] font-medium text-white hover:bg-white/10',
    hero: 'py-20 text-white [background:var(--site-primary)]',
    heroTitle: 'max-w-3xl text-[40px] leading-[1.15] font-semibold sm:text-[52px]',
    heroTagline: 'mt-5 max-w-xl text-[18px] leading-relaxed text-white/80',
    cta:
      'rounded-full px-7 py-3 text-[15px] font-semibold text-[#241f1a] [background:var(--site-accent)]',
    ctaSecondary:
      'rounded-full border border-white/40 px-6 py-3 text-[15px] font-medium text-white hover:bg-white/10',
    section: 'py-16',
    sectionAlt: 'bg-white py-16',
    sectionTitle: 'mb-5 text-[28px] font-semibold tracking-tight [color:var(--site-primary)]',
    prose: 'max-w-2xl text-[16.5px] leading-[1.85] text-[#4a4038]',
    grid: 'mt-9 grid gap-7 sm:grid-cols-2',
    card: 'border-t pt-5 [border-color:var(--site-accent)]',
    cardTitle: 'text-[18px] font-semibold',
    cardBody: 'mt-2 text-[15px] leading-relaxed text-[#5c5349]',
    quote: 'border-t pt-5 [border-color:var(--site-accent)]',
    quoteText: 'text-[17px] leading-relaxed italic text-[#4a4038]',
    quoteSource: 'mt-3 text-[14px] font-semibold tracking-wide not-italic',
    contactLabel: 'font-semibold [color:var(--site-primary)]',
    formPanel: 'space-y-4 rounded-[2px] border border-[#e8e0d4] bg-white p-7 shadow-sm',
    fieldLabel: 'block text-[14px] font-medium text-[#4a4038]',
    input: `${baseInput} rounded-[2px] border-[#ddd3c4] bg-[#fdfcf9] focus:ring-[color:var(--site-accent)]`,
    footer: 'py-8 text-[13.5px] text-white [background:var(--site-primary)]',
    fineprint: 'mt-5 text-[13px] text-[#8a7f72]',
    fontStack: stack('serif'),
  },

  /* ---------------------------------------------------------------
     Modern and minimalist — a lot of white, one accent, plain sans,
     nothing decorative at all.
     --------------------------------------------------------------- */
  modern_minimal: {
    root: 'min-h-dvh bg-white text-[#15171a]',
    container: 'mx-auto w-full max-w-5xl px-6',
    header: 'border-b border-[#eceef0] py-5',
    wordmark: 'text-[17px] font-semibold tracking-tight',
    navLink: 'text-[#5b6066] hover:text-[#15171a]',
    portalLink: 'text-[13.5px] font-medium [color:var(--site-accent)] hover:underline',
    hero: 'py-24',
    heroTitle: 'max-w-3xl text-[38px] leading-[1.1] font-semibold tracking-tight sm:text-[54px]',
    heroTagline: 'mt-6 max-w-lg text-[18px] leading-relaxed text-[#5b6066]',
    cta:
      'rounded-[6px] px-6 py-3 text-[15px] font-medium text-white [background:var(--site-primary)]',
    ctaSecondary: 'px-2 py-3 text-[15px] font-medium [color:var(--site-accent)] hover:underline',
    section: 'border-t border-[#eceef0] py-20',
    sectionAlt: 'border-t border-[#eceef0] bg-[#fafbfc] py-20',
    sectionTitle: 'mb-6 text-[24px] font-semibold tracking-tight',
    prose: 'max-w-xl text-[16px] leading-[1.75] text-[#5b6066]',
    grid: 'mt-10 grid gap-x-10 gap-y-9 sm:grid-cols-2',
    card: '',
    cardTitle: 'text-[16.5px] font-semibold',
    cardBody: 'mt-1.5 text-[15px] leading-relaxed text-[#5b6066]',
    quote: '',
    quoteText: 'text-[16.5px] leading-relaxed text-[#15171a]',
    quoteSource: 'mt-3 text-[13.5px] text-[#8b9198]',
    contactLabel: 'text-[13px] text-[#8b9198]',
    formPanel: 'space-y-4 rounded-[10px] bg-[#fafbfc] p-6',
    fieldLabel: 'block text-[13.5px] font-medium text-[#5b6066]',
    input: `${baseInput} border-[#dfe3e6] bg-white focus:ring-[color:var(--site-accent)]`,
    footer: 'border-t border-[#eceef0] py-8 text-[13.5px] text-[#5b6066]',
    fineprint: 'mt-6 text-[12.5px] text-[#8b9198]',
    fontStack: stack('inter'),
  },

  /* ---------------------------------------------------------------
     Creative and energetic — bold colour blocks, rounded shapes, heavy
     weights. For institutes aimed at younger children.
     --------------------------------------------------------------- */
  creative_energetic: {
    root: 'min-h-dvh bg-[#fffdf7] text-[#1b1b1f]',
    container: 'mx-auto w-full max-w-5xl px-6',
    header: 'py-4',
    wordmark: 'text-[20px] font-extrabold tracking-tight [color:var(--site-primary)]',
    navLink: 'font-medium text-[#50505c] hover:[color:var(--site-accent)]',
    portalLink:
      'rounded-full px-4 py-2 text-[13.5px] font-bold text-white [background:var(--site-accent)]',
    hero: 'rounded-b-[36px] py-20 text-white [background:var(--site-primary)]',
    heroTitle: 'max-w-3xl text-[38px] leading-[1.08] font-extrabold tracking-tight sm:text-[54px]',
    heroTagline: 'mt-5 max-w-lg text-[19px] font-medium text-white/85',
    cta:
      'rounded-full px-7 py-3.5 text-[16px] font-bold text-[#1b1b1f] [background:var(--site-accent)]',
    ctaSecondary:
      'rounded-full border-2 border-white/60 px-6 py-3 text-[15px] font-bold text-white hover:bg-white/10',
    section: 'py-16',
    sectionAlt: 'py-16',
    sectionTitle: 'mb-5 text-[28px] font-extrabold tracking-tight [color:var(--site-primary)]',
    prose: 'max-w-2xl text-[16.5px] leading-relaxed text-[#50505c]',
    grid: 'mt-8 grid gap-5 sm:grid-cols-2',
    card: 'rounded-[20px] bg-white p-6 shadow-[0_2px_10px_rgba(0,0,0,0.06)]',
    cardTitle: 'text-[17.5px] font-bold',
    cardBody: 'mt-2 text-[15px] leading-relaxed text-[#50505c]',
    quote: 'rounded-[20px] bg-white p-6 shadow-[0_2px_10px_rgba(0,0,0,0.06)]',
    quoteText: 'text-[16px] leading-relaxed text-[#1b1b1f]',
    quoteSource: 'mt-3 text-[14px] font-bold [color:var(--site-accent)]',
    contactLabel: 'font-bold [color:var(--site-primary)]',
    formPanel: 'space-y-4 rounded-[24px] bg-white p-7 shadow-[0_4px_18px_rgba(0,0,0,0.08)]',
    fieldLabel: 'block text-[14px] font-bold text-[#50505c]',
    input: `${baseInput} rounded-[12px] border-2 border-[#ebe7dc] bg-[#fffdf7] focus:ring-[color:var(--site-accent)]`,
    footer: 'rounded-t-[36px] py-8 text-[14px] text-white [background:var(--site-primary)]',
    fineprint: 'mt-5 text-[13px] text-[#7a7a88]',
    fontStack: stack('poppins'),
  },
};

export const TEMPLATE_LABELS: Record<TemplateKey, string> = {
  classic_academic: 'Classic academic',
  royal_premium: 'Royal and premium',
  modern_minimal: 'Modern and minimalist',
  creative_energetic: 'Creative and energetic',
};
