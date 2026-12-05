-- =====================================================================
-- EduDesk 0014 — Corrections found by end-to-end verification
--
-- Both of these were found by running the application against a real
-- PostgREST instance, not by the SQL tests: they are faults in how the
-- functions behave when called over the HTTP API rather than in their
-- logic. Recorded as a new migration rather than edited into 0011/0012,
-- so an environment that already ran those migrations converges.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. export_institute_data must be VOLATILE.
--
-- It was declared STABLE. PostgREST runs a STABLE function inside a
-- READ ONLY transaction, and this function writes an audit row — so
-- every export over the API failed with:
--     25006  cannot execute INSERT in a read-only transaction
-- Called directly in a read-write transaction (as the SQL tests do) it
-- worked, which is exactly why the API-level test was needed.
--
-- Recording the export is not optional: an export of every child's
-- record in an institute is precisely the event an audit trail exists
-- for. So the function becomes VOLATILE rather than losing its audit.
-- ---------------------------------------------------------------------
create or replace function public.export_institute_data(p_institute uuid)
returns jsonb
language plpgsql
volatile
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

revoke all on function public.export_institute_data(uuid) from public, anon;
grant execute on function public.export_institute_data(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 2. A new institute's public website no longer starts out publishing
--    the owner's own email address.
--
-- create_institute copied institutes.owner_email — a private business
-- contact the founder recorded — into website_configs.contact_email,
-- which the public site renders. Nobody asked for that address to be
-- published. The field now starts empty, and the owner fills in whatever
-- address they want the public to use on their Website page.
-- ---------------------------------------------------------------------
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

  -- Public website: created unpublished, with no contact details filled
  -- in. The owner decides what goes on a public page, including which
  -- phone number and email address appear there.
  insert into public.website_configs (institute_id, template, headline, tagline)
  values (v_institute, p_template, trim(p_name), 'Admissions open');

  insert into public.website_sections (institute_id, kind, title, sort_order) values
    (v_institute, 'about',        'About us',     1),
    (v_institute, 'courses',      'Our courses',  2),
    (v_institute, 'faculty',      'Our faculty',  3),
    (v_institute, 'testimonials', 'Testimonials', 4),
    (v_institute, 'contact',      'Contact us',   5);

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

revoke all on function
  public.create_institute(text,text,text,text,text,text,text,text,boolean,text)
  from public, anon;
grant execute on function
  public.create_institute(text,text,text,text,text,text,text,text,boolean,text)
  to authenticated;
