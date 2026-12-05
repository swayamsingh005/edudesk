-- =====================================================================
-- EduDesk 0001 — Foundation: extensions, app schema, enums, utilities
-- =====================================================================
-- Runs on Supabase (hosted or CLI) and on a plain PostgreSQL 16 cluster
-- that has the local auth shim applied (see supabase/local/).
-- =====================================================================

create extension if not exists pgcrypto with schema public;

-- The `app` schema holds server-side security helpers and RPCs.
-- Nothing in `app` is writable by end users; only EXECUTE is granted.
create schema if not exists app;

revoke all on schema app from public;
grant usage on schema app to authenticated, anon, service_role;

-- ---------------------------------------------------------------------
-- Enumerated types
-- ---------------------------------------------------------------------
do $$ begin
  create type app.institute_role as enum ('owner', 'teacher', 'parent');
exception when duplicate_object then null; end $$;

do $$ begin
  create type app.membership_status as enum ('invited', 'active', 'suspended', 'revoked');
exception when duplicate_object then null; end $$;

do $$ begin
  create type app.institute_status as enum ('pending_setup', 'active', 'suspended', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type app.subscription_status as enum
    ('pending_setup', 'active', 'payment_overdue', 'grace_period', 'suspended', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type app.attendance_mark as enum ('present', 'absent', 'leave');
exception when duplicate_object then null; end $$;

do $$ begin
  create type app.exam_status as enum ('draft', 'marks_entry', 'review', 'published', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type app.result_status as enum ('draft', 'final');
exception when duplicate_object then null; end $$;

do $$ begin
  create type app.invoice_status as enum ('pending', 'partially_paid', 'paid', 'waived', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type app.enquiry_status as enum ('new', 'contacted', 'demo_scheduled', 'converted', 'lost');
exception when duplicate_object then null; end $$;

do $$ begin
  create type app.student_status as enum ('active', 'inactive', 'archived');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------
create or replace function app.touch_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

comment on schema app is
  'EduDesk server-side security helpers, RPCs and views. Users receive EXECUTE only.';
