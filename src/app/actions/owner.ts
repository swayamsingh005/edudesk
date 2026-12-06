'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { supabaseServer } from '@/lib/supabase/server';
import { type ActionState, ok, fail, describeError } from '@/lib/action-state';
import { sendInvitationEmail } from '@/lib/email';

function inviteLink(token: string): string {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
  return `${base}/invite?token=${encodeURIComponent(token)}`;
}

const uuid = z.string().uuid();

/* ------------------------------------------------------------------ */
/* Students                                                            */
/* ------------------------------------------------------------------ */
export async function addStudentAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const fullName = String(formData.get('full_name') ?? '').trim();
  const rollNo = String(formData.get('roll_no') ?? '').trim();
  const batchId = String(formData.get('batch_id') ?? '');

  if (!uuid.safeParse(instituteId).success) return fail('Missing institute.');
  if (fullName.length < 2) return fail('Enter the student’s full name.');

  const supabase = await supabaseServer();
  const { data: student, error } = await supabase
    .from('students')
    .insert({
      institute_id: instituteId,
      full_name: fullName,
      roll_no: rollNo || null,
      date_of_birth: String(formData.get('date_of_birth') ?? '') || null,
      guardian_name: String(formData.get('guardian_name') ?? '').trim() || null,
      guardian_phone: String(formData.get('guardian_phone') ?? '').trim() || null,
      class_level: String(formData.get('class_level') ?? '').trim() || null,
      school_name: String(formData.get('school_name') ?? '').trim() || null,
    })
    .select('id')
    .single();
  if (error) return fail(describeError(error));

  if (uuid.safeParse(batchId).success) {
    const { error: enrolError } = await supabase.from('student_enrolments').insert({
      institute_id: instituteId,
      student_id: student.id,
      batch_id: batchId,
    });
    if (enrolError) {
      return ok(
        `${fullName} added, but the batch enrolment failed: ${describeError(enrolError)}`,
      );
    }
  }

  revalidatePath(`/owner/${instituteId}/students`);
  revalidatePath(`/owner/${instituteId}`);
  return ok(`${fullName} added.`);
}

export async function archiveStudentAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const studentId = String(formData.get('student_id') ?? '');

  const supabase = await supabaseServer();
  const { error } = await supabase
    .from('students')
    .update({ status: 'archived' })
    .eq('id', studentId);
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/students`);
  return ok('Student archived. Their records are retained, not deleted.');
}

export async function restoreStudentAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const studentId = String(formData.get('student_id') ?? '');

  const supabase = await supabaseServer();
  const { error } = await supabase
    .from('students')
    .update({ status: 'active' })
    .eq('id', studentId);
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/students`);
  return ok('Student restored. Check their batch enrolment is still correct.');
}

export async function enrolStudentAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const studentId = String(formData.get('student_id') ?? '');
  const batchId = String(formData.get('batch_id') ?? '');
  if (!uuid.safeParse(batchId).success) return fail('Choose a batch.');

  const supabase = await supabaseServer();
  const { error } = await supabase
    .from('student_enrolments')
    .insert({ institute_id: instituteId, student_id: studentId, batch_id: batchId });
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/students`);
  return ok('Student enrolled in the batch.');
}

/* ------------------------------------------------------------------ */
/* Batches and subjects                                                */
/* ------------------------------------------------------------------ */
export async function addBatchAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const name = String(formData.get('name') ?? '').trim();
  if (name.length < 2) return fail('Give the batch a name, for example “Class 10 Morning”.');

  const start = String(formData.get('start_time') ?? '');
  const end = String(formData.get('end_time') ?? '');
  if (start && end && end <= start) return fail('The end time must be after the start time.');

  const supabase = await supabaseServer();
  const { error } = await supabase.from('batches').insert({
    institute_id: instituteId,
    name,
    academic_year: String(formData.get('academic_year') ?? '').trim() || null,
    class_level: String(formData.get('class_level') ?? '').trim() || null,
    start_time: start || null,
    end_time: end || null,
  });
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/batches`);
  return ok(`Batch “${name}” created.`);
}

