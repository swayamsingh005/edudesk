-- =====================================================================
-- EduDesk 0009 — Row Level Security: enable, grant, police
--
-- Model
--   1. Start from zero: every table privilege is revoked from `anon` and
--      `authenticated`, then re-granted deliberately, column by column
--      where it matters.
--   2. RLS is enabled on every table. A table with no policy for a role
--      denies that role outright.
--   3. Privileged writes (memberships, roles, invitations, institute
--      status) have NO policy at all. They happen only inside SECURITY
--      DEFINER RPCs that check authorisation and write an audit row,
--      so a user cannot grant themselves a role or join an institute.
--   4. `anon` gets no direct read access to any table. The public
--      website reads two narrow views (end of file); the enquiry form is
--      the single anon INSERT.
--
-- Founder scope: the founder role is policed for *business* data —
-- institutes, subscriptions, payments, leads, tickets, audit. It has no
-- policy granting access to students, attendance, results, remarks or
-- fees. Reaching those requires an unexpired, owner-granted
-- support_access_grant, which is itself audited.
-- =====================================================================

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- ---------------------------------------------------------------------
-- Enable RLS everywhere
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','institutes','institute_memberships','role_permissions','invitations',
    'support_access_grants','audit_logs','subjects','batches','teachers','students',
    'parent_student_links','student_enrolments','teacher_assignments','class_schedules',
    'announcements','attendance_sessions','attendance_records','examinations',
    'examination_subjects','examination_results','teacher_remarks','fee_plans',
    'student_fee_assignments','fee_invoices','fee_payments','expenses',
    'admission_enquiries','enquiry_follow_ups','subscriptions','subscription_payments',
    'platform_expenses','platform_leads','support_tickets','website_configs','website_sections'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- =====================================================================
-- profiles
-- =====================================================================
grant select on public.profiles to authenticated;
-- is_founder and is_active are deliberately NOT grantable: no user can
-- promote themselves to founder even if a policy mistake let the row
-- through, because the column privilege is absent.
grant insert (id, email, full_name, phone) on public.profiles to authenticated;
grant update (full_name, phone, mfa_enrolled, last_seen_at) on public.profiles to authenticated;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
using (
  id = auth.uid()
  or app.is_founder()
  or exists (
    select 1 from public.institute_memberships m
    where m.user_id = profiles.id
      and m.status = 'active'
      and app.is_owner(m.institute_id)
  )
);

drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self on public.profiles for insert to authenticated
with check (id = auth.uid());

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update to authenticated
using (id = auth.uid()) with check (id = auth.uid());

-- =====================================================================
-- institutes
-- =====================================================================
grant select on public.institutes to authenticated;
-- Branding only. status / plan limits / fees change through RPCs.
grant update (name, owner_name, owner_phone, city, state, address, logo_path,
              brand_primary, brand_accent, website_template) on public.institutes to authenticated;

drop policy if exists institutes_select on public.institutes;
create policy institutes_select on public.institutes for select to authenticated
using (app.is_founder() or app.has_membership(id));

drop policy if exists institutes_update_branding on public.institutes;
create policy institutes_update_branding on public.institutes for update to authenticated
using (app.is_owner(id) and app.has_permission(id, 'institute.manage') and app.institute_writable(id))
with check (app.is_owner(id) and app.has_permission(id, 'institute.manage'));

-- =====================================================================
-- institute_memberships — read-only to users; written only by RPCs
-- =====================================================================
grant select on public.institute_memberships to authenticated;

drop policy if exists memberships_select on public.institute_memberships;
create policy memberships_select on public.institute_memberships for select to authenticated
using (user_id = auth.uid() or app.is_owner(institute_id) or app.is_founder());

-- =====================================================================
-- role_permissions — reference data
-- =====================================================================
grant select on public.role_permissions to authenticated;

drop policy if exists role_permissions_select on public.role_permissions;
create policy role_permissions_select on public.role_permissions for select to authenticated
using (true);

-- =====================================================================
-- invitations — issued and consumed only via RPCs
-- =====================================================================
grant select on public.invitations to authenticated;

drop policy if exists invitations_select on public.invitations;
create policy invitations_select on public.invitations for select to authenticated
using (
  (institute_id is not null and app.is_owner(institute_id))
  or (app.is_founder() and role = 'owner')
);

