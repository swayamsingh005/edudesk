-- =====================================================================
-- EduDesk local test harness — Supabase auth shim
--
-- This file is NOT a migration and never runs against Supabase, where
-- all of it already exists. It recreates, on a plain PostgreSQL 16
-- cluster, exactly the pieces the migrations depend on:
--
--   * roles  anon / authenticated / service_role, with the same
--            privileges and the same BYPASSRLS on service_role
--   * auth.users
--   * auth.uid() / auth.role() / auth.jwt(), reading the request's JWT
--     claims from the `request.jwt.claims` GUC — the same mechanism
--     PostgREST uses on Supabase
--
-- Because the shim mirrors the real contract, the automated security
-- tests run the production migrations and production policies unchanged.
-- =====================================================================

-- Supabase hosted projects ship pgcrypto pre-installed in `extensions`,
-- not `public` — match that here so local tests catch schema-qualification
-- mistakes instead of hiding them (see 0011's gen_random_bytes/digest).
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists citext with schema public;

-- ---------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    -- Supabase grants service_role BYPASSRLS; mirrored so tests prove
    -- that RLS, not a missing grant, is what stops cross-tenant reads.
    create role service_role nologin noinherit bypassrls;
  end if;
end $$;

grant usage on schema public to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- auth schema
-- ---------------------------------------------------------------------
create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;

create table if not exists auth.users (
  id                  uuid primary key default gen_random_uuid(),
  email               public.citext unique,
  encrypted_password  text,
  raw_user_meta_data  jsonb not null default '{}'::jsonb,
  created_at          timestamptz not null default now()
);

-- auth.uid(): the `sub` claim of the verified JWT, exactly as Supabase
-- defines it. Returns NULL when there is no session (the anon case).
create or replace function auth.uid()
returns uuid
language sql
stable
set search_path = pg_catalog, pg_temp
as $$
  select nullif(
    coalesce(
      current_setting('request.jwt.claim.sub', true),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    ),
    ''
  )::uuid;
$$;

create or replace function auth.role()
returns text
language sql
stable
set search_path = pg_catalog, pg_temp
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
    'anon'
  );
$$;

create or replace function auth.email()
returns text
language sql
stable
set search_path = pg_catalog, pg_temp
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.email', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email')
  );
$$;

create or replace function auth.jwt()
returns jsonb
language sql
stable
set search_path = pg_catalog, pg_temp
as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
$$;

grant execute on function auth.uid(), auth.role(), auth.email(), auth.jwt()
  to anon, authenticated, service_role;

-- Supabase's default privileges for new objects in public.
alter default privileges in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on sequences to anon, authenticated, service_role;
