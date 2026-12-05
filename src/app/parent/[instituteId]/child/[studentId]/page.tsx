import Link from 'next/link';
import { notFound } from 'next/navigation';
import { supabaseServer } from '@/lib/supabase/server';
import {
  Panel, StatTile, Badge, TableWrap, Th, Td, EmptyState, Notice, statusTone,
} from '@/components/ui';
import { PerformanceChart, type HistoryPoint } from '@/components/performance-chart';
import { rupees, pct, marks, shortDate, longDate, label, ordinal } from '@/lib/format';

export const metadata = { title: 'My child' };

interface ExamReport {
  published: boolean;
  enrolled?: boolean;
  total?: string;
  max_total?: string;
  percentage?: string | null;
  rank?: number | null;
  complete?: boolean;
  subjects?: {
    subject: string; max_marks: number; marks: string | null;
    absent: boolean; percentage: string | null;
  }[];
  batch_size?: number;
  batch_average?: string | null;
  batch_average_pct?: string | null;
  batch_highest?: string | null;
}

export default async function ChildPage({
  params,
}: {
  params: Promise<{ instituteId: string; studentId: string }>;
}) {
  const { instituteId, studentId } = await params;
  const supabase = await supabaseServer();

  // Every one of these is scoped to this child by RLS or by the RPC's
  // own parent check. A studentId that is not this parent's child
  // returns nothing, or an error from the RPC.
  const [{ data: student }, { data: summary }, { data: historyRows }, { data: attendanceLog }] =
    await Promise.all([
      supabase
        .from('students')
        .select('id, full_name, roll_no, class_level, school_name')
        .eq('id', studentId)
        .maybeSingle(),
      supabase.rpc('student_attendance_summary', { p_student: studentId, p_from: null, p_to: null }),
      supabase.rpc('student_exam_history', { p_student: studentId }),
      supabase.rpc('student_attendance_history', { p_student: studentId, p_limit: 30 }),
    ]);

  if (!student) notFound();

  const child = student as {
    id: string; full_name: string; roll_no: string | null;
    class_level: string | null; school_name: string | null;
  };

  const history = (historyRows ?? []) as {
    examination_id: string; examination_name: string; exam_date: string | null;
    total: string; max_total: string; percentage: string | null; rank: number | null;
    batch_size: number;
  }[];

  const latest = history[history.length - 1];
  const { data: latestReport } = latest
    ? await supabase.rpc('exam_student_report', {
        p_exam: latest.examination_id,
        p_student: studentId,
      })
    : { data: null };

  const report = latestReport as ExamReport | null;

  const [{ data: invoices }, { data: payments }, { data: remarks }, { data: schedules }, { data: upcoming }] =
    await Promise.all([
      supabase
        .from('fee_invoices')
        .select('id, invoice_no, period_label, amount_paise, due_date, status')
        .eq('student_id', studentId)
        .order('due_date', { ascending: false }),
      supabase
        .from('fee_payments')
        .select('id, invoice_id, amount_paise, paid_on, method, receipt_no')
        .eq('student_id', studentId)
        .order('paid_on', { ascending: false }),
      supabase
        .from('teacher_remarks')
        .select('id, body, created_at, subject_id')
        .eq('student_id', studentId)
        .order('created_at', { ascending: false })
        .limit(5),
      supabase
        .from('class_schedules')
        .select('id, subject_id, day_of_week, start_time, end_time, room')
        .eq('institute_id', instituteId)
        .order('day_of_week')
        .order('start_time'),
      supabase
        .from('examinations')
        .select('id, name, exam_date, status')
        .eq('institute_id', instituteId)
        .neq('status', 'published')
        .order('exam_date', { nullsFirst: false }),
    ]);

  const { data: subjects } = await supabase
    .from('subjects')
    .select('id, name')
    .eq('institute_id', instituteId);
  const subjectName = new Map(
    ((subjects ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name]),
  );

  const invoiceRows = (invoices ?? []) as {
    id: string; invoice_no: string; period_label: string | null;
    amount_paise: number; due_date: string; status: string;
  }[];
  const paymentRows = (payments ?? []) as {
    id: string; invoice_id: string; amount_paise: number; paid_on: string;
    method: string; receipt_no: string | null;
  }[];

  const billed = invoiceRows
    .filter((i) => !['cancelled', 'waived'].includes(i.status))
    .reduce((s, i) => s + Number(i.amount_paise), 0);
  const paid = paymentRows.reduce((s, p) => s + Number(p.amount_paise), 0);

  const attendance = summary as {
    present: number; absent: number; leave: number; sessions: number;
    percentage: number | null; from: string; to: string;
  } | null;

  const chartData: HistoryPoint[] = history.map((h) => ({
    exam: h.examination_name.length > 14 ? `${h.examination_name.slice(0, 13)}…` : h.examination_name,
    percentage: h.percentage === null ? null : Number(h.percentage),
    rank: h.rank,
  }));

  const base = `/parent/${instituteId}`;
  const todayIso = ((new Date().getDay() + 6) % 7) + 1;

  return (
    <>
      <Link href={base} className="text-[13.5px] font-medium text-brand-600 hover:underline">
        All my children
      </Link>

      <h1 className="mt-2 text-[22px] font-semibold tracking-tight text-navy-900">
        {child.full_name}
      </h1>
      <p className="tnum mt-0.5 text-[13px] text-faint">
        {[child.roll_no, child.class_level, child.school_name].filter(Boolean).join(' · ') || '—'}
      </p>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <StatTile
          label="Attendance this month"
          value={pct(attendance?.percentage)}
          sub={
            attendance
              ? `${attendance.present} present, ${attendance.absent} absent, ${attendance.leave} leave`
              : undefined
          }
          tone={
            attendance?.percentage === null || attendance?.percentage === undefined
              ? undefined
              : Number(attendance.percentage) >= 75
                ? 'good'
                : 'bad'
          }
        />
        <StatTile
          label="Fees due"
          value={rupees(billed - paid)}
          sub={`${rupees(paid)} paid of ${rupees(billed)}`}
          tone={billed - paid > 0 ? 'bad' : 'good'}
        />
      </div>

      {report?.published && report.enrolled && (
        <Panel
          className="mt-5"
          title={latest?.examination_name ?? 'Latest result'}
          description={`Published result · ${longDate(latest?.exam_date)}`}
        >
          <div className="grid grid-cols-3 gap-3 p-4">
            <div>
              <p className="text-[12.5px] text-muted">Total</p>
              <p className="tnum text-[20px] font-semibold text-ink">
                {marks(report.total)}
                <span className="text-[13px] font-normal text-faint"> / {marks(report.max_total)}</span>
              </p>
            </div>
            <div>
              <p className="text-[12.5px] text-muted">Percentage</p>
              <p className="tnum text-[20px] font-semibold text-ink">{pct(report.percentage)}</p>
            </div>
            <div>
              <p className="text-[12.5px] text-muted">Rank in batch</p>
              <p className="tnum text-[20px] font-semibold text-ink">
                {report.rank === null || report.rank === undefined ? '—' : ordinal(report.rank)}
                <span className="text-[13px] font-normal text-faint"> of {report.batch_size}</span>
              </p>
            </div>
          </div>

          <TableWrap>
            <thead>
              <tr>
                <Th>Subject</Th>
                <Th align="right">Marks</Th>
                <Th align="right">Percentage</Th>
              </tr>
            </thead>
            <tbody>
              {(report.subjects ?? []).map((s) => (
                <tr key={s.subject}>
                  <Td className="font-medium text-ink">{s.subject}</Td>
                  <Td align="right" className="tnum">
                    {s.absent ? (
                      <Badge tone="bad">Absent</Badge>
                    ) : (
                      <>
                        {marks(s.marks)}
                        <span className="text-faint"> / {marks(s.max_marks)}</span>
                      </>
                    )}
                  </Td>
                  <Td align="right" className="tnum">{pct(s.percentage)}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>

          {/* Comparison against the batch, as aggregates only. */}
          <div className="border-t border-line-soft px-4 py-3.5">
            <p className="text-[13px] font-medium text-ink">How the batch did</p>
            <p className="tnum mt-1 text-[13.5px] text-muted">
              Batch average {marks(report.batch_average)} ({pct(report.batch_average_pct)}) across{' '}
              {report.batch_size} students · highest total {marks(report.batch_highest)}
            </p>
            <p className="mt-1.5 text-[12px] text-faint">
              These are averages for the whole batch. No other student&apos;s name or marks are
              available to your account.
            </p>
          </div>
        </Panel>
      )}

      {history.length > 0 && (
        <Panel className="mt-5" title="Performance over time" description="Published examinations only.">
          <PerformanceChart data={chartData} />
          <TableWrap>
            <thead>
              <tr>
                <Th>Examination</Th>
                <Th align="right">Percentage</Th>
                <Th align="right">Rank</Th>
              </tr>
            </thead>
            <tbody>
              {[...history].reverse().map((h) => (
                <tr key={h.examination_id}>
                  <Td>
                    <span className="block font-medium text-ink">{h.examination_name}</span>
                    <span className="block text-[12px] text-faint">{longDate(h.exam_date)}</span>
                  </Td>
                  <Td align="right" className="tnum">{pct(h.percentage)}</Td>
                  <Td align="right" className="tnum">
                    {h.rank === null ? '—' : `${ordinal(h.rank)} of ${h.batch_size}`}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </Panel>
      )}

      {history.length === 0 && (
        <Panel className="mt-5" title="Results">
          <EmptyState
            title="No published results yet"
            body="Results appear here once your institute approves and publishes an examination."
          />
        </Panel>
      )}

      <Panel className="mt-5" title="Recent attendance">
        {attendanceLog && (attendanceLog as unknown[]).length > 0 ? (
          <TableWrap>
            <thead>
              <tr>
                <Th>Date</Th>
                <Th>Subject</Th>
                <Th>Marked</Th>
              </tr>
            </thead>
            <tbody>
              {(attendanceLog as {
                session_date: string; subject_name: string; mark: string; remark: string | null;
              }[]).map((r, i) => (
                <tr key={i}>
                  <Td className="tnum whitespace-nowrap text-muted">{shortDate(r.session_date)}</Td>
                  <Td>{r.subject_name}</Td>
                  <Td>
                    <Badge tone={statusTone(r.mark)}>{label(r.mark)}</Badge>
                    {r.remark && <span className="block text-[12px] text-faint">{r.remark}</span>}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState title="No attendance recorded yet" />
        )}
      </Panel>

      {remarks && remarks.length > 0 && (
        <Panel className="mt-5" title="Teacher remarks">
          <ul className="divide-y divide-line-soft">
            {(remarks as {
              id: string; body: string; created_at: string; subject_id: string | null;
            }[]).map((r) => (
              <li key={r.id} className="px-4 py-3">
                <p className="text-[13.5px] text-ink">{r.body}</p>
                <p className="mt-1 text-[12px] text-faint">
                  {r.subject_id ? `${subjectName.get(r.subject_id) ?? ''} · ` : ''}
                  {shortDate(r.created_at)}
                </p>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel className="mt-5" title="Fees">
        {invoiceRows.length > 0 ? (
          <>
            <TableWrap>
              <thead>
                <tr>
                  <Th>Invoice</Th>
                  <Th align="right">Amount</Th>
                  <Th>Due</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {invoiceRows.map((i) => (
                  <tr key={i.id}>
                    <Td>
                      <span className="tnum block text-[13px]">{i.invoice_no}</span>
                      {i.period_label && (
                        <span className="block text-[12px] text-faint">{i.period_label}</span>
                      )}
                    </Td>
                    <Td align="right" className="tnum font-medium">{rupees(i.amount_paise)}</Td>
                    <Td className="text-muted">{shortDate(i.due_date)}</Td>
                    <Td>
                      <Badge tone={statusTone(i.status)}>{label(i.status)}</Badge>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            {paymentRows.length > 0 && (
              <div className="border-t border-line-soft px-4 py-3.5">
                <p className="text-[13px] font-medium text-ink">Receipts</p>
                <ul className="mt-1.5 space-y-1">
                  {paymentRows.map((p) => (
                    <li key={p.id} className="tnum flex justify-between gap-3 text-[13px]">
                      <span className="text-muted">
                        {p.receipt_no ?? '—'} · {shortDate(p.paid_on)} · {label(p.method)}
                      </span>
                      <span className="font-medium text-good-700">{rupees(p.amount_paise)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        ) : (
          <EmptyState title="No fee invoices yet" />
        )}
      </Panel>

      {upcoming && upcoming.length > 0 && (
        <Panel className="mt-5" title="Upcoming examinations">
          <ul className="divide-y divide-line-soft">
            {(upcoming as { id: string; name: string; exam_date: string | null }[]).map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="text-[13.5px] text-ink">{e.name}</span>
                <span className="tnum shrink-0 text-[12.5px] text-faint">
                  {longDate(e.exam_date)}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {schedules && schedules.length > 0 && (
        <Panel className="mt-5" title="Timetable">
          <TableWrap>
            <thead>
              <tr>
                <Th>Day</Th>
                <Th>Time</Th>
                <Th>Subject</Th>
              </tr>
            </thead>
            <tbody>
              {(schedules as {
                id: string; subject_id: string; day_of_week: number;
                start_time: string; end_time: string; room: string | null;
              }[]).map((s) => (
                <tr key={s.id} className={s.day_of_week === todayIso ? 'bg-brand-50/50' : undefined}>
                  <Td className="text-muted">
                    {['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][s.day_of_week]}
                  </Td>
                  <Td className="tnum">
                    {s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}
                  </Td>
                  <Td>
                    {subjectName.get(s.subject_id) ?? '—'}
                    {s.room && <span className="block text-[12px] text-faint">{s.room}</span>}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </Panel>
      )}

      <div className="mt-5">
        <Notice tone="neutral">
          Attendance percentage counts classes marked present or absent; approved leave is left out
          rather than counted against your child. A rank is shown only when every subject mark has
          been entered.
        </Notice>
      </div>
    </>
  );
}