-- =====================================================================
-- support_access_grants — the owner is the grantor
-- =====================================================================
grant select on public.support_access_grants to authenticated;
grant insert (institute_id, grantee_id, granted_by, scope, reason, expires_at)
  on public.support_access_grants to authenticated;
grant update (revoked_at) on public.support_access_grants to authenticated;

drop policy if exists support_grants_select on public.support_access_grants;
create policy support_grants_select on public.support_access_grants for select to authenticated
using (app.is_owner(institute_id) or grantee_id = auth.uid());

drop policy if exists support_grants_insert on public.support_access_grants;
create policy support_grants_insert on public.support_access_grants for insert to authenticated
with check (
  app.is_owner(institute_id)
  and granted_by = auth.uid()
  and expires_at <= now() + interval '14 days'
);

drop policy if exists support_grants_revoke on public.support_access_grants;
create policy support_grants_revoke on public.support_access_grants for update to authenticated
using (app.is_owner(institute_id)) with check (app.is_owner(institute_id));

-- =====================================================================
-- audit_logs — append-only; no UPDATE or DELETE policy exists at all
-- =====================================================================
grant select on public.audit_logs to authenticated;

drop policy if exists audit_logs_select on public.audit_logs;
create policy audit_logs_select on public.audit_logs for select to authenticated
using (app.is_founder() or (institute_id is not null and app.is_owner(institute_id)));

-- =====================================================================
-- subjects / batches — institute structure, visible to all members
-- =====================================================================
grant select, insert, update, delete on public.subjects to authenticated;
grant select, insert, update, delete on public.batches to authenticated;

drop policy if exists subjects_select on public.subjects;
create policy subjects_select on public.subjects for select to authenticated
using (app.has_membership(institute_id));

drop policy if exists subjects_write on public.subjects;
create policy subjects_write on public.subjects for all to authenticated
using (app.is_owner(institute_id) and app.has_permission(institute_id, 'batch.manage') and app.institute_writable(institute_id))
with check (app.is_owner(institute_id) and app.has_permission(institute_id, 'batch.manage') and app.institute_writable(institute_id));

drop policy if exists batches_select on public.batches;
create policy batches_select on public.batches for select to authenticated
using (app.has_membership(institute_id));

drop policy if exists batches_write on public.batches;
create policy batches_write on public.batches for all to authenticated
using (app.is_owner(institute_id) and app.has_permission(institute_id, 'batch.manage') and app.institute_writable(institute_id))
with check (app.is_owner(institute_id) and app.has_permission(institute_id, 'batch.manage') and app.institute_writable(institute_id));

-- =====================================================================
-- teachers — owner manages; a teacher sees only their own row.
-- Colleague/parent-facing names come from v_teacher_directory below,
-- which exposes no contact details.
-- =====================================================================
grant select, insert, update, delete on public.teachers to authenticated;

drop policy if exists teachers_select on public.teachers;
create policy teachers_select on public.teachers for select to authenticated
using (app.is_owner(institute_id) or user_id = auth.uid());

drop policy if exists teachers_write on public.teachers;
create policy teachers_write on public.teachers for all to authenticated
using (app.is_owner(institute_id) and app.has_permission(institute_id, 'teacher.manage') and app.institute_writable(institute_id))
with check (app.is_owner(institute_id) and app.has_permission(institute_id, 'teacher.manage') and app.institute_writable(institute_id));

-- =====================================================================
-- students — children's records. The tightest policy in the system.
-- No DELETE policy: students are archived, per the retention rule.
-- =====================================================================
grant select, insert, update on public.students to authenticated;

drop policy if exists students_select on public.students;
create policy students_select on public.students for select to authenticated
using (
  app.is_owner(institute_id)
  or app.teaches_student(institute_id, id)
  or app.is_parent_of(id)
  or (app.is_founder() and app.has_support_access(institute_id, 'students'))
);

drop policy if exists students_insert on public.students;
create policy students_insert on public.students for insert to authenticated
with check (app.is_owner(institute_id) and app.has_permission(institute_id, 'student.manage') and app.institute_writable(institute_id));

