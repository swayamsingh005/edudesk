-- =====================================================================
-- EduDesk 0015 — Archiving a student ends their batch enrolment
--
-- Found by driving the owner's dashboard in a browser: a student was
-- added, archived, and from then on no examination for that batch could
-- be published.
--
-- The cause: `status = 'archived'` on the student left
-- student_enrolments.is_active = true, so the archived child stayed in
-- the batch roster that app.exam_totals builds. The roster then expected
-- a mark for a child who was no longer attending, and the publication
-- guard — which rightly refuses to publish an examination with marks
-- missing — blocked it for good. The institute would have had no way out
-- except re-activating a student who had left.
--
-- Enrolment is ended in the database rather than in the archive action,
-- so it holds for every route that archives a student: the owner's
-- dashboard, a future bulk import, a support script, or a direct API
-- call. Restoring a student deliberately does NOT re-enrol them: which
-- batch a returning student joins is a decision for the institute, and
-- the interface says so when the student is restored.
--
-- Known limitation, carried into the Phase 2 list: ranks and batch
-- averages are computed live from the current roster, so archiving a
-- student changes the rank list of an examination they had already sat.
-- Snapshotting results at publication would fix that and is not done
-- here.
-- =====================================================================

create or replace function app.end_enrolment_on_archive()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
begin
  if new.status = 'archived' and coalesce(old.status, 'active') <> 'archived' then
    update public.student_enrolments
       set is_active = false,
           left_on = coalesce(left_on, current_date)
     where institute_id = new.institute_id
       and student_id = new.id
       and is_active;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_student_archive_unenrol on public.students;
create trigger trg_student_archive_unenrol
  after update of status on public.students
  for each row execute function app.end_enrolment_on_archive();

-- Repair any existing data: an already-archived student should not be
-- sitting in a live roster.
update public.student_enrolments se
   set is_active = false,
       left_on = coalesce(se.left_on, current_date)
  from public.students s
 where s.institute_id = se.institute_id
   and s.id = se.student_id
   and s.status = 'archived'
   and se.is_active;
