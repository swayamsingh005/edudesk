import { PublicShell } from '@/components/shell';
import { Panel, Field, Input, Notice } from '@/components/ui';
import { ActionForm, Submit } from '@/components/action-form';
import { setNewPassword } from '@/app/actions/auth-reset';

export const metadata = { title: 'Set a new password' };

/**
 * Landing page for the password-reset link. Supabase puts the recovery
 * session in place when the link is followed, so the form only needs the
 * new password.
 */
export default function ResetPasswordPage() {
  return (
    <PublicShell>
      <div className="mx-auto max-w-md px-4 py-12">
        <h1 className="text-[24px] font-semibold tracking-tight text-navy-900">
          Set a new password
        </h1>
        <p className="mt-1.5 text-[14.5px] text-muted">
          Choose a password of at least 8 characters. You will stay signed in afterwards.
        </p>

        <Panel className="mt-5 p-5">
          <ActionForm action={setNewPassword}>
            <Field label="New password">
              <Input
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
              />
            </Field>
            <Field label="Repeat the password">
              <Input
                name="confirm"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
              />
            </Field>
            <Submit pendingLabel="Saving…">Save new password</Submit>
          </ActionForm>
        </Panel>

        <div className="mt-4">
          <Notice tone="neutral">
            If this page says your link has expired, request a fresh reset link from the sign-in
            page. Reset links are single-use and time-limited.
          </Notice>
        </div>
      </div>
    </PublicShell>
  );
}