drop policy if exists students_update on public.students;
create policy students_update on public.students for update to authenticated
using (app.is_owner(institute_id) and app.has_permission(institute_id, 'student.manage') and app.institute_writable(institute_id))
with check (app.is_owner(institute_id) and app.has_permission(institute_id, 'student.manage'));

-- =====================================================================
-- parent_student_links — written only by RPCs (invitation acceptance)
-- =====================================================================
grant select on public.parent_student_links to authenticated;

drop policy if exists parent_links_select on public.parent_student_links;
create policy parent_links_select on public.parent_student_links for select to authenticated
using (
  app.is_owner(institute_id)
  or parent_user_id = auth.uid()
  or app.teaches_student(institute_id, student_id)
);

-- =====================================================================
-- student_enrolments
-- =====================================================================
grant select, insert, update, delete on public.student_enrolments to authenticated;

drop policy if exists enrolments_select on public.student_enrolments;
create policy enrolments_select on public.student_enrolments for select to authenticated
using (
  app.is_owner(institute_id)
  or app.teaches_batch(institute_id, batch_id)
  or app.is_parent_of(student_id)
);

drop policy if exists enrolments_write on public.student_enrolments;
create policy enrolments_write on public.student_enrolments for all to authenticated
using (app.is_owner(institute_id) and app.has_permission(institute_id, 'batch.manage') and app.institute_writable(institute_id))
with check (app.is_owner(institute_id) and app.has_permission(institute_id, 'batch.manage') and app.institute_writable(institute_id));

-- =====================================================================
-- teacher_assignments
-- =====================================================================
grant select, insert, update, delete on public.teacher_assignments to authenticated;

drop policy if exists teacher_assignments_select on public.teacher_assignments;
create policy teacher_assignments_select on public.teacher_assignments for select to authenticated
using (
  app.is_owner(institute_id)
  or exists (
    select 1 from public.teachers t
    where t.institute_id = teacher_assignments.institute_id
      and t.id = teacher_assignments.teacher_id
      and t.user_id = auth.uid()
  )
);

drop policy if exists teacher_assignments_write on public.teacher_assignments;
create policy teacher_assignments_write on public.teacher_assignments for all to authenticated
using (app.is_owner(institute_id) and app.has_permission(institute_id, 'teacher.manage') and app.institute_writable(institute_id))
with check (app.is_owner(institute_id) and app.has_permission(institute_id, 'teacher.manage') and app.institute_writable(institute_id));

-- =====================================================================
-- class_schedules — timetable is visible to every member
-- =====================================================================
grant select, insert, update, delete on public.class_schedules to authenticated;

drop policy if exists schedules_select on public.class_schedules;
create policy schedules_select on public.class_schedules for select to authenticated
using (app.has_membership(institute_id));

drop policy if exists schedules_write on public.class_schedules;
create policy schedules_write on public.class_schedules for all to authenticated
using (app.is_owner(institute_id) and app.has_permission(institute_id, 'batch.manage') and app.institute_writable(institute_id))
with check (app.is_owner(institute_id) and app.has_permission(institute_id, 'batch.manage') and app.institute_writable(institute_id));

-- =====================================================================
-- announcements
-- =====================================================================
grant select, insert, update, delete on public.announcements to authenticated;

drop policy if exists announcements_select on public.announcements;
create policy announcements_select on public.announcements for select to authenticated
using (
  app.is_owner(institute_id)
  or (
    published_at is not null
    and app.has_membership(institute_id)
    and (
      (app.is_teacher(institute_id) and 'teacher' = any (audience))
      or (app.is_parent(institute_id) and 'parent' = any (audience))
    )
  )
);

drop policy if exists announcements_write on public.announcements;
create policy announcements_write on public.announcements for all to authenticated
using (app.is_owner(institute_id) and app.has_permission(institute_id, 'announcement.manage') and app.institute_writable(institute_id))
with check (app.is_owner(institute_id) and app.has_permission(institute_id, 'announcement.manage') and app.institute_writable(institute_id));

-- =====================================================================
-- attendance
-- =====================================================================
grant select, insert, update, delete on public.attendance_sessions to authenticated;
grant select, insert, update, delete on public.attendance_records to authenticated;

drop policy if exists attendance_sessions_select on public.attendance_sessions;
create policy attendance_sessions_select on public.attendance_sessions for select to authenticated
using (
  app.is_owner(institute_id)
  or app.teaches_batch(institute_id, batch_id)
  or app.parent_has_child_in_batch(institute_id, batch_id)
  or (app.is_founder() and app.has_support_access(institute_id, 'attendance'))
);

