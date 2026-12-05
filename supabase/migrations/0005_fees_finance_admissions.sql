-- =====================================================================
-- EduDesk 0005 — Fees, institute finance, admissions
--   All money is stored in paise (integer) to avoid float rounding.
--   EduDesk does NOT process student tuition payments in V1: these
--   tables record payments the institute collected offline.
-- =====================================================================

create table if not exists public.fee_plans (
  id              uuid primary key default gen_random_uuid(),
  institute_id    uuid not null references public.institutes(id) on delete cascade,
  name            text not null,
  total_paise     bigint not null,
  instalments     smallint not null default 1,
  frequency       text not null default 'monthly',
  notes           text,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint fee_plans_tenant_key unique (institute_id, id),
  constraint fee_plans_name_unique unique (institute_id, name),
  constraint fee_plans_total_nonneg check (total_paise >= 0),
  constraint fee_plans_instalments_positive check (instalments between 1 and 24),
  constraint fee_plans_frequency_allowed check (frequency in ('monthly', 'quarterly', 'one_time', 'custom'))
);

drop trigger if exists trg_fee_plans_touch on public.fee_plans;
create trigger trg_fee_plans_touch before update on public.fee_plans
  for each row execute function app.touch_updated_at();

-- Which plan applies to which student (with any discount/scholarship).
create table if not exists public.student_fee_assignments (
  id                 uuid primary key default gen_random_uuid(),
  institute_id       uuid not null references public.institutes(id) on delete cascade,
  student_id         uuid not null,
  fee_plan_id        uuid not null,
  discount_paise     bigint not null default 0,
  discount_reason    text,
  effective_from     date not null default current_date,
  created_at         timestamptz not null default now(),
  constraint student_fee_unique unique (institute_id, student_id, fee_plan_id, effective_from),
  constraint student_fee_discount_nonneg check (discount_paise >= 0),
  constraint student_fee_student_fk foreign key (institute_id, student_id)
    references public.students (institute_id, id) on delete cascade,
  constraint student_fee_plan_fk foreign key (institute_id, fee_plan_id)
    references public.fee_plans (institute_id, id) on delete cascade
);

create table if not exists public.fee_invoices (
  id            uuid primary key default gen_random_uuid(),
  institute_id  uuid not null references public.institutes(id) on delete cascade,
  student_id    uuid not null,
  fee_plan_id   uuid,
  invoice_no    text not null,
  period_label  text,
  amount_paise  bigint not null,
  due_date      date not null,
  status        app.invoice_status not null default 'pending',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint fee_invoices_tenant_key unique (institute_id, id),
  constraint fee_invoices_no_unique unique (institute_id, invoice_no),
  constraint fee_invoices_amount_nonneg check (amount_paise >= 0),
  constraint fee_invoices_student_fk foreign key (institute_id, student_id)
    references public.students (institute_id, id) on delete cascade,
  constraint fee_invoices_plan_fk foreign key (institute_id, fee_plan_id)
    references public.fee_plans (institute_id, id) on delete set null
);

create index if not exists fee_invoices_student_idx on public.fee_invoices (student_id, due_date);
create index if not exists fee_invoices_status_idx on public.fee_invoices (institute_id, status, due_date);

drop trigger if exists trg_fee_invoices_touch on public.fee_invoices;
create trigger trg_fee_invoices_touch before update on public.fee_invoices
  for each row execute function app.touch_updated_at();

-- Offline payment record (cash / bank / UPI reference). Partial payments
-- are simply several rows against one invoice.
create table if not exists public.fee_payments (
  id             uuid primary key default gen_random_uuid(),
  institute_id   uuid not null references public.institutes(id) on delete cascade,
  invoice_id     uuid not null,
  student_id     uuid not null,
  amount_paise   bigint not null,
  paid_on        date not null default current_date,
  method         text not null default 'cash',
  reference_no   text,
  receipt_no     text,
  recorded_by    uuid references public.profiles(id),
  created_at     timestamptz not null default now(),
  constraint fee_payments_amount_positive check (amount_paise > 0),
  constraint fee_payments_method_allowed check (method in ('cash', 'bank_transfer', 'upi', 'cheque', 'other')),
  constraint fee_payments_receipt_unique unique (institute_id, receipt_no),
  constraint fee_payments_invoice_fk foreign key (institute_id, invoice_id)
    references public.fee_invoices (institute_id, id) on delete cascade,
  constraint fee_payments_student_fk foreign key (institute_id, student_id)
    references public.students (institute_id, id) on delete cascade
);

