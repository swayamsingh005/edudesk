import Link from 'next/link';
import { supabaseServer } from '@/lib/supabase/server';
import { Panel, Badge, EmptyState, Notice } from '@/components/ui';
import { pct, rupees } from '@/lib/format';

export const metadata = { title: 'My children' };

export default async function ParentHomePage({
  params,
}: {
  params: Promise<{ instituteId: string }>;
}) {
  const { instituteId } = await params;
  const supabase = await supabaseServer();

  // RLS returns only the children verified as linked to this account.
  const { data: students } = await supabase
    .from('students')
    .select('id, full_name, roll_no, class_level')
    .eq('institute_id', instituteId)
    .order('full_name');

  const children = (students ?? []) as {
    id: string; full_name: string; roll_no: string | null; class_level: string | null;
  }[];

  if (children.length === 0) {
    return (
      <>
        <h1 className="text-[20px] font-semibold tracking-tight text-navy-900">My children</h1>
        <Panel className="mt-4">
          <EmptyState
            title="No child linked to your account yet"
            body="Your institute links your account to your child. If you have just accepted an invitation and still see this, ask the institute to check the link."
          />
        </Panel>
      </>
    );
  }

  // One summary per child: attendance this month, and the fee position.
  const summaries = await Promise.all(
    children.map(async (child) => {
      const [{ data: attendance }, { data: invoices }, { data: payments }] = await Promise.all([
        supabase.rpc('student_attendance_summary', {
          p_student: child.id,
          p_from: null,
          p_to: null,
        }),
        supabase
          .from('fee_invoices')
          .select('id, amount_paise, status')
          .eq('student_id', child.id),
        supabase.from('fee_payments').select('amount_paise').eq('student_id', child.id),
      ]);

      const billed = ((invoices ?? []) as { amount_paise: number; status: string }[])
        .filter((i) => !['cancelled', 'waived'].includes(i.status))
        .reduce((s, i) => s + Number(i.amount_paise), 0);
      const paid = ((payments ?? []) as { amount_paise: number }[]).reduce(
        (s, p) => s + Number(p.amount_paise),
        0,
      );

      return {
        child,
        attendance: attendance as { percentage: number | null; present: number; absent: number } | null,
        due: billed - paid,
      };
    }),
  );

  const base = `/parent/${instituteId}`;

  return (
    <>
      <h1 className="text-[20px] font-semibold tracking-tight text-navy-900">My children</h1>
      <p className="mt-0.5 text-[13.5px] text-muted">
        {children.length === 1
          ? 'Attendance, results and fees for your child.'
          : `Attendance, results and fees for your ${children.length} children.`}
      </p>

      <div className="mt-4 space-y-3">
        {summaries.map(({ child, attendance, due }) => {
          const percentage = attendance?.percentage ?? null;
          return (
            <Link
              key={child.id}
              href={`${base}/child/${child.id}`}
              className="block rounded-[12px] border border-line bg-surface px-4 py-4 shadow-[var(--shadow-card)] transition-colors hover:border-brand-600"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[16px] font-semibold text-ink">{child.full_name}</p>
                  <p className="tnum text-[12.5px] text-faint">
                    {[child.roll_no, child.class_level].filter(Boolean).join(' · ') || '—'}
                  </p>
                </div>
                <Badge
                  tone={
                    percentage === null
                      ? 'neutral'
                      : Number(percentage) >= 75
                        ? 'good'
                        : Number(percentage) >= 60
                          ? 'warn'
                          : 'bad'
                  }
                >
                  {percentage === null ? 'No attendance yet' : `${pct(percentage)} this month`}
                </Badge>
              </div>

              <div className="mt-3 flex items-center gap-4 text-[13px]">
                {attendance && (
                  <span className="tnum text-muted">
                    {attendance.present} present · {attendance.absent} absent
                  </span>
                )}
                <span className={`tnum ${due > 0 ? 'font-medium text-bad-700' : 'text-good-700'}`}>
                  {due > 0 ? `${rupees(due)} fees due` : 'Fees up to date'}
                </span>
              </div>

              <p className="mt-2.5 text-[13.5px] font-medium text-brand-600">
                See attendance, results and receipts
              </p>
            </Link>
          );
        })}
      </div>

      <div className="mt-5">
        <Notice tone="neutral">
          You can see only your own child&apos;s records. Classmates&apos; names, marks, attendance
          and fees are not available to your account at all.
        </Notice>
      </div>
    </>
  );
}