drop policy if exists attendance_sessions_insert on public.attendance_sessions;
create policy attendance_sessions_insert on public.attendance_sessions for insert to authenticated
with check (app.can_write_attendance(institute_id, batch_id, subject_id));

drop policy if exists attendance_sessions_update on public.attendance_sessions;
create policy attendance_sessions_update on public.attendance_sessions for update to authenticated
using (app.can_write_attendance(institute_id, batch_id, subject_id))
with check (app.can_write_attendance(institute_id, batch_id, subject_id));

drop policy if exists attendance_sessions_delete on public.attendance_sessions;
create policy attendance_sessions_delete on public.attendance_sessions for delete to authenticated
using (app.is_owner(institute_id) and app.institute_writable(institute_id));

drop policy if exists attendance_records_select on public.attendance_records;
create policy attendance_records_select on public.attendance_records for select to authenticated
using (
  app.is_owner(institute_id)
  or app.teaches_student(institute_id, student_id)
  or app.is_parent_of(student_id)
  or (app.is_founder() and app.has_support_access(institute_id, 'attendance'))
);

drop policy if exists attendance_records_insert on public.attendance_records;
create policy attendance_records_insert on public.attendance_records for insert to authenticated
with check (app.can_write_attendance_session(session_id));

drop policy if exists attendance_records_update on public.attendance_records;
create policy attendance_records_update on public.attendance_records for update to authenticated
using (app.can_write_attendance_session(session_id))
with check (app.can_write_attendance_session(session_id));

drop policy if exists attendance_records_delete on public.attendance_records;
create policy attendance_records_delete on public.attendance_records for delete to authenticated
using (app.is_owner(institute_id) and app.institute_writable(institute_id));

-- =====================================================================
-- examinations
-- =====================================================================
grant select on public.examinations to authenticated;
grant insert (institute_id, batch_id, name, exam_date, status, created_by) on public.examinations to authenticated;
-- published_at / published_by are stamped by trigger, never by the client.
grant update (name, exam_date, status) on public.examinations to authenticated;
grant delete on public.examinations to authenticated;

drop policy if exists examinations_select on public.examinations;
create policy examinations_select on public.examinations for select to authenticated
using (
  app.is_owner(institute_id)
  or app.teaches_batch(institute_id, batch_id)
  or (status = 'published' and app.parent_has_child_in_batch(institute_id, batch_id))
  or (app.is_founder() and app.has_support_access(institute_id, 'examinations'))
);

drop policy if exists examinations_insert on public.examinations;
create policy examinations_insert on public.examinations for insert to authenticated
with check (app.is_owner(institute_id) and app.has_permission(institute_id, 'exam.manage') and app.institute_writable(institute_id));

-- Publication is allowed to the owner, or to a teacher the owner has
-- explicitly granted 'exam.publish'.
drop policy if exists examinations_update on public.examinations;
create policy examinations_update on public.examinations for update to authenticated
using (
  app.institute_writable(institute_id)
  and (
    (app.is_owner(institute_id) and app.has_permission(institute_id, 'exam.manage'))
    or (app.teaches_batch(institute_id, batch_id) and app.has_permission(institute_id, 'exam.publish'))
  )
)
with check (
  app.institute_writable(institute_id)
  and (
    (app.is_owner(institute_id) and app.has_permission(institute_id, 'exam.manage'))
    or (app.teaches_batch(institute_id, batch_id) and app.has_permission(institute_id, 'exam.publish'))
  )
);

drop policy if exists examinations_delete on public.examinations;
create policy examinations_delete on public.examinations for delete to authenticated
using (app.is_owner(institute_id) and status = 'draft' and app.institute_writable(institute_id));

-- =====================================================================
-- examination_subjects (papers)
-- =====================================================================
grant select, insert, update, delete on public.examination_subjects to authenticated;

drop policy if exists exam_subjects_select on public.examination_subjects;
create policy exam_subjects_select on public.examination_subjects for select to authenticated
using (app.can_read_exam(examination_id));