export async function addSubjectAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const name = String(formData.get('name') ?? '').trim();
  if (name.length < 2) return fail('Enter the subject name.');

  const supabase = await supabaseServer();
  const { error } = await supabase.from('subjects').insert({
    institute_id: instituteId,
    name,
    code: String(formData.get('code') ?? '').trim() || null,
  });
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/batches`);
  return ok(`Subject “${name}” added.`);
}

export async function addScheduleAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const start = String(formData.get('start_time') ?? '');
  const end = String(formData.get('end_time') ?? '');
  if (!start || !end) return fail('Enter both a start and an end time.');
  if (end <= start) return fail('The end time must be after the start time.');

  const supabase = await supabaseServer();
  const { error } = await supabase.from('class_schedules').insert({
    institute_id: instituteId,
    batch_id: String(formData.get('batch_id') ?? ''),
    subject_id: String(formData.get('subject_id') ?? ''),
    teacher_id: String(formData.get('teacher_id') ?? '') || null,
    day_of_week: Number(formData.get('day_of_week') ?? 1),
    start_time: start,
    end_time: end,
    room: String(formData.get('room') ?? '').trim() || null,
  });
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/batches`);
  return ok('Class added to the timetable.');
}

/* ------------------------------------------------------------------ */
/* Teachers                                                            */
/* ------------------------------------------------------------------ */
export async function addTeacherAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const fullName = String(formData.get('full_name') ?? '').trim();
  const email = String(formData.get('email') ?? '').trim();
  if (fullName.length < 2) return fail('Enter the teacher’s name.');
  if (!z.string().email().safeParse(email).success) {
    return fail('A teacher needs a valid email address to receive their invitation.');
  }

  const supabase = await supabaseServer();
  const { error } = await supabase.from('teachers').insert({
    institute_id: instituteId,
    full_name: fullName,
    email,
    phone: String(formData.get('phone') ?? '').trim() || null,
    qualification: String(formData.get('qualification') ?? '').trim() || null,
  });
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/teachers`);
  return ok(`${fullName} added. Send their invitation to give them access.`);
}

export async function assignTeacherAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const teacherId = String(formData.get('teacher_id') ?? '');
  const batchId = String(formData.get('batch_id') ?? '');
  const subjectId = String(formData.get('subject_id') ?? '');
  if (![teacherId, batchId, subjectId].every((v) => uuid.safeParse(v).success)) {
    return fail('Choose a teacher, a batch and a subject.');
  }

  const supabase = await supabaseServer();
  const { error } = await supabase.from('teacher_assignments').insert({
    institute_id: instituteId,
    teacher_id: teacherId,
    batch_id: batchId,
    subject_id: subjectId,
  });
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/teachers`);
  return ok('Teacher assigned to that batch and subject.');
}

export async function removeAssignmentAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const id = String(formData.get('assignment_id') ?? '');
  const supabase = await supabaseServer();
  const { error } = await supabase.from('teacher_assignments').delete().eq('id', id);
  if (error) return fail(describeError(error));
  revalidatePath(`/owner/${instituteId}/teachers`);
  return ok('Assignment removed.');
}

export async function inviteTeacherAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const email = String(formData.get('email') ?? '').trim();
  const canPublish = formData.get('can_publish') === 'on';
  if (!z.string().email().safeParse(email).success) return fail('Enter a valid email address.');

  const supabase = await supabaseServer();
  const [{ data, error }, { data: institute }] = await Promise.all([
    supabase.rpc('create_invitation', {
      p_institute: instituteId,
      p_email: email,
      p_role: 'teacher',
      p_student_ids: [],
      p_permissions: canPublish ? ['exam.publish'] : [],
      p_ttl_days: 7,
    }),
    supabase.from('institutes').select('name').eq('id', instituteId).maybeSingle(),
  ]);
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/teachers`);
  const link = inviteLink((data as { token: string }).token);
  const sent = await sendInvitationEmail({
    to: email,
    role: 'teacher',
    instituteName: (institute as { name: string } | null)?.name ?? null,
    link,
    expiresInDays: 7,
  });

  return ok(
    sent.ok
      ? `Teacher invitation emailed to ${email}. It expires in 7 days.`
      : 'Teacher invitation created, but the email could not be sent — share this link yourself. It expires in 7 days.',
    link,
  );
}

export async function revokeTeacherAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const userId = String(formData.get('user_id') ?? '');
  if (!uuid.safeParse(userId).success) {
    return fail('That teacher has not accepted their invitation yet, so there is no access to revoke.');
  }

  const supabase = await supabaseServer();
  const { error } = await supabase.rpc('revoke_membership', {
    p_institute: instituteId,
    p_user: userId,
    p_role: 'teacher',
  });
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/teachers`);
  return ok('Access revoked and teaching assignments cleared.');
}

