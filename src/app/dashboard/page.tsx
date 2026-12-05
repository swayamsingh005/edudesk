import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PublicShell } from '@/components/shell';
import { Panel, Badge, EmptyState, Notice } from '@/components/ui';
import { requireViewer, landingPath } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabase/server';
import { longDate, label } from '@/lib/format';

export const metadata = { title: 'Choose a workspace' };

/**
 * Workspace switcher. A person may legitimately hold more than one
 * membership — a teacher at two institutes, or a parent who also owns
 * one — so when there is a choice to make, they make it here. With a
 * single membership they are sent straight through.
 */
export default async function DashboardPage() {
  const viewer = await requireViewer();

  if (viewer.memberships.length === 1 && !viewer.isFounder) {
    redirect(landingPath(viewer));
  }

  const supabase = await supabaseServer();
  const { data: pending } = await supabase.rpc('my_pending_invitations');
  const invitations = (pending ?? []) as {
    institute_name: string;
    role: string;
    expires_at: string;
  }[];

  return (
    <PublicShell>
      <div className="mx-auto max-w-2xl px-4 py-12">
        <h1 className="text-[24px] font-semibold tracking-tight text-navy-900">
          Welcome back, {viewer.fullName.split(' ')[0]}
        </h1>
        <p className="mt-1.5 text-[14.5px] text-muted">
          {viewer.memberships.length === 0 && !viewer.isFounder
            ? 'Your account is not linked to an institute yet.'
            : 'Choose where you want to work.'}
        </p>

        {viewer.isFounder && (
          <Panel className="mt-5">
            <Link
              href="/founder"
              className="flex items-center justify-between gap-3 px-5 py-4 hover:bg-canvas"
            >
              <span>
                <span className="block text-[15px] font-semibold text-navy-900">
                  EduDesk platform
                </span>
                <span className="block text-[13px] text-muted">
                  Institutes, subscriptions, revenue and support
                </span>
              </span>
              <Badge tone="info">Founder</Badge>
            </Link>
          </Panel>
        )}

        {viewer.memberships.length > 0 && (
          <Panel className="mt-4" title="Your institutes">
            <ul className="divide-y divide-line-soft">
              {viewer.memberships.map((m) => (
                <li key={`${m.institute_id}-${m.role}`}>
                  <Link
                    href={`/${m.role}/${m.institute_id}`}
                    className="flex items-center justify-between gap-3 px-5 py-4 hover:bg-canvas"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-medium text-ink">
                        {m.institute_name}
                      </span>
                      <span className="block text-[12.5px] text-faint">{m.institute_code}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {m.institute_status !== 'active' && (
                        <Badge tone="warn">{label(m.institute_status)}</Badge>
                      )}
                      <Badge tone="neutral">{label(m.role)}</Badge>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        )}

        {invitations.length > 0 && (
          <Panel className="mt-4" title="Invitations waiting for you">
            <ul className="divide-y divide-line-soft">
              {invitations.map((inv, i) => (
                <li key={i} className="px-5 py-3.5 text-[14px]">
                  <span className="font-medium text-ink">{inv.institute_name}</span>
                  <span className="text-muted">
                    {' '}
                    invited you as {label(inv.role).toLowerCase()} · expires{' '}
                    {longDate(inv.expires_at)}
                  </span>
                  <p className="mt-1 text-[13px] text-faint">
                    Open the invitation link you were sent to accept it.
                  </p>
                </li>
              ))}
            </ul>
          </Panel>
        )}

        {viewer.memberships.length === 0 && !viewer.isFounder && (
          <Panel className="mt-5">
            {invitations.length > 0 ? (
              <div className="p-5">
                <Notice tone="info">
                  You have an invitation waiting. Open the link that was sent to{' '}
                  {viewer.email ?? 'your email address'} to finish joining.
                </Notice>
              </div>
            ) : (
              <EmptyState
                title="Nothing to show yet"
                body="EduDesk accounts are created by invitation. Ask your institute to invite this email address, then open the link they send you."
              />
            )}
          </Panel>
        )}
      </div>
    </PublicShell>
  );
}
