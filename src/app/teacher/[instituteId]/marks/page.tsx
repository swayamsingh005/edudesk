import { supabaseServer } from '@/lib/supabase/server';
import { Panel, Field, Select, EmptyState, Notice, Badge } from '@/components/ui';
import { ActionForm } from '@/components/action-form';
import { MarksEntry, type MarksStudent } from '@/components/marks-entry';
import { saveMarksAction } from '@/app/actions/teacher';
import { requireMembership, can } from '@/lib/auth';
import { longDate, label } from '@/lib/format';

export const metadata = { title: 'Marks' };

export default async function MarksPage({
  params,
  searchParams,
}: {
  params: Promise<{ instituteId: string }>;
  searchParams: Promise<{ paper?: string }>;
}) {
  const { instituteId } = await params;
  const { paper } = await searchParams;
  const { membership } = await requireMembership(instituteId, 'teacher');
  const supabase = await supabaseServer();

  // RLS limits examinations to the teacher's assigned batches, and
  // examination_subjects to papers of those examinations.
  const [{ data: exams }, { data: papers }, { data: subjects }, { data: batches }] =
    await Promise.all([
      supabase
        .from('examinations')
        .select('id, name, exam_date, status, batch_id')
        .eq('institute_id', instituteId)
        .order('exam_date', { ascending: false, nullsFirst: false }),
      supabase
        .from('examination_subjects')
        .select('id, examination_id, subject_id, max_marks')
        .eq('institute_id', instituteId),
      supabase.from('subjects').select('id, name').eq('institute_id', instituteId),
      supabase.from('batches').select('id, name').eq('institute_id', instituteId),
    ]);

  const examRows = (exams ?? []) as {
    id: string; name: string; exam_date: string | null; status: string; batch_id: string;
  }[];
  const paperRows = (papers ?? []) as {
    id: string; examination_id: string; subject_id: string; max_marks: number;
  }[];
  const subjectName = new Map(
    ((subjects ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name]),
  );
  const batchName = new Map(
    ((batches ?? []) as { id: string; name: string }[]).map((b) => [b.id, b.name]),
  );
  const examById = new Map(examRows.map((e) => [e.id, e]));

  // Only papers whose subject this teacher is assigned to can be written,
  // but they may read any paper of their batch; list the writable ones.
  const { data: assignments } = await supabase
    .from('teacher_assignments')
    .select('batch_id, subject_id')
    .eq('institute_id', instituteId);
  const assigned = new Set(
    ((assignments ?? []) as { batch_id: string; subject_id: string }[]).map(
      (a) => `${a.batch_id}:${a.subject_id}`,
    ),
  );

  const myPapers = paperRows.filter((p) => {
    const exam = examById.get(p.examination_id);
    return exam && assigned.has(`${exam.batch_id}:${p.subject_id}`);
  });

  if (myPapers.length === 0) {
    return (
      <>
        <h1 className="text-[20px] font-semibold tracking-tight text-navy-900">Marks</h1>
        <Panel className="mt-4">
          <EmptyState
            title="No papers to mark"
            body="Papers appear here once your institute owner creates an examination for a batch and subject you are assigned to."
          />
        </Panel>
      </>
    );
  }

  // Default to a paper the teacher can actually work on. Opening the
  // Marks page on a published examination — read-only, nothing to do —
  // is never what a teacher wants; they come here to enter marks.
  const editable = myPapers.filter(
    (p) => examById.get(p.examination_id)?.status !== 'published',
  );
  const chosen = myPapers.find((p) => p.id === paper) ?? editable[0] ?? myPapers[0];
  const exam = examById.get(chosen.examination_id);
  const locked = exam?.status === 'published';

  const { data: enrolments } = await supabase
    .from('student_enrolments')
    .select('student_id')
    .eq('institute_id', instituteId)
    .eq('batch_id', exam?.batch_id ?? '')
    .eq('is_active', true);

  const studentIds = ((enrolments ?? []) as { student_id: string }[]).map((e) => e.student_id);

  const [{ data: students }, { data: results }] = await Promise.all([
    studentIds.length > 0
      ? supabase
          .from('students')
          .select('id, full_name, roll_no')
          .in('id', studentIds)
          .eq('status', 'active')
          .order('roll_no', { nullsFirst: false })
      : Promise.resolve({ data: [] }),
    supabase
      .from('examination_results')
      .select('student_id, marks_obtained, is_absent, status')
      .eq('examination_subject_id', chosen.id),
  ]);

  const resultOf = new Map(
    ((results ?? []) as {
      student_id: string; marks_obtained: string | null; is_absent: boolean; status: string;
    }[]).map((r) => [r.student_id, r]),
  );

  const roster: MarksStudent[] = ((students ?? []) as {
    id: string; full_name: string; roll_no: string | null;
  }[]).map((s) => {
    const r = resultOf.get(s.id);
    return {
      ...s,
      marks: r?.marks_obtained ?? null,
      absent: r?.is_absent ?? false,
      status: r?.status ?? 'none',
    };
  });

  return (
    <>
      <h1 className="text-[20px] font-semibold tracking-tight text-navy-900">Marks</h1>
      <p className="mt-0.5 text-[13.5px] text-muted">
        {exam?.name} · {subjectName.get(chosen.subject_id)} ·{' '}
        {batchName.get(exam?.batch_id ?? '')}
      </p>

      <form method="get" className="mt-4 rounded-[12px] border border-line bg-surface p-4">
        <Field label="Paper">
          <Select name="paper" defaultValue={chosen.id}>
            {myPapers.map((p) => {
              const e = examById.get(p.examination_id);
              return (
                <option key={p.id} value={p.id}>
                  {e?.name} · {subjectName.get(p.subject_id)} ({label(e?.status ?? '')})
                </option>
              );
            })}
          </Select>
        </Field>
        <button
          type="submit"
          className="mt-3 w-full rounded-[8px] border border-line bg-canvas px-3.5 py-2 text-[14px] font-medium text-ink hover:bg-line-soft"
        >
          Open this paper
        </button>
      </form>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Badge tone="neutral">{exam ? longDate(exam.exam_date) : '—'}</Badge>
        <Badge tone={locked ? 'good' : 'warn'}>{label(exam?.status ?? '')}</Badge>
      </div>

      {locked && (
        <div className="mt-3">
          <Notice tone="good">
            These results are published, so the marks are locked. Ask your institute owner to reopen
            the examination if a correction is needed.
          </Notice>
        </div>
      )}

      <div className="mt-4">
        {roster.length > 0 ? (
          <ActionForm action={saveMarksAction}>
            <input type="hidden" name="institute_id" value={instituteId} />
            <input type="hidden" name="paper_id" value={chosen.id} />
            <MarksEntry
              students={roster}
              maxMarks={Number(chosen.max_marks)}
              canFinalise={can(membership, 'exam.publish')}
              locked={locked}
            />
          </ActionForm>
        ) : (
          <Panel>
            <EmptyState
              title="No students enrolled in this batch"
              body="Once students are enrolled, their names appear here for marks entry."
            />
          </Panel>
        )}
      </div>
    </>
  );
}
