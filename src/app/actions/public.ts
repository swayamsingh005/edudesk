'use server';

import { headers } from 'next/headers';
import { z } from 'zod';
import { supabaseServer } from '@/lib/supabase/server';
import { type ActionState, ok, fail } from '@/lib/action-state';
import { checkRateLimit } from '@/lib/rate-limit';

const enquiry = z.object({
  institute_id: z.string().uuid(),
  student_name: z.string().min(2, 'Enter the student’s name.').max(120),
  guardian_name: z.string().max(120).optional(),
  phone: z
    .string()
    .min(6, 'Enter a phone number the institute can call you on.')
    .max(20)
    .regex(/^[0-9+\-\s()]+$/, 'A phone number uses digits, spaces and + - ( ) only.'),
  email: z.string().email().max(160).optional().or(z.literal('')),
  class_level: z.string().max(60).optional(),
  interested_in: z.string().max(500).optional(),
});

/**
 * The public admission enquiry form.
 *
 * This is the only write an anonymous visitor can make anywhere in
 * EduDesk, and the policy behind it is narrow: the row must be marked
 * source 'website' and the institute's site must actually be published.
 * Anonymous visitors cannot read the table back, so the form cannot be
 * used to enumerate who else has enquired.
 */
export async function submitEnquiryAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = enquiry.safeParse({
    institute_id: String(formData.get('institute_id') ?? ''),
    student_name: String(formData.get('student_name') ?? '').trim(),
    guardian_name: String(formData.get('guardian_name') ?? '').trim() || undefined,
    phone: String(formData.get('phone') ?? '').trim(),
    email: String(formData.get('email') ?? '').trim(),
    class_level: String(formData.get('class_level') ?? '').trim() || undefined,
    interested_in: String(formData.get('interested_in') ?? '').trim() || undefined,
  });

  if (!parsed.success) return fail(parsed.error.issues[0].message);

  // Throttle per institute and per client address, so one visitor cannot
  // flood an institute's enquiry list. See the note in lib/rate-limit.ts
  // about the limits of an in-process counter.
  const head = await headers();
  const client =
    head.get('x-forwarded-for')?.split(',')[0]?.trim() ?? head.get('x-real-ip') ?? 'unknown';
  const gate = checkRateLimit(`enquiry:${parsed.data.institute_id}:${client}`, 5, 60 * 60_000);
  if (!gate.allowed) {
    return fail('Several enquiries have already been sent from here. Please call the institute instead.');
  }

  const supabase = await supabaseServer();
  const { error } = await supabase.from('admission_enquiries').insert({
    institute_id: parsed.data.institute_id,
    student_name: parsed.data.student_name,
    guardian_name: parsed.data.guardian_name ?? null,
    phone: parsed.data.phone,
    email: parsed.data.email || null,
    class_level: parsed.data.class_level ?? null,
    interested_in: parsed.data.interested_in ?? null,
    source: 'website',
  });

  if (error) {
    // The most likely cause is an unpublished site, which the policy
    // refuses. Say something a visitor can act on.
    return fail(
      'This enquiry could not be sent right now. Please call the institute using the number on this page.',
    );
  }

  return ok('Thank you. The institute has your enquiry and will call you back.');
}
