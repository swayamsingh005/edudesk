import { supabaseServer } from '@/lib/supabase/server';
import { Panel, Badge, EmptyState, Notice, Field, Select, Textarea } from '@/components/ui';
import { ActionForm, Submit } from '@/components/action-form';
import { addRemarkAction } from '@/app/actions/teacher';
import { requireMembership, can } from '@/lib/auth';
import { pct } from '@/lib/format';

export const metadata = { title: 'Students' };

export default async function TeacherStudentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ instituteId: string }>;
  searchParams: Promise<{ batch?: string }>;
}) {
  const { instituteId } = await params;
  const { batch } = await searchParams;
  const { membership } = await requireMembership(instituteId, 'teacher');
  const supabase = await supabaseServer();

  const [{ data: assignments }, { data: batches }, { data: subjects }] = await Promise.all([
    supabase.from('teacher_assignments').select('batch_id, subject_id').eq('institute_id', instituteId),
    supabase.from('batches').select('id, name').eq('institute_id', instituteId).order('name'),
    supabase.from('subjects').select('id, name').eq('institute_id', instituteId).order('name'),
  ]);

  const assignmentRows = (assignments ?? []) as { batch_id: string; subject_id: string }[];
  const batchRows = ((batches ?? []) as { id: string; name: string }[]).filter((b) =>
    assignmentRows.some((a) => a.batch_id === b.id),
  );
  const mySubjects = ((subjects ?? []) as { id: string; name: string }[]).filter((s) =>
    assignmentRows.some((a) => a.subject_id === s.id),
  );

  if (batchRows.length === 0) {
    return (
      <>
        <h1 className="text-[20px] font-semibold tracking-tight text-navy-900">Students</h1>
        <Panel className="mt-4">
          <EmptyState
            title="No batches assigned to you"
            body="You see students only through the batches your institute owner assigns to you."
          />
        </Panel>
      </>
    );
  }

  const chosenBatch = batchRows.find((b) => b.id === batch) ?? batchRows[0];

  const { data: enrolments } = await supabase
    .from('student_enrolments')
    .select('student_id')
    .eq('institute_id', instituteId)
    .eq('batch_id', chosenBatch.id)
    .eq('is_active', true);

  const studentIds = ((enrolments ?? []) as { student_id: string }[]).map((e) => e.student_id);

  const [{ data: students }, { data: attendance }] = await Promise.all([
    studentIds.length > 0
      ? supabase
          .from('students')
          .select('id, full_name, roll_no, class_level')
          .in('id', studentIds)
          .eq('status', 'active')
          .order('roll_no', { nullsFirst: false })
      : Promise.resolve({ data: [] }),
    studentIds.length > 0
      ? supabase
          .from('attendance_records')
          .select('student_id, mark')
          .in('student_id', studentIds)
      : Promise.resolve({ data: [] }),
  ]);

  const studentRows = (students ?? []) as {
    id: string; full_name: string; roll_no: string | null; class_level: string | null;
  }[];

  const tally = new Map<string, { present: number; counted: number }>();
  for (const r of (attendance ?? []) as { student_id: string; mark: string }[]) {
    const t = tally.get(r.student_id) ?? { present: 0, counted: 0 };
    if (r.mark === 'present') t.present += 1;
    if (r.mark === 'present' || r.mark === 'absent') t.counted += 1;
    tally.set(r.student_id, t);
  }

  return (
    <>
      <h1 className="text-[20px] font-semibold tracking-tight text-navy-900">Students</h1>
      <p className="mt-0.5 text-[13.5px] text-muted">{chosenBatch.name}</p>

      {batchRows.length > 1 && (
        <form method="get" className="mt-4 rounded-[12px] border border-line bg-surface p-4">
          <Field label="Batch">
            <Select name="batch" defaultValue={chosenBatch.id}>
              {batchRows.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <button
            type="submit"
            className="mt-3 w-full rounded-[8px] border border-line bg-canvas px-3.5 py-2 text-[14px] font-medium text-ink hover:bg-line-soft"
          >
            Show this batch
          </button>
        </form>
      )}

      <div className="mt-4 space-y-3">
        {studentRows.length > 0 ? (
          studentRows.map((s) => {
            const t = tally.get(s.id);
            const percentage = t && t.counted > 0 ? (t.present / t.counted) * 100 : null;
            return (
              <Panel key={s.id}>
                <div className="px-4 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[15px] font-medium text-ink">{s.full_name}</p>
                      <p className="tnum text-[12.5px] text-faint">
                        {[s.roll_no, s.class_level].filter(Boolean).join(' · ') || '—'}
                      </p>
                    </div>
                    <Badge
                      tone={
                        percentage === null
                          ? 'neutral'
                          : percentage >= 75
                            ? 'good'
                            : percentage >= 60
                              ? 'warn'
                              : 'bad'
                      }
                    >
                      {percentage === null ? 'No attendance yet' : `${pct(percentage)} attendance`}
                    </Badge>
                  </div>

                  {can(membership, 'remark.write') && mySubjects.length > 0 && (
                    <details className="mt-3">
                      <summary className="cursor-pointer text-[13.5px] font-medium text-brand-600">
                        Write a remark
                      </summary>
                      <div className="mt-2.5 rounded-[8px] bg-canvas p-3">
                        <ActionForm action={addRemarkAction} resetOnSuccess>
                          <input type="hidden" name="institute_id" value={instituteId} />
                          <input type="hidden" name="student_id" value={s.id} />
                          <Field label="Subject">
                            <Select name="subject_id" defaultValue={mySubjects[0].id}>
                              {mySubjects.map((sub) => (
                                <option key={sub.id} value={sub.id}>
                                  {sub.name}
                                </option>
                              ))}
                            </Select>
                          </Field>
                          <Field label="Remark">
                            <Textarea
                              name="body"
                              required
                              placeholder="Improving steadily in algebra; needs more practice with word problems."
                            />
                          </Field>
                          <label className="flex items-center gap-2 text-[13.5px] text-ink">
                            <input
                              type="checkbox"
                              name="visible_to_parent"
                              defaultChecked
                              className="h-4 w-4 rounded border-line"
                            />
                            Show this to the parent
                          </label>
                          <Submit variant="secondary" size="sm" pendingLabel="Saving…">
                            Save remark
                          </Submit>
                        </ActionForm>
                      </div>
                    </details>
                  )}
                </div>
              </Panel>
            );
          })
        ) : (
          <Panel>
            <EmptyState
              title="No students in this batch yet"
              body="Your institute owner enrols students into batches."
            />
          </Panel>
        )}
      </div>

      <div className="mt-5">
        <Notice tone="neutral">
          Attendance percentages here count classes marked present or absent. Approved leave is left
          out of the calculation rather than counted against the student.
        </Notice>
      </div>

    </>
  );
}
