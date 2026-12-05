import Link from 'next/link';
import { notFound } from 'next/navigation';
import { supabaseServer } from '@/lib/supabase/server';
import {
  Panel, PageHead, TableWrap, Th, Td, Badge, StatTile, EmptyState, Notice, statusTone,
} from '@/components/ui';
import { ConfirmForm, Submit } from '@/components/action-form';
import { publishExamAction, reopenExamAction } from '@/app/actions/owner';
import { longDate, label, marks, pct, ordinal } from '@/lib/format';

export const metadata = { title: 'Examination' };

export default async function ExamDetailPage({
  params,
}: {
  params: Promise<{ instituteId: string; examId: string }>;
}) {
  const { instituteId, examId } = await params;
  const supabase = await supabaseServer();

  const [{ data: exam }, { data: papers }, { data: results }, { data: report }, { data: subjects }] =
    await Promise.all([
      supabase
        .from('examinations')
        .select('id, name, exam_date, status, batch_id, published_at')
        .eq('id', examId)
        .maybeSingle(),
      supabase
        .from('examination_subjects')
        .select('id, subject_id, max_marks, pass_marks')
        .eq('examination_id', examId),
      supabase
        .from('examination_results')
        .select('examination_subject_id, student_id, marks_obtained, is_absent, status')
        .eq('institute_id', instituteId),
      supabase.rpc('exam_batch_report', { p_exam: examId }),
      supabase.from('subjects').select('id, name').eq('institute_id', instituteId),
    ]);

  if (!exam) notFound();

  const e = exam as {
    id: string; name: string; exam_date: string | null; status: string;
    batch_id: string; published_at: string | null;
  };
  const paperRows = (papers ?? []) as {
    id: string; subject_id: string; max_marks: number; pass_marks: number | null;
  }[];
  const subjectName = new Map(
    ((subjects ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name]),
  );
  const paperIds = new Set(paperRows.map((p) => p.id));
  const resultRows = ((results ?? []) as {
    examination_subject_id: string; student_id: string; marks_obtained: string | null;
    is_absent: boolean; status: string;
  }[]).filter((r) => paperIds.has(r.examination_subject_id));

  const reportRows = (report ?? []) as {
    student_id: string; roll_no: string | null; full_name: string; total: string;
    max_total: string; percentage: string | null; rank: number | null; complete: boolean;
  }[];

  const studentCount = reportRows.length;
  const expected = studentCount * paperRows.length;
  const finalised = resultRows.filter((r) => r.status === 'final').length;
  const entered = resultRows.length;
  const base = `/owner/${instituteId}`;

  // Per-paper entry progress, so the owner can see who is holding things up.
  const progressByPaper = paperRows.map((p) => {
    const mine = resultRows.filter((r) => r.examination_subject_id === p.id);
    return {
      ...p,
      entered: mine.length,
      finalised: mine.filter((r) => r.status === 'final').length,
      absent: mine.filter((r) => r.is_absent).length,
    };
  });

  return (
    <>
      <PageHead
        title={e.name}
        description={`${longDate(e.exam_date)} · ${paperRows.length} paper(s)`}
        actions={
          <>
            <Badge tone={statusTone(e.status)}>{label(e.status)}</Badge>
            <Link
              href={`${base}/exams`}
              className="rounded-[8px] border border-line bg-surface px-3 py-1.5 text-[13.5px] font-medium text-ink hover:bg-canvas"
            >
              All examinations
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Students in batch" value={studentCount} />
        <StatTile
          label="Marks entered"
          value={`${entered} / ${expected}`}
          tone={entered < expected ? 'bad' : 'good'}
        />
        <StatTile
          label="Finalised"
          value={`${finalised} / ${expected}`}
          tone={finalised < expected ? 'warn' : 'good'}
        />
        <StatTile
          label="Published"
          value={e.status === 'published' ? longDate(e.published_at) : 'Not yet'}
          tone={e.status === 'published' ? 'good' : undefined}
        />
      </div>

      <Panel className="mt-5" title="Approve and publish">
        <div className="space-y-4 p-5">
          {e.status === 'published' ? (
            <>
              <Notice tone="good">
                These results are published. Each parent can see their own child&apos;s marks, rank
                and the batch average. No parent can see another child&apos;s record.
              </Notice>
              <ConfirmForm
                action={reopenExamAction}
                message="Reopen this examination for correction? It disappears from the parent portal until you publish it again."
              >
                <input type="hidden" name="institute_id" value={instituteId} />
                <input type="hidden" name="exam_id" value={examId} />
                <Submit variant="secondary" pendingLabel="Reopening…">
                  Reopen for correction
                </Submit>
              </ConfirmForm>
            </>
          ) : finalised >= expected && expected > 0 ? (
            <>
              <Notice tone="info">
                Every mark is finalised. Publishing makes each child&apos;s report visible to their
                own parent.
              </Notice>
              <ConfirmForm
                action={publishExamAction}
                message="Publish these results? Parents will be able to see their own child's marks and rank."
              >
                <input type="hidden" name="institute_id" value={instituteId} />
                <input type="hidden" name="exam_id" value={examId} />
                <Submit pendingLabel="Publishing…">Publish results</Submit>
              </ConfirmForm>
            </>
          ) : (
            <Notice tone="warn">
              {expected === 0
                ? 'This examination has no papers or no enrolled students yet.'
                : `${expected - finalised} of ${expected} marks are still not finalised. Teachers enter marks from their own dashboard; a student who missed the paper should be recorded absent rather than left blank.`}
            </Notice>
          )}
        </div>
      </Panel>

      <Panel className="mt-5" title="Marks entry progress by paper">
        <TableWrap>
          <thead>
            <tr>
              <Th>Paper</Th>
              <Th align="right">Maximum</Th>
              <Th align="right">Entered</Th>
              <Th align="right">Finalised</Th>
              <Th align="right">Absent</Th>
            </tr>
          </thead>
          <tbody>
            {progressByPaper.map((p) => (
              <tr key={p.id}>
                <Td className="font-medium text-ink">{subjectName.get(p.subject_id) ?? '—'}</Td>
                <Td align="right" className="tnum">{marks(p.max_marks)}</Td>
                <Td align="right" className="tnum">
                  {p.entered} / {studentCount}
                </Td>
                <Td align="right" className="tnum">
                  {p.finalised} / {studentCount}
                </Td>
                <Td align="right" className="tnum text-muted">{p.absent}</Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Panel>

      <Panel
        className="mt-5"
        title="Batch results"
        description="Ranks are dense: equal totals share a rank, and the next distinct total takes the following one. A student with a mark still missing is not ranked."
      >
        {reportRows.length > 0 ? (
          <TableWrap>
            <thead>
              <tr>
                <Th align="right">Rank</Th>
                <Th>Student</Th>
                <Th>Roll no.</Th>
                <Th align="right">Total</Th>
                <Th align="right">Percentage</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {reportRows.map((r) => (
                <tr key={r.student_id}>
                  <Td align="right" className="tnum font-semibold">
                    {r.rank === null ? '—' : ordinal(r.rank)}
                  </Td>
                  <Td className="font-medium text-ink">{r.full_name}</Td>
                  <Td className="tnum text-muted">{r.roll_no ?? '—'}</Td>
                  <Td align="right" className="tnum">
                    {marks(r.total)} / {marks(r.max_total)}
                  </Td>
                  <Td align="right" className="tnum">{pct(r.percentage)}</Td>
                  <Td>
                    {!r.complete && <Badge tone="warn">Marks missing</Badge>}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState
            title="No students enrolled in this batch"
            body="Enrol students from the Students page, then teachers can enter their marks."
          />
        )}
      </Panel>
    </>
  );
}
