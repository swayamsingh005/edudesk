import { DeskShell } from '@/components/shell';
import { Badge } from '@/components/ui';
import { requireMembership } from '@/lib/auth';
import { label } from '@/lib/format';

export default async function OwnerLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ instituteId: string }>;
}) {
  const { instituteId } = await params;
  const { viewer, membership } = await requireMembership(instituteId, 'owner');
  const base = `/owner/${instituteId}`;

  return (
    <DeskShell
      workspace={membership.institute_name}
      workspaceMeta={membership.institute_code}
      user={viewer.fullName}
      statusBadge={
        membership.institute_status !== 'active' ? (
          <Badge tone="warn">{label(membership.institute_status)}</Badge>
        ) : undefined
      }
      nav={[
        { href: base, label: 'Overview' },
        { href: `${base}/students`, label: 'Students' },
        { href: `${base}/teachers`, label: 'Teachers' },
        { href: `${base}/batches`, label: 'Batches' },
        { href: `${base}/exams`, label: 'Examinations' },
        { href: `${base}/fees`, label: 'Fees' },
        { href: `${base}/finance`, label: 'Finance' },
        { href: `${base}/admissions`, label: 'Admissions' },
        { href: `${base}/website`, label: 'Website' },
        { href: `${base}/settings`, label: 'Settings' },
      ]}
    >
      {children}
    </DeskShell>
  );
}
