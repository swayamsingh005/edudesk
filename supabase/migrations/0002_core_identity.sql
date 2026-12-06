-- =====================================================================
-- EduDesk 0002 — Core identity: profiles, institutes, memberships,
--                 permissions, invitations, support access, audit log
-- =====================================================================

-- citext (case-insensitive text) backs every email/slug/code column in
-- this schema. Supabase installs extensions outside `public` by default,
-- so this must be created, not assumed, before anything below uses it.
create extension if not exists citext with schema public;

-- ---------------------------------------------------------------------
-- profiles : one row per authenticated human (owner / teacher / parent /
--            founder). Students are NOT users in V1.
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  email         citext,
  full_name     text not null default '',
  phone         text,
  -- Platform-level founder flag. Never settable by the user themselves:
  -- there is no UPDATE policy that exposes this column (see 0008).
  is_founder    boolean not null default false,
  is_active     boolean not null default true,
  mfa_enrolled  boolean not null default false,
  last_seen_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create unique index if not exists profiles_email_key on public.profiles (email);

drop trigger if exists trg_profiles_touch on public.profiles;
create trigger trg_profiles_touch before update on public.profiles
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- institutes : the tenant root
-- ---------------------------------------------------------------------
create table if not exists public.institutes (
  id                 uuid primary key default gen_random_uuid(),
  code               citext not null,              -- human-facing institute ID, e.g. "EDU-0001"
  slug               citext not null,              -- subdomain / URL path for the public website
  name               text not null,
  status             app.institute_status not null default 'pending_setup',
  owner_name         text,
  owner_email        citext,
  owner_phone        text,
  city               text,
  state              text,
  address            text,
  logo_path          text,                         -- private storage object path
  brand_primary      text not null default '#0B1F3A',
  brand_accent       text not null default '#1D4ED8',
  website_template   text not null default 'classic_academic',
  onboarding_step    smallint not null default 0,
  max_students       integer not null default 500,
  max_teachers       integer not null default 40,
  setup_fee_paise    bigint not null default 300000,  -- Rs 3,000
  monthly_fee_paise  bigint not null default 79900,   -- Rs 799
  activated_at       timestamptz,
  created_by         uuid references public.profiles(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint institutes_code_key unique (code),
  constraint institutes_slug_key unique (slug),
  constraint institutes_slug_shape check (slug ~ '^[a-z0-9]([a-z0-9-]{1,48}[a-z0-9])$'),
  constraint institutes_template_allowed check (
    website_template in ('royal_premium', 'modern_minimal', 'creative_energetic', 'classic_academic')
  )
);

drop trigger if exists trg_institutes_touch on public.institutes;
create trigger trg_institutes_touch before update on public.institutes
  for each row execute function app.touch_updated_at();

-- Sequence backing the generated institute code.
create sequence if not exists public.institute_code_seq as bigint start 1;

-- ---------------------------------------------------------------------
-- institute_memberships : the single source of truth for authorisation.
--   A user has access to an institute only through an ACTIVE row here.
--   There is no INSERT/UPDATE policy for end users: memberships are
--   written exclusively by SECURITY DEFINER RPCs (0009), so a user can
--   never grant themselves a role or join another institute.
-- ---------------------------------------------------------------------
create table if not exists public.institute_memberships (
  id            uuid primary key default gen_random_uuid(),
  institute_id  uuid not null references public.institutes(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  role          app.institute_role not null,
  status        app.membership_status not null default 'invited',
  -- Additional, explicitly granted permission keys beyond the role default.
  permissions   text[] not null default '{}',
  invited_by    uuid references public.profiles(id),
  activated_at  timestamptz,
  revoked_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint memberships_unique_role unique (institute_id, user_id, role)
);

create index if not exists memberships_user_idx on public.institute_memberships (user_id, status);
create index if not exists memberships_institute_idx on public.institute_memberships (institute_id, role, status);

drop trigger if exists trg_memberships_touch on public.institute_memberships;
create trigger trg_memberships_touch before update on public.institute_memberships
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- role_permissions : default permission keys per role (reference data)
-- ---------------------------------------------------------------------
create table if not exists public.role_permissions (
  role        app.institute_role not null,
  permission  text not null,
  primary key (role, permission)
);

insert into public.role_permissions (role, permission) values
  ('owner',   'institute.manage'),
  ('owner',   'student.manage'),
  ('owner',   'teacher.manage'),
  ('owner',   'batch.manage'),
  ('owner',   'fee.manage'),
  ('owner',   'finance.view'),
  ('owner',   'exam.manage'),
  ('owner',   'exam.publish'),
  ('owner',   'attendance.view'),
  ('owner',   'attendance.record'),
  ('owner',   'website.manage'),
  ('owner',   'enquiry.manage'),
  ('owner',   'announcement.manage'),
  ('teacher', 'attendance.record'),
  ('teacher', 'marks.enter'),
  ('teacher', 'remark.write'),
  ('teacher', 'batch.view'),
  ('parent',  'child.view')
on conflict do nothing;

-- ---------------------------------------------------------------------
-- invitations : single-use, expiring, recipient-bound.
--   Only the SHA-256 hash of the token is stored, so a database leak
--   does not yield usable invitation links.
-- ---------------------------------------------------------------------
create table if not exists public.invitations (
  id             uuid primary key default gen_random_uuid(),
  institute_id   uuid references public.institutes(id) on delete cascade,
  email          citext not null,
  role           app.institute_role not null,
  token_hash     bytea not null,
  -- Optional payload: for a parent invitation, which students to link.
  student_ids    uuid[] not null default '{}',
  permissions    text[] not null default '{}',
  invited_by     uuid references public.profiles(id),
  expires_at     timestamptz not null,
  accepted_at    timestamptz,
  accepted_by    uuid references public.profiles(id),
  revoked_at     timestamptz,
  attempt_count  integer not null default 0,
  created_at     timestamptz not null default now(),
  constraint invitations_token_hash_key unique (token_hash),
  constraint invitations_expiry_future check (expires_at > created_at)
);

create index if not exists invitations_email_idx on public.invitations (email) where accepted_at is null;
create index if not exists invitations_institute_idx on public.invitations (institute_id, role);

-- Only one live (unaccepted, unrevoked) invitation per email+role+institute.
create unique index if not exists invitations_live_unique
  on public.invitations (institute_id, email, role)
  where accepted_at is null and revoked_at is null;

-- ---------------------------------------------------------------------
-- support_access_grants : the ONLY route by which a founder/support
--   account may read an institute's academic records. Must be granted by
--   that institute's owner, is narrowly scoped, time-limited and audited.
-- ---------------------------------------------------------------------
create table if not exists public.support_access_grants (
  id            uuid primary key default gen_random_uuid(),
  institute_id  uuid not null references public.institutes(id) on delete cascade,
  grantee_id    uuid not null references public.profiles(id) on delete cascade,
  granted_by    uuid not null references public.profiles(id),
  scope         text[] not null,            -- e.g. '{students,attendance}'
  reason        text not null,
  expires_at    timestamptz not null,
  revoked_at    timestamptz,
  created_at    timestamptz not null default now(),
  constraint support_grant_window check (expires_at > created_at),
  constraint support_grant_scope_nonempty check (cardinality(scope) > 0)
);

create index if not exists support_grants_lookup_idx
  on public.support_access_grants (grantee_id, institute_id, expires_at);

-- ---------------------------------------------------------------------
-- audit_logs : append-only. No UPDATE or DELETE policy exists for any
--   end-user role, so actors cannot erase their own trail.
-- ---------------------------------------------------------------------
create table if not exists public.audit_logs (
  id            bigserial primary key,
  institute_id  uuid references public.institutes(id) on delete set null,
  actor_id      uuid references public.profiles(id) on delete set null,
  actor_role    text,
  action        text not null,
  entity_type   text,
  entity_id     text,
  -- Never store passwords, tokens or unnecessary personal information here.
  detail        jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);

create index if not exists audit_logs_institute_idx on public.audit_logs (institute_id, created_at desc);
create index if not exists audit_logs_actor_idx on public.audit_logs (actor_id, created_at desc);

comment on table public.institute_memberships is
  'Verified authorisation facts. Written only by SECURITY DEFINER RPCs; never directly by users.';
comment on column public.invitations.token_hash is
  'SHA-256 of the invitation token. The plaintext token is never stored or logged.';
