-- =====================================================================
-- EduDesk 0011 — Onboarding RPCs
--
-- These functions own every privileged write in EduDesk: institute
-- creation, invitations, membership activation, role changes, billing
-- state. They live in `public` so Supabase exposes them over the REST
-- API with no extra configuration, and each one begins by checking the
-- caller's authority with the helpers from 0007.
--
-- They are SECURITY DEFINER, so EXECUTE is revoked from PUBLIC and
-- granted explicitly to `authenticated` at the end of the file.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Invitation tokens
--   A 32-byte random token is returned to the caller exactly once and
--   never stored. The database keeps only its SHA-256 hash.
-- ---------------------------------------------------------------------
create or replace function app.new_invitation_token()
returns text
language sql
volatile
set search_path = public, pg_catalog, pg_temp
as $$
  select translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
$$;

create or replace function app.hash_token(p_token text)
returns bytea
language sql
immutable
set search_path = public, pg_catalog, pg_temp
as $$
  select extensions.digest(p_token, 'sha256');
$$;

-- =====================================================================
-- create_institute — founder only. Section 6, steps 2 to 9.
-- =====================================================================
create or replace function public.create_institute(
  p_name           text,
  p_slug           text,
  p_owner_name     text,
  p_owner_email    text,
  p_owner_phone    text default null,
  p_city           text default null,
  p_state          text default null,
  p_template       text default 'classic_academic',
  p_setup_fee_paid boolean default false,
  p_setup_reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_institute uuid;
  v_code      text;
  v_slug      citext := lower(trim(p_slug));
  v_token     text;
  v_invite    uuid;
  v_sub       uuid;
begin
  if not app.is_founder() then
    raise exception 'Only the EduDesk founder may create institutes'
      using errcode = 'insufficient_privilege';
  end if;

  if coalesce(trim(p_name), '') = '' then
    raise exception 'Institute name is required' using errcode = 'check_violation';
  end if;
  if p_owner_email is null or p_owner_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'A valid owner email is required' using errcode = 'check_violation';
  end if;

  v_code := 'EDU-' || lpad(nextval('public.institute_code_seq')::text, 4, '0');

  insert into public.institutes (
    code, slug, name, status, owner_name, owner_email, owner_phone,
    city, state, website_template, onboarding_step, created_by
  ) values (
    v_code, v_slug, trim(p_name), 'pending_setup', p_owner_name, lower(p_owner_email), p_owner_phone,
    p_city, p_state, p_template, 1, auth.uid()
  )
  returning id into v_institute;

  -- Subscription record: Rs 3,000 installation + Rs 799 per month.
  insert into public.subscriptions (institute_id, status, setup_fee_paid_on)
  values (
    v_institute,
    case when p_setup_fee_paid then 'active'::app.subscription_status else 'pending_setup'::app.subscription_status end,
    case when p_setup_fee_paid then current_date else null end
  )
  returning id into v_sub;

  if p_setup_fee_paid then
    insert into public.subscription_payments (
      institute_id, subscription_id, kind, amount_paise, method, reference_no, invoice_no, confirmed_by
    ) values (
      v_institute, v_sub, 'installation', 300000, 'upi', p_setup_reference,
      'INV-' || v_code || '-SETUP', auth.uid()
    );
  end if;

  -- Personalised public website, unpublished until the owner reviews it.
  insert into public.website_configs (institute_id, template, headline, tagline, contact_email, contact_phone)
  values (v_institute, p_template, trim(p_name), 'Admissions open', lower(p_owner_email), p_owner_phone);

  insert into public.website_sections (institute_id, kind, title, sort_order) values
    (v_institute, 'about',        'About us',     1),
    (v_institute, 'courses',      'Our courses',  2),
    (v_institute, 'faculty',      'Our faculty',  3),
    (v_institute, 'testimonials', 'Testimonials', 4),
    (v_institute, 'contact',      'Contact us',   5);

  -- Secure, single-use owner invitation.
  v_token := app.new_invitation_token();
  insert into public.invitations (institute_id, email, role, token_hash, invited_by, expires_at)
  values (v_institute, lower(p_owner_email), 'owner', app.hash_token(v_token), auth.uid(), now() + interval '14 days')
  returning id into v_invite;

  update public.institutes set onboarding_step = 2 where id = v_institute;

  perform app.write_audit(
    v_institute, 'institute.created', 'institutes', v_institute::text,
    jsonb_build_object('code', v_code, 'slug', v_slug, 'setup_fee_paid', p_setup_fee_paid)
  );

  return jsonb_build_object(
    'institute_id', v_institute,
    'code', v_code,
    'slug', v_slug,
    'invitation_id', v_invite,
    'invitation_token', v_token,
    'invitation_expires_at', now() + interval '14 days'
  );
end;
$$;

-- =====================================================================
-- create_invitation — owner invites teachers and parents; founder
-- invites owners. Parent invitations carry the children to link.
-- =====================================================================
create or replace function public.create_invitation(
  p_institute   uuid,
  p_email       text,
  p_role        app.institute_role,
  p_student_ids uuid[] default '{}',
  p_permissions text[] default '{}',
  p_ttl_days    integer default 7
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_token  text;
  v_invite uuid;
  v_bad    integer;
begin
  if p_email is null or p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'A valid email address is required' using errcode = 'check_violation';
  end if;
  if p_ttl_days is null or p_ttl_days < 1 or p_ttl_days > 30 then
    raise exception 'Invitation validity must be between 1 and 30 days' using errcode = 'check_violation';
  end if;

  if p_role = 'owner' then
    if not app.is_founder() then
      raise exception 'Only the founder may invite an institute owner'
        using errcode = 'insufficient_privilege';
    end if;
  else
    if not (app.is_owner(p_institute) and app.has_permission(p_institute,
            case when p_role = 'teacher' then 'teacher.manage' else 'student.manage' end)) then
      raise exception 'Only an authorised owner of this institute may invite a %', p_role
        using errcode = 'insufficient_privilege';
    end if;
    if not app.institute_writable(p_institute) then
      raise exception 'This institute is not currently writable' using errcode = 'check_violation';
    end if;
  end if;

  -- A parent invitation may only reference children of this institute.
  if p_role = 'parent' then
    if coalesce(array_length(p_student_ids, 1), 0) = 0 then
      raise exception 'A parent invitation must name at least one student'
        using errcode = 'check_violation';
    end if;
    select count(*) into v_bad
    from unnest(p_student_ids) sid
    where not exists (
      select 1 from public.students s
      where s.id = sid and s.institute_id = p_institute
    );
    if v_bad > 0 then
      raise exception 'Invitation references % student(s) outside this institute', v_bad
        using errcode = 'check_violation';
    end if;
  end if;

  -- Replace any superseded live invitation for the same person and role.
  update public.invitations
     set revoked_at = now()
   where institute_id = p_institute
     and email = lower(p_email)
     and role = p_role
     and accepted_at is null
     and revoked_at is null;

  v_token := app.new_invitation_token();

  insert into public.invitations (
    institute_id, email, role, token_hash, student_ids, permissions, invited_by, expires_at
  ) values (
    p_institute, lower(p_email), p_role, app.hash_token(v_token),
    coalesce(p_student_ids, '{}'), coalesce(p_permissions, '{}'), auth.uid(),
    now() + make_interval(days => p_ttl_days)
  )
  returning id into v_invite;

  perform app.write_audit(
    p_institute, 'invitation.created', 'invitations', v_invite::text,
    jsonb_build_object('role', p_role, 'ttl_days', p_ttl_days)
  );

  return jsonb_build_object(
    'invitation_id', v_invite,
    'token', v_token,
    'expires_at', now() + make_interval(days => p_ttl_days)
  );
end;
$$;

-- =====================================================================
-- accept_invitation — the only path by which a membership is created.
--   Verifies: token exists, not revoked, not already used, not expired,
--   and that the signed-in account's email matches the invited address.
--   Business rejections return {ok:false,...} so the attempt counter
--   survives; only genuine faults raise.
-- =====================================================================
create or replace function public.accept_invitation(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_inv        public.invitations;
  v_user       uuid := auth.uid();
  v_email      citext;
  v_teacher_id uuid;
  v_sid        uuid;
  v_linked     integer := 0;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(trim(p_token), '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_or_expired');
  end if;

  select * into v_inv
  from public.invitations
  where token_hash = app.hash_token(p_token)
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'invalid_or_expired');
  end if;

  update public.invitations set attempt_count = attempt_count + 1 where id = v_inv.id;

  if v_inv.revoked_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'revoked');
  end if;
  if v_inv.accepted_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'already_used');
  end if;
  if v_inv.expires_at <= now() then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;

  select p.email into v_email from public.profiles p where p.id = v_user;
  if v_email is null or lower(v_email::text) <> lower(v_inv.email::text) then
    perform app.write_audit(
      v_inv.institute_id, 'invitation.recipient_mismatch', 'invitations', v_inv.id::text, '{}'::jsonb
    );
    return jsonb_build_object('ok', false, 'reason', 'recipient_mismatch');
  end if;

  -- Create or re-activate the membership. Role comes from the
  -- invitation, never from the caller.
  insert into public.institute_memberships (
    institute_id, user_id, role, status, permissions, invited_by, activated_at
  ) values (
    v_inv.institute_id, v_user, v_inv.role, 'active', coalesce(v_inv.permissions, '{}'),
    v_inv.invited_by, now()
  )
  on conflict (institute_id, user_id, role) do update
    set status = 'active', activated_at = now(), revoked_at = null,
        permissions = coalesce(excluded.permissions, '{}');

  if v_inv.role = 'owner' then
    update public.institutes
       set status = 'active', activated_at = coalesce(activated_at, now()), onboarding_step = 3
     where id = v_inv.institute_id;

    update public.subscriptions
       set status = case when status = 'pending_setup' then 'active'::app.subscription_status else status end,
           started_on = coalesce(started_on, current_date),
           current_period_end = coalesce(current_period_end, current_date + interval '1 month')
     where institute_id = v_inv.institute_id;

  elsif v_inv.role = 'teacher' then
    -- Attach to the teacher row the owner already created, matched on
    -- the invited email; otherwise create one.
    select t.id into v_teacher_id
    from public.teachers t
    where t.institute_id = v_inv.institute_id
      and (t.user_id = v_user or lower(t.email::text) = lower(v_inv.email::text))
    limit 1;

    if v_teacher_id is null then
      insert into public.teachers (institute_id, user_id, full_name, email)
      values (
        v_inv.institute_id, v_user,
        coalesce((select nullif(trim(full_name), '') from public.profiles where id = v_user), v_inv.email::text),
        v_inv.email
      )
      returning id into v_teacher_id;
    else
      update public.teachers set user_id = v_user, is_active = true where id = v_teacher_id;
    end if;

  elsif v_inv.role = 'parent' then
    foreach v_sid in array coalesce(v_inv.student_ids, '{}'::uuid[])
    loop
      insert into public.parent_student_links (institute_id, parent_user_id, student_id, verified_at)
      values (v_inv.institute_id, v_user, v_sid, now())
      on conflict (institute_id, parent_user_id, student_id) do update
        set verified_at = coalesce(public.parent_student_links.verified_at, now());
      v_linked := v_linked + 1;
    end loop;
  end if;

  update public.invitations
     set accepted_at = now(), accepted_by = v_user
   where id = v_inv.id;

  perform app.write_audit(
    v_inv.institute_id, 'invitation.accepted', 'invitations', v_inv.id::text,
    jsonb_build_object('role', v_inv.role, 'students_linked', v_linked)
  );

  return jsonb_build_object(
    'ok', true,
    'institute_id', v_inv.institute_id,
    'role', v_inv.role,
    'students_linked', v_linked
  );
