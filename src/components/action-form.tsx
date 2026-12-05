'use client';

import { useActionState, useRef, useEffect, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { clsx } from 'clsx';
import { Button, Notice } from '@/components/ui';
import type { ActionState } from '@/lib/action-state';
import { idle } from '@/lib/action-state';

/** A submit button that shows real pending state, so nothing looks
 *  unresponsive while a server action runs. */
export function Submit({
  children,
  pendingLabel,
  variant = 'primary',
  size = 'md',
  className,
}: {
  children: ReactNode;
  pendingLabel?: string;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} size={size} disabled={pending} className={className}>
      {pending ? (pendingLabel ?? 'Working…') : children}
    </Button>
  );
}

/**
 * Wraps a server action with result reporting. Every form in EduDesk
 * uses this, so success and failure read the same way everywhere.
 */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess = false,
  hideSuccess = false,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  children: ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  hideSuccess?: boolean;
}) {
  const [state, formAction] = useActionState(action, idle);
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.status === 'ok' && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);

  return (
    <form ref={ref} action={formAction} className={clsx('space-y-4', className)}>
      {children}
      {state.status === 'error' && <Notice tone="bad">{state.message}</Notice>}
      {state.status === 'ok' && !hideSuccess && (
        <Notice tone="good">
          <span className="font-medium">{state.message}</span>
          {state.detail && (
            <span className="mt-1.5 block font-mono text-[12px] break-all opacity-90">
              {state.detail}
            </span>
          )}
        </Notice>
      )}
    </form>
  );
}

/** Confirmation for a destructive or irreversible action (section 15). */
export function ConfirmForm({
  action,
  children,
  message,
  className,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  children: ReactNode;
  message: string;
  className?: string;
}) {
  const [state, formAction] = useActionState(action, idle);
  return (
    <form
      action={formAction}
      className={className}
      onSubmit={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    >
      {children}
      {state.status === 'error' && (
        <p className="mt-1.5 text-[12.5px] text-bad-700">{state.message}</p>
      )}
      {state.status === 'ok' && (
        <p className="mt-1.5 text-[12.5px] text-good-700">{state.message}</p>
      )}
    </form>
  );
}
