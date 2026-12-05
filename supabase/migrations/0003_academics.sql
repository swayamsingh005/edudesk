-- =====================================================================
-- EduDesk 0003 — Academic structure
--   subjects, batches, students, teachers, parent links, enrolments,
--   teacher assignments, class schedules, announcements
--
-- TENANT INTEGRITY TECHNIQUE
--   Every tenant table carries institute_id and declares
--   UNIQUE (institute_id, id). Child tables reference the *composite*
--   key (institute_id, parent_id). PostgreSQL then makes it structurally
--   impossible to attach, say, Institute A's student to Institute B's
--   batch — the foreign key itself fails. This is enforcement in the
--   data model, independent of RLS and of application code.
-- =====================================================================

-- ---------------------------------------------------------------------
-- subjects
-- ---------------------------------------------------------------------
create table if not exists public.subjects (
  id            uuid primary key default gen_random_uuid(),
  institute_id  uuid not null references public.institutes(id) on delete cascade,
  name          text not null,
  code          text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint subjects_tenant_key unique (institute_id, id),
  constraint subjects_name_unique unique (institute_id, name)
);

drop trigger if exists trg_subjects_touch on public.subjects;
create trigger trg_subjects_touch before update on public.subjects
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- batches
-- ---------------------------------------------------------------------
create table if not exists public.batches (
  id            uuid primary key default gen_random_uuid(),
  institute_id  uuid not null references public.institutes(id) on delete cascade,
  name          text not null,
  academic_year text,
  class_level   text,
  start_time    time,
  end_time      time,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint batches_tenant_key unique (institute_id, id),
  constraint batches_name_unique unique (institute_id, name),
  constraint batches_time_order check (end_time is null or start_time is null or end_time > start_time)
);

drop trigger if exists trg_batches_touch on public.batches;
create trigger trg_batches_touch before update on public.batches
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- teachers : per-institute teaching profile for a user.
--   A user may hold teacher profiles at several authorised institutes.
-- ---------------------------------------------------------------------
create table if not exists public.teachers (
  id            uuid primary key default gen_random_uuid(),
  institute_id  uuid not null references public.institutes(id) on delete cascade,
  user_id       uuid references public.profiles(id) on delete set null,
  full_name     text not null,
  email         citext,
  phone         text,
  qualification text,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint teachers_tenant_key unique (institute_id, id),
  constraint teachers_user_unique unique (institute_id, user_id)
);

create index if not exists teachers_user_idx on public.teachers (user_id);

drop trigger if exists trg_teachers_touch on public.teachers;
create trigger trg_teachers_touch before update on public.teachers
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- students : children. Not users in V1. Minimal personal data.
-- ---------------------------------------------------------------------
create table if not exists public.students (
  id             uuid primary key default gen_random_uuid(),
  institute_id   uuid not null references public.institutes(id) on delete cascade,
  roll_no        text,
  full_name      text not null,
  date_of_birth  date,
  gender         text,
  guardian_name  text,
  guardian_phone text,
  school_name    text,
  class_level    text,
  admission_date date not null default current_date,
  status         app.student_status not null default 'active',
  archived_at    timestamptz,
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint students_tenant_key unique (institute_id, id),
  constraint students_roll_unique unique (institute_id, roll_no)
);

create index if not exists students_institute_idx on public.students (institute_id, status);

drop trigger if exists trg_students_touch on public.students;
create trigger trg_students_touch before update on public.students
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- parent_student_links : verified parent-child relationships.
--   Written only by SECURITY DEFINER RPCs (invitation acceptance or
--   owner action), never directly by a parent.
-- ---------------------------------------------------------------------
create table if not exists public.parent_student_links (
  id             uuid primary key default gen_random_uuid(),
  institute_id   uuid not null references public.institutes(id) on delete cascade,
  parent_user_id uuid not null references public.profiles(id) on delete cascade,
  student_id     uuid not null,
  relationship   text not null default 'guardian',
  verified_at    timestamptz,
  created_at     timestamptz not null default now(),
  constraint parent_links_unique unique (institute_id, parent_user_id, student_id),
  -- composite FK: the student must belong to the same institute
  constraint parent_links_student_fk foreign key (institute_id, student_id)
    references public.students (institute_id, id) on delete cascade
);

create index if not exists parent_links_parent_idx on public.parent_student_links (parent_user_id);
create index if not exists parent_links_student_idx on public.parent_student_links (student_id);