export async function setTeacherPermissionsAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const userId = String(formData.get('user_id') ?? '');
  const permissions: string[] = [];
  if (formData.get('exam_publish') === 'on') permissions.push('exam.publish');
  if (formData.get('remark_write') === 'on') permissions.push('remark.write');

  const supabase = await supabaseServer();
  const { error } = await supabase.rpc('set_member_permissions', {
    p_institute: instituteId,
    p_user: userId,
    p_role: 'teacher',
    p_permissions: permissions,
  });
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/teachers`);
  return ok('Permissions updated.');
}

/* ------------------------------------------------------------------ */
/* Parents                                                             */
/* ------------------------------------------------------------------ */
export async function inviteParentAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const email = String(formData.get('email') ?? '').trim();
  const studentIds = formData.getAll('student_ids').map(String).filter((v) => uuid.safeParse(v).success);

  if (!z.string().email().safeParse(email).success) return fail('Enter a valid email address.');
  if (studentIds.length === 0) return fail('Choose at least one child to link.');

  const supabase = await supabaseServer();
  const [{ data, error }, { data: institute }] = await Promise.all([
    supabase.rpc('create_invitation', {
      p_institute: instituteId,
      p_email: email,
      p_role: 'parent',
      p_student_ids: studentIds,
      p_permissions: [],
      p_ttl_days: 7,
    }),
    supabase.from('institutes').select('name').eq('id', instituteId).maybeSingle(),
  ]);
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/students`);
  const link = inviteLink((data as { token: string }).token);
  const childLabel = studentIds.length === 1 ? 'one child' : `${studentIds.length} children`;
  const sent = await sendInvitationEmail({
    to: email,
    role: 'parent',
    instituteName: (institute as { name: string } | null)?.name ?? null,
    link,
    expiresInDays: 7,
  });

  return ok(
    sent.ok
      ? `Parent invitation for ${childLabel} emailed to ${email}.`
      : `Parent invitation created for ${childLabel}, but the email could not be sent — share this link yourself.`,
    link,
  );
}

/* ------------------------------------------------------------------ */
/* Examinations                                                        */
/* ------------------------------------------------------------------ */
export async function createExamAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const batchId = String(formData.get('batch_id') ?? '');
  const name = String(formData.get('name') ?? '').trim();
  const examDate = String(formData.get('exam_date') ?? '') || null;
  const subjectIds = formData.getAll('subject_ids').map(String).filter((v) => uuid.safeParse(v).success);
  const maxMarks = Number(formData.get('max_marks') ?? 0);

  if (name.length < 2) return fail('Name the examination, for example “Unit Test 1”.');
  if (!uuid.safeParse(batchId).success) return fail('Choose a batch.');
  if (subjectIds.length === 0) return fail('Choose at least one subject paper.');
  if (!Number.isFinite(maxMarks) || maxMarks <= 0) return fail('Enter the maximum marks per paper.');

  const supabase = await supabaseServer();
  const { data: exam, error } = await supabase
    .from('examinations')
    .insert({ institute_id: instituteId, batch_id: batchId, name, exam_date: examDate })
    .select('id')
    .single();
  if (error) return fail(describeError(error));

  const { error: paperError } = await supabase.from('examination_subjects').insert(
    subjectIds.map((subjectId) => ({
      institute_id: instituteId,
      examination_id: exam.id,
      subject_id: subjectId,
      max_marks: maxMarks,
    })),
  );
  if (paperError) return fail(describeError(paperError));

  revalidatePath(`/owner/${instituteId}/exams`);
  return ok(`“${name}” created with ${subjectIds.length} paper(s). Teachers can now enter marks.`);
}

export async function publishExamAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const examId = String(formData.get('exam_id') ?? '');

  const supabase = await supabaseServer();
  const { error } = await supabase.rpc('publish_examination', { p_exam: examId });
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/exams`);
  revalidatePath(`/owner/${instituteId}/exams/${examId}`);
  return ok('Results published. Parents can now see their own child’s report.');
}

export async function reopenExamAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const examId = String(formData.get('exam_id') ?? '');

  const supabase = await supabaseServer();
  const { error } = await supabase.rpc('reopen_examination', { p_exam: examId });
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/exams/${examId}`);
  return ok('Examination reopened for correction. It is hidden from parents again.');
}

