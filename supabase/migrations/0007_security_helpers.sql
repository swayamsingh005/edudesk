-- =====================================================================
-- EduDesk 0007 — Security helper functions
--
-- Every access decision in EduDesk resolves to one of these functions.
-- They are SECURITY DEFINER so they can consult membership tables from
-- inside an RLS policy without recursing into that same policy, and
-- STABLE so PostgreSQL evaluates them once per statement rather than
-- once per row.
--
-- Each one pins `search_path`, so a user-created object cannot shadow a
-- table these functions read (search_path hijacking).
--
-- Note what is absent: no function trusts an institute_id, a role or a
-- user id supplied by the client. The only client input is auth.uid(),
-- which comes from the verified JWT, never from a request body.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Identity
-- ---------------------------------------------------------------------
create or replace function app.current_user_id()
returns uuid
language sql
stable
set search_path = pg_catalog, pg_temp
as $$
  select auth.uid();
$$;

create or replace function app.is_founder()
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.is_founder
      and p.is_active
  );
$$;

-- ---------------------------------------------------------------------
-- Institute membership
-- ---------------------------------------------------------------------
create or replace function app.has_membership(p_institute uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select p_institute is not null and auth.uid() is not null and exists (
    select 1 from public.institute_memberships m
    where m.user_id = auth.uid()
      and m.institute_id = p_institute
      and m.status = 'active'
  );
$$;

create or replace function app.has_role(p_institute uuid, p_role app.institute_role)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select p_institute is not null and auth.uid() is not null and exists (
    select 1 from public.institute_memberships m
    where m.user_id = auth.uid()
      and m.institute_id = p_institute
      and m.role = p_role
      and m.status = 'active'
  );
$$;

create or replace function app.is_owner(p_institute uuid)
returns boolean
language sql
stable
set search_path = public, pg_catalog, pg_temp
as $$
  select app.has_role(p_institute, 'owner'::app.institute_role);
$$;

create or replace function app.is_teacher(p_institute uuid)
returns boolean
language sql
stable
set search_path = public, pg_catalog, pg_temp
as $$
  select app.has_role(p_institute, 'teacher'::app.institute_role);
$$;

create or replace function app.is_parent(p_institute uuid)
returns boolean
language sql
stable
set search_path = public, pg_catalog, pg_temp
as $$
  select app.has_role(p_institute, 'parent'::app.institute_role);
$$;

-- Permission = role default (role_permissions) OR explicit grant on the
-- membership row. Lets an owner widen one teacher's rights without
-- inventing a new role.
create or replace function app.has_permission(p_institute uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select exists (
    select 1
    from public.institute_memberships m
    where m.user_id = auth.uid()
      and m.institute_id = p_institute
      and m.status = 'active'
      and (
        p_permission = any (m.permissions)
        or exists (
          select 1 from public.role_permissions rp
          where rp.role = m.role and rp.permission = p_permission
        )
      )
  );
$$;

-- ---------------------------------------------------------------------
-- Teacher scope: assigned batches and subjects only
-- ---------------------------------------------------------------------
create or replace function app.teacher_id_for(p_institute uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select t.id
  from public.teachers t
  where t.institute_id = p_institute
    and t.user_id = auth.uid()
    and t.is_active
  limit 1;
$$;

create or replace function app.teaches_batch(p_institute uuid, p_batch uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select exists (
    select 1
    from public.teacher_assignments ta
    join public.teachers t
      on t.institute_id = ta.institute_id and t.id = ta.teacher_id
    join public.institute_memberships m
      on m.institute_id = ta.institute_id
     and m.user_id = t.user_id
     and m.role = 'teacher'
     and m.status = 'active'
    where ta.institute_id = p_institute
      and ta.batch_id = p_batch
      and t.user_id = auth.uid()
      and t.is_active
  );
$$;

create or replace function app.teaches_batch_subject(p_institute uuid, p_batch uuid, p_subject uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select exists (
    select 1
    from public.teacher_assignments ta
    join public.teachers t
      on t.institute_id = ta.institute_id and t.id = ta.teacher_id
    join public.institute_memberships m
      on m.institute_id = ta.institute_id
     and m.user_id = t.user_id
     and m.role = 'teacher'
     and m.status = 'active'
    where ta.institute_id = p_institute
      and ta.batch_id = p_batch
      and ta.subject_id = p_subject
      and t.user_id = auth.uid()
      and t.is_active
  );
$$;

-- A teacher may see a student only through a batch they are assigned to.
create or replace function app.teaches_student(p_institute uuid, p_student uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select exists (
    select 1
    from public.student_enrolments se
    join public.teacher_assignments ta
      on ta.institute_id = se.institute_id and ta.batch_id = se.batch_id
    join public.teachers t
      on t.institute_id = ta.institute_id and t.id = ta.teacher_id
    join public.institute_memberships m
      on m.institute_id = ta.institute_id
     and m.user_id = t.user_id
     and m.role = 'teacher'
     and m.status = 'active'
    where se.institute_id = p_institute
      and se.student_id = p_student
      and se.is_active
      and t.user_id = auth.uid()
      and t.is_active
  );
$$;

-- ---------------------------------------------------------------------
-- Parent scope: verified links only
-- ---------------------------------------------------------------------
create or replace function app.is_parent_of(p_student uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select p_student is not null and auth.uid() is not null and exists (
    select 1
    from public.parent_student_links l
    join public.institute_memberships m
      on m.institute_id = l.institute_id
     and m.user_id = l.parent_user_id
     and m.role = 'parent'
     and m.status = 'active'
    where l.parent_user_id = auth.uid()
      and l.student_id = p_student
      and l.verified_at is not null
  );
$$;

create or replace function app.my_student_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select l.student_id
  from public.parent_student_links l
  join public.institute_memberships m
    on m.institute_id = l.institute_id
   and m.user_id = l.parent_user_id
   and m.role = 'parent'
   and m.status = 'active'
  where l.parent_user_id = auth.uid()
    and l.verified_at is not null;
$$;

-- ---------------------------------------------------------------------
-- Exceptional, owner-authorised support access (section 7).
--   A founder/support account reaches academic records ONLY while an
--   unexpired, unrevoked grant exists, and only for the named scope.
-- ---------------------------------------------------------------------
create or replace function app.has_support_access(p_institute uuid, p_scope text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select exists (
    select 1
    from public.support_access_grants g
    where g.grantee_id = auth.uid()
      and g.institute_id = p_institute
      and g.revoked_at is null
      and g.expires_at > now()
      and p_scope = any (g.scope)
  );
$$;

-- ---------------------------------------------------------------------
-- Subscription gate: an institute in a terminal billing state becomes
-- read-only rather than losing its data (section 16).
-- ---------------------------------------------------------------------
create or replace function app.institute_writable(p_institute uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select exists (
    select 1
    from public.institutes i
    left join public.subscriptions s on s.institute_id = i.id
    where i.id = p_institute
      and i.status = 'active'
      and coalesce(s.status, 'pending_setup'::app.subscription_status)
          in ('pending_setup', 'active', 'payment_overdue', 'grace_period')
  );
$$;

-- ---------------------------------------------------------------------
-- Published public website lookup (used by anon policies)
-- ---------------------------------------------------------------------
create or replace function app.is_published_site(p_institute uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select exists (
    select 1
    from public.website_configs w
    join public.institutes i on i.id = w.institute_id
    where w.institute_id = p_institute
      and w.is_published
      and i.status = 'active'
  );
$$;

-- ---------------------------------------------------------------------
-- Audit helper, callable from RPCs
-- ---------------------------------------------------------------------
create or replace function app.write_audit(
  p_institute uuid,
  p_action text,
  p_entity_type text default null,
  p_entity_id text default null,
  p_detail jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
begin
  insert into public.audit_logs (institute_id, actor_id, actor_role, action, entity_type, entity_id, detail)
  values (
    p_institute,
    auth.uid(),
    case
      when app.is_founder() then 'founder'
      when p_institute is not null and app.is_owner(p_institute) then 'owner'
      when p_institute is not null and app.is_teacher(p_institute) then 'teacher'
      when p_institute is not null and app.is_parent(p_institute) then 'parent'
      else 'unknown'
    end,
    p_action, p_entity_type, p_entity_id, coalesce(p_detail, '{}'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------
-- Lock down execution: helpers are callable, nothing else.
-- ---------------------------------------------------------------------
revoke all on function app.write_audit(uuid, text, text, text, jsonb) from public;

grant execute on function
  app.current_user_id(),
  app.is_founder(),
  app.has_membership(uuid),
  app.has_role(uuid, app.institute_role),
  app.is_owner(uuid),
  app.is_teacher(uuid),
  app.is_parent(uuid),
  app.has_permission(uuid, text),
  app.teacher_id_for(uuid),
  app.teaches_batch(uuid, uuid),
  app.teaches_batch_subject(uuid, uuid, uuid),
  app.teaches_student(uuid, uuid),
  app.is_parent_of(uuid),
  app.my_student_ids(),
  app.has_support_access(uuid, text),
  app.institute_writable(uuid),
  app.is_published_site(uuid)
to authenticated, anon, service_role;
