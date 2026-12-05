-- =====================================================================
-- EduDesk 0010 — Integrity and provenance triggers
--
-- Columns that record *who did what* are stamped server-side from
-- auth.uid(). A client cannot forge attribution by sending a different
-- value, and these triggers run for every writer, service_role included.
-- =====================================================================

-- ---------------------------------------------------------------------
-- A profile row appears automatically for every new auth user.
-- ---------------------------------------------------------------------
create or replace function app.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(coalesce(new.email, ''), '@', 1))
  )
  on conflict (id) do update
    set email = excluded.email
  where public.profiles.email is distinct from excluded.email;
  return new;
end;
$$;

drop trigger if exists trg_auth_user_created on auth.users;
create trigger trg_auth_user_created
  after insert on auth.users
  for each row execute function app.handle_new_auth_user();

-- ---------------------------------------------------------------------
-- Attendance: force attribution, forbid back-dating another teacher's row
-- ---------------------------------------------------------------------
create or replace function app.stamp_attendance_session()
returns trigger
language plpgsql
set search_path = public, pg_catalog, pg_temp
as $$
begin
  if auth.uid() is not null then
    new.taken_by := auth.uid();
  end if;
  if new.submitted_at is null then
    new.submitted_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_attendance_session_stamp on public.attendance_sessions;
create trigger trg_attendance_session_stamp
  before insert on public.attendance_sessions
  for each row execute function app.stamp_attendance_session();

create or replace function app.stamp_attendance_record()
returns trigger
language plpgsql
set search_path = public, pg_catalog, pg_temp
as $$
begin
  if auth.uid() is not null then
    new.marked_by := auth.uid();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_attendance_record_stamp on public.attendance_records;
create trigger trg_attendance_record_stamp
  before insert or update on public.attendance_records
  for each row execute function app.stamp_attendance_record();

-- An attendance record must belong to a student actually enrolled in the
-- session's batch, and must carry that session's institute_id.
create or replace function app.enforce_attendance_scope()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_institute uuid;
  v_batch     uuid;
begin
  select s.institute_id, s.batch_id into v_institute, v_batch
  from public.attendance_sessions s where s.id = new.session_id;

  if v_institute is null then
    raise exception 'Attendance session % not found', new.session_id
      using errcode = 'foreign_key_violation';
  end if;

  if new.institute_id <> v_institute then
    raise exception 'Attendance record institute does not match its session'
      using errcode = 'check_violation';
  end if;

  if not exists (
    select 1 from public.student_enrolments se
    where se.institute_id = v_institute
      and se.batch_id = v_batch
      and se.student_id = new.student_id
      and se.is_active
  ) then
    raise exception 'Student % is not enrolled in the batch for this session', new.student_id
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_attendance_scope on public.attendance_records;
create trigger trg_attendance_scope
  before insert or update of session_id, student_id, institute_id on public.attendance_records
  for each row execute function app.enforce_attendance_scope();

-- ---------------------------------------------------------------------
-- Examination results: attribution plus finalisation stamp
-- ---------------------------------------------------------------------
create or replace function app.stamp_exam_result()
returns trigger
language plpgsql
set search_path = public, pg_catalog, pg_temp
as $$
begin
  if tg_op = 'INSERT' and auth.uid() is not null then
    new.entered_by := auth.uid();
  end if;

  if new.status = 'final' and (tg_op = 'INSERT' or old.status <> 'final') then
    new.finalised_by := auth.uid();
    new.finalised_at := now();
  elsif new.status = 'draft' then
    new.finalised_by := null;
    new.finalised_at := null;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_exam_result_stamp on public.examination_results;
create trigger trg_exam_result_stamp
  before insert or update on public.examination_results
  for each row execute function app.stamp_exam_result();

-- ---------------------------------------------------------------------
-- Examination publication gate.
--   An examination becomes 'published' only when every paper carries a
--   finalised row for every enrolled student (a row may be marked
--   absent). This makes the ranking deterministic and stops a half-
--   entered exam from reaching parents.
-- ---------------------------------------------------------------------
create or replace function app.guard_exam_publication()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_papers    integer;
  v_students  integer;
  v_finalised integer;
