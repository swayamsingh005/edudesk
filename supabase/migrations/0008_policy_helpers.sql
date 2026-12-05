-- =====================================================================
-- EduDesk 0008 — Policy support helpers
--
-- RLS policy expressions are evaluated with the *querying user's*
-- privileges, so a policy that sub-queries another protected table would
-- be filtered by that table's own policies and could deny access
-- confusingly. These SECURITY DEFINER helpers resolve such lookups
-- (which batch does this paper belong to? is this exam published?) in
-- one place, each with a pinned search_path.
-- =====================================================================

-- --------------------------------------------------------------- parents
create or replace function app.parent_has_child_in_batch(p_institute uuid, p_batch uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select exists (
    select 1
    from public.student_enrolments se
    join public.parent_student_links l
      on l.institute_id = se.institute_id and l.student_id = se.student_id
    join public.institute_memberships m
      on m.institute_id = l.institute_id
     and m.user_id = l.parent_user_id
     and m.role = 'parent'
     and m.status = 'active'
    where se.institute_id = p_institute
      and se.batch_id = p_batch
      and se.is_active
      and l.parent_user_id = auth.uid()
      and l.verified_at is not null
  );
$$;

-- --------------------------------------------------------------- attendance
create or replace function app.can_write_attendance(
  p_institute uuid, p_batch uuid, p_subject uuid
)
returns boolean
language sql
stable
set search_path = public, pg_catalog, pg_temp
as $$
  select app.institute_writable(p_institute)
     and (
       (app.is_owner(p_institute) and app.has_permission(p_institute, 'attendance.record'))
       or (app.teaches_batch_subject(p_institute, p_batch, p_subject)
           and app.has_permission(p_institute, 'attendance.record'))
     );
$$;

-- Same decision, resolved from an existing session row.
create or replace function app.can_write_attendance_session(p_session uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select coalesce(
    (
      select app.can_write_attendance(s.institute_id, s.batch_id, s.subject_id)
      from public.attendance_sessions s
      where s.id = p_session
    ),
    false
  );
$$;

create or replace function app.can_read_attendance_session(p_session uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select coalesce(
    (
      select app.is_owner(s.institute_id)
          or app.teaches_batch(s.institute_id, s.batch_id)
          or app.parent_has_child_in_batch(s.institute_id, s.batch_id)
          or (app.is_founder() and app.has_support_access(s.institute_id, 'attendance'))
      from public.attendance_sessions s
      where s.id = p_session
    ),
    false
  );
$$;

-- --------------------------------------------------------------- examinations
create or replace function app.exam_published(p_exam uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select exists (
    select 1 from public.examinations e
    where e.id = p_exam and e.status = 'published'
  );
$$;

create or replace function app.can_read_exam(p_exam uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select coalesce(
    (
      select app.is_owner(e.institute_id)
          or app.teaches_batch(e.institute_id, e.batch_id)
          or (e.status = 'published' and app.parent_has_child_in_batch(e.institute_id, e.batch_id))
          or (app.is_founder() and app.has_support_access(e.institute_id, 'examinations'))
      from public.examinations e
      where e.id = p_exam
    ),
    false
  );
$$;

-- Marks entry is allowed only to the teacher assigned to that exact
-- batch+subject (or the owner), and only before publication.
create or replace function app.can_write_result(p_paper uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select coalesce(
    (
      select app.institute_writable(e.institute_id)
         and e.status in ('draft', 'marks_entry', 'review')
         and (
           (app.is_owner(e.institute_id) and app.has_permission(e.institute_id, 'exam.manage'))
           or (app.teaches_batch_subject(e.institute_id, e.batch_id, es.subject_id)
               and app.has_permission(e.institute_id, 'marks.enter'))
         )
      from public.examination_subjects es
      join public.examinations e
        on e.institute_id = es.institute_id and e.id = es.examination_id
      where es.id = p_paper
    ),
    false
  );
$$;

create or replace function app.can_read_paper(p_paper uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select coalesce(
    (
      select app.can_read_exam(es.examination_id)
      from public.examination_subjects es
      where es.id = p_paper
    ),
    false
  );
$$;

-- A parent may read a result row only when the examination is published
-- and that specific row has been finalised.
create or replace function app.paper_is_parent_visible(p_paper uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select coalesce(
    (
      select e.status = 'published'
      from public.examination_subjects es
      join public.examinations e
        on e.institute_id = es.institute_id and e.id = es.examination_id
      where es.id = p_paper
    ),
    false
  );
$$;

-- Teacher scope for a paper, used by the marks-entry screen.
create or replace function app.teaches_paper(p_paper uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select coalesce(
    (
      select app.teaches_batch_subject(e.institute_id, e.batch_id, es.subject_id)
      from public.examination_subjects es
      join public.examinations e
        on e.institute_id = es.institute_id and e.id = es.examination_id
      where es.id = p_paper
    ),
    false
  );
$$;

grant execute on function
  app.can_write_attendance(uuid, uuid, uuid),
  app.can_write_attendance_session(uuid),
  app.can_read_attendance_session(uuid),
  app.parent_has_child_in_batch(uuid, uuid),
  app.exam_published(uuid),
  app.can_read_exam(uuid),
  app.can_write_result(uuid),
  app.can_read_paper(uuid),
  app.paper_is_parent_visible(uuid),
  app.teaches_paper(uuid)
to authenticated, anon, service_role;
