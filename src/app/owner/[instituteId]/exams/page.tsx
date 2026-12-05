import Link from 'next/link';
import { supabaseServer } from '@/lib/supabase/server';
import {
  Panel, PageHead, TableWrap, Th, Td, Badge, Field, Input, Select, EmptyState, StatTile, Notice,
  statusTone,
} from '@/components/ui';
import { ActionForm, Submit } from '@/components/action-form';
import { createExamAction } from '@/app/actions/owner';
import { longDate, label } from '@/lib/format';

export const metadata = { title: 'Examinations' };

export default async function ExamsPage({
  params,
}: {
  params: Promise<{ instituteId: string }>;
}) {
  const { instituteId } = await params;
  const supabase = await supabaseServer();

  const [{ data: exams }, { data: batches }, { data: subjects }, { data: papers }] =
    await Promise.all([
      supabase
        .from('examinations')
        .select('id, name, exam_date, status, batch_id, published_at')
        .eq('institute_id', instituteId)
        .order('exam_date', { ascending: false, nullsFirst: false }),
      supabase
        .from('batches')
        .select('id, name')
        .eq('institute_id', instituteId)
        .eq('is_active', true)
        .order('name'),
      supabase.from('subjects').select('id, name').eq('institute_id', instituteId).order('name'),
      supabase
        .from('examination_subjects')
        .select('id, examination_id, subject_id, max_marks')
        .eq('institute_id', instituteId),
    ]);

  const examRows = (exams ?? []) as {
    id: string; name: string; exam_date: string | null; status: string;
    batch_id: string; published_at: string | null;
  }[];
  const batchRows = (batches ?? []) as { id: string; name: string }[];
  const subjectRows = (subjects ?? []) as { id: string; name: string }[];
  const paperRows = (papers ?? []) as {
    id: string; examination_id: string; subject_id: string; max_marks: number;
  }[];

  const batchName = new Map(batchRows.map((b) => [b.id, b.name]));
  const papersOf = new Map<string, number>();
  for (const p of paperRows) {
    papersOf.set(p.examination_id, (papersOf.get(p.examination_id) ?? 0) + 1);
  }

  const base = `/owner/${instituteId}`;

  return (
    <>
      <PageHead
        title="Examinations"
        description="Create an examination, let teachers enter marks, then approve and publish the results."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Examinations" value={examRows.length} />
        <StatTile
          label="Marks being entered"
          value={examRows.filter((e) => ['draft', 'marks_entry'].includes(e.status)).length}
        />
        <StatTile
          label="Awaiting your approval"
          value={examRows.filter((e) => e.status === 'review').length}
          tone={examRows.some((e) => e.status === 'review') ? 'warn' : undefined}
        />
        <StatTile
          label="Published"
          value={examRows.filter((e) => e.status === 'published').length}
          tone="good"
        />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_360px]">
        <Panel title="All examinations">
          {examRows.length > 0 ? (
            <TableWrap>
              <thead>
                <tr>
                  <Th>Examination</Th>
                  <Th>Batch</Th>
                  <Th align="center">Papers</Th>
                  <Th>Status</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {examRows.map((e) => (
                  <tr key={e.id}>
                    <Td>
                      <Link
                        href={`${base}/exams/${e.id}`}
                        className="font-medium text-brand-700 hover:underline"
                      >
                        {e.name}
                      </Link>
                      <span className="block text-[12.5px] text-faint">{longDate(e.exam_date)}</span>
                    </Td>
                    <Td className="text-muted">{batchName.get(e.batch_id) ?? '—'}</Td>
                    <Td align="center" className="tnum">
                      {papersOf.get(e.id) ?? 0}
                    </Td>
                    <Td>
                      <Badge tone={statusTone(e.status)}>{label(e.status)}</Badge>
                      {e.published_at && (
                        <span className="block text-[12px] text-faint">
                          {longDate(e.published_at)}
                        </span>
                      )}
                    </Td>
                    <Td align="right">
                      <Link
                        href={`${base}/exams/${e.id}`}
                        className="text-[13.5px] font-medium text-brand-600 hover:underline"
                      >
                        Open
                      </Link>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          ) : (
            <EmptyState
              title="No examinations yet"
              body="Create one with the form beside this. Choose the batch and the subject papers, and teachers can begin entering marks straight away."
            />
          )}
        </Panel>

        <Panel title="Create an examination">
          <div className="p-5">
            {batchRows.length === 0 || subjectRows.length === 0 ? (
              <Notice tone="warn">
                Create at least one batch and one subject on the Batches page first.
              </Notice>
            ) : (
              <ActionForm action={createExamAction} resetOnSuccess>
                <input type="hidden" name="institute_id" value={instituteId} />
                <Field label="Examination name">
                  <Input name="name" required placeholder="Unit Test 1" />
                </Field>
                <Field label="Batch">
                  <Select name="batch_id" required>
                    {batchRows.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Date">
                  <Input name="exam_date" type="date" />
                </Field>
                <fieldset>
                  <legend className="mb-1.5 text-[13px] font-medium text-ink">Subject papers</legend>
                  <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-[8px] border border-line p-3">
                    {subjectRows.map((s) => (
                      <label key={s.id} className="flex items-center gap-2 text-[13.5px] text-ink">
                        <input
                          type="checkbox"
                          name="subject_ids"
                          value={s.id}
                          className="h-4 w-4 rounded border-line"
                        />
                        {s.name}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <Field
                  label="Maximum marks per paper"
                  hint="The database refuses any mark above this, whoever enters it."
                >
                  <Input name="max_marks" type="number" min="1" step="0.5" required defaultValue="50" />
                </Field>
                <Submit pendingLabel="Creating…">Create examination</Submit>
              </ActionForm>
            )}
          </div>
        </Panel>
      </div>

      <p className="mt-4 text-[13px] text-faint">
        An examination can only be published once every enrolled student has a finalised mark for
        every paper, or is recorded absent. That keeps ranks and batch averages meaningful.
      </p>
    </>
  );
}
