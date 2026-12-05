-- =====================================================================
-- EduDesk 0004 — Attendance and examinations
-- =====================================================================

-- ---------------------------------------------------------------------
-- attendance_sessions : one class sitting (batch + subject + date + period)
--   The unique constraint is what prevents duplicate attendance for the
--   same student and class session: records hang off a single session row.
-- ---------------------------------------------------------------------
create table if not exists public.attendance_sessions (
  id            uuid primary key default gen_random_uuid(),
  institute_id  uuid not null references public.institutes(id) on delete cascade,
  batch_id      uuid not null,
  subject_id    uuid not null,
  session_date  date not null,
  period_no     smallint not null default 1,
  taken_by      uuid references public.profiles(id),
  submitted_at  timestamptz,
  note          text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint attendance_sessions_tenant_key unique (institute_id, id),
  constraint attendance_sessions_unique
    unique (institute_id, batch_id, subject_id, session_date, period_no),
  constraint attendance_sessions_period_range check (period_no between 1 and 12),
  constraint attendance_sessions_not_future check (session_date <= current_date),
  constraint attendance_sessions_batch_fk foreign key (institute_id, batch_id)
    references public.batches (institute_id, id) on delete cascade,
  constraint attendance_sessions_subject_fk foreign key (institute_id, subject_id)
    references public.subjects (institute_id, id) on delete cascade
);

create index if not exists attendance_sessions_batch_idx
  on public.attendance_sessions (batch_id, session_date desc);