drop policy if exists exam_subjects_write on public.examination_subjects;
create policy exam_subjects_write on public.examination_subjects for all to authenticated
using (app.is_owner(institute_id) and app.has_permission(institute_id, 'exam.manage') and app.institute_writable(institute_id))
with check (app.is_owner(institute_id) and app.has_permission(institute_id, 'exam.manage') and app.institute_writable(institute_id));

-- =====================================================================
-- examination_results
--   Parents see one row only: their own child's, on a published exam.
--   Ranks and batch averages reach parents through a SECURITY DEFINER
--   function that returns aggregates, never other children's rows.
-- =====================================================================
grant select on public.examination_results to authenticated;
grant insert (institute_id, examination_subject_id, student_id, marks_obtained, is_absent, status)
  on public.examination_results to authenticated;
grant update (marks_obtained, is_absent, status) on public.examination_results to authenticated;
grant delete on public.examination_results to authenticated;

drop policy if exists exam_results_select on public.examination_results;
create policy exam_results_select on public.examination_results for select to authenticated
using (
  app.is_owner(institute_id)
  or app.teaches_paper(examination_subject_id)
  or (
    app.is_parent_of(student_id)
    and status = 'final'
    and app.paper_is_parent_visible(examination_subject_id)
  )
  or (app.is_founder() and app.has_support_access(institute_id, 'examinations'))
);

drop policy if exists exam_results_insert on public.examination_results;
create policy exam_results_insert on public.examination_results for insert to authenticated
with check (app.can_write_result(examination_subject_id));

drop policy if exists exam_results_update on public.examination_results;
create policy exam_results_update on public.examination_results for update to authenticated
using (app.can_write_result(examination_subject_id))
with check (app.can_write_result(examination_subject_id));

drop policy if exists exam_results_delete on public.examination_results;
create policy exam_results_delete on public.examination_results for delete to authenticated
using (app.is_owner(institute_id) and app.can_write_result(examination_subject_id));

-- =====================================================================
-- teacher_remarks
-- =====================================================================
grant select, insert, update, delete on public.teacher_remarks to authenticated;

drop policy if exists remarks_select on public.teacher_remarks;
create policy remarks_select on public.teacher_remarks for select to authenticated
using (
  app.is_owner(institute_id)
  or app.teaches_student(institute_id, student_id)
  or (app.is_parent_of(student_id) and visible_to_parent)
);

drop policy if exists remarks_insert on public.teacher_remarks;
create policy remarks_insert on public.teacher_remarks for insert to authenticated
with check (
  app.institute_writable(institute_id)
  and (
    app.is_owner(institute_id)
    or (app.teaches_student(institute_id, student_id) and app.has_permission(institute_id, 'remark.write'))
  )
);

drop policy if exists remarks_update on public.teacher_remarks;
create policy remarks_update on public.teacher_remarks for update to authenticated
using (
  app.institute_writable(institute_id)
  and (app.is_owner(institute_id) or (teacher_id = app.teacher_id_for(institute_id)))
)
with check (
  app.is_owner(institute_id) or (teacher_id = app.teacher_id_for(institute_id))
);

drop policy if exists remarks_delete on public.teacher_remarks;
create policy remarks_delete on public.teacher_remarks for delete to authenticated
using (app.is_owner(institute_id) or teacher_id = app.teacher_id_for(institute_id));

-- =====================================================================
-- Fees — owner only, plus the parent's own child's invoices/receipts.
-- Teachers have NO policy here: institute finances are out of scope for
-- them, which is mandatory security scenario 4.
-- =====================================================================
grant select, insert, update, delete on public.fee_plans to authenticated;
grant select, insert, update, delete on public.student_fee_assignments to authenticated;
grant select, insert, update, delete on public.fee_invoices to authenticated;
grant select, insert, update, delete on public.fee_payments to authenticated;
grant select, insert, update, delete on public.expenses to authenticated;

drop policy if exists fee_plans_all on public.fee_plans;
create policy fee_plans_all on public.fee_plans for all to authenticated
using (app.is_owner(institute_id) and app.has_permission(institute_id, 'fee.manage'))
with check (app.is_owner(institute_id) and app.has_permission(institute_id, 'fee.manage') and app.institute_writable(institute_id));

