'use server';

import { revalidatePath } from 'next/cache';
import { supabaseServer } from '@/lib/supabase/server';
import { type ActionState, ok, fail, describeError } from '@/lib/action-state';

/**
 * Attendance submission. The form posts one mark per enrolled student;
 * the RPC writes the session and all its records in a single
 * transaction, so a half-saved register is impossible.
 */
export async function submitAttendanceAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const batchId = String(formData.get('batch_id') ?? '');
  const subjectId = String(formData.get('subject_id') ?? '');
  const date = String(formData.get('session_date') ?? '');
  const period = Number(formData.get('period_no') ?? 1);
  const studentIds = formData.getAll('student_id').map(String);

  if (!batchId || !subjectId) return fail('Choose a batch and a subject.');
  if (!date) return fail('Choose the class date.');
  if (studentIds.length === 0) return fail('This batch has no enrolled students yet.');

  const marks = studentIds.map((studentId) => ({
    student_id: studentId,
    mark: String(formData.get(`mark_${studentId}`) ?? 'present'),
    remark: String(formData.get(`remark_${studentId}`) ?? '').trim() || null,
  }));

  const invalid = marks.find((m) => !['present', 'absent', 'leave'].includes(m.mark));
  if (invalid) return fail('Each student must be marked present, absent or on leave.');

  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc('submit_attendance', {
    p_institute: instituteId,
    p_batch: batchId,
    p_subject: subjectId,
    p_date: date,
    p_period: Number.isFinite(period) ? period : 1,
    p_marks: marks,
    p_note: String(formData.get('note') ?? '').trim() || null,
  });
  if (error) return fail(describeError(error));

  const present = marks.filter((m) => m.mark === 'present').length;
  revalidatePath(`/teacher/${instituteId}/attendance`);
  revalidatePath(`/teacher/${instituteId}`);
  return ok(
    `Attendance saved for ${(data as { records: number }).records} students — ${present} present.`,
  );
}

/**
 * Marks entry. A blank box stays blank (a missing mark, not a zero);
 * "Absent" records an absence. The database refuses anything above the
 * paper maximum regardless of what the form sends.
 */
export async function saveMarksAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const paperId = String(formData.get('paper_id') ?? '');
  const finalise = String(formData.get('intent') ?? 'draft') === 'final';
  const studentIds = formData.getAll('student_id').map(String);

  if (!paperId) return fail('Choose a paper.');
  if (studentIds.length === 0) return fail('This batch has no enrolled students yet.');

  const entries = studentIds.map((studentId) => {
    const absent = formData.get(`absent_${studentId}`) === 'on';
    const raw = String(formData.get(`marks_${studentId}`) ?? '').trim();
    return absent
      ? { student_id: studentId, absent: true }
      : { student_id: studentId, marks: raw === '' ? null : Number(raw), absent: false };
  });

  const badNumber = entries.find(
    (e) => !e.absent && e.marks !== null && e.marks !== undefined && !Number.isFinite(e.marks),
  );
  if (badNumber) return fail('Marks must be numbers. Leave a box empty if the mark is not known yet.');

  if (finalise) {
    const missing = entries.filter((e) => !e.absent && (e.marks === null || e.marks === undefined));
    if (missing.length > 0) {
      return fail(
        `${missing.length} student(s) have no mark yet. Enter a mark or tick Absent before finalising.`,
      );
    }
  }

  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc('save_marks', {
    p_paper: paperId,
    p_entries: entries,
    p_finalise: finalise,
  });
  if (error) return fail(describeError(error));

  revalidatePath(`/teacher/${instituteId}/marks`);
  revalidatePath(`/owner/${instituteId}/exams`);
  const saved = (data as { saved: number }).saved;
  return ok(
    finalise
      ? `${saved} marks finalised. The owner can now publish this examination.`
      : `${saved} marks saved as a draft. Nothing is visible to parents yet.`,
  );
}

export async function addRemarkAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const instituteId = String(formData.get('institute_id') ?? '');
  const studentId = String(formData.get('student_id') ?? '');
  const body = String(formData.get('body') ?? '').trim();
  if (body.length < 3) return fail('Write the remark before saving.');

  const supabase = await supabaseServer();
  const { data: teacher } = await supabase
    .from('teachers')
    .select('id')
    .eq('institute_id', instituteId)
    .maybeSingle();

  const { error } = await supabase.from('teacher_remarks').insert({
    institute_id: instituteId,
    student_id: studentId,
    teacher_id: teacher?.id ?? null,
    subject_id: String(formData.get('subject_id') ?? '') || null,
    body,
    visible_to_parent: formData.get('visible_to_parent') === 'on',
  });
  if (error) return fail(describeError(error));

  revalidatePath(`/teacher/${instituteId}/students/${studentId}`);
  return ok('Remark saved.');
}