drop trigger if exists trg_attendance_sessions_touch on public.attendance_sessions;
create trigger trg_attendance_sessions_touch before update on public.attendance_sessions
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- attendance_records : one mark per student per session
-- ---------------------------------------------------------------------
create table if not exists public.attendance_records (
  id            uuid primary key default gen_random_uuid(),
  institute_id  uuid not null references public.institutes(id) on delete cascade,
  session_id    uuid not null,
  student_id    uuid not null,
  mark          app.attendance_mark not null,
  remark        text,
  marked_by     uuid references public.profiles(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  -- No duplicate record for the same student in the same class session.
  constraint attendance_records_unique unique (session_id, student_id),
  constraint attendance_records_session_fk foreign key (institute_id, session_id)
    references public.attendance_sessions (institute_id, id) on delete cascade,
  constraint attendance_records_student_fk foreign key (institute_id, student_id)
    references public.students (institute_id, id) on delete cascade
);

create index if not exists attendance_records_student_idx
  on public.attendance_records (student_id, created_at desc);
create index if not exists attendance_records_session_idx
  on public.attendance_records (session_id);

drop trigger if exists trg_attendance_records_touch on public.attendance_records;
create trigger trg_attendance_records_touch before update on public.attendance_records
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- examinations
-- ---------------------------------------------------------------------
create table if not exists public.examinations (
  id            uuid primary key default gen_random_uuid(),
  institute_id  uuid not null references public.institutes(id) on delete cascade,
  batch_id      uuid not null,
  name          text not null,
  exam_date     date,
  status        app.exam_status not null default 'draft',
  published_at  timestamptz,
  published_by  uuid references public.profiles(id),
  created_by    uuid references public.profiles(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint examinations_tenant_key unique (institute_id, id),
  constraint examinations_name_unique unique (institute_id, batch_id, name),
  constraint examinations_batch_fk foreign key (institute_id, batch_id)
    references public.batches (institute_id, id) on delete cascade
);

create index if not exists examinations_batch_idx on public.examinations (batch_id, status);

drop trigger if exists trg_examinations_touch on public.examinations;
create trigger trg_examinations_touch before update on public.examinations
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- examination_subjects : per-subject paper within an examination
-- ---------------------------------------------------------------------
create table if not exists public.examination_subjects (
  id              uuid primary key default gen_random_uuid(),
  institute_id    uuid not null references public.institutes(id) on delete cascade,
  examination_id  uuid not null,
  subject_id      uuid not null,
  max_marks       numeric(6,2) not null,
  pass_marks      numeric(6,2),
  exam_date       date,
  created_at      timestamptz not null default now(),
  constraint exam_subjects_tenant_key unique (institute_id, id),
  constraint exam_subjects_unique unique (institute_id, examination_id, subject_id),
  constraint exam_subjects_max_positive check (max_marks > 0),
  constraint exam_subjects_pass_range check (pass_marks is null or (pass_marks >= 0 and pass_marks <= max_marks)),
  constraint exam_subjects_exam_fk foreign key (institute_id, examination_id)
    references public.examinations (institute_id, id) on delete cascade,
  constraint exam_subjects_subject_fk foreign key (institute_id, subject_id)
    references public.subjects (institute_id, id) on delete cascade
);

create index if not exists exam_subjects_exam_idx on public.examination_subjects (examination_id);

-- ---------------------------------------------------------------------
-- examination_results : one row per student per paper
-- ---------------------------------------------------------------------
create table if not exists public.examination_results (
  id                     uuid primary key default gen_random_uuid(),
  institute_id           uuid not null references public.institutes(id) on delete cascade,
  examination_subject_id uuid not null,
  student_id             uuid not null,
  marks_obtained         numeric(6,2),
  is_absent              boolean not null default false,
  status                 app.result_status not null default 'draft',
  entered_by             uuid references public.profiles(id),
  finalised_by           uuid references public.profiles(id),
  finalised_at           timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint exam_results_unique unique (examination_subject_id, student_id),
  constraint exam_results_absent_has_no_marks check (
    (is_absent and marks_obtained is null) or (not is_absent)
  ),
  constraint exam_results_marks_nonnegative check (marks_obtained is null or marks_obtained >= 0),
  constraint exam_results_paper_fk foreign key (institute_id, examination_subject_id)
    references public.examination_subjects (institute_id, id) on delete cascade,
  constraint exam_results_student_fk foreign key (institute_id, student_id)
    references public.students (institute_id, id) on delete cascade
);

create index if not exists exam_results_student_idx on public.examination_results (student_id);
create index if not exists exam_results_paper_idx on public.examination_results (examination_subject_id);

drop trigger if exists trg_exam_results_touch on public.examination_results;
create trigger trg_exam_results_touch before update on public.examination_results
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- Marks ceiling: a CHECK constraint cannot read another table, so the
-- "marks must not exceed max_marks" rule is enforced by trigger. It runs
-- for every writer including service_role, so no code path can bypass it.
-- ---------------------------------------------------------------------
create or replace function app.enforce_marks_ceiling()
returns trigger
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  v_max numeric(6,2);
begin
  if new.marks_obtained is null then
    return new;
  end if;

  select es.max_marks into v_max
  from public.examination_subjects es
  where es.id = new.examination_subject_id;

  if v_max is null then
    raise exception 'Examination paper % not found', new.examination_subject_id
      using errcode = 'foreign_key_violation';
  end if;

  if new.marks_obtained > v_max then
    raise exception 'Marks % exceed the maximum of % for this paper', new.marks_obtained, v_max
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_exam_results_marks_ceiling on public.examination_results;
create trigger trg_exam_results_marks_ceiling
  before insert or update of marks_obtained, examination_subject_id on public.examination_results
  for each row execute function app.enforce_marks_ceiling();

-- ---------------------------------------------------------------------
-- A student may only hold a result for a paper of an examination whose
-- batch they are actually enrolled in.
-- ---------------------------------------------------------------------
create or replace function app.enforce_result_enrolment()
returns trigger
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  v_ok boolean;
begin
  select exists (
    select 1
    from public.examination_subjects es
    join public.examinations e
      on e.institute_id = es.institute_id and e.id = es.examination_id
    join public.student_enrolments se
      on se.institute_id = e.institute_id
     and se.batch_id = e.batch_id
     and se.student_id = new.student_id
     and se.is_active
    where es.id = new.examination_subject_id
  ) into v_ok;

  if not v_ok then
    raise exception 'Student % is not enrolled in the batch for this examination', new.student_id
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_exam_results_enrolment on public.examination_results;
create trigger trg_exam_results_enrolment
  before insert or update of student_id, examination_subject_id on public.examination_results
  for each row execute function app.enforce_result_enrolment();

-- ---------------------------------------------------------------------
-- teacher_remarks : free-text remark about one student
-- ---------------------------------------------------------------------
create table if not exists public.teacher_remarks (
  id            uuid primary key default gen_random_uuid(),
  institute_id  uuid not null references public.institutes(id) on delete cascade,
  student_id    uuid not null,
  teacher_id    uuid,
  subject_id    uuid,
  body          text not null,
  visible_to_parent boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint remarks_student_fk foreign key (institute_id, student_id)
    references public.students (institute_id, id) on delete cascade,
  constraint remarks_teacher_fk foreign key (institute_id, teacher_id)
    references public.teachers (institute_id, id) on delete set null,
  constraint remarks_subject_fk foreign key (institute_id, subject_id)
    references public.subjects (institute_id, id) on delete set null
);

create index if not exists remarks_student_idx on public.teacher_remarks (student_id, created_at desc);

drop trigger if exists trg_remarks_touch on public.teacher_remarks;
create trigger trg_remarks_touch before update on public.teacher_remarks
  for each row execute function app.touch_updated_at();
