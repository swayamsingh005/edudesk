import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PublicShell } from '@/components/shell';
import { Panel, Field, Input, Notice } from '@/components/ui';
import { ActionForm, Submit } from '@/components/action-form';
import { signIn, requestPasswordReset } from '@/app/actions/auth';
import { getViewer, landingPath } from '@/lib/auth';
import { isConfigured } from '@/lib/env';

export const metadata = { title: 'Sign in' };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;

  if (isConfigured()) {
    const viewer = await getViewer();
    if (viewer) redirect(landingPath(viewer));
  }

  return (
    <PublicShell>
      <div className="mx-auto max-w-md px-4 py-12 sm:py-16">
        <h1 className="text-[24px] font-semibold tracking-tight text-navy-900">
          Sign in to EduDesk
        </h1>
        <p className="mt-1.5 text-[14.5px] text-muted">
          Owners, teachers and parents all sign in here. EduDesk takes you to the right place.
        </p>

        {!isConfigured() && (
          <div className="mt-5">
            <Notice tone="warn">
              EduDesk is not connected to a Supabase project yet. Copy{' '}
              <code className="font-mono text-[12.5px]">.env.example</code> to{' '}
              <code className="font-mono text-[12.5px]">.env.local</code>, add your project URL and
              anon key, then restart the server.
            </Notice>
          </div>
        )}

        <Panel className="mt-5 p-5">
          <ActionForm action={signIn}>
            <input type="hidden" name="next" value={next ?? ''} />
            <Field label="Email address">
              <Input
                name="email"
                type="email"
                autoComplete="username"
                required
                placeholder="you@example.com"
              />
            </Field>
            <Field label="Password">
              <Input name="password" type="password" autoComplete="current-password" required />
            </Field>
            <Submit pendingLabel="Signing in…">Sign in</Submit>
          </ActionForm>
        </Panel>

        <Panel
          className="mt-4 p-5"
          title="Forgotten your password?"
          description="We will email you a link to set a new one."
        >
          <div className="pt-4">
            <ActionForm action={requestPasswordReset}>
              <Field label="Email address">
                <Input name="email" type="email" required placeholder="you@example.com" />
              </Field>
              <Submit variant="secondary" pendingLabel="Sending…">
                Email me a reset link
              </Submit>
            </ActionForm>
          </div>
        </Panel>

        <p className="mt-5 text-[13.5px] text-muted">
          No account yet? Accounts are created from an invitation. Your institute owner invites
          teachers and parents; EduDesk invites the owner.{' '}
          <Link href="/" className="text-brand-600 hover:underline">
            Back to the home page
          </Link>
        </p>
      </div>
    </PublicShell>
  );
}
