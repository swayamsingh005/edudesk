-- =====================================================================
-- EduDesk 0006 — Platform business layer and public website
--   subscriptions, platform expenses, sales pipeline, support tickets,
--   website configuration and sections
-- =====================================================================

create table if not exists public.subscriptions (
  id                   uuid primary key default gen_random_uuid(),
  institute_id         uuid not null references public.institutes(id) on delete cascade,
  status               app.subscription_status not null default 'pending_setup',
  monthly_fee_paise    bigint not null default 79900,
  setup_fee_paise      bigint not null default 300000,
  setup_fee_paid_on    date,
  started_on           date,
  current_period_end   date,
  grace_days           smallint not null default 7,
  cancelled_on         date,
  cancellation_reason  text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint subscriptions_institute_unique unique (institute_id),
  constraint subscriptions_grace_range check (grace_days between 0 and 60)
);

drop trigger if exists trg_subscriptions_touch on public.subscriptions;
create trigger trg_subscriptions_touch before update on public.subscriptions
  for each row execute function app.touch_updated_at();

create table if not exists public.subscription_payments (
  id               uuid primary key default gen_random_uuid(),
  institute_id     uuid not null references public.institutes(id) on delete cascade,
  subscription_id  uuid not null references public.subscriptions(id) on delete cascade,
  kind             text not null,                -- 'installation' | 'monthly'
  amount_paise     bigint not null,
  paid_on          date not null default current_date,
  period_start     date,
  period_end       date,
  method           text not null default 'upi',
  reference_no     text,
  invoice_no       text,
  confirmed_by     uuid references public.profiles(id),
  created_at       timestamptz not null default now(),
  constraint sub_payments_kind_allowed check (kind in ('installation', 'monthly', 'adjustment')),
  constraint sub_payments_amount_positive check (amount_paise > 0),
  constraint sub_payments_invoice_unique unique (invoice_no)
);

create index if not exists sub_payments_institute_idx
  on public.subscription_payments (institute_id, paid_on desc);

-- EduDesk's own business expenses (founder-only).
create table if not exists public.platform_expenses (
  id            uuid primary key default gen_random_uuid(),
  category      text not null,
  description   text,
  amount_paise  bigint not null,
  spent_on      date not null default current_date,
  recorded_by   uuid references public.profiles(id),
  created_at    timestamptz not null default now(),
  constraint platform_expenses_amount_positive check (amount_paise > 0)
);

-- Sales pipeline: prospective institutes (business contacts, not children).
create table if not exists public.platform_leads (
  id              uuid primary key default gen_random_uuid(),
  institute_name  text not null,
  contact_name    text,
  phone           text,
  email           citext,
  city            text,
  stage           text not null default 'new',
  demo_on         timestamptz,
  follow_up_on    date,
  notes           text,
  converted_institute_id uuid references public.institutes(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint leads_stage_allowed check (
    stage in ('new', 'contacted', 'demo_scheduled', 'negotiation', 'won', 'lost')
  )
);

drop trigger if exists trg_leads_touch on public.platform_leads;
create trigger trg_leads_touch before update on public.platform_leads
  for each row execute function app.touch_updated_at();

create table if not exists public.support_tickets (
  id            uuid primary key default gen_random_uuid(),
  institute_id  uuid references public.institutes(id) on delete set null,
  raised_by     uuid references public.profiles(id) on delete set null,
  subject       text not null,
  body          text not null default '',
  status        text not null default 'open',
  priority      text not null default 'normal',
  resolved_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint tickets_status_allowed check (status in ('open', 'in_progress', 'waiting', 'resolved', 'closed')),
  constraint tickets_priority_allowed check (priority in ('low', 'normal', 'high', 'urgent'))
);

create index if not exists tickets_institute_idx on public.support_tickets (institute_id, status);

drop trigger if exists trg_tickets_touch on public.support_tickets;
create trigger trg_tickets_touch before update on public.support_tickets
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- Public website configuration.
--   Only rows/columns here are ever served publicly. No student data.
-- ---------------------------------------------------------------------
create table if not exists public.website_configs (
  id             uuid primary key default gen_random_uuid(),
  institute_id   uuid not null references public.institutes(id) on delete cascade,
  template       text not null default 'classic_academic',
  is_published   boolean not null default false,
  headline       text not null default '',
  tagline        text not null default '',
  about          text not null default '',
  hero_image_url text,
  logo_url       text,
  primary_color  text not null default '#0B1F3A',
  accent_color   text not null default '#1D4ED8',
  font_choice    text not null default 'inter',
  contact_phone  text,
  contact_email  citext,
  address        text,
  map_embed_url  text,
  show_results   boolean not null default false,   -- requires consent
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint website_configs_institute_unique unique (institute_id),
  constraint website_configs_template_allowed check (
    template in ('royal_premium', 'modern_minimal', 'creative_energetic', 'classic_academic')
  ),
  constraint website_configs_font_allowed check (font_choice in ('inter', 'serif', 'poppins', 'merriweather'))
);

drop trigger if exists trg_website_configs_touch on public.website_configs;
create trigger trg_website_configs_touch before update on public.website_configs
  for each row execute function app.touch_updated_at();

-- Configurable, ordered sections: courses, faculty, testimonials, etc.
create table if not exists public.website_sections (
  id            uuid primary key default gen_random_uuid(),
  institute_id  uuid not null references public.institutes(id) on delete cascade,
  kind          text not null,
  title         text not null default '',
  body          text not null default '',
  -- Public, institute-authored content only (course list, faculty bios).
  items         jsonb not null default '[]'::jsonb,
  sort_order    smallint not null default 0,
  is_visible    boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint website_sections_kind_allowed check (
    kind in ('about', 'courses', 'faculty', 'gallery', 'testimonials', 'results', 'contact', 'custom')
  )
);

create index if not exists website_sections_institute_idx
  on public.website_sections (institute_id, sort_order);

drop trigger if exists trg_website_sections_touch on public.website_sections;
create trigger trg_website_sections_touch before update on public.website_sections
  for each row execute function app.touch_updated_at();

comment on table public.website_configs is
  'Institute-authored public content. Private student records are never joined into public responses.';