drop policy if exists student_fee_assignments_select on public.student_fee_assignments;
create policy student_fee_assignments_select on public.student_fee_assignments for select to authenticated
using (app.is_owner(institute_id) or app.is_parent_of(student_id));

drop policy if exists student_fee_assignments_write on public.student_fee_assignments;
create policy student_fee_assignments_write on public.student_fee_assignments for all to authenticated
using (app.is_owner(institute_id) and app.has_permission(institute_id, 'fee.manage'))
with check (app.is_owner(institute_id) and app.has_permission(institute_id, 'fee.manage') and app.institute_writable(institute_id));

drop policy if exists fee_invoices_select on public.fee_invoices;
create policy fee_invoices_select on public.fee_invoices for select to authenticated
using (app.is_owner(institute_id) or app.is_parent_of(student_id));

drop policy if exists fee_invoices_write on public.fee_invoices;
create policy fee_invoices_write on public.fee_invoices for all to authenticated
using (app.is_owner(institute_id) and app.has_permission(institute_id, 'fee.manage'))
with check (app.is_owner(institute_id) and app.has_permission(institute_id, 'fee.manage') and app.institute_writable(institute_id));

drop policy if exists fee_payments_select on public.fee_payments;
create policy fee_payments_select on public.fee_payments for select to authenticated
using (app.is_owner(institute_id) or app.is_parent_of(student_id));

drop policy if exists fee_payments_write on public.fee_payments;
create policy fee_payments_write on public.fee_payments for all to authenticated
using (app.is_owner(institute_id) and app.has_permission(institute_id, 'fee.manage'))
with check (app.is_owner(institute_id) and app.has_permission(institute_id, 'fee.manage') and app.institute_writable(institute_id));

drop policy if exists expenses_all on public.expenses;
create policy expenses_all on public.expenses for all to authenticated
using (app.is_owner(institute_id) and app.has_permission(institute_id, 'finance.view'))
with check (app.is_owner(institute_id) and app.has_permission(institute_id, 'finance.view') and app.institute_writable(institute_id));

-- =====================================================================
-- Admissions. The public enquiry form is the only anon INSERT in EduDesk.
-- =====================================================================
grant select, insert, update, delete on public.admission_enquiries to authenticated;
grant insert (institute_id, student_name, guardian_name, phone, email, class_level, interested_in, source)
  on public.admission_enquiries to anon;
grant select, insert, update, delete on public.enquiry_follow_ups to authenticated;

drop policy if exists enquiries_owner_all on public.admission_enquiries;
create policy enquiries_owner_all on public.admission_enquiries for all to authenticated
using (app.is_owner(institute_id) and app.has_permission(institute_id, 'enquiry.manage'))
with check (app.is_owner(institute_id) and app.has_permission(institute_id, 'enquiry.manage') and app.institute_writable(institute_id));

drop policy if exists enquiries_public_insert on public.admission_enquiries;
create policy enquiries_public_insert on public.admission_enquiries for insert to anon
with check (
  source = 'website'
  and app.is_published_site(institute_id)
);

drop policy if exists follow_ups_all on public.enquiry_follow_ups;
create policy follow_ups_all on public.enquiry_follow_ups for all to authenticated
using (app.is_owner(institute_id) and app.has_permission(institute_id, 'enquiry.manage'))
with check (app.is_owner(institute_id) and app.has_permission(institute_id, 'enquiry.manage') and app.institute_writable(institute_id));

-- =====================================================================
-- Platform business layer — founder scope
-- =====================================================================
grant select on public.subscriptions to authenticated;
grant select on public.subscription_payments to authenticated;
grant select, insert, update, delete on public.platform_expenses to authenticated;
grant select, insert, update, delete on public.platform_leads to authenticated;
grant select, insert, update on public.support_tickets to authenticated;

drop policy if exists subscriptions_select on public.subscriptions;
create policy subscriptions_select on public.subscriptions for select to authenticated
using (app.is_founder() or app.is_owner(institute_id));

drop policy if exists sub_payments_select on public.subscription_payments;
create policy sub_payments_select on public.subscription_payments for select to authenticated
using (app.is_founder() or app.is_owner(institute_id));

drop policy if exists platform_expenses_all on public.platform_expenses;
create policy platform_expenses_all on public.platform_expenses for all to authenticated
using (app.is_founder()) with check (app.is_founder());