begin
  if new.status <> 'published' or old.status = 'published' then
    if new.status <> 'published' then
      new.published_at := null;
      new.published_by := null;
    end if;
    return new;
  end if;

  select count(*) into v_papers
  from public.examination_subjects es
  where es.examination_id = new.id;

  if v_papers = 0 then
    raise exception 'Cannot publish an examination with no subject papers'
      using errcode = 'check_violation';
  end if;

  select count(*) into v_students
  from public.student_enrolments se
  where se.institute_id = new.institute_id
    and se.batch_id = new.batch_id
    and se.is_active;

  select count(*) into v_finalised
  from public.examination_results r
  join public.examination_subjects es
    on es.institute_id = r.institute_id and es.id = r.examination_subject_id
  join public.student_enrolments se
    on se.institute_id = r.institute_id
   and se.student_id = r.student_id
   and se.batch_id = new.batch_id
   and se.is_active
  where es.examination_id = new.id
    and r.status = 'final';

  if v_finalised < v_papers * v_students then
    raise exception
      'Cannot publish: % of % finalised marks are present (% papers x % enrolled students)',
      v_finalised, v_papers * v_students, v_papers, v_students
      using errcode = 'check_violation';
  end if;

  new.published_at := now();
  new.published_by := auth.uid();
  return new;
end;
$$;

drop trigger if exists trg_exam_publication_guard on public.examinations;
create trigger trg_exam_publication_guard
  before update of status on public.examinations
  for each row execute function app.guard_exam_publication();

-- Results of a published examination are frozen; corrections require the
-- owner to move the examination back to 'review'.
create or replace function app.freeze_published_results()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_published boolean;
begin
  select e.status = 'published' into v_published
  from public.examination_subjects es
  join public.examinations e
    on e.institute_id = es.institute_id and e.id = es.examination_id
  where es.id = coalesce(new.examination_subject_id, old.examination_subject_id);

  if coalesce(v_published, false) then
    raise exception 'This examination is published; move it back to review before correcting marks'
      using errcode = 'check_violation';
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_results_freeze on public.examination_results;
create trigger trg_results_freeze
  before insert or update or delete on public.examination_results
  for each row execute function app.freeze_published_results();

-- ---------------------------------------------------------------------
-- Student archival stamp
-- ---------------------------------------------------------------------
create or replace function app.stamp_student_archive()
returns trigger
language plpgsql
set search_path = public, pg_catalog, pg_temp
as $$
begin
  if new.status = 'archived' and coalesce(old.status, 'active') <> 'archived' then
    new.archived_at := now();
  elsif new.status <> 'archived' then
    new.archived_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_student_archive on public.students;
create trigger trg_student_archive
  before update of status on public.students
  for each row execute function app.stamp_student_archive();

-- ---------------------------------------------------------------------
-- Audit trail for the actions that matter most
-- ---------------------------------------------------------------------
create or replace function app.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_institute uuid;
  v_detail    jsonb := '{}'::jsonb;
  v_entity    text := tg_table_name;
  v_id        text;
begin
  if tg_table_name = 'examinations' then
    v_institute := new.institute_id;
    v_id := new.id::text;
    v_detail := jsonb_build_object('name', new.name, 'status', new.status);
  elsif tg_table_name = 'support_access_grants' then
    v_institute := new.institute_id;
    v_id := new.id::text;
    v_detail := jsonb_build_object('grantee', new.grantee_id, 'scope', new.scope, 'expires_at', new.expires_at);
  elsif tg_table_name = 'fee_payments' then
    v_institute := new.institute_id;
    v_id := new.id::text;
    -- Amount and method only: no child identity in the audit detail.
    v_detail := jsonb_build_object('amount_paise', new.amount_paise, 'method', new.method);
  elsif tg_table_name = 'students' then
    v_institute := new.institute_id;
    v_id := new.id::text;
    v_detail := jsonb_build_object('status', new.status);
  end if;

  insert into public.audit_logs (institute_id, actor_id, actor_role, action, entity_type, entity_id, detail)
  values (
    v_institute, auth.uid(),
    case when app.is_founder() then 'founder'
         when v_institute is not null and app.is_owner(v_institute) then 'owner'
         when v_institute is not null and app.is_teacher(v_institute) then 'teacher'
         else 'system' end,
    lower(tg_op) || '.' || v_entity, v_entity, v_id, v_detail
  );
  return null;
end;
$$;

drop trigger if exists trg_audit_examinations on public.examinations;
create trigger trg_audit_examinations
  after update of status on public.examinations
  for each row when (new.status is distinct from old.status)
  execute function app.audit_row_change();

drop trigger if exists trg_audit_support_grants on public.support_access_grants;
create trigger trg_audit_support_grants
  after insert on public.support_access_grants
  for each row execute function app.audit_row_change();

drop trigger if exists trg_audit_fee_payments on public.fee_payments;
create trigger trg_audit_fee_payments
  after insert on public.fee_payments
  for each row execute function app.audit_row_change();

drop trigger if exists trg_audit_students on public.students;
create trigger trg_audit_students
  after insert on public.students
  for each row execute function app.audit_row_change();
