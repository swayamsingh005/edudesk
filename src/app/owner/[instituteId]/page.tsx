import Link from 'next/link';
import { supabaseServer } from '@/lib/supabase/server';
import {
  Panel, PageHead, StatTile, TableWrap, Th, Td, Badge, Field, Input, Textarea, EmptyState,
  Notice, statusTone,
} from '@/components/ui';
import { ActionForm, Submit } from '@/components/action-form';
import { publishAnnouncementAction } from '@/app/actions/owner';
import { rupees, pct, longDate, label } from '@/lib/format';

export const metadata = { title: 'Overview' };

interface Overview {
  students_active: number;
  students_archived: number;
  teachers_active: number;
  batches_active: number;
  recent_admissions: number;
  fees_collected_month_paise: number;
  fees_pending_paise: number;
  expenses_month_paise: number;
  attendance_pct_month: number | null;
  exams_upcoming: number;
  exams_published: number;
  enquiries_open: number;
  subscription_status: string | null;
}

export default async function OwnerOverviewPage({
  params,
}: {
  params: Promise<{ instituteId: string }>;
}) {
  const { instituteId } = await params;
  const supabase = await supabaseServer();

  const [
    { data: overview, error },
    { data: exams },
    { data: admissions },
    { data: announcements },
  ] = await Promise.all([
    supabase.rpc('institute_overview', { p_institute: instituteId }),
    supabase
      .from('examinations')
      .select('id, name, exam_date, status, batch_id')
      .eq('institute_id', instituteId)
      .order('exam_date', { ascending: false })
      .limit(5),
    supabase
      .from('students')
      .select('id, full_name, roll_no, admission_date, class_level')
      .eq('institute_id', instituteId)
      .eq('status', 'active')
      .order('admission_date', { ascending: false })
      .limit(5),
    supabase
      .from('announcements')
      .select('id, title, body, audience, published_at')
      .eq('institute_id', instituteId)
      .order('created_at', { ascending: false })
      .limit(4),
  ]);

  if (error || !overview) {
    return (
      <>
        <PageHead title="Overview" />
        <Notice tone="bad">This dashboard could not be loaded: {error?.message}</Notice>
      </>
    );
  }

  const o = overview as Overview;
  const base = `/owner/${instituteId}`;

  return (
    <>
      <PageHead
        title="Overview"
        description="How your institute stands today."
        actions={
          <Link
            href={`${base}/students`}
            className="rounded-[8px] bg-brand-600 px-3.5 py-2 text-[14px] font-medium text-white hover:bg-brand-700"
          >
            Add a student
          </Link>
        }
      />

      {o.subscription_status && !['active', 'pending_setup'].includes(o.subscription_status) && (
        <div className="mb-4">
          <Notice tone={o.subscription_status === 'suspended' ? 'bad' : 'warn'}>
            Your subscription is {label(o.subscription_status).toLowerCase()}. Your records are safe
            and you can still read and export everything, but new entries are paused until payment
            is confirmed.
          </Notice>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Students"
          value={o.students_active}
          sub={`${o.recent_admissions} admitted in 30 days`}
        />
        <StatTile label="Teachers" value={o.teachers_active} sub={`${o.batches_active} active batches`} />
        <StatTile
          label="Attendance this month"
          value={pct(o.attendance_pct_month)}
          sub="Present as a share of marked classes"
        />
        <StatTile
          label="Enquiries open"
          value={o.enquiries_open}
          sub={`${o.exams_upcoming} examinations in progress`}
        />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Fees collected this month" value={rupees(o.fees_collected_month_paise)} tone="good" />
        <StatTile
          label="Fees pending"
          value={rupees(o.fees_pending_paise)}
          tone={Number(o.fees_pending_paise) > 0 ? 'bad' : undefined}
        />
        <StatTile label="Expenses this month" value={rupees(o.expenses_month_paise)} />
        <StatTile label="Results published" value={o.exams_published} />
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <Panel
          title="Examinations"
          description="Marks entry, approval and publication."
          actions={
            <Link href={`${base}/exams`} className="text-[13.5px] font-medium text-brand-600 hover:underline">
              All examinations
            </Link>
          }
        >
          {exams && exams.length > 0 ? (
            <TableWrap>
              <thead>
                <tr>
                  <Th>Examination</Th>
                  <Th>Date</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {(exams as {
                  id: string; name: string; exam_date: string | null; status: string;
                }[]).map((e) => (
                  <tr key={e.id}>
                    <Td>
                      <Link
                        href={`${base}/exams/${e.id}`}
                        className="font-medium text-brand-700 hover:underline"
                      >
                        {e.name}
                      </Link>
                    </Td>
                    <Td className="text-muted">{longDate(e.exam_date)}</Td>
                    <Td>
                      <Badge tone={statusTone(e.status)}>{label(e.status)}</Badge>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          ) : (
            <EmptyState
              title="No examinations yet"
              body="Create one, choose its subject papers, and your teachers can start entering marks."
              action={
                <Link
                  href={`${base}/exams`}
                  className="rounded-[8px] bg-brand-600 px-3.5 py-2 text-[14px] font-medium text-white hover:bg-brand-700"
                >
                  Create an examination
                </Link>
              }
            />
          )}
        </Panel>

        <Panel
          title="Recent admissions"
          actions={
            <Link href={`${base}/students`} className="text-[13.5px] font-medium text-brand-600 hover:underline">
              All students
            </Link>
          }
        >
          {admissions && admissions.length > 0 ? (
            <TableWrap>
              <thead>
                <tr>
                  <Th>Student</Th>
                  <Th>Roll no.</Th>
                  <Th>Admitted</Th>
                </tr>
              </thead>
              <tbody>
                {(admissions as {
                  id: string; full_name: string; roll_no: string | null;
                  admission_date: string; class_level: string | null;
                }[]).map((s) => (
                  <tr key={s.id}>
                    <Td className="font-medium text-ink">{s.full_name}</Td>
                    <Td className="tnum text-muted">{s.roll_no ?? '—'}</Td>
                    <Td className="text-muted">{longDate(s.admission_date)}</Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          ) : (
            <EmptyState title="No students yet" body="Add your first student to get started." />
          )}
        </Panel>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_380px]">
        <Panel title="Announcements" description="Visible to the people you choose.">
          {announcements && announcements.length > 0 ? (
            <ul className="divide-y divide-line-soft">
              {(announcements as {
                id: string; title: string; body: string; audience: string[];
                published_at: string | null;
              }[]).map((a) => (
                <li key={a.id} className="px-5 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-[14.5px] font-medium text-ink">{a.title}</p>
                    <span className="flex shrink-0 gap-1">
                      {a.audience.map((x) => (
                        <Badge key={x} tone="neutral">
                          {label(x)}s
                        </Badge>
                      ))}
                    </span>
                  </div>
                  {a.body && <p className="mt-1 text-[13.5px] text-muted">{a.body}</p>}
                  <p className="mt-1 text-[12px] text-faint">
                    {a.published_at ? longDate(a.published_at) : 'Not published'}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              title="No announcements"
              body="Tell teachers and parents about test dates, holidays or fee deadlines."
            />
          )}
        </Panel>

        <Panel title="Publish an announcement">
          <div className="p-5">
            <ActionForm action={publishAnnouncementAction} resetOnSuccess>
              <input type="hidden" name="institute_id" value={instituteId} />
              <Field label="Title">
                <Input name="title" required placeholder="Unit test results are out" />
              </Field>
              <Field label="Message">
                <Textarea name="body" placeholder="Report cards are on the parent portal." />
              </Field>
              <fieldset>
                <legend className="mb-1.5 text-[13px] font-medium text-ink">Who should see it</legend>
                <div className="space-y-1.5">
                  <label className="flex items-center gap-2 text-[13.5px] text-ink">
                    <input type="checkbox" name="to_teachers" defaultChecked className="h-4 w-4 rounded border-line" />
                    Teachers
                  </label>
                  <label className="flex items-center gap-2 text-[13.5px] text-ink">
                    <input type="checkbox" name="to_parents" defaultChecked className="h-4 w-4 rounded border-line" />
                    Parents
                  </label>
                </div>
              </fieldset>
              <Submit pendingLabel="Publishing…">Publish announcement</Submit>
            </ActionForm>
          </div>
        </Panel>
      </div>
    </>
  );
}