-- ---------------------------------------------------------------------
-- student_enrolments : student <-> batch
-- ---------------------------------------------------------------------
create table if not exists public.student_enrolments (
  id            uuid primary key default gen_random_uuid(),
  institute_id  uuid not null references public.institutes(id) on delete cascade,
  student_id    uuid not null,
  batch_id      uuid not null,
  enrolled_on   date not null default current_date,
  left_on       date,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  constraint enrolments_unique unique (institute_id, student_id, batch_id),
  constraint enrolments_student_fk foreign key (institute_id, student_id)
    references public.students (institute_id, id) on delete cascade,
  constraint enrolments_batch_fk foreign key (institute_id, batch_id)
    references public.batches (institute_id, id) on delete cascade
);

create index if not exists enrolments_batch_idx on public.student_enrolments (batch_id, is_active);
create index if not exists enrolments_student_idx on public.student_enrolments (student_id, is_active);

-- ---------------------------------------------------------------------
-- teacher_assignments : which teacher may teach which batch+subject.
--   This table is the basis of every teacher-side access decision.
-- ---------------------------------------------------------------------
create table if not exists public.teacher_assignments (
  id            uuid primary key default gen_random_uuid(),
  institute_id  uuid not null references public.institutes(id) on delete cascade,
  teacher_id    uuid not null,
  batch_id      uuid not null,
  subject_id    uuid not null,
  assigned_at   timestamptz not null default now(),
  constraint teacher_assignments_unique unique (institute_id, teacher_id, batch_id, subject_id),
  constraint teacher_assignments_teacher_fk foreign key (institute_id, teacher_id)
    references public.teachers (institute_id, id) on delete cascade,
  constraint teacher_assignments_batch_fk foreign key (institute_id, batch_id)
    references public.batches (institute_id, id) on delete cascade,
  constraint teacher_assignments_subject_fk foreign key (institute_id, subject_id)
    references public.subjects (institute_id, id) on delete cascade
);

create index if not exists teacher_assignments_teacher_idx on public.teacher_assignments (teacher_id);
create index if not exists teacher_assignments_batch_idx on public.teacher_assignments (batch_id, subject_id);

-- ---------------------------------------------------------------------
-- class_schedules : weekly timetable
-- ---------------------------------------------------------------------
create table if not exists public.class_schedules (
  id            uuid primary key default gen_random_uuid(),
  institute_id  uuid not null references public.institutes(id) on delete cascade,
  batch_id      uuid not null,
  subject_id    uuid not null,
  teacher_id    uuid,
  day_of_week   smallint not null,          -- 1 = Monday .. 7 = Sunday (ISO)
  start_time    time not null,
  end_time      time not null,
  room          text,
  created_at    timestamptz not null default now(),
  constraint schedules_day_range check (day_of_week between 1 and 7),
  constraint schedules_time_order check (end_time > start_time),
  constraint schedules_unique unique (institute_id, batch_id, day_of_week, start_time, subject_id),
  constraint schedules_batch_fk foreign key (institute_id, batch_id)
    references public.batches (institute_id, id) on delete cascade,
  constraint schedules_subject_fk foreign key (institute_id, subject_id)
    references public.subjects (institute_id, id) on delete cascade,
  constraint schedules_teacher_fk foreign key (institute_id, teacher_id)
    references public.teachers (institute_id, id) on delete set null
);

create index if not exists schedules_batch_idx on public.class_schedules (batch_id, day_of_week);

-- ---------------------------------------------------------------------
-- announcements
-- ---------------------------------------------------------------------
create table if not exists public.announcements (
  id            uuid primary key default gen_random_uuid(),
  institute_id  uuid not null references public.institutes(id) on delete cascade,
  title         text not null,
  body          text not null default '',
  -- Who may see it: any subset of {teacher,parent,public}
  audience      text[] not null default '{teacher,parent}',
  batch_id      uuid,
  published_at  timestamptz,
  created_by    uuid references public.profiles(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint announcements_tenant_key unique (institute_id, id),
  constraint announcements_batch_fk foreign key (institute_id, batch_id)
    references public.batches (institute_id, id) on delete cascade
);

create index if not exists announcements_institute_idx on public.announcements (institute_id, published_at desc);

drop trigger if exists trg_announcements_touch on public.announcements;
create trigger trg_announcements_touch before update on public.announcements
  for each row execute function app.touch_updated_at();

comment on constraint enrolments_batch_fk on public.student_enrolments is
  'Composite FK on (institute_id, batch_id): makes cross-institute enrolment impossible at the storage layer.';
