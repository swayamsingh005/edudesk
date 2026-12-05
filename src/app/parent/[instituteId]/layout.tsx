import { PocketShell } from '@/components/shell';
import { requireMembership } from '@/lib/auth';

export default async function ParentLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ instituteId: string }>;
}) {
  const { instituteId } = await params;
  const { viewer, membership } = await requireMembership(instituteId, 'parent');
  const base = `/parent/${instituteId}`;

  return (
    <PocketShell
      workspace={membership.institute_name}
      user={viewer.fullName}
      nav={[
        { href: base, label: 'My children', short: 'Children' },
        { href: `${base}/notices`, label: 'Notices', short: 'Notices' },
      ]}
    >
      {children}
    </PocketShell>
  );
}
