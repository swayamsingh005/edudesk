import { supabaseServer } from '@/lib/supabase/server';
import {
  Panel, PageHead, TableWrap, Th, Td, Badge, Field, Input, Select, EmptyState, StatTile,
} from '@/components/ui';
import { ActionForm, Submit } from '@/components/action-form';
import { addBatchAction, addSubjectAction, addScheduleAction } from '@/app/actions/owner';
import { weekday } from '@/lib/format';

export const metadata = { title: 'Batches' };

function hhmm(t: string | null): string {
  return t ? t.slice(0, 5) : '—';
}

export default async function BatchesPage({
  params,
}: {
  params: Promise<{ instituteId: string }>;
}) {
  const { instituteId } = await params;
  const supabase = await supabaseServer();

  const [{ data: batches }, { data: subjects }, { data: enrolments }, { data: schedules }, { data: teachers }] =
    await Promise.all([
      supabase
        .from('batches')
        .select('id, name, academic_year, class_level, start_time, end_time, is_active')
        .eq('institute_id', instituteId)
        .order('name'),
      supabase.from('subjects').select('id, name, code').eq('institute_id', instituteId).order('name'),
      supabase
        .from('student_enrolments')
        .select('batch_id')
        .eq('institute_id', instituteId)
        .eq('is_active', true),
      supabase
        .from('class_schedules')
        .select('id, batch_id, subject_id, teacher_id, day_of_week, start_time, end_time, room')
        .eq('institute_id', instituteId)
        .order('day_of_week')
        .order('start_time'),
      supabase
        .from('teachers')
        .select('id, full_name')
        .eq('institute_id', instituteId)
        .eq('is_active', true)
        .order('full_name'),
    ]);

  const batchRows = (batches ?? []) as {
    id: string; name: string; academic_year: string | null; class_level: string | null;
    start_time: string | null; end_time: string | null; is_active: boolean;
  }[];
  const subjectRows = (subjects ?? []) as { id: string; name: string; code: string | null }[];
  const teacherRows = (teachers ?? []) as { id: string; full_name: string }[];
  const scheduleRows = (schedules ?? []) as {
    id: string; batch_id: string; subject_id: string; teacher_id: string | null;
    day_of_week: number; start_time: string; end_time: string; room: string | null;
  }[];

  const countOf = new Map<string, number>();
  for (const e of (enrolments ?? []) as { batch_id: string }[]) {
    countOf.set(e.batch_id, (countOf.get(e.batch_id) ?? 0) + 1);
  }
  const subjectName = new Map(subjectRows.map((s) => [s.id, s.name]));
  const batchLabel = new Map(batchRows.map((b) => [b.id, b.name]));
  const teacherName = new Map(teacherRows.map((t) => [t.id, t.full_name]));

  return (
    <>
      <PageHead
        title="Batches and subjects"
        description="A batch holds the students who study together. Subjects and the weekly timetable hang off it."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Batches" value={batchRows.filter((b) => b.is_active).length} />
        <StatTile label="Subjects" value={subjectRows.length} />
        <StatTile label="Timetable entries" value={scheduleRows.length} />
        <StatTile
          label="Students enrolled"
          value={[...countOf.values()].reduce((a, b) => a + b, 0)}
        />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          <Panel title="Batches">
            {batchRows.length > 0 ? (
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Batch</Th>
                    <Th>Class timings</Th>
                    <Th align="right">Students</Th>
                  </tr>
                </thead>
                <tbody>
                  {batchRows.map((b) => (
                    <tr key={b.id}>
                      <Td>
                        <span className="block font-medium text-ink">{b.name}</span>
                        <span className="block text-[12.5px] text-faint">
                          {[b.class_level, b.academic_year].filter(Boolean).join(' · ') || '—'}
                        </span>
                      </Td>
                      <Td className="tnum text-muted">
                        {b.start_time ? `${hhmm(b.start_time)} – ${hhmm(b.end_time)}` : 'Not set'}
                      </Td>
                      <Td align="right" className="tnum">
                        {countOf.get(b.id) ?? 0}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            ) : (
              <EmptyState
                title="No batches yet"
                body="Create a batch such as “Class 10 Morning”, then enrol students into it."
              />
            )}
          </Panel>

          <Panel title="Subjects">
            {subjectRows.length > 0 ? (
              <div className="flex flex-wrap gap-2 p-5">
                {subjectRows.map((s) => (
                  <Badge key={s.id} tone="neutral">
                    {s.name}
                    {s.code ? ` · ${s.code}` : ''}
                  </Badge>
                ))}
              </div>
            ) : (
              <EmptyState
                title="No subjects yet"
                body="Add the subjects you teach. Attendance and examinations are recorded per subject."
              />
            )}
          </Panel>

          <Panel title="Weekly timetable">
            {scheduleRows.length > 0 ? (
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Day</Th>
                    <Th>Time</Th>
                    <Th>Batch</Th>
                    <Th>Subject</Th>
                    <Th>Teacher</Th>
                    <Th>Room</Th>
                  </tr>
                </thead>
                <tbody>
                  {scheduleRows.map((s) => (
                    <tr key={s.id}>
                      <Td className="text-muted">{weekday(s.day_of_week)}</Td>
                      <Td className="tnum">
                        {hhmm(s.start_time)} – {hhmm(s.end_time)}
                      </Td>
                      <Td className="font-medium text-ink">{batchLabel.get(s.batch_id) ?? '—'}</Td>
                      <Td>{subjectName.get(s.subject_id) ?? '—'}</Td>
                      <Td className="text-muted">
                        {s.teacher_id ? (teacherName.get(s.teacher_id) ?? '—') : '—'}
                      </Td>
                      <Td className="text-muted">{s.room ?? '—'}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            ) : (
              <EmptyState
                title="No timetable yet"
                body="Add classes so teachers and parents can see when each subject runs."
              />
            )}
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel title="Create a batch">
            <div className="p-5">
              <ActionForm action={addBatchAction} resetOnSuccess>
                <input type="hidden" name="institute_id" value={instituteId} />
                <Field label="Batch name">
                  <Input name="name" required placeholder="Class 10 Morning" />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Class">
                    <Input name="class_level" placeholder="Class 10" />
                  </Field>
                  <Field label="Academic year">
                    <Input name="academic_year" placeholder="2026-27" />
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Starts">
                    <Input name="start_time" type="time" defaultValue="07:00" />
                  </Field>
                  <Field label="Ends">
                    <Input name="end_time" type="time" defaultValue="09:00" />
                  </Field>
                </div>
                <Submit pendingLabel="Creating…">Create batch</Submit>
              </ActionForm>
            </div>
          </Panel>

          <Panel title="Add a subject">
            <div className="p-5">
              <ActionForm action={addSubjectAction} resetOnSuccess>
                <input type="hidden" name="institute_id" value={instituteId} />
                <Field label="Subject name">
                  <Input name="name" required placeholder="Mathematics" />
                </Field>
                <Field label="Short code">
                  <Input name="code" placeholder="MATH" />
                </Field>
                <Submit pendingLabel="Adding…">Add subject</Submit>
              </ActionForm>
            </div>
          </Panel>

          <Panel title="Add a class to the timetable">
            <div className="p-5">
              {batchRows.length === 0 || subjectRows.length === 0 ? (
                <p className="text-[13.5px] text-muted">
                  Create at least one batch and one subject first.
                </p>
              ) : (
                <ActionForm action={addScheduleAction} resetOnSuccess>
                  <input type="hidden" name="institute_id" value={instituteId} />
                  <Field label="Batch">
                    <Select name="batch_id" required>
                      {batchRows.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Subject">
                    <Select name="subject_id" required>
                      {subjectRows.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Teacher">
                    <Select name="teacher_id" defaultValue="">
                      <option value="">Not assigned</option>
                      {teacherRows.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.full_name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Day">
                    <Select name="day_of_week" defaultValue="1">
                      {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                        <option key={d} value={d}>
                          {weekday(d)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Starts">
                      <Input name="start_time" type="time" required defaultValue="07:00" />
                    </Field>
                    <Field label="Ends">
                      <Input name="end_time" type="time" required defaultValue="08:00" />
                    </Field>
                  </div>
                  <Field label="Room">
                    <Input name="room" placeholder="Room 1" />
                  </Field>
                  <Submit pendingLabel="Adding…">Add class</Submit>
                </ActionForm>
              )}
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