end;
$$;

-- =====================================================================
-- Membership administration
-- =====================================================================
create or replace function public.revoke_membership(
  p_institute uuid, p_user uuid, p_role app.institute_role
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare v_rows integer;
begin
  if p_role = 'owner' then
    if not app.is_founder() then
      raise exception 'Only the founder may revoke an owner membership'
        using errcode = 'insufficient_privilege';
    end if;
  elsif not app.is_owner(p_institute) then
    raise exception 'Only an owner of this institute may revoke memberships'
      using errcode = 'insufficient_privilege';
  end if;

  update public.institute_memberships
     set status = 'revoked', revoked_at = now()
   where institute_id = p_institute and user_id = p_user and role = p_role;
  get diagnostics v_rows = row_count;

  -- A revoked teacher keeps no teaching assignments.
  if p_role = 'teacher' then
    update public.teachers set is_active = false
     where institute_id = p_institute and user_id = p_user;
    delete from public.teacher_assignments ta
     using public.teachers t
     where t.institute_id = ta.institute_id
       and t.id = ta.teacher_id
       and t.institute_id = p_institute
       and t.user_id = p_user;
  end if;

  perform app.write_audit(p_institute, 'membership.revoked', 'institute_memberships', p_user::text,
    jsonb_build_object('role', p_role));

  return jsonb_build_object('ok', v_rows > 0, 'revoked', v_rows);
end;
$$;

create or replace function public.set_member_permissions(
  p_institute uuid, p_user uuid, p_role app.institute_role, p_permissions text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_allowed text[] := array[
    'attendance.record','marks.enter','remark.write','batch.view','exam.publish','child.view'
  ];
  v_bad text[];
begin
  if not app.is_owner(p_institute) then
    raise exception 'Only an owner of this institute may change permissions'
      using errcode = 'insufficient_privilege';
  end if;
  if p_role = 'owner' then
    raise exception 'Owner permissions are fixed by the role definition'
      using errcode = 'insufficient_privilege';
  end if;

  -- An owner may widen a teacher's or parent's rights, but only within
  -- this allow-list: no owner-level or platform-level key can be granted.
  select array_agg(x) into v_bad
  from unnest(coalesce(p_permissions, '{}')) x
  where not (x = any (v_allowed));

  if v_bad is not null then
    raise exception 'These permission keys cannot be granted to a %: %', p_role, v_bad
      using errcode = 'insufficient_privilege';
  end if;

  update public.institute_memberships
     set permissions = coalesce(p_permissions, '{}')
   where institute_id = p_institute and user_id = p_user and role = p_role;

  perform app.write_audit(p_institute, 'membership.permissions_changed',
    'institute_memberships', p_user::text, jsonb_build_object('role', p_role, 'permissions', p_permissions));

  return jsonb_build_object('ok', true);
end;
$$;

-- Owner links a parent who already holds an account at this institute.
create or replace function public.link_parent_to_student(
  p_institute uuid, p_parent_user uuid, p_student uuid, p_relationship text default 'guardian'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
begin
  if not (app.is_owner(p_institute) and app.has_permission(p_institute, 'student.manage')) then
    raise exception 'Only an authorised owner may link a parent'
      using errcode = 'insufficient_privilege';
  end if;

  if not exists (select 1 from public.students s where s.id = p_student and s.institute_id = p_institute) then
    raise exception 'Student does not belong to this institute' using errcode = 'check_violation';
  end if;

  if not exists (
    select 1 from public.institute_memberships m
    where m.institute_id = p_institute and m.user_id = p_parent_user
      and m.role = 'parent' and m.status = 'active'
  ) then
    raise exception 'That account is not an active parent of this institute'
      using errcode = 'insufficient_privilege';
  end if;

  insert into public.parent_student_links (institute_id, parent_user_id, student_id, relationship, verified_at)
  values (p_institute, p_parent_user, p_student, coalesce(p_relationship, 'guardian'), now())
  on conflict (institute_id, parent_user_id, student_id) do update
    set verified_at = coalesce(public.parent_student_links.verified_at, now());

  perform app.write_audit(p_institute, 'parent.linked', 'parent_student_links', p_student::text, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

-- =====================================================================
-- Founder: institute lifecycle and billing (section 16)
-- =====================================================================
create or replace function public.set_institute_status(
  p_institute uuid, p_status app.institute_status, p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
begin
  if not app.is_founder() then
    raise exception 'Only the founder may change an institute status'
      using errcode = 'insufficient_privilege';
  end if;

  update public.institutes set status = p_status where id = p_institute;

  -- Suspension restricts access; it never deletes institute data.
  if p_status = 'suspended' then
    update public.subscriptions set status = 'suspended' where institute_id = p_institute;
  elsif p_status = 'cancelled' then
    update public.subscriptions
       set status = 'cancelled', cancelled_on = current_date, cancellation_reason = p_reason
     where institute_id = p_institute;
  elsif p_status = 'active' then
    update public.subscriptions
       set status = case when status in ('suspended', 'cancelled') then 'active'::app.subscription_status else status end
     where institute_id = p_institute;
  end if;

  perform app.write_audit(p_institute, 'institute.status_changed', 'institutes', p_institute::text,
    jsonb_build_object('status', p_status, 'reason', p_reason));

  return jsonb_build_object('ok', true, 'status', p_status);
end;
$$;

create or replace function public.record_subscription_payment(
  p_institute uuid,
  p_kind text,
  p_amount_paise bigint,
  p_method text default 'upi',
  p_reference text default null,
  p_months integer default 1
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_sub public.subscriptions;
  v_no  text;
  v_from date;
begin
  if not app.is_founder() then
    raise exception 'Only the founder may record subscription payments'
      using errcode = 'insufficient_privilege';
  end if;
  if p_kind not in ('installation', 'monthly', 'adjustment') then
    raise exception 'Unknown payment kind %', p_kind using errcode = 'check_violation';
  end if;
  if p_amount_paise is null or p_amount_paise <= 0 then
    raise exception 'Payment amount must be positive' using errcode = 'check_violation';
  end if;

  select * into v_sub from public.subscriptions where institute_id = p_institute;
  if not found then
    raise exception 'No subscription for institute %', p_institute using errcode = 'no_data_found';
  end if;

  v_from := greatest(coalesce(v_sub.current_period_end, current_date), current_date);
  v_no := 'INV-' || to_char(now(), 'YYYYMM') || '-' || substr(replace(p_institute::text, '-', ''), 1, 8)
          || '-' || to_char(now(), 'DDHH24MISS');

  insert into public.subscription_payments (
    institute_id, subscription_id, kind, amount_paise, method, reference_no,
    invoice_no, period_start, period_end, confirmed_by
  ) values (
    p_institute, v_sub.id, p_kind, p_amount_paise, p_method, p_reference, v_no,
    case when p_kind = 'monthly' then v_from end,
    case when p_kind = 'monthly' then v_from + make_interval(months => greatest(p_months, 1)) end,
    auth.uid()
  );

  if p_kind = 'installation' then
    update public.subscriptions
       set setup_fee_paid_on = coalesce(setup_fee_paid_on, current_date),
           status = case when status = 'pending_setup' then 'active'::app.subscription_status else status end
     where id = v_sub.id;
  elsif p_kind = 'monthly' then
    update public.subscriptions
       set current_period_end = v_from + make_interval(months => greatest(p_months, 1)),
           started_on = coalesce(started_on, current_date),
           status = 'active'
     where id = v_sub.id;
  end if;

  perform app.write_audit(p_institute, 'subscription.payment_recorded', 'subscription_payments', v_no,
    jsonb_build_object('kind', p_kind, 'amount_paise', p_amount_paise));

  return jsonb_build_object('ok', true, 'invoice_no', v_no);
end;
$$;

-- Nightly/periodic billing sweep: overdue -> grace -> suspended.
create or replace function public.refresh_subscription_states()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare v_overdue int; v_grace int; v_susp int;
begin
  if not app.is_founder() then
    raise exception 'Only the founder may run the billing sweep'
      using errcode = 'insufficient_privilege';
  end if;

  update public.subscriptions
     set status = 'payment_overdue'
   where status = 'active' and current_period_end is not null and current_period_end < current_date;
  get diagnostics v_overdue = row_count;

  update public.subscriptions
     set status = 'grace_period'
   where status = 'payment_overdue'
     and current_period_end < current_date - interval '3 days';
  get diagnostics v_grace = row_count;

  update public.subscriptions
     set status = 'suspended'
   where status = 'grace_period'
     and current_period_end < current_date - make_interval(days => grace_days + 3);
  get diagnostics v_susp = row_count;

  return jsonb_build_object('overdue', v_overdue, 'grace', v_grace, 'suspended', v_susp);
end;
$$;

-- =====================================================================
-- Session helpers for the common login screen (section 12)
-- =====================================================================
create or replace function public.my_memberships()
returns table (
  institute_id uuid, institute_name text, institute_code text, slug text,
  role app.institute_role, status app.membership_status,
  institute_status app.institute_status, permissions text[]
)
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select i.id, i.name, i.code, i.slug::text, m.role, m.status, i.status, m.permissions
  from public.institute_memberships m
  join public.institutes i on i.id = m.institute_id
  where m.user_id = auth.uid() and m.status = 'active'
  order by i.name, m.role;
$$;

create or replace function public.my_pending_invitations()
returns table (institute_name text, role app.institute_role, expires_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  select coalesce(i.name, 'EduDesk'), v.role, v.expires_at
  from public.invitations v
  left join public.institutes i on i.id = v.institute_id
  join public.profiles p on p.id = auth.uid()
  where lower(v.email::text) = lower(p.email::text)
    and v.accepted_at is null
    and v.revoked_at is null
    and v.expires_at > now();
$$;

-- =====================================================================
-- Founder overview — aggregate counts only. Returns no child's record.
-- =====================================================================
create or replace function public.platform_overview()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare v jsonb;
begin
  if not app.is_founder() then
    raise exception 'Founder access required' using errcode = 'insufficient_privilege';
  end if;

  select jsonb_build_object(
    'institutes_total',     (select count(*) from public.institutes),
    'institutes_active',    (select count(*) from public.institutes where status = 'active'),
    'institutes_suspended', (select count(*) from public.institutes where status = 'suspended'),
    'institutes_pending',   (select count(*) from public.institutes where status = 'pending_setup'),
    'subscriptions_active', (select count(*) from public.subscriptions where status = 'active'),
    'subscriptions_overdue',(select count(*) from public.subscriptions where status in ('payment_overdue','grace_period')),
    'mrr_paise',            (select coalesce(sum(monthly_fee_paise), 0) from public.subscriptions where status = 'active'),
    'installation_revenue_paise',
      (select coalesce(sum(amount_paise), 0) from public.subscription_payments where kind = 'installation'),
    'subscription_revenue_paise',
      (select coalesce(sum(amount_paise), 0) from public.subscription_payments where kind = 'monthly'),
    'total_revenue_paise',  (select coalesce(sum(amount_paise), 0) from public.subscription_payments),
    'expenses_paise',       (select coalesce(sum(amount_paise), 0) from public.platform_expenses),
    'operating_surplus_paise',
      (select coalesce(sum(amount_paise), 0) from public.subscription_payments)
      - (select coalesce(sum(amount_paise), 0) from public.platform_expenses),
    -- Counts, never names or records.
    'students_total',       (select count(*) from public.students where status = 'active'),
    'teachers_total',       (select count(*) from public.teachers where is_active),
    'open_tickets',         (select count(*) from public.support_tickets where status in ('open','in_progress','waiting')),
    'leads_open',           (select count(*) from public.platform_leads where stage not in ('won','lost'))
  ) into v;

  return v;
end;
$$;

-- =====================================================================
-- Execution grants
-- =====================================================================
revoke all on function public.create_institute(text,text,text,text,text,text,text,text,boolean,text) from public;
revoke all on function public.create_invitation(uuid,text,app.institute_role,uuid[],text[],integer) from public;
revoke all on function public.accept_invitation(text) from public;
revoke all on function public.revoke_membership(uuid,uuid,app.institute_role) from public;
revoke all on function public.set_member_permissions(uuid,uuid,app.institute_role,text[]) from public;
revoke all on function public.link_parent_to_student(uuid,uuid,uuid,text) from public;
revoke all on function public.set_institute_status(uuid,app.institute_status,text) from public;
revoke all on function public.record_subscription_payment(uuid,text,bigint,text,text,integer) from public;
revoke all on function public.refresh_subscription_states() from public;
revoke all on function public.my_memberships() from public;
revoke all on function public.my_pending_invitations() from public;
revoke all on function public.platform_overview() from public;

-- Supabase's default privileges grant EXECUTE on new functions to `anon`
-- as well, so REVOKE ... FROM PUBLIC above is not sufficient on its own.
-- Every one of these RPCs needs a signed-in user, so `anon` is revoked
-- explicitly: an unauthenticated caller is refused at the privilege
-- layer rather than reaching the function body at all.
revoke all on function public.create_institute(text,text,text,text,text,text,text,text,boolean,text) from anon;
revoke all on function public.create_invitation(uuid,text,app.institute_role,uuid[],text[],integer) from anon;
revoke all on function public.accept_invitation(text) from anon;
revoke all on function public.revoke_membership(uuid,uuid,app.institute_role) from anon;
revoke all on function public.set_member_permissions(uuid,uuid,app.institute_role,text[]) from anon;
revoke all on function public.link_parent_to_student(uuid,uuid,uuid,text) from anon;
revoke all on function public.set_institute_status(uuid,app.institute_status,text) from anon;
revoke all on function public.record_subscription_payment(uuid,text,bigint,text,text,integer) from anon;
revoke all on function public.refresh_subscription_states() from anon;
revoke all on function public.my_memberships() from anon;
revoke all on function public.my_pending_invitations() from anon;
revoke all on function public.platform_overview() from anon;

grant execute on function
  public.create_institute(text,text,text,text,text,text,text,text,boolean,text),
  public.create_invitation(uuid,text,app.institute_role,uuid[],text[],integer),
  public.accept_invitation(text),
  public.revoke_membership(uuid,uuid,app.institute_role),
  public.set_member_permissions(uuid,uuid,app.institute_role,text[]),
  public.link_parent_to_student(uuid,uuid,uuid,text),
  public.set_institute_status(uuid,app.institute_status,text),
  public.record_subscription_payment(uuid,text,bigint,text,text,integer),
  public.refresh_subscription_states(),
  public.my_memberships(),
  public.my_pending_invitations(),
  public.platform_overview()
to authenticated;
