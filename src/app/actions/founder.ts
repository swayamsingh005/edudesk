'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { supabaseServer } from '@/lib/supabase/server';
import { type ActionState, ok, fail, describeError } from '@/lib/action-state';
import { sendInvitationEmail } from '@/lib/email';

/** The invitation link the founder sends the new institute owner. */
function inviteLink(token: string): string {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
  return `${base}/invite?token=${encodeURIComponent(token)}`;
}

const createInstitute = z.object({
  name: z.string().min(3, 'Institute name is too short.'),
  slug: z
    .string()
    .min(3, 'The website address needs at least 3 characters.')
    .max(50)
    .regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])$/, 'Use lowercase letters, numbers and hyphens only.'),
  owner_name: z.string().min(2, 'Enter the owner’s name.'),
  owner_email: z.string().email('Enter a valid owner email address.'),
  owner_phone: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  template: z.enum(['royal_premium', 'modern_minimal', 'creative_energetic', 'classic_academic']),
  setup_fee_paid: z.boolean(),
  setup_reference: z.string().optional(),
});

export async function createInstituteAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = createInstitute.safeParse({
    name: String(formData.get('name') ?? '').trim(),
    slug: String(formData.get('slug') ?? '').trim().toLowerCase(),
    owner_name: String(formData.get('owner_name') ?? '').trim(),
    owner_email: String(formData.get('owner_email') ?? '').trim(),
    owner_phone: String(formData.get('owner_phone') ?? '').trim() || undefined,
    city: String(formData.get('city') ?? '').trim() || undefined,
    state: String(formData.get('state') ?? '').trim() || undefined,
    template: String(formData.get('template') ?? 'classic_academic'),
    setup_fee_paid: formData.get('setup_fee_paid') === 'on',
    setup_reference: String(formData.get('setup_reference') ?? '').trim() || undefined,
  });
  if (!parsed.success) return fail(parsed.error.issues[0].message);

  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc('create_institute', {
    p_name: parsed.data.name,
    p_slug: parsed.data.slug,
    p_owner_name: parsed.data.owner_name,
    p_owner_email: parsed.data.owner_email,
    p_owner_phone: parsed.data.owner_phone ?? null,
    p_city: parsed.data.city ?? null,
    p_state: parsed.data.state ?? null,
    p_template: parsed.data.template,
    p_setup_fee_paid: parsed.data.setup_fee_paid,
    p_setup_reference: parsed.data.setup_reference ?? null,
  });
  if (error) return fail(describeError(error));

  const result = data as { code: string; invitation_token: string };
  revalidatePath('/founder');

  const link = inviteLink(result.invitation_token);
  const sent = await sendInvitationEmail({
    to: parsed.data.owner_email,
    role: 'owner',
    instituteName: parsed.data.name,
    link,
    expiresInDays: 14,
  });

  return ok(
    sent.ok
      ? `${parsed.data.name} created as ${result.code}. An invitation email was sent to ${parsed.data.owner_email}.`
      : `${parsed.data.name} created as ${result.code}. The invitation email could not be sent — send the owner this link yourself; it expires in 14 days.`,
    link,
  );
}

export async function inviteOwnerAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const email = String(formData.get('email') ?? '').trim();
  if (!z.string().uuid().safeParse(instituteId).success) return fail('Choose an institute.');
  if (!z.string().email().safeParse(email).success) return fail('Enter a valid email address.');

  const supabase = await supabaseServer();
  const [{ data, error }, { data: institute }] = await Promise.all([
    supabase.rpc('create_invitation', {
      p_institute: instituteId,
      p_email: email,
      p_role: 'owner',
      p_student_ids: [],
      p_permissions: [],
      p_ttl_days: 14,
    }),
    supabase.from('institutes').select('name').eq('id', instituteId).maybeSingle(),
  ]);
  if (error) return fail(describeError(error));

  revalidatePath(`/founder/institutes/${instituteId}`);
  const link = inviteLink((data as { token: string }).token);
  const sent = await sendInvitationEmail({
    to: email,
    role: 'owner',
    instituteName: (institute as { name: string } | null)?.name ?? null,
    link,
    expiresInDays: 14,
  });

  return ok(
    sent.ok
      ? `Owner invitation reissued and emailed to ${email}. Any earlier link for this address no longer works.`
      : 'Owner invitation reissued, but the email could not be sent — share this link yourself. Any earlier link for this address no longer works.',
    link,
  );
}

