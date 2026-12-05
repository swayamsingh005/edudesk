'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { supabaseServer } from '@/lib/supabase/server';
import { getViewer, landingPath } from '@/lib/auth';
import { type ActionState, fail } from '@/lib/action-state';

export async function setNewPassword(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const password = String(formData.get('password') ?? '');
  const confirm = String(formData.get('confirm') ?? '');

  if (password.length < 8) return fail('Passwords are at least 8 characters.');
  if (password !== confirm) return fail('The two passwords do not match.');

  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return fail(
      'This reset link is no longer valid. Request a fresh one from the sign-in page.',
    );
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return fail(error.message);

  const viewer = await getViewer();
  revalidatePath('/', 'layout');
  redirect(viewer ? landingPath(viewer) : '/dashboard');
}
