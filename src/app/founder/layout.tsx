import { DeskShell } from '@/components/shell';
import { requireFounder } from '@/lib/auth';

export default async function FounderLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireFounder();

  return (
    <DeskShell
      workspace="EduDesk platform"
      workspaceMeta="Founder administration"
      user={viewer.fullName}
      nav={[
        { href: '/founder', label: 'Overview' },
        { href: '/founder/institutes', label: 'Institutes' },
        { href: '/founder/customers', label: 'Customers' },
        { href: '/founder/finance', label: 'Finance' },
        { href: '/founder/system', label: 'System' },
      ]}
    >
      {children}
    </DeskShell>
  );
}
