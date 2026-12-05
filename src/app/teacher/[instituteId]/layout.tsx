import { PocketShell } from '@/components/shell';
import { requireMembership } from '@/lib/auth';

export default async function TeacherLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ instituteId: string }>;
}) {
  const { instituteId } = await params;
  const { viewer, membership } = await requireMembership(instituteId, 'teacher');
  const base = `/teacher/${instituteId}`;

  return (
    <PocketShell
      workspace={membership.institute_name}
      user={viewer.fullName}
      nav={[
        { href: base, label: 'Today', short: 'Today' },
        { href: `${base}/attendance`, label: 'Attendance', short: 'Attendance' },
        { href: `${base}/marks`, label: 'Marks', short: 'Marks' },
        { href: `${base}/students`, label: 'Students', short: 'Students' },
      ]}
    >
      {children}
    </PocketShell>
  );
}
