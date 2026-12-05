import { supabaseServer } from '@/lib/supabase/server';
import {
  Panel, PageHead, Badge, Field, Input, Select, EmptyState, StatTile, Notice,
} from '@/components/ui';
import { ActionForm, ConfirmForm, Submit } from '@/components/action-form';
import {
  addTeacherAction, assignTeacherAction, removeAssignmentAction, inviteTeacherAction,
  revokeTeacherAction, setTeacherPermissionsAction,
} from '@/app/actions/owner';

export const metadata = { title: 'Teachers' };

export default async function TeachersPage({
  params,
}: {
  params: Promise<{ instituteId: string }>;
}) {
  const { instituteId } = await params;
  const supabase = await supabaseServer();

  const [{ data: teachers }, { data: batches }, { data: subjects }, { data: assignments }, { data: memberships }] =
    await Promise.all([
      supabase
        .from('teachers')
        .select('id, user_id, full_name, email, phone, qualification, is_active')
        .eq('institute_id', instituteId)
        .order('full_name'),
      supabase
        .from('batches')
        .select('id, name')
        .eq('institute_id', instituteId)
        .eq('is_active', true)
        .order('name'),
      supabase.from('subjects').select('id, name').eq('institute_id', instituteId).order('name'),
      supabase
        .from('teacher_assignments')
        .select('id, teacher_id, batch_id, subject_id')
        .eq('institute_id', instituteId),
      supabase
        .from('institute_memberships')
        .select('user_id, role, status, permissions')
        .eq('institute_id', instituteId)
        .eq('role', 'teacher'),
    ]);

  const teacherRows = (teachers ?? []) as {
    id: string; user_id: string | null; full_name: string; email: string | null;
    phone: string | null; qualification: string | null; is_active: boolean;
  }[];
  const batchRows = (batches ?? []) as { id: string; name: string }[];
  const subjectRows = (subjects ?? []) as { id: string; name: string }[];
  const assignmentRows = (assignments ?? []) as {
    id: string; teacher_id: string; batch_id: string; subject_id: string;
  }[];
  const membershipRows = (memberships ?? []) as {
    user_id: string; status: string; permissions: string[];
  }[];

  const batchName = new Map(batchRows.map((b) => [b.id, b.name]));
  const subjectName = new Map(subjectRows.map((s) => [s.id, s.name]));
  const membershipOf = new Map(membershipRows.map((m) => [m.user_id, m]));

  const assignmentsOf = new Map<string, typeof assignmentRows>();
  for (const a of assignmentRows) {
    const list = assignmentsOf.get(a.teacher_id) ?? [];
    list.push(a);
    assignmentsOf.set(a.teacher_id, list);
  }

  const activeTeachers = teacherRows.filter((t) => t.is_active);
  const withoutAccess = activeTeachers.filter((t) => !t.user_id);
  const withoutAssignment = activeTeachers.filter((t) => !assignmentsOf.get(t.id));

  return (
    <>
      <PageHead
        title="Teachers"
        description="A teacher reaches only the batches and subjects assigned to them here — nothing else."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Active teachers" value={activeTeachers.length} />
        <StatTile
          label="Awaiting sign-up"
          value={withoutAccess.length}
          tone={withoutAccess.length > 0 ? 'warn' : undefined}
          sub="Invitation not accepted yet"
        />
        <StatTile
          label="No batch assigned"
          value={withoutAssignment.length}
          tone={withoutAssignment.length > 0 ? 'warn' : undefined}
        />
        <StatTile label="Assignments" value={assignmentRows.length} />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_340px]">
        <Panel title="Teaching staff">
          {teacherRows.length > 0 ? (
            <div className="divide-y divide-line-soft">
              {teacherRows.map((t) => {
                const membership = t.user_id ? membershipOf.get(t.user_id) : undefined;
                const mine = assignmentsOf.get(t.id) ?? [];
                return (
                  <div key={t.id} className="px-5 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[15px] font-medium text-ink">{t.full_name}</p>
                        <p className="text-[12.5px] text-faint">
                          {[t.email, t.phone, t.qualification].filter(Boolean).join(' · ') || '—'}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {!t.is_active ? (
                          <Badge tone="bad">Access revoked</Badge>
                        ) : membership?.status === 'active' ? (
                          <Badge tone="good">Signed in</Badge>
                        ) : (
                          <Badge tone="warn">Invitation pending</Badge>
                        )}
                        {membership?.permissions?.includes('exam.publish') && (
                          <Badge tone="info">Can finalise results</Badge>
                        )}
                      </div>
                    </div>

                    <div className="mt-3">
                      <p className="mb-1.5 text-[13px] font-medium text-ink">
                        Assigned batches and subjects
                      </p>
                      {mine.length > 0 ? (
                        <ul className="flex flex-wrap gap-2">
                          {mine.map((a) => (
                            <li key={a.id}>
                              <ConfirmForm
                                action={removeAssignmentAction}
                                message={`Remove ${t.full_name} from ${batchName.get(a.batch_id)} · ${subjectName.get(a.subject_id)}? They lose access to that register and its marks.`}
                              >
                                <input type="hidden" name="institute_id" value={instituteId} />
                                <input type="hidden" name="assignment_id" value={a.id} />
                                <button
                                  type="submit"
                                  className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 text-[12.5px] font-medium text-brand-700 hover:bg-[#dfe8ff]"
                                  title="Remove this assignment"
                                >
                                  {batchName.get(a.batch_id)} · {subjectName.get(a.subject_id)}
                                  <span aria-hidden className="text-[14px] leading-none">×</span>
                                  <span className="sr-only">Remove assignment</span>
                                </button>
                              </ConfirmForm>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-[13px] text-muted">
                          None yet. Until a batch and subject are assigned, this teacher sees no
                          students.
                        </p>
                      )}
                    </div>

                    {t.is_active && batchRows.length > 0 && subjectRows.length > 0 && (
                      <div className="mt-3 rounded-[8px] bg-canvas p-3">
                        <ActionForm action={assignTeacherAction} hideSuccess>
                          <input type="hidden" name="institute_id" value={instituteId} />
                          <input type="hidden" name="teacher_id" value={t.id} />
                          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                            <Select name="batch_id" required className="text-[13px]">
                              {batchRows.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.name}
                                </option>
                              ))}
                            </Select>
                            <Select name="subject_id" required className="text-[13px]">
                              {subjectRows.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </Select>
                            <Submit variant="secondary" size="sm" pendingLabel="Assigning…">
                              Assign
                            </Submit>
                          </div>
                        </ActionForm>
                      </div>
                    )}

                    {membership?.status === 'active' && t.user_id && (
                      <div className="mt-3 flex flex-wrap items-end gap-4">
                        <ActionForm action={setTeacherPermissionsAction} className="space-y-2">
                          <input type="hidden" name="institute_id" value={instituteId} />
                          <input type="hidden" name="user_id" value={t.user_id} />
                          <div className="flex flex-wrap gap-4">
                            <label className="flex items-center gap-2 text-[13px] text-ink">
                              <input
                                type="checkbox"
                                name="exam_publish"
                                defaultChecked={membership.permissions?.includes('exam.publish')}
                                className="h-4 w-4 rounded border-line"
                              />
                              May finalise results
                            </label>
                            <label className="flex items-center gap-2 text-[13px] text-ink">
                              <input
                                type="checkbox"
                                name="remark_write"
                                defaultChecked={membership.permissions?.includes('remark.write')}
                                className="h-4 w-4 rounded border-line"
                              />
                              May write remarks
                            </label>
                          </div>
                          <Submit variant="ghost" size="sm" pendingLabel="Saving…">
                            Save permissions
                          </Submit>
                        </ActionForm>

                        <ConfirmForm
                          action={revokeTeacherAction}
                          message={`Revoke ${t.full_name}'s access? Their assignments are cleared and they can no longer sign in to this institute. Attendance and marks they entered are kept.`}
                        >
                          <input type="hidden" name="institute_id" value={instituteId} />
                          <input type="hidden" name="user_id" value={t.user_id} />
                          <Submit variant="danger" size="sm" pendingLabel="Revoking…">
                            Revoke access
                          </Submit>
                        </ConfirmForm>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState
              title="No teachers yet"
              body="Add a teacher, then send their invitation so they can sign in and mark attendance."
            />
          )}
        </Panel>

        <div className="space-y-5">
          <Panel title="Add a teacher">
            <div className="p-5">
              <ActionForm action={addTeacherAction} resetOnSuccess>
                <input type="hidden" name="institute_id" value={instituteId} />
                <Field label="Full name">
                  <Input name="full_name" required placeholder="Anita Kulkarni" />
                </Field>
                <Field
                  label="Email"
                  hint="Their invitation goes to this address, and only this address can accept it."
                >
                  <Input name="email" type="email" required placeholder="teacher@example.com" />
                </Field>
                <Field label="Phone">
                  <Input name="phone" placeholder="+91 90000 00000" />
                </Field>
                <Field label="Qualification">
                  <Input name="qualification" placeholder="M.Sc B.Ed" />
                </Field>
                <Submit pendingLabel="Adding…">Add teacher</Submit>
              </ActionForm>
            </div>
          </Panel>

          <Panel
            title="Send a teacher invitation"
            description="Creates a single-use link, valid for 7 days."
          >
            <div className="p-5">
              <ActionForm action={inviteTeacherAction}>
                <input type="hidden" name="institute_id" value={instituteId} />
                <Field label="Teacher's email">
                  <Input name="email" type="email" required placeholder="teacher@example.com" />
                </Field>
                <label className="flex items-start gap-2.5 text-[13.5px] text-ink">
                  <input type="checkbox" name="can_publish" className="mt-0.5 h-4 w-4 rounded border-line" />
                  <span>
                    Allow this teacher to finalise results
                    <span className="mt-0.5 block text-[12.5px] text-muted">
                      Without it they can save marks as drafts, and you finalise them.
                    </span>
                  </span>
                </label>
                <Submit pendingLabel="Creating link…">Create invitation link</Submit>
              </ActionForm>
            </div>
          </Panel>

          <Notice tone="neutral">
            Teachers never see institute finances, fees, salaries or a batch they are not assigned
            to. That boundary is enforced by the database, not by hiding menu items.
          </Notice>
        </div>
      </div>
    </>
  );
}