export async function setInstituteStatusAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const status = String(formData.get('status') ?? '');
  const reason = String(formData.get('reason') ?? '').trim() || null;

  const allowed = ['pending_setup', 'active', 'suspended', 'cancelled'];
  if (!allowed.includes(status)) return fail('Unknown status.');

  const supabase = await supabaseServer();
  const { error } = await supabase.rpc('set_institute_status', {
    p_institute: instituteId,
    p_status: status,
    p_reason: reason,
  });
  if (error) return fail(describeError(error));

  revalidatePath('/founder');
  revalidatePath(`/founder/institutes/${instituteId}`);
  const wording: Record<string, string> = {
    active: 'Institute activated.',
    suspended: 'Institute suspended. Its data is retained and the owner can still export it.',
    cancelled: 'Subscription cancelled. Data is kept for the agreed export window.',
    pending_setup: 'Institute moved back to pending setup.',
  };
  return ok(wording[status]);
}

export async function recordPaymentAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const kind = String(formData.get('kind') ?? 'monthly');
  const rupeeAmount = Number(formData.get('amount') ?? 0);
  const months = Number(formData.get('months') ?? 1);
  const method = String(formData.get('method') ?? 'upi');
  const reference = String(formData.get('reference') ?? '').trim() || null;

  if (!Number.isFinite(rupeeAmount) || rupeeAmount <= 0) return fail('Enter the amount received.');
  if (!['installation', 'monthly', 'adjustment'].includes(kind)) return fail('Unknown payment type.');

  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc('record_subscription_payment', {
    p_institute: instituteId,
    p_kind: kind,
    p_amount_paise: Math.round(rupeeAmount * 100),
    p_method: method,
    p_reference: reference,
    p_months: Number.isFinite(months) ? Math.max(1, months) : 1,
  });
  if (error) return fail(describeError(error));

  revalidatePath(`/founder/institutes/${instituteId}`);
  revalidatePath('/founder');
  return ok(`Payment recorded. Invoice ${(data as { invoice_no: string }).invoice_no}.`);
}

export async function addPlatformExpenseAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const category = String(formData.get('category') ?? 'other');
  const description = String(formData.get('description') ?? '').trim() || null;
  const rupeeAmount = Number(formData.get('amount') ?? 0);

  if (!Number.isFinite(rupeeAmount) || rupeeAmount <= 0) return fail('Enter the amount spent.');

  const supabase = await supabaseServer();
  const { error } = await supabase.from('platform_expenses').insert({
    category,
    description,
    amount_paise: Math.round(rupeeAmount * 100),
  });
  if (error) return fail(describeError(error));

  revalidatePath('/founder/finance');
  return ok('Expense recorded.');
}

export async function saveLeadAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  const institute_name = String(formData.get('institute_name') ?? '').trim();
  if (institute_name.length < 2) return fail('Enter the institute’s name.');

  const supabase = await supabaseServer();
  const { error } = await supabase.from('platform_leads').insert({
    institute_name,
    contact_name: String(formData.get('contact_name') ?? '').trim() || null,
    phone: String(formData.get('phone') ?? '').trim() || null,
    email: String(formData.get('email') ?? '').trim() || null,
    city: String(formData.get('city') ?? '').trim() || null,
    stage: String(formData.get('stage') ?? 'new'),
    follow_up_on: String(formData.get('follow_up_on') ?? '') || null,
    notes: String(formData.get('notes') ?? '').trim() || null,
  });
  if (error) return fail(describeError(error));

  revalidatePath('/founder/customers');
  return ok('Prospect added to the pipeline.');
}

export async function updateLeadStageAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get('id') ?? '');
  const stage = String(formData.get('stage') ?? '');
  const supabase = await supabaseServer();
  const { error } = await supabase.from('platform_leads').update({ stage }).eq('id', id);
  if (error) return fail(describeError(error));
  revalidatePath('/founder/customers');
  return ok('Stage updated.');
}

export async function runBillingSweepAction(
  _state: ActionState,
  _formData: FormData,
): Promise<ActionState> {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc('refresh_subscription_states');
  if (error) return fail(describeError(error));
  const r = data as { overdue: number; grace: number; suspended: number };
  revalidatePath('/founder');
  return ok(
    `Billing reviewed: ${r.overdue} moved to overdue, ${r.grace} to grace period, ${r.suspended} suspended.`,
  );
}
