import Link from 'next/link';
import { supabaseServer } from '@/lib/supabase/server';
import { Panel, Field, Select, Input, EmptyState, Notice } from '@/components/ui';
import { ActionForm } from '@/components/action-form';
import { AttendanceRegister, type RegisterStudent } from '@/components/attendance-register';
import { submitAttendanceAction } from '@/app/actions/teacher';
import { today } from '@/lib/format';

export const metadata = { title: 'Attendance' };

export default async function AttendancePage({
  params,
  searchParams,
}: {
  params: Promise<{ instituteId: string }>;
  searchParams: Promise<{
    batch?: string; subject?: string; date?: string; period?: string; pair?: string;
  }>;
}) {
  const { instituteId } = await params;
  const raw = await searchParams;
  // The class picker submits one "batchId|subjectId" value so the whole
  // form works without JavaScript; links elsewhere pass them separately.
  const [pairBatch, pairSubject] = (raw.pair ?? '').split('|');
  const sp = {
    ...raw,
    batch: raw.batch ?? pairBatch,
    subject: raw.subject ?? pairSubject,
  };
  const supabase = await supabaseServer();

  const [{ data: assignments }, { data: batches }, { data: subjects }] = await Promise.all([
    supabase
      .from('teacher_assignments')
      .select('id, batch_id, subject_id')
      .eq('institute_id', instituteId),
    supabase.from('batches').select('id, name').eq('institute_id', instituteId).order('name'),
    supabase.from('subjects').select('id, name').eq('institute_id', instituteId).order('name'),
  ]);

  const assignmentRows = (assignments ?? []) as {
    id: string; batch_id: string; subject_id: string;
  }[];
  const batchName = new Map(
    ((batches ?? []) as { id: string; name: string }[]).map((b) => [b.id, b.name]),
  );
  const subjectName = new Map(
    ((subjects ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name]),
  );

  if (assignmentRows.length === 0) {
    return (
      <>
        <h1 className="text-[20px] font-semibold tracking-tight text-navy-900">Attendance</h1>
        <Panel className="mt-4">
          <EmptyState
            title="No batches assigned to you"
            body="Ask your institute owner to assign you a batch and subject. Until then there is no register to mark."
          />
        </Panel>
      </>
    );
  }

  // The selected pair must be one the teacher is actually assigned to.
  const chosen =
    assignmentRows.find((a) => a.batch_id === sp.batch && a.subject_id === sp.subject) ??
    assignmentRows[0];
  const date = sp.date ?? today();
  const period = Number(sp.period ?? 1);

  const [{ data: enrolments }, { data: existingSession }] = await Promise.all([
    supabase
      .from('student_enrolments')
      .select('student_id')
      .eq('institute_id', instituteId)
      .eq('batch_id', chosen.batch_id)
      .eq('is_active', true),
    supabase
      .from('attendance_sessions')
      .select('id')
      .eq('institute_id', instituteId)
      .eq('batch_id', chosen.batch_id)
      .eq('subject_id', chosen.subject_id)
      .eq('session_date', date)
      .eq('period_no', period)
      .maybeSingle(),
  ]);

  const studentIds = ((enrolments ?? []) as { student_id: string }[]).map((e) => e.student_id);

  const [{ data: students }, { data: existingRecords }] = await Promise.all([
    studentIds.length > 0
      ? supabase
          .from('students')
          .select('id, full_name, roll_no')
          .in('id', studentIds)
          .eq('status', 'active')
          .order('roll_no', { nullsFirst: false })
      : Promise.resolve({ data: [] }),
    existingSession
      ? supabase
          .from('attendance_records')
          .select('student_id, mark')
          .eq('session_id', (existingSession as { id: string }).id)
      : Promise.resolve({ data: [] }),
  ]);

  const existingMark = new Map(
    ((existingRecords ?? []) as { student_id: string; mark: RegisterStudent['existing'] }[]).map(
      (r) => [r.student_id, r.mark],
    ),
  );

  const register: RegisterStudent[] = ((students ?? []) as {
    id: string; full_name: string; roll_no: string | null;
  }[]).map((s) => ({ ...s, existing: existingMark.get(s.id) ?? null }));

  const base = `/teacher/${instituteId}`;

  return (
    <>
      <h1 className="text-[20px] font-semibold tracking-tight text-navy-900">Attendance</h1>
      <p className="mt-0.5 text-[13.5px] text-muted">
        {batchName.get(chosen.batch_id)} · {subjectName.get(chosen.subject_id)}
      </p>

      {/* Choosing the class reloads the register, so this is a plain GET form. */}
      <form method="get" className="mt-4 rounded-[12px] border border-line bg-surface p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Batch and subject">
            <Select name="pair" defaultValue={`${chosen.batch_id}|${chosen.subject_id}`}>
              {assignmentRows.map((a) => (
                <option key={a.id} value={`${a.batch_id}|${a.subject_id}`}>
                  {batchName.get(a.batch_id)} · {subjectName.get(a.subject_id)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Class date">
            <Input name="date" type="date" defaultValue={date} max={today()} />
          </Field>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Period">
            <Select name="period" defaultValue={String(period)}>
              {[1, 2, 3, 4, 5, 6].map((p) => (
                <option key={p} value={p}>
                  Period {p}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex items-end">
            <button
              type="submit"
              className="w-full rounded-[8px] border border-line bg-canvas px-3.5 py-2 text-[14px] font-medium text-ink hover:bg-line-soft"
            >
              Load this register
            </button>
          </div>
        </div>
      </form>

      {existingSession && (
        <div className="mt-4">
          <Notice tone="info">
            Attendance was already taken for this class. The register below shows what was saved;
            changing a mark and submitting updates it.
          </Notice>
        </div>
      )}

      <div className="mt-4">
        {register.length > 0 ? (
          <ActionForm action={submitAttendanceAction}>
            <input type="hidden" name="institute_id" value={instituteId} />
            <input type="hidden" name="batch_id" value={chosen.batch_id} />
            <input type="hidden" name="subject_id" value={chosen.subject_id} />
            <input type="hidden" name="session_date" value={date} />
            <input type="hidden" name="period_no" value={period} />
            <AttendanceRegister students={register} />
          </ActionForm>
        ) : (
          <Panel>
            <EmptyState
              title="No students enrolled in this batch"
              body="Your institute owner enrols students into batches. Once they do, they appear here."
              action={
                <Link href={base} className="text-[14px] font-medium text-brand-600 hover:underline">
                  Back to today
                </Link>
              }
            />
          </Panel>
        )}
      </div>
    </>
  );
}
