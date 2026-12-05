'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { supabaseServer } from '@/lib/supabase/server';
import { getViewer, landingPath } from '@/lib/auth';
import { type ActionState, ok, fail, describeError } from '@/lib/action-state';
import { checkRateLimit } from '@/lib/rate-limit';

const credentials = z.object({
  email: z.string().email('Enter a valid email address.'),
  password: z.string().min(8, 'Passwords are at least 8 characters.'),
});

export async function signIn(_state: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = credentials.safeParse({
    email: String(formData.get('email') ?? '').trim(),
    password: String(formData.get('password') ?? ''),
  });
  if (!parsed.success) return fail(parsed.error.issues[0].message);

  // Throttle by email so a stolen address cannot be brute-forced freely.
  const gate = checkRateLimit(`signin:${parsed.data.email.toLowerCase()}`, 8, 10 * 60_000);
  if (!gate.allowed) {
    return fail(`Too many attempts. Try again in ${gate.retryInSeconds} seconds.`);
  }

  const supabase = await supabaseServer();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    // Deliberately does not distinguish "no such account" from "wrong
    // password": that difference tells an attacker which emails exist.
    return fail('That email and password do not match an EduDesk account.');
  }

  const viewer = await getViewer();
  const next = String(formData.get('next') ?? '');
  redirect(next && next.startsWith('/') ? next : viewer ? landingPath(viewer) : '/dashboard');
}

export async function signOutAction(): Promise<void> {
  const supabase = await supabaseServer();
  await supabase.auth.signOut();
  revalidatePath('/', 'layout');
  redirect('/login');
}

export async function requestPasswordReset(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const email = String(formData.get('email') ?? '').trim();
  if (!z.string().email().safeParse(email).success) {
    return fail('Enter a valid email address.');
  }

  const gate = checkRateLimit(`reset:${email.toLowerCase()}`, 3, 15 * 60_000);
  if (!gate.allowed) return fail('A reset link was already requested. Check your inbox.');

  const supabase = await supabaseServer();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
  await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${appUrl}/auth/reset`,
  });

  // The same reply either way, so this cannot be used to discover which
  // addresses hold accounts.
  return ok('If that address has an EduDesk account, a reset link is on its way.');
}

/**
 * Accepting an invitation: create credentials (or sign in), then redeem
 * the token. The role comes from the invitation inside the database —
 * nothing the person types here can choose it.
 */
export async function acceptInvitation(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const token = String(formData.get('token') ?? '').trim();
  const mode = String(formData.get('mode') ?? 'signup');
  const parsed = credentials.safeParse({
    email: String(formData.get('email') ?? '').trim(),
    password: String(formData.get('password') ?? ''),
  });
  if (!token) return fail('This invitation link is incomplete. Ask for a new invitation.');
  if (!parsed.success) return fail(parsed.error.issues[0].message);

  const gate = checkRateLimit(`invite:${parsed.data.email.toLowerCase()}`, 10, 15 * 60_000);
  if (!gate.allowed) return fail(`Too many attempts. Try again in ${gate.retryInSeconds} seconds.`);

  const supabase = await supabaseServer();
  const fullName = String(formData.get('full_name') ?? '').trim();

  if (mode === 'signup') {
    const { error } = await supabase.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: { data: { full_name: fullName || parsed.data.email.split('@')[0] } },
    });
    if (error) {
      if (/already registered/i.test(error.message)) {
        return fail('That email already has an account. Choose "I already have an account".');
      }
      return fail(error.message);
    }
  } else {
    const { error } = await supabase.auth.signInWithPassword(parsed.data);
    if (error) return fail('That email and password do not match an EduDesk account.');
  }

  const { data: session } = await supabase.auth.getUser();
  if (!session.user) {
    return ok(
      'Account created. Confirm your email address, then open this invitation link again to finish.',
    );
  }

  const { data, error } = await supabase.rpc('accept_invitation', { p_token: token });
  if (error) return fail(describeError(error));

  const result = data as { ok: boolean; reason?: string; role?: string; institute_id?: string };
  if (!result?.ok) {
    switch (result?.reason) {
      case 'expired':
        return fail('This invitation has expired. Ask your institute for a fresh link.');
      case 'already_used':
        return fail('This invitation has already been used. Sign in instead.');
      case 'revoked':
        return fail('This invitation was withdrawn. Ask your institute for a new one.');
      case 'recipient_mismatch':
        return fail('This invitation was issued to a different email address.');
      default:
        return fail('This invitation link is not valid.');
    }
  }

  revalidatePath('/', 'layout');
  redirect(`/${result.role}/${result.institute_id}`);
}
