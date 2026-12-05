import { PublicShell } from '@/components/shell';
import { Panel, Field, Input, Notice } from '@/components/ui';
import { ActionForm, Submit } from '@/components/action-form';
import { acceptInvitation } from '@/app/actions/auth';

export const metadata = { title: 'Accept your invitation' };

/**
 * Invitation redemption. The person proves they control the invited
 * email address by creating credentials for it (or signing in), and the
 * token is then redeemed server-side.
 *
 * Nothing on this page chooses a role. The role, the institute and, for
 * a parent, which children to link all come from the invitation row in
 * the database — which is why a login screen that lets someone pick
 * "I am an owner" does not exist anywhere in EduDesk.
 */
export default async function InvitePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; mode?: string }>;
}) {
  const { token, mode } = await searchParams;
  const signingIn = mode === 'signin';

  if (!token) {
    return (
      <PublicShell>
        <div className="mx-auto max-w-md px-4 py-14">
          <h1 className="text-[22px] font-semibold text-navy-900">This link is incomplete</h1>
          <p className="mt-2 text-[14.5px] text-muted">
            An invitation link carries a one-time token. Ask whoever invited you to send the full
            link again — each one works once and expires.
          </p>
        </div>
      </PublicShell>
    );
  }

  return (
    <PublicShell>
      <div className="mx-auto max-w-md px-4 py-12">
        <h1 className="text-[24px] font-semibold tracking-tight text-navy-900">
          {signingIn ? 'Sign in to accept' : 'Set up your EduDesk account'}
        </h1>
        <p className="mt-1.5 text-[14.5px] text-muted">
          Use the email address your invitation was sent to. EduDesk checks that it matches before
          giving you access.
        </p>

        <Panel className="mt-5 p-5">
          <ActionForm action={acceptInvitation}>
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="mode" value={signingIn ? 'signin' : 'signup'} />

            {!signingIn && (
              <Field label="Your full name">
                <Input name="full_name" required placeholder="Anita Kulkarni" />
              </Field>
            )}

            <Field label="Email address" hint="This must be the address that was invited.">
              <Input name="email" type="email" autoComplete="username" required />
            </Field>

            <Field
              label={signingIn ? 'Your password' : 'Choose a password'}
              hint={signingIn ? undefined : 'At least 8 characters.'}
            >
              <Input
                name="password"
                type="password"
                autoComplete={signingIn ? 'current-password' : 'new-password'}
                minLength={8}
                required
              />
            </Field>

            <Submit pendingLabel="Checking your invitation…">
              {signingIn ? 'Sign in and accept' : 'Create my account'}
            </Submit>
          </ActionForm>
        </Panel>

        <div className="mt-4">
          <Notice tone="neutral">
            {signingIn ? (
              <>
                Need an account instead?{' '}
                <a
                  className="font-medium text-brand-700 underline"
                  href={`/invite?token=${encodeURIComponent(token)}`}
                >
                  Create one
                </a>
              </>
            ) : (
              <>
                Already have an EduDesk account?{' '}
                <a
                  className="font-medium text-brand-700 underline"
                  href={`/invite?token=${encodeURIComponent(token)}&mode=signin`}
                >
                  Sign in to accept
                </a>
              </>
            )}
          </Notice>
        </div>
      </div>
    </PublicShell>
  );
}