/* ------------------------------------------------------------------ */
/* Fees                                                                */
/* ------------------------------------------------------------------ */
export async function addFeePlanAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const name = String(formData.get('name') ?? '').trim();
  const total = Number(formData.get('total') ?? 0);
  if (name.length < 2) return fail('Name the fee plan.');
  if (!Number.isFinite(total) || total <= 0) return fail('Enter the plan amount in rupees.');

  const supabase = await supabaseServer();
  const { error } = await supabase.from('fee_plans').insert({
    institute_id: instituteId,
    name,
    total_paise: Math.round(total * 100),
    instalments: Number(formData.get('instalments') ?? 1),
    frequency: String(formData.get('frequency') ?? 'monthly'),
  });
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/fees`);
  return ok(`Fee plan “${name}” created.`);
}

export async function raiseInvoiceAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const studentId = String(formData.get('student_id') ?? '');
  const amount = Number(formData.get('amount') ?? 0);
  const dueDate = String(formData.get('due_date') ?? '');
  const invoiceNo = String(formData.get('invoice_no') ?? '').trim();

  if (!uuid.safeParse(studentId).success) return fail('Choose a student.');
  if (!Number.isFinite(amount) || amount <= 0) return fail('Enter the invoice amount in rupees.');
  if (!dueDate) return fail('Choose a due date.');
  if (!invoiceNo) return fail('Enter an invoice number.');

  const supabase = await supabaseServer();
  const { error } = await supabase.from('fee_invoices').insert({
    institute_id: instituteId,
    student_id: studentId,
    fee_plan_id: String(formData.get('fee_plan_id') ?? '') || null,
    invoice_no: invoiceNo,
    period_label: String(formData.get('period_label') ?? '').trim() || null,
    amount_paise: Math.round(amount * 100),
    due_date: dueDate,
  });
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/fees`);
  return ok(`Invoice ${invoiceNo} raised.`);
}

export async function recordFeePaymentAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const invoiceId = String(formData.get('invoice_id') ?? '');
  const studentId = String(formData.get('student_id') ?? '');
  const amount = Number(formData.get('amount') ?? 0);
  const receiptNo = String(formData.get('receipt_no') ?? '').trim();

  if (!Number.isFinite(amount) || amount <= 0) return fail('Enter the amount received in rupees.');
  if (!receiptNo) return fail('Enter a receipt number.');

  const supabase = await supabaseServer();
  const { error } = await supabase.from('fee_payments').insert({
    institute_id: instituteId,
    invoice_id: invoiceId,
    student_id: studentId,
    amount_paise: Math.round(amount * 100),
    paid_on: String(formData.get('paid_on') ?? '') || undefined,
    method: String(formData.get('method') ?? 'cash'),
    reference_no: String(formData.get('reference_no') ?? '').trim() || null,
    receipt_no: receiptNo,
  });
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/fees`);
  revalidatePath(`/owner/${instituteId}`);
  return ok(`Payment recorded against receipt ${receiptNo}.`);
}

export async function addExpenseAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const amount = Number(formData.get('amount') ?? 0);
  if (!Number.isFinite(amount) || amount <= 0) return fail('Enter the amount spent in rupees.');

  const supabase = await supabaseServer();
  const { error } = await supabase.from('expenses').insert({
    institute_id: instituteId,
    category: String(formData.get('category') ?? 'other'),
    description: String(formData.get('description') ?? '').trim() || null,
    amount_paise: Math.round(amount * 100),
    spent_on: String(formData.get('spent_on') ?? '') || undefined,
    teacher_id: String(formData.get('teacher_id') ?? '') || null,
  });
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/finance`);
  return ok('Expense recorded.');
}

/* ------------------------------------------------------------------ */
/* Admissions, announcements, website                                  */
/* ------------------------------------------------------------------ */
export async function updateEnquiryAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const id = String(formData.get('enquiry_id') ?? '');
  const supabase = await supabaseServer();
  const { error } = await supabase
    .from('admission_enquiries')
    .update({
      status: String(formData.get('status') ?? 'new'),
      follow_up_on: String(formData.get('follow_up_on') ?? '') || null,
    })
    .eq('id', id);
  if (error) return fail(describeError(error));
  revalidatePath(`/owner/${instituteId}/admissions`);
  return ok('Enquiry updated.');
}

