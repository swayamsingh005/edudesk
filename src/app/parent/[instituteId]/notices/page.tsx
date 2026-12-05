import { supabaseServer } from '@/lib/supabase/server';
import { Panel, EmptyState } from '@/components/ui';
import { longDate } from '@/lib/format';

export const metadata = { title: 'Notices' };

export default async function ParentNoticesPage({
  params,
}: {
  params: Promise<{ instituteId: string }>;
}) {
  const { instituteId } = await params;
  const supabase = await supabaseServer();

  // RLS returns only announcements published to the parent audience.
  const { data: announcements } = await supabase
    .from('announcements')
    .select('id, title, body, published_at')
    .eq('institute_id', instituteId)
    .not('published_at', 'is', null)
    .order('published_at', { ascending: false });

  const rows = (announcements ?? []) as {
    id: string; title: string; body: string; published_at: string;
  }[];

  return (
    <>
      <h1 className="text-[20px] font-semibold tracking-tight text-navy-900">Notices</h1>
      <p className="mt-0.5 text-[13.5px] text-muted">Announcements from your institute.</p>

      <Panel className="mt-4">
        {rows.length > 0 ? (
          <ul className="divide-y divide-line-soft">
            {rows.map((a) => (
              <li key={a.id} className="px-4 py-3.5">
                <p className="text-[15px] font-medium text-ink">{a.title}</p>
                {a.body && <p className="mt-1 text-[13.5px] leading-relaxed text-muted">{a.body}</p>}
                <p className="mt-1.5 text-[12px] text-faint">{longDate(a.published_at)}</p>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title="No notices yet"
            body="Messages about test dates, holidays and fee deadlines appear here."
          />
        )}
      </Panel>
    </>
  );
}