create index if not exists fee_payments_invoice_idx on public.fee_payments (invoice_id);
create index if not exists fee_payments_student_idx on public.fee_payments (student_id, paid_on desc);

-- Recompute invoice status whenever payments change. Deterministic,
-- so the owner's "pending fees" figure always matches the payment rows.
create or replace function app.recompute_invoice_status()
returns trigger
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  v_invoice uuid := coalesce(new.invoice_id, old.invoice_id);
  v_amount  bigint;
  v_paid    bigint;
begin
  select amount_paise into v_amount from public.fee_invoices where id = v_invoice;
  if v_amount is null then
    return null;
  end if;

  select coalesce(sum(amount_paise), 0) into v_paid
  from public.fee_payments where invoice_id = v_invoice;

  update public.fee_invoices
     set status = case
                    when status in ('waived', 'cancelled') then status
                    when v_paid >= v_amount then 'paid'::app.invoice_status
                    when v_paid > 0 then 'partially_paid'::app.invoice_status
                    else 'pending'::app.invoice_status
                  end
   where id = v_invoice;

  return null;
end;
$$;

drop trigger if exists trg_fee_payments_recompute on public.fee_payments;
create trigger trg_fee_payments_recompute
  after insert or update or delete on public.fee_payments
  for each row execute function app.recompute_invoice_status();

-- Institute-level operating expenses (rent, salary, utilities).
create table if not exists public.expenses (
  id            uuid primary key default gen_random_uuid(),
  institute_id  uuid not null references public.institutes(id) on delete cascade,
  category      text not null,
  description   text,
  amount_paise  bigint not null,
  spent_on      date not null default current_date,
  teacher_id    uuid,
  recorded_by   uuid references public.profiles(id),
  created_at    timestamptz not null default now(),
  constraint expenses_amount_positive check (amount_paise > 0),
  constraint expenses_category_allowed check (
    category in ('salary', 'rent', 'utilities', 'marketing', 'materials', 'maintenance', 'other')
  ),
  constraint expenses_teacher_fk foreign key (institute_id, teacher_id)
    references public.teachers (institute_id, id) on delete set null
);

create index if not exists expenses_institute_idx on public.expenses (institute_id, spent_on desc);

-- ---------------------------------------------------------------------
-- Admissions pipeline
-- ---------------------------------------------------------------------
create table if not exists public.admission_enquiries (
  id              uuid primary key default gen_random_uuid(),
  institute_id    uuid not null references public.institutes(id) on delete cascade,
  student_name    text not null,
  guardian_name   text,
  phone           text,
  email           citext,
  class_level     text,
  interested_in   text,
  source          text not null default 'walk_in',
  status          app.enquiry_status not null default 'new',
  follow_up_on    date,
  notes           text,
  converted_student_id uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint enquiries_tenant_key unique (institute_id, id),
  constraint enquiries_source_allowed check (source in ('walk_in', 'phone', 'website', 'referral', 'other')),
  constraint enquiries_student_fk foreign key (institute_id, converted_student_id)
    references public.students (institute_id, id) on delete set null
);

create index if not exists enquiries_institute_idx on public.admission_enquiries (institute_id, status, follow_up_on);

drop trigger if exists trg_enquiries_touch on public.admission_enquiries;
create trigger trg_enquiries_touch before update on public.admission_enquiries
  for each row execute function app.touch_updated_at();

create table if not exists public.enquiry_follow_ups (
  id            uuid primary key default gen_random_uuid(),
  institute_id  uuid not null references public.institutes(id) on delete cascade,
  enquiry_id    uuid not null,
  note          text not null,
  next_action_on date,
  created_by    uuid references public.profiles(id),
  created_at    timestamptz not null default now(),
  constraint follow_ups_enquiry_fk foreign key (institute_id, enquiry_id)
    references public.admission_enquiries (institute_id, id) on delete cascade
);

create index if not exists follow_ups_enquiry_idx on public.enquiry_follow_ups (enquiry_id, created_at desc);