export async function convertEnquiryAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const enquiryId = String(formData.get('enquiry_id') ?? '');
  const studentName = String(formData.get('student_name') ?? '').trim();
  if (studentName.length < 2) return fail('The enquiry has no student name to convert.');

  const supabase = await supabaseServer();
  const { data: student, error } = await supabase
    .from('students')
    .insert({
      institute_id: instituteId,
      full_name: studentName,
      guardian_name: String(formData.get('guardian_name') ?? '').trim() || null,
      guardian_phone: String(formData.get('phone') ?? '').trim() || null,
      class_level: String(formData.get('class_level') ?? '').trim() || null,
    })
    .select('id')
    .single();
  if (error) return fail(describeError(error));

  const { error: updateError } = await supabase
    .from('admission_enquiries')
    .update({ status: 'converted', converted_student_id: student.id })
    .eq('id', enquiryId);
  if (updateError) return fail(describeError(updateError));

  revalidatePath(`/owner/${instituteId}/admissions`);
  revalidatePath(`/owner/${instituteId}/students`);
  return ok(`${studentName} admitted. Assign a batch from the Students page.`);
}

export async function publishAnnouncementAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const title = String(formData.get('title') ?? '').trim();
  if (title.length < 3) return fail('Give the announcement a title.');

  const audience: string[] = [];
  if (formData.get('to_teachers') === 'on') audience.push('teacher');
  if (formData.get('to_parents') === 'on') audience.push('parent');
  if (audience.length === 0) return fail('Choose who should see this announcement.');

  const supabase = await supabaseServer();
  const { error } = await supabase.from('announcements').insert({
    institute_id: instituteId,
    title,
    body: String(formData.get('body') ?? '').trim(),
    audience,
    published_at: new Date().toISOString(),
  });
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}`);
  return ok('Announcement published.');
}

export async function updateWebsiteAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const supabase = await supabaseServer();

  const { error } = await supabase
    .from('website_configs')
    .update({
      template: String(formData.get('template') ?? 'classic_academic'),
      headline: String(formData.get('headline') ?? '').trim(),
      tagline: String(formData.get('tagline') ?? '').trim(),
      about: String(formData.get('about') ?? '').trim(),
      contact_phone: String(formData.get('contact_phone') ?? '').trim() || null,
      contact_email: String(formData.get('contact_email') ?? '').trim() || null,
      address: String(formData.get('address') ?? '').trim() || null,
      primary_color: String(formData.get('primary_color') ?? '#0B1F3A'),
      accent_color: String(formData.get('accent_color') ?? '#1D4ED8'),
      font_choice: String(formData.get('font_choice') ?? 'inter'),
      is_published: formData.get('is_published') === 'on',
    })
    .eq('institute_id', instituteId);
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/website`);
  return ok('Website updated.');
}

export async function updateWebsiteSectionAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const id = String(formData.get('section_id') ?? '');

  // Each line becomes one card on the public page: "Title | description".
  const lines = String(formData.get('items') ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [head, ...rest] = line.split('|');
      return { title: head.trim(), detail: rest.join('|').trim() };
    });

  const supabase = await supabaseServer();
  const { error } = await supabase
    .from('website_sections')
    .update({
      title: String(formData.get('title') ?? '').trim(),
      body: String(formData.get('body') ?? '').trim(),
      items: lines,
      is_visible: formData.get('is_visible') === 'on',
    })
    .eq('id', id);
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/website`);
  return ok('Section saved.');
}

export async function grantSupportAccessAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const granteeId = String(formData.get('grantee_id') ?? '');
  const reason = String(formData.get('reason') ?? '').trim();
  const hours = Number(formData.get('hours') ?? 24);
  const scope = formData.getAll('scope').map(String);

  if (!uuid.safeParse(granteeId).success) return fail('Choose the support account.');
  if (reason.length < 8) return fail('Record why support needs access — this is kept in the audit log.');
  if (scope.length === 0) return fail('Choose what support may see.');
  if (!Number.isFinite(hours) || hours < 1 || hours > 336) {
    return fail('Choose a duration between 1 and 336 hours (14 days).');
  }

  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail('Your session has expired. Sign in again.');

  const { error } = await supabase.from('support_access_grants').insert({
    institute_id: instituteId,
    grantee_id: granteeId,
    granted_by: user.id,
    scope,
    reason,
    expires_at: new Date(Date.now() + hours * 3600_000).toISOString(),
  });
  if (error) return fail(describeError(error));

  revalidatePath(`/owner/${instituteId}/settings`);
  return ok(`Support access granted for ${hours} hour(s). It expires automatically.`);
}

export async function revokeSupportAccessAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const id = String(formData.get('grant_id') ?? '');
  const supabase = await supabaseServer();
  const { error } = await supabase
    .from('support_access_grants')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', id);
  if (error) return fail(describeError(error));
  revalidatePath(`/owner/${instituteId}/settings`);
  return ok('Support access revoked.');
}
