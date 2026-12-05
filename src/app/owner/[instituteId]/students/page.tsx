import { supabaseServer } from '@/lib/supabase/server';
import {
  Panel, PageHead, TableWrap, Th, Td, Badge, Field, Input, Select, EmptyState, StatTile, Notice,
  statusTone,
} from '@/components/ui';
import { ActionForm, ConfirmForm, Submit } from '@/components/action-form';
import {
  addStudentAction, archiveStudentAction, restoreStudentAction, enrolStudentAction,
  inviteParentAction,
} from '@/app/actions/owner';
import { longDate, label } from '@/lib/format';

export const metadata = { title: 'Students' };

export default async function StudentsPage({
  params,
}: {
  params: Promise<{ instituteId: string }>;
}) {
  const { instituteId } = await params;
  const supabase = await supabaseServer();

  const [{ data: students }, { data: batches }, { data: enrolments }, { data: parentLinks }] =
    await Promise.all([
      supabase
        .from('students')
        .select('id, full_name, roll_no, class_level, guardian_name, guardian_phone, status, admission_date')
        .eq('institute_id', instituteId)
        .order('status')
        .order('roll_no', { nullsFirst: false }),
      supabase
        .from('batches')
        .select('id, name, is_active')
        .eq('institute_id', instituteId)
        .eq('is_active', true)
        .order('name'),
      supabase
        .from('student_enrolments')
        .select('student_id, batch_id, is_active')
        .eq('institute_id', instituteId)
        .eq('is_active', true),
      supabase
        .from('parent_student_links')
        .select('student_id, parent_user_id, verified_at')
        .eq('institute_id', instituteId),
    ]);

  const studentRows = (students ?? []) as {
    id: string; full_name: string; roll_no: string | null; class_level: string | null;
    guardian_name: string | null; guardian_phone: string | null; status: string;
    admission_date: string;
  }[];
  const batchRows = (batches ?? []) as { id: string; name: string }[];
  const batchName = new Map(batchRows.map((b) => [b.id, b.name]));

  const batchesOf = new Map<string, string[]>();
  for (const e of (enrolments ?? []) as { student_id: string; batch_id: string }[]) {
    const list = batchesOf.get(e.student_id) ?? [];
    list.push(batchName.get(e.batch_id) ?? 'Unknown batch');
    batchesOf.set(e.student_id, list);
  }

  const linkedCount = new Map<string, number>();
  for (const l of (parentLinks ?? []) as { student_id: string }[]) {
    linkedCount.set(l.student_id, (linkedCount.get(l.student_id) ?? 0) + 1);
  }

  const active = studentRows.filter((s) => s.status === 'active');
  const unlinked = active.filter((s) => !linkedCount.get(s.id));
  const unenrolled = active.filter((s) => !batchesOf.get(s.id));

  return (
    <>
      <PageHead
        title="Students"
        description="Profiles, batch enrolment and the parent accounts linked to each child."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Active students" value={active.length} />
        <StatTile
          label="Not in a batch"
          value={unenrolled.length}
          tone={unenrolled.length > 0 ? 'bad' : undefined}
          sub="Attendance and exams need a batch"
        />
        <StatTile
          label="No parent linked"
          value={unlinked.length}
          tone={unlinked.length > 0 ? 'warn' : undefined}
        />
        <StatTile label="Archived" value={studentRows.filter((s) => s.status === 'archived').length} />
      </div>

      {batchRows.length === 0 && (
        <div className="mt-4">
          <Notice tone="warn">
            There are no batches yet. Create one on the Batches page first — a student needs a batch
            before attendance or an examination can include them.
          </Notice>
        </div>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_360px]">
        <Panel title={`All students (${studentRows.length})`}>
          {studentRows.length > 0 ? (
            <TableWrap>
              <thead>
                <tr>
                  <Th>Student</Th>
                  <Th>Batches</Th>
                  <Th>Guardian</Th>
                  <Th>Parent portal</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {studentRows.map((s) => {
                  const inBatches = batchesOf.get(s.id) ?? [];
                  const parents = linkedCount.get(s.id) ?? 0;
                  return (
                    <tr key={s.id} className={s.status !== 'active' ? 'opacity-60' : undefined}>
                      <Td>
                        <span className="block font-medium text-ink">{s.full_name}</span>
                        <span className="tnum block text-[12.5px] text-faint">
                          {s.roll_no ?? 'No roll number'}
                          {s.class_level ? ` · ${s.class_level}` : ''} · joined{' '}
                          {longDate(s.admission_date)}
                        </span>
                        {s.status !== 'active' && (
                          <Badge tone={statusTone(s.status)} className="mt-1">
                            {label(s.status)}
                          </Badge>
                        )}
                      </Td>
                      <Td>
                        {inBatches.length > 0 ? (
                          <span className="flex flex-wrap gap-1">
                            {inBatches.map((b) => (
                              <Badge key={b} tone="info">
                                {b}
                              </Badge>
                            ))}
                          </span>
                        ) : (
                          <Badge tone="bad">Not enrolled</Badge>
                        )}
                        {s.status === 'active' && batchRows.length > 0 && (
                          <ActionForm action={enrolStudentAction} hideSuccess className="mt-2 space-y-1.5">
                            <input type="hidden" name="institute_id" value={instituteId} />
                            <input type="hidden" name="student_id" value={s.id} />
                            <Select name="batch_id" defaultValue="" className="text-[13px]">
                              <option value="">Add to a batch…</option>
                              {batchRows.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.name}
                                </option>
                              ))}
                            </Select>
                            <Submit variant="ghost" size="sm" pendingLabel="Enrolling…">
                              Enrol
                            </Submit>
                          </ActionForm>
                        )}
                      </Td>
                      <Td className="text-[13.5px] text-muted">
                        {s.guardian_name ?? '—'}
                        {s.guardian_phone && <span className="tnum block">{s.guardian_phone}</span>}
                      </Td>
                      <Td>
                        {parents > 0 ? (
                          <Badge tone="good">{parents} linked</Badge>
                        ) : (
                          <Badge tone="neutral">Not linked</Badge>
                        )}
                      </Td>
                      <Td align="right">
                        {s.status === 'active' ? (
                          <ConfirmForm
                            action={archiveStudentAction}
                            message={`Archive ${s.full_name}? Their attendance and results are kept, and they stop appearing in registers. You can restore them from this page.`}
                          >
                            <input type="hidden" name="institute_id" value={instituteId} />
                            <input type="hidden" name="student_id" value={s.id} />
                            <Submit variant="ghost" size="sm" pendingLabel="Archiving…">
                              Archive
                            </Submit>
                          </ConfirmForm>
                        ) : (
                          // Archiving promises to be reversible, so the
                          // way back has to be here.
                          <ActionForm action={restoreStudentAction} hideSuccess>
                            <input type="hidden" name="institute_id" value={instituteId} />
                            <input type="hidden" name="student_id" value={s.id} />
                            <Submit variant="ghost" size="sm" pendingLabel="Restoring…">
                              Restore
                            </Submit>
                          </ActionForm>
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          ) : (
            <EmptyState
              title="No students yet"
              body="Add your first student using the form beside this. You can assign a batch at the same time."
            />
          )}
        </Panel>

        <div className="space-y-5">
          <Panel title="Add a student">
            <div className="p-5">
              <ActionForm action={addStudentAction} resetOnSuccess>
                <input type="hidden" name="institute_id" value={instituteId} />
                <Field label="Full name">
                  <Input name="full_name" required placeholder="Aarav Joshi" />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Roll number">
                    <Input name="roll_no" placeholder="A-001" />
                  </Field>
                  <Field label="Class">
                    <Input name="class_level" placeholder="Class 10" />
                  </Field>
                </div>
                <Field label="Batch">
                  <Select name="batch_id" defaultValue="">
                    <option value="">Choose later</option>
                    {batchRows.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Date of birth">
                  <Input name="date_of_birth" type="date" />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Guardian's name">
                    <Input name="guardian_name" placeholder="Sunita Joshi" />
                  </Field>
                  <Field label="Guardian's phone">
                    <Input name="guardian_phone" placeholder="+91 90000 00000" />
                  </Field>
                </div>
                <Field label="School">
                  <Input name="school_name" placeholder="City High School" />
                </Field>
                <Submit pendingLabel="Adding…">Add student</Submit>
              </ActionForm>
            </div>
          </Panel>

          <Panel
            title="Invite a parent"
            description="One account can be linked to several children. Only the children you tick here become visible to them."
          >
            <div className="p-5">
              {active.length === 0 ? (
                <p className="text-[13.5px] text-muted">Add a student first.</p>
              ) : (
                <ActionForm action={inviteParentAction}>
                  <input type="hidden" name="institute_id" value={instituteId} />
                  <Field label="Parent's email" hint="Only this address can accept the invitation.">
                    <Input name="email" type="email" required placeholder="parent@example.com" />
                  </Field>
                  <fieldset>
                    <legend className="mb-1.5 text-[13px] font-medium text-ink">
                      Children to link
                    </legend>
                    <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-[8px] border border-line p-3">
                      {active.map((s) => (
                        <label key={s.id} className="flex items-center gap-2 text-[13.5px] text-ink">
                          <input
                            type="checkbox"
                            name="student_ids"
                            value={s.id}
                            className="h-4 w-4 rounded border-line"
                          />
                          {s.full_name}
                          <span className="tnum text-[12px] text-faint">{s.roll_no ?? ''}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <Submit pendingLabel="Creating link…">Create parent invitation</Submit>
                </ActionForm>
              )}
            </div>
          </Panel>
        </div>
      </div>

      <p className="mt-4 text-[13px] text-faint">
        Students are archived rather than deleted, so attendance and examination history stays
        intact for the institute&apos;s retention period. Importing students from a spreadsheet is
        not built yet — see the remaining-work list in the README.
      </p>
    </>
  );
}