drop policy if exists platform_leads_all on public.platform_leads;
create policy platform_leads_all on public.platform_leads for all to authenticated
using (app.is_founder()) with check (app.is_founder());

drop policy if exists tickets_select on public.support_tickets;
create policy tickets_select on public.support_tickets for select to authenticated
using (app.is_founder() or (institute_id is not null and app.is_owner(institute_id)));

drop policy if exists tickets_insert on public.support_tickets;
create policy tickets_insert on public.support_tickets for insert to authenticated
with check (
  raised_by = auth.uid()
  and (app.is_founder() or (institute_id is not null and app.has_membership(institute_id)))
);

drop policy if exists tickets_update on public.support_tickets;
create policy tickets_update on public.support_tickets for update to authenticated
using (app.is_founder() or (institute_id is not null and app.is_owner(institute_id)))
with check (app.is_founder() or (institute_id is not null and app.is_owner(institute_id)));

-- =====================================================================
-- Website configuration — owner edits, founder configures templates.
-- `anon` reads the two views at the end of this file, not these tables.
-- =====================================================================
grant select, insert, update, delete on public.website_configs to authenticated;
grant select, insert, update, delete on public.website_sections to authenticated;

drop policy if exists website_configs_select on public.website_configs;
create policy website_configs_select on public.website_configs for select to authenticated
using (app.is_founder() or app.has_membership(institute_id));

drop policy if exists website_configs_write on public.website_configs;
create policy website_configs_write on public.website_configs for all to authenticated
using (
  app.is_founder()
  or (app.is_owner(institute_id) and app.has_permission(institute_id, 'website.manage') and app.institute_writable(institute_id))
)
with check (
  app.is_founder()
  or (app.is_owner(institute_id) and app.has_permission(institute_id, 'website.manage') and app.institute_writable(institute_id))
);

drop policy if exists website_sections_select on public.website_sections;
create policy website_sections_select on public.website_sections for select to authenticated
using (app.is_founder() or app.has_membership(institute_id));

drop policy if exists website_sections_write on public.website_sections;
create policy website_sections_write on public.website_sections for all to authenticated
using (
  app.is_founder()
  or (app.is_owner(institute_id) and app.has_permission(institute_id, 'website.manage') and app.institute_writable(institute_id))
)
with check (
  app.is_founder()
  or (app.is_owner(institute_id) and app.has_permission(institute_id, 'website.manage') and app.institute_writable(institute_id))
);

-- =====================================================================
-- Public surface: exactly two views, exactly these columns.
--   security_invoker = false, so each view runs with the definer's
--   rights and carries its own published-only filter. Nothing here can
--   reach a student, a mark, an attendance row or a fee.
-- =====================================================================
drop view if exists public.v_public_sites;
create view public.v_public_sites
with (security_invoker = false) as
select
  i.id            as institute_id,
  i.slug,
  i.name,
  w.template,
  w.headline,
  w.tagline,
  w.about,
  w.hero_image_url,
  w.logo_url,
  w.primary_color,
  w.accent_color,
  w.font_choice,
  w.contact_phone,
  w.contact_email,
  w.address,
  w.map_embed_url,
  w.show_results
from public.website_configs w
join public.institutes i on i.id = w.institute_id
where w.is_published
  and i.status = 'active';

drop view if exists public.v_public_site_sections;
create view public.v_public_site_sections
with (security_invoker = false) as
select
  s.institute_id,
  i.slug,
  s.kind,
  s.title,
  s.body,
  s.items,
  s.sort_order
from public.website_sections s
join public.institutes i on i.id = s.institute_id
join public.website_configs w on w.institute_id = s.institute_id
where s.is_visible
  and w.is_published
  and i.status = 'active';

grant select on public.v_public_sites to anon, authenticated;
grant select on public.v_public_site_sections to anon, authenticated;

-- Teacher names without contact details, for colleagues and parents.
drop view if exists public.v_teacher_directory;
create view public.v_teacher_directory
with (security_invoker = false) as
select t.id, t.institute_id, t.full_name, t.qualification, t.is_active
from public.teachers t
where app.has_membership(t.institute_id);

grant select on public.v_teacher_directory to authenticated;

comment on view public.v_public_sites is
  'The entire public read surface for institute websites. Column list is the allow-list.';
