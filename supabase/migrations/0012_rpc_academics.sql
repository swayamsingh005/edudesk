-- =====================================================================
-- EduDesk 0012 — Academic RPCs and analytics
--
-- Attendance submission, marks entry, publication, and the deterministic
-- analytics behind the parent dashboard. All arithmetic is plain SQL:
-- no AI service, no paid API.
--
-- RANKING RULES (documented because edge cases decide correctness)
--   * total        = sum of marks across the examination's papers;
--                    a paper marked ABSENT contributes 0.
--   * complete     = the student has a row for every paper.
--   * rank         = DENSE_RANK over complete students by total desc, so
--                    tied totals share a rank and the next rank is not
--                    skipped.
--   * incomplete students receive rank NULL and are excluded from the
--                    batch average, rather than being ranked on partial data.
-- =====================================================================

-- =====================================================================
-- submit_attendance — one call, one session, no duplicates.
-- =====================================================================
create or replace function public.submit_attendance(
  p_institute uuid,
  p_batch     uuid,
  p_subject   uuid,
  p_date      date,
  p_period    smallint,
  p_marks     jsonb,            -- [{"student_id":"...","mark":"present","remark":null}]
  p_note      text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_session uuid;
  v_item    jsonb;
  v_sid     uuid;
  v_mark    app.attendance_mark;
  v_count   integer := 0;
  v_enrolled integer;
begin
  if not app.can_write_attendance(p_institute, p_batch, p_subject) then
    raise exception 'You are not authorised to record attendance for this batch and subject'
      using errcode = 'insufficient_privilege';
  end if;
  if p_date is null or p_date > current_date then
    raise exception 'Attendance cannot be recorded for a future date' using errcode = 'check_violation';
  end if;
  if p_marks is null or jsonb_typeof(p_marks) <> 'array' or jsonb_array_length(p_marks) = 0 then
    raise exception 'No attendance marks supplied' using errcode = 'check_violation';
  end if;

  -- One session per batch+subject+date+period: a re-submission updates
  -- the same session rather than creating a duplicate.
  insert into public.attendance_sessions (institute_id, batch_id, subject_id, session_date, period_no, note)
  values (p_institute, p_batch, p_subject, p_date, coalesce(p_period, 1::smallint), p_note)
  on conflict (institute_id, batch_id, subject_id, session_date, period_no)
    do update set note = coalesce(excluded.note, public.attendance_sessions.note),
                  submitted_at = now()
  returning id into v_session;

  for v_item in select * from jsonb_array_elements(p_marks)
  loop
    v_sid := (v_item ->> 'student_id')::uuid;
    begin
      v_mark := (v_item ->> 'mark')::app.attendance_mark;
    exception when invalid_text_representation then
      raise exception 'Invalid attendance mark "%": use present, absent or leave', v_item ->> 'mark'
        using errcode = 'check_violation';
    end;

    -- The trigger in 0010 also enforces enrolment; this gives a clearer
    -- message and keeps the whole submission atomic.
    select count(*) into v_enrolled
    from public.student_enrolments se
    where se.institute_id = p_institute and se.batch_id = p_batch
      and se.student_id = v_sid and se.is_active;

    if v_enrolled = 0 then
      raise exception 'Student % is not enrolled in this batch', v_sid using errcode = 'check_violation';
    end if;

    insert into public.attendance_records (institute_id, session_id, student_id, mark, remark)
    values (p_institute, v_session, v_sid, v_mark, nullif(trim(coalesce(v_item ->> 'remark', '')), ''))
    on conflict (session_id, student_id) do update
      set mark = excluded.mark, remark = excluded.remark, marked_by = auth.uid(), updated_at = now();

    v_count := v_count + 1;
  end loop;

  perform app.write_audit(p_institute, 'attendance.submitted', 'attendance_sessions', v_session::text,
    jsonb_build_object('batch', p_batch, 'date', p_date, 'records', v_count));

  return jsonb_build_object('ok', true, 'session_id', v_session, 'records', v_count);
end;
$$;

-- =====================================================================
-- save_marks — bulk marks entry for one paper, draft or final.
-- =====================================================================
create or replace function public.save_marks(
  p_paper    uuid,
  p_entries  jsonb,              -- [{"student_id":"...","marks":41.5,"absent":false}]
  p_finalise boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_institute uuid;
  v_max       numeric(6,2);
  v_item      jsonb;
  v_sid       uuid;
  v_marks     numeric(6,2);
  v_absent    boolean;
  v_count     integer := 0;
  v_status    app.result_status;
begin
  if not app.can_write_result(p_paper) then
    raise exception 'You are not authorised to enter marks for this paper, or the examination is closed'
      using errcode = 'insufficient_privilege';
  end if;

  select es.institute_id, es.max_marks into v_institute, v_max
  from public.examination_subjects es where es.id = p_paper;

  if v_institute is null then
    raise exception 'Examination paper not found' using errcode = 'no_data_found';
  end if;
  if p_entries is null or jsonb_typeof(p_entries) <> 'array' then
    raise exception 'No marks supplied' using errcode = 'check_violation';
  end if;

  -- Finalising requires 'exam.publish' or owner rights; a plain
  -- marks-entry teacher can only save drafts.
  if p_finalise and not (
       app.is_owner(v_institute) or app.has_permission(v_institute, 'exam.publish')
     ) then
    raise exception 'You may save drafts but not finalise results for this examination'
      using errcode = 'insufficient_privilege';
  end if;

  v_status := case when p_finalise then 'final'::app.result_status else 'draft'::app.result_status end;

  for v_item in select * from jsonb_array_elements(p_entries)
  loop
    v_sid    := (v_item ->> 'student_id')::uuid;
    v_absent := coalesce((v_item ->> 'absent')::boolean, false);
    v_marks  := case when v_absent then null else nullif(v_item ->> 'marks', '')::numeric end;

    if not v_absent and v_marks is null then
      -- A blank entry stays blank: it is a missing mark, not a zero.
      continue;
    end if;
    if v_marks is not null and (v_marks < 0 or v_marks > v_max) then
      raise exception 'Marks % for student % are outside the range 0 to %', v_marks, v_sid, v_max
        using errcode = 'check_violation';
    end if;

    insert into public.examination_results (
      institute_id, examination_subject_id, student_id, marks_obtained, is_absent, status
    ) values (v_institute, p_paper, v_sid, v_marks, v_absent, v_status)
    on conflict (examination_subject_id, student_id) do update
      set marks_obtained = excluded.marks_obtained,
          is_absent      = excluded.is_absent,
          status         = excluded.status,
          updated_at     = now();

    v_count := v_count + 1;
  end loop;

  -- Move the examination out of 'draft' once marks begin to arrive.
  update public.examinations e
     set status = 'marks_entry'
   where e.id = (select examination_id from public.examination_subjects where id = p_paper)
     and e.status = 'draft';

  perform app.write_audit(v_institute, 'marks.saved', 'examination_subjects', p_paper::text,
    jsonb_build_object('entries', v_count, 'finalised', p_finalise));

  return jsonb_build_object('ok', true, 'saved', v_count, 'status', v_status);
end;
$$;

-- =====================================================================
-- publish_examination — owner, or a teacher granted 'exam.publish'.
-- The trigger in 0010 refuses to publish an incomplete examination.
-- =====================================================================
create or replace function public.publish_examination(p_exam uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare v_inst uuid; v_batch uuid;
begin
  select institute_id, batch_id into v_inst, v_batch from public.examinations where id = p_exam;
  if v_inst is null then
    raise exception 'Examination not found' using errcode = 'no_data_found';
  end if;

  if not (
    (app.is_owner(v_inst) and app.has_permission(v_inst, 'exam.publish'))
    or (app.teaches_batch(v_inst, v_batch) and app.has_permission(v_inst, 'exam.publish'))
  ) then
    raise exception 'You are not authorised to publish this examination'
      using errcode = 'insufficient_privilege';
  end if;

  update public.examinations set status = 'published' where id = p_exam;
  return jsonb_build_object('ok', true, 'examination_id', p_exam);
end;
$$;

create or replace function public.reopen_examination(p_exam uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare v_inst uuid;
begin
  select institute_id into v_inst from public.examinations where id = p_exam;
  if v_inst is null then
    raise exception 'Examination not found' using errcode = 'no_data_found';
  end if;
  if not app.is_owner(v_inst) then
    raise exception 'Only an owner may reopen a published examination for correction'
      using errcode = 'insufficient_privilege';
  end if;

  update public.examinations set status = 'review' where id = p_exam;
  perform app.write_audit(v_inst, 'examination.reopened', 'examinations', p_exam::text, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

-- =====================================================================
-- Ranking engine (internal; callers use the guarded wrappers below)
-- =====================================================================
create or replace function app.exam_totals(p_exam uuid)
returns table (
  student_id uuid, total numeric, max_total numeric, percentage numeric,
  papers_done integer, papers_total integer, complete boolean, rank integer
)
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  with exam as (
    select e.id, e.institute_id, e.batch_id from public.examinations e where e.id = p_exam
  ),
  papers as (
    select es.id, es.max_marks
    from public.examination_subjects es, exam
    where es.examination_id = exam.id and es.institute_id = exam.institute_id
  ),
  roster as (
    select se.student_id
    from public.student_enrolments se, exam
    where se.institute_id = exam.institute_id
      and se.batch_id = exam.batch_id
      and se.is_active
  ),
  totals as (
    select
      r.student_id,
      coalesce(sum(coalesce(res.marks_obtained, 0)), 0)::numeric            as total,
      (select coalesce(sum(max_marks), 0) from papers)::numeric             as max_total,
      count(res.id)::integer                                               as papers_done,
      (select count(*) from papers)::integer                               as papers_total
    from roster r
    left join public.examination_results res
      on res.student_id = r.student_id
     and res.examination_subject_id in (select id from papers)
    group by r.student_id
  )
  select
    t.student_id,
    t.total,
    t.max_total,
    case when t.max_total > 0 then round(t.total * 100.0 / t.max_total, 2) else null end as percentage,
    t.papers_done,
    t.papers_total,
    (t.papers_done = t.papers_total and t.papers_total > 0)                 as complete,
    case
      when t.papers_done = t.papers_total and t.papers_total > 0
      then dense_rank() over (
             partition by (t.papers_done = t.papers_total and t.papers_total > 0)
             order by t.total desc
           )::integer
      else null
    end                                                                     as rank
  from totals t
  order by t.total desc;
$$;

-- Owner / assigned teacher view: the whole batch, with names.
create or replace function public.exam_batch_report(p_exam uuid)
returns table (
  student_id uuid, roll_no text, full_name text, total numeric, max_total numeric,
  percentage numeric, rank integer, complete boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare v_inst uuid; v_batch uuid;
begin
  select institute_id, batch_id into v_inst, v_batch from public.examinations where id = p_exam;
  if v_inst is null then
    raise exception 'Examination not found' using errcode = 'no_data_found';
  end if;

  if not (
    app.is_owner(v_inst)
    or app.teaches_batch(v_inst, v_batch)
    or (app.is_founder() and app.has_support_access(v_inst, 'examinations'))
  ) then
    raise exception 'You are not authorised to view this batch report'
      using errcode = 'insufficient_privilege';
  end if;

  return query
    select t.student_id, s.roll_no, s.full_name, t.total, t.max_total, t.percentage, t.rank, t.complete
    from app.exam_totals(p_exam) t
    join public.students s on s.id = t.student_id
    order by t.rank nulls last, s.full_name;
end;
$$;

-- =====================================================================
-- Parent-facing report: this child's own marks, plus batch aggregates.
--   No other child's identity, marks or record is returned, which is
--   mandatory security scenario 15.
-- =====================================================================
create or replace function public.exam_student_report(p_exam uuid, p_student uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_inst      uuid;
  v_batch     uuid;
  v_status    app.exam_status;
  v_is_parent boolean;
  v_row       record;
  v_subjects  jsonb;
  v_agg       record;
begin
  select institute_id, batch_id, status into v_inst, v_batch, v_status
  from public.examinations where id = p_exam;
  if v_inst is null then
    raise exception 'Examination not found' using errcode = 'no_data_found';
  end if;

  v_is_parent := app.is_parent_of(p_student);

  if not (
    app.is_owner(v_inst)
    or app.teaches_student(v_inst, p_student)
    or v_is_parent
    or (app.is_founder() and app.has_support_access(v_inst, 'examinations'))
  ) then
    raise exception 'You are not authorised to view this student''s report'
      using errcode = 'insufficient_privilege';
  end if;

  -- A parent sees a report only after publication.
  if v_is_parent and not app.is_owner(v_inst) and v_status <> 'published' then
    return jsonb_build_object('published', false);
  end if;

  select * into v_row from app.exam_totals(p_exam) t where t.student_id = p_student;
  if v_row is null then
    return jsonb_build_object('published', v_status = 'published', 'enrolled', false);
  end if;

  select jsonb_agg(
           jsonb_build_object(
             'subject', sub.name,
             'max_marks', es.max_marks,
             'marks', r.marks_obtained,
             'absent', r.is_absent,
             'percentage', case when es.max_marks > 0 and r.marks_obtained is not null
                                then round(r.marks_obtained * 100.0 / es.max_marks, 2) end
           ) order by sub.name
         ) into v_subjects
  from public.examination_subjects es
  join public.subjects sub on sub.id = es.subject_id and sub.institute_id = es.institute_id
  left join public.examination_results r
    on r.examination_subject_id = es.id and r.student_id = p_student
  where es.examination_id = p_exam;

  -- Aggregates over complete students only: counts and averages, no rows.
  select count(*)::int                        as batch_size,
         round(avg(total), 2)                 as batch_average,
         max(total)                           as batch_highest,
         round(avg(percentage), 2)            as batch_average_pct
    into v_agg
  from app.exam_totals(p_exam) t
  where t.complete;

  return jsonb_build_object(
    'published',        v_status = 'published',
    'enrolled',         true,
    'student_id',       p_student,
    'total',            v_row.total,
    'max_total',        v_row.max_total,
    'percentage',       v_row.percentage,
    'rank',             v_row.rank,
    'complete',         v_row.complete,
    'papers_done',      v_row.papers_done,
    'papers_total',     v_row.papers_total,
    'subjects',         coalesce(v_subjects, '[]'::jsonb),
    'batch_size',       coalesce(v_agg.batch_size, 0),
    'batch_average',    v_agg.batch_average,
    'batch_average_pct',v_agg.batch_average_pct,
    'batch_highest',    v_agg.batch_highest
  );
end;
$$;

-- Historical performance: one row per published examination.
create or replace function public.student_exam_history(p_student uuid)
returns table (
  examination_id uuid, examination_name text, exam_date date,
  total numeric, max_total numeric, percentage numeric, rank integer, batch_size integer
)
language plpgsql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare v_inst uuid;
begin
  select institute_id into v_inst from public.students where id = p_student;
  if v_inst is null then
    raise exception 'Student not found' using errcode = 'no_data_found';
  end if;

  if not (
    app.is_owner(v_inst) or app.teaches_student(v_inst, p_student) or app.is_parent_of(p_student)
  ) then
    raise exception 'You are not authorised to view this history'
      using errcode = 'insufficient_privilege';
  end if;

  return query
  select e.id, e.name, e.exam_date, t.total, t.max_total, t.percentage, t.rank,
         (select count(*)::int from app.exam_totals(e.id) x where x.complete)
  from public.examinations e
  join public.student_enrolments se
    on se.institute_id = e.institute_id and se.batch_id = e.batch_id
   and se.student_id = p_student and se.is_active
  cross join lateral app.exam_totals(e.id) t
  where e.status = 'published'
    and t.student_id = p_student
  order by e.exam_date nulls last, e.name;
end;
$$;

-- =====================================================================
-- Attendance analytics
-- =====================================================================
create or replace function public.student_attendance_summary(
  p_student uuid, p_from date default null, p_to date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_inst uuid;
  v_from date := coalesce(p_from, date_trunc('month', current_date)::date);
  v_to   date := coalesce(p_to, current_date);
  v_res  jsonb;
begin
  select institute_id into v_inst from public.students where id = p_student;
  if v_inst is null then
    raise exception 'Student not found' using errcode = 'no_data_found';
  end if;

  if not (
    app.is_owner(v_inst)
    or app.teaches_student(v_inst, p_student)
    or app.is_parent_of(p_student)
    or (app.is_founder() and app.has_support_access(v_inst, 'attendance'))
  ) then
    raise exception 'You are not authorised to view this attendance'
      using errcode = 'insufficient_privilege';
  end if;

  select jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'present', count(*) filter (where r.mark = 'present'),
    'absent',  count(*) filter (where r.mark = 'absent'),
    'leave',   count(*) filter (where r.mark = 'leave'),
    'sessions', count(*),
    -- Leave is excluded from the denominator: it is neither attendance
    -- nor an unexplained absence.
    'percentage', case
      when count(*) filter (where r.mark in ('present','absent')) > 0
      then round(
        count(*) filter (where r.mark = 'present') * 100.0
        / count(*) filter (where r.mark in ('present','absent')), 2)
      else null end
  ) into v_res
  from public.attendance_records r
  join public.attendance_sessions s on s.id = r.session_id
  where r.student_id = p_student
    and s.session_date between v_from and v_to;

  return v_res;
end;
$$;

create or replace function public.student_attendance_history(
  p_student uuid, p_limit integer default 60
)
returns table (session_date date, subject_name text, mark app.attendance_mark, remark text)
language plpgsql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare v_inst uuid;
begin
  select institute_id into v_inst from public.students where id = p_student;
  if v_inst is null then
    raise exception 'Student not found' using errcode = 'no_data_found';
  end if;
  if not (
    app.is_owner(v_inst) or app.teaches_student(v_inst, p_student) or app.is_parent_of(p_student)
  ) then
    raise exception 'You are not authorised to view this attendance'
      using errcode = 'insufficient_privilege';
  end if;

  return query
  select s.session_date, sub.name, r.mark, r.remark
  from public.attendance_records r
  join public.attendance_sessions s on s.id = r.session_id
  join public.subjects sub on sub.id = s.subject_id
  where r.student_id = p_student
  order by s.session_date desc, sub.name
  limit least(greatest(coalesce(p_limit, 60), 1), 365);
end;
$$;

-- =====================================================================
-- Owner dashboard summary (one round trip)
-- =====================================================================
create or replace function public.institute_overview(p_institute uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare v jsonb;
begin
  if not app.is_owner(p_institute) then
    raise exception 'Owner access required' using errcode = 'insufficient_privilege';
  end if;

  select jsonb_build_object(
    'students_active', (select count(*) from public.students where institute_id = p_institute and status = 'active'),
    'students_archived', (select count(*) from public.students where institute_id = p_institute and status = 'archived'),
    'teachers_active', (select count(*) from public.teachers where institute_id = p_institute and is_active),
    'batches_active', (select count(*) from public.batches where institute_id = p_institute and is_active),
    'recent_admissions', (select count(*) from public.students
                           where institute_id = p_institute and admission_date >= current_date - 30),
    'fees_collected_month_paise', (select coalesce(sum(amount_paise), 0) from public.fee_payments
                                    where institute_id = p_institute
                                      and paid_on >= date_trunc('month', current_date)::date),
    'fees_pending_paise', (
      select coalesce(sum(i.amount_paise), 0) - coalesce((
        select sum(p.amount_paise) from public.fee_payments p
        join public.fee_invoices fi on fi.id = p.invoice_id
        where fi.institute_id = p_institute and fi.status <> 'cancelled'
      ), 0)
      from public.fee_invoices i
      where i.institute_id = p_institute and i.status in ('pending', 'partially_paid')
    ),
    'expenses_month_paise', (select coalesce(sum(amount_paise), 0) from public.expenses
                              where institute_id = p_institute
                                and spent_on >= date_trunc('month', current_date)::date),
    'attendance_pct_month', (
      select case when count(*) filter (where r.mark in ('present','absent')) > 0
                  then round(count(*) filter (where r.mark = 'present') * 100.0
                             / count(*) filter (where r.mark in ('present','absent')), 2) end
      from public.attendance_records r
      join public.attendance_sessions s on s.id = r.session_id
      where r.institute_id = p_institute
        and s.session_date >= date_trunc('month', current_date)::date
    ),
    'exams_upcoming', (select count(*) from public.examinations
                        where institute_id = p_institute and status in ('draft','marks_entry','review')),
    'exams_published', (select count(*) from public.examinations
                         where institute_id = p_institute and status = 'published'),
    'enquiries_open', (select count(*) from public.admission_enquiries
                        where institute_id = p_institute and status not in ('converted','lost')),
    'subscription_status', (select status from public.subscriptions where institute_id = p_institute)
  ) into v;

  return v;
end;
$$;

-- =====================================================================
-- Data portability (section 13 / 16): the owner exports their own data.
-- =====================================================================
create or replace function public.export_institute_data(p_institute uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare v jsonb;
begin
  if not app.is_owner(p_institute) then
    raise exception 'Owner access required' using errcode = 'insufficient_privilege';
  end if;

  select jsonb_build_object(
    'exported_at', now(),
    'institute', (select to_jsonb(i) - 'created_by' from public.institutes i where i.id = p_institute),
    'batches',   (select coalesce(jsonb_agg(to_jsonb(b)), '[]'::jsonb) from public.batches b where b.institute_id = p_institute),
    'subjects',  (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from public.subjects s where s.institute_id = p_institute),
    'students',  (select coalesce(jsonb_agg(to_jsonb(st)), '[]'::jsonb) from public.students st where st.institute_id = p_institute),
    'teachers',  (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.teachers t where t.institute_id = p_institute),
    'enrolments',(select coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb) from public.student_enrolments e where e.institute_id = p_institute),
    'attendance',(select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) from public.attendance_records r where r.institute_id = p_institute),
    'examinations', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.examinations x where x.institute_id = p_institute),
    'results',   (select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) from public.examination_results r where r.institute_id = p_institute),
    'fee_invoices', (select coalesce(jsonb_agg(to_jsonb(f)), '[]'::jsonb) from public.fee_invoices f where f.institute_id = p_institute),
    'fee_payments', (select coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) from public.fee_payments p where p.institute_id = p_institute)
  ) into v;

  perform app.write_audit(p_institute, 'institute.data_exported', 'institutes', p_institute::text, '{}'::jsonb);
  return v;
end;
$$;

-- =====================================================================
-- Grants
-- =====================================================================
revoke all on function public.submit_attendance(uuid,uuid,uuid,date,smallint,jsonb,text) from public;
revoke all on function public.save_marks(uuid,jsonb,boolean) from public;
revoke all on function public.publish_examination(uuid) from public;
revoke all on function public.reopen_examination(uuid) from public;
revoke all on function public.exam_batch_report(uuid) from public;
revoke all on function public.exam_student_report(uuid,uuid) from public;
revoke all on function public.student_exam_history(uuid) from public;
revoke all on function public.student_attendance_summary(uuid,date,date) from public;
revoke all on function public.student_attendance_history(uuid,integer) from public;
revoke all on function public.institute_overview(uuid) from public;
revoke all on function public.export_institute_data(uuid) from public;
revoke all on function app.exam_totals(uuid) from public;

-- As in 0011: `anon` is revoked explicitly, because Supabase's default
-- privileges grant it EXECUTE on every new function in `public`.
revoke all on function public.submit_attendance(uuid,uuid,uuid,date,smallint,jsonb,text) from anon;
revoke all on function public.save_marks(uuid,jsonb,boolean) from anon;
revoke all on function public.publish_examination(uuid) from anon;
revoke all on function public.reopen_examination(uuid) from anon;
revoke all on function public.exam_batch_report(uuid) from anon;
revoke all on function public.exam_student_report(uuid,uuid) from anon;
revoke all on function public.student_exam_history(uuid) from anon;
revoke all on function public.student_attendance_summary(uuid,date,date) from anon;
revoke all on function public.student_attendance_history(uuid,integer) from anon;
revoke all on function public.institute_overview(uuid) from anon;
revoke all on function public.export_institute_data(uuid) from anon;
-- The ranking engine is internal: no end-user role may call it directly.
revoke all on function app.exam_totals(uuid) from anon, authenticated;

grant execute on function
  public.submit_attendance(uuid,uuid,uuid,date,smallint,jsonb,text),
  public.save_marks(uuid,jsonb,boolean),
  public.publish_examination(uuid),
  public.reopen_examination(uuid),
  public.exam_batch_report(uuid),
  public.exam_student_report(uuid,uuid),
  public.student_exam_history(uuid),
  public.student_attendance_summary(uuid,date,date),
  public.student_attendance_history(uuid,integer),
  public.institute_overview(uuid),
  public.export_institute_data(uuid)
to authenticated;
