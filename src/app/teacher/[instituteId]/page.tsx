import Link from 'next/link';
import { supabaseServer } from '@/lib/supabase/server';
import { Panel, Badge, EmptyState, StatTile, Notice } from '@/components/ui';
import { shortDate, weekday, label } from '@/lib/format';

export const metadata = { title: 'Today' };

function hhmm(t: string): string {
  return t.slice(0, 5);
}

export default async function TeacherHomePage({
  params,
}: {
  params: Promise<{ instituteId: string }>;
}) {
  const { instituteId } = await params;
  const supabase = await supabaseServer();
  const todayIso = ((new Date().getDay() + 6) % 7) + 1; // 1 = Monday

  const [{ data: assignments }, { data: batches }, { data: subjects }, { data: schedules }, { data: sessions }, { data: announcements }] =
    await Promise.all([
      supabase
        .from('teacher_assignments')
        .select('id, batch_id, subject_id')
        .eq('institute_id', instituteId),
      supabase.from('batches').select('id, name, start_time, end_time').eq('institute_id', instituteId),
      supabase.from('subjects').select('id, name').eq('institute_id', instituteId),
      supabase
        .from('class_schedules')
        .select('id, batch_id, subject_id, day_of_week, start_time, end_time, room')
        .eq('institute_id', instituteId)
        .order('start_time'),
      supabase
        .from('attendance_sessions')
        .select('id, batch_id, subject_id, session_date')
        .eq('institute_id', instituteId)
        .order('session_date', { ascending: false })
        .limit(10),
      supabase
        .from('announcements')
        .select('id, title, body, published_at')
        .eq('institute_id', instituteId)
        .not('published_at', 'is', null)
        .order('published_at', { ascending: false })
        .limit(3),
    ]);

  const assignmentRows = (assignments ?? []) as {
    id: string; batch_id: string; subject_id: string;
  }[];
  const batchName = new Map(
    ((batches ?? []) as { id: string; name: string }[]).map((b) => [b.id, b.name]),
  );
  const subjectName = new Map(
    ((subjects ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name]),
  );
  const scheduleRows = (schedules ?? []) as {
    id: string; batch_id: string; subject_id: string; day_of_week: number;
    start_time: string; end_time: string; room: string | null;
  }[];
  const sessionRows = (sessions ?? []) as {
    id: string; batch_id: string; subject_id: string; session_date: string;
  }[];

  const todayClasses = scheduleRows.filter((s) => s.day_of_week === todayIso);
  const todayStr = new Date().toISOString().slice(0, 10);
  const markedToday = new Set(
    sessionRows.filter((s) => s.session_date === todayStr).map((s) => `${s.batch_id}:${s.subject_id}`),
  );

  const myBatches = [...new Set(assignmentRows.map((a) => a.batch_id))];
  const base = `/teacher/${instituteId}`;

  return (
    <>
      <h1 className="text-[20px] font-semibold tracking-tight text-navy-900">
        {weekday(todayIso)}
      </h1>
      <p className="mt-0.5 text-[13.5px] text-muted">
        {todayClasses.length === 0
          ? 'No classes on your timetable today.'
          : `${todayClasses.length} class${todayClasses.length === 1 ? '' : 'es'} today.`}
      </p>

      {assignmentRows.length === 0 && (
        <div className="mt-4">
          <Notice tone="warn">
            You have no batches assigned yet. Ask your institute owner to assign you a batch and
            subject — until then there are no students you can see.
          </Notice>
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-3">
        <StatTile label="Your batches" value={myBatches.length} />
        <StatTile label="Your subjects" value={new Set(assignmentRows.map((a) => a.subject_id)).size} />
      </div>

      {todayClasses.length > 0 && (
        <Panel className="mt-5" title="Today's classes">
          <ul className="divide-y divide-line-soft">
            {todayClasses.map((c) => {
              const done = markedToday.has(`${c.batch_id}:${c.subject_id}`);
              return (
                <li key={c.id} className="px-4 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[15px] font-medium text-ink">
                        {batchName.get(c.batch_id) ?? 'Batch'}
                      </p>
                      <p className="tnum text-[13px] text-muted">
                        {subjectName.get(c.subject_id) ?? 'Subject'} · {hhmm(c.start_time)}–
                        {hhmm(c.end_time)}
                        {c.room ? ` · ${c.room}` : ''}
                      </p>
                    </div>
                    <Badge tone={done ? 'good' : 'warn'}>{done ? 'Marked' : 'Not marked'}</Badge>
                  </div>
                  {!done && (
                    <Link
                      href={`${base}/attendance?batch=${c.batch_id}&subject=${c.subject_id}`}
                      className="mt-2.5 inline-flex rounded-[8px] bg-brand-600 px-3.5 py-2 text-[14px] font-medium text-white hover:bg-brand-700"
                    >
                      Mark attendance
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      <Panel
        className="mt-5"
        title="Your batches"
        description="Only the batches and subjects assigned to you."
      >
        {assignmentRows.length > 0 ? (
          <ul className="divide-y divide-line-soft">
            {assignmentRows.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="min-w-0">
                  <span className="block truncate text-[14.5px] font-medium text-ink">
                    {batchName.get(a.batch_id) ?? 'Batch'}
                  </span>
                  <span className="block text-[13px] text-muted">
                    {subjectName.get(a.subject_id) ?? 'Subject'}
                  </span>
                </span>
                <Link
                  href={`${base}/attendance?batch=${a.batch_id}&subject=${a.subject_id}`}
                  className="shrink-0 text-[13.5px] font-medium text-brand-600"
                >
                  Open register
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No assignments yet" />
        )}
      </Panel>

      {sessionRows.length > 0 && (
        <Panel className="mt-5" title="Recently marked">
          <ul className="divide-y divide-line-soft">
            {sessionRows.slice(0, 6).map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="text-[13.5px] text-ink">
                  {batchName.get(s.batch_id) ?? '—'} · {subjectName.get(s.subject_id) ?? '—'}
                </span>
                <span className="tnum shrink-0 text-[12.5px] text-faint">
                  {shortDate(s.session_date)}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {announcements && announcements.length > 0 && (
        <Panel className="mt-5" title="From the institute">
          <ul className="divide-y divide-line-soft">
            {(announcements as { id: string; title: string; body: string; published_at: string }[]).map(
              (a) => (
                <li key={a.id} className="px-4 py-3">
                  <p className="text-[14px] font-medium text-ink">{a.title}</p>
                  {a.body && <p className="mt-0.5 text-[13.5px] text-muted">{a.body}</p>}
                  <p className="mt-1 text-[12px] text-faint">{shortDate(a.published_at)}</p>
                </li>
              ),
            )}
          </ul>
        </Panel>
      )}

      <p className="mt-5 text-[12.5px] text-faint">
        You can see the students in your assigned batches, their attendance and their marks for your
        subjects. Institute finances, salaries and other teachers&apos; batches are not available to
        your account. {label('')}
      </p>
    </>
  );
}
