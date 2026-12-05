import type { ReactNode, ComponentProps } from 'react';
import { clsx } from 'clsx';

/* =====================================================================
   Shared presentational primitives.
   Deliberately small: a handful of components used everywhere beats a
   component library nobody reads.
   ===================================================================== */

export function Panel({
  children,
  className,
  title,
  description,
  actions,
}: {
  children?: ReactNode;
  className?: string;
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section
      className={clsx(
        'rounded-[12px] border border-line bg-surface shadow-[var(--shadow-card)]',
        className,
      )}
    >
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line-soft px-5 py-4">
          <div className="min-w-0">
            {title && <h2 className="text-[15px] font-semibold text-ink">{title}</h2>}
            {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

const buttonStyles: Record<ButtonVariant, string> = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 disabled:bg-brand-600/50',
  secondary: 'border border-line bg-surface text-ink hover:bg-canvas disabled:text-faint',
  ghost: 'text-brand-600 hover:bg-brand-50 disabled:text-faint',
  danger: 'border border-[color:var(--color-bad-700)]/30 bg-bad-50 text-bad-700 hover:bg-[#fde3e0]',
};

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  ...rest
}: ComponentProps<'button'> & { variant?: ButtonVariant; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <button
      {...rest}
      className={clsx(
        'inline-flex items-center justify-center gap-1.5 rounded-[8px] font-medium transition-colors disabled:cursor-not-allowed',
        size === 'sm' && 'px-2.5 py-1.5 text-[13px]',
        size === 'md' && 'px-3.5 py-2 text-[14px]',
        size === 'lg' && 'px-4 py-2.5 text-[15px]',
        buttonStyles[variant],
        className,
      )}
    />
  );
}

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={clsx('block', className)}>
      <span className="mb-1 block text-[13px] font-medium text-ink">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[12px] text-faint">{hint}</span>}
    </label>
  );
}

const controlClass =
  'w-full rounded-[8px] border border-line bg-surface px-3 py-2 text-[14px] text-ink placeholder:text-faint focus:border-brand-600 focus:outline-none focus-visible:outline-2 focus-visible:outline-brand-600';

export function Input({ className, ...rest }: ComponentProps<'input'>) {
  return <input {...rest} className={clsx(controlClass, className)} />;
}

export function Select({ className, ...rest }: ComponentProps<'select'>) {
  return <select {...rest} className={clsx(controlClass, 'pr-8', className)} />;
}

export function Textarea({ className, ...rest }: ComponentProps<'textarea'>) {
  return <textarea {...rest} className={clsx(controlClass, 'min-h-20', className)} />;
}

type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'info';

const toneStyles: Record<Tone, string> = {
  neutral: 'bg-line-soft text-muted',
  good: 'bg-good-50 text-good-700',
  warn: 'bg-warn-50 text-warn-700',
  bad: 'bg-bad-50 text-bad-700',
  info: 'bg-brand-50 text-brand-700',
};

export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={clsx(
        'inline-flex items-center rounded-full px-2 py-0.5 text-[12px] font-medium whitespace-nowrap',
        toneStyles[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Maps the database's status vocabulary to a tone, in one place. */
export function statusTone(status: string): Tone {
  switch (status) {
    case 'active':
    case 'paid':
    case 'published':
    case 'present':
    case 'converted':
    case 'final':
      return 'good';
    case 'pending_setup':
    case 'payment_overdue':
    case 'grace_period':
    case 'partially_paid':
    case 'pending':
    case 'leave':
    case 'review':
    case 'marks_entry':
      return 'warn';
    case 'suspended':
    case 'cancelled':
    case 'revoked':
    case 'absent':
    case 'lost':
      return 'bad';
    default:
      return 'neutral';
  }
}

export function StatTile({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: Tone;
}) {
  return (
    <div className="rounded-[12px] border border-line bg-surface px-4 py-3.5 shadow-[var(--shadow-card)]">
      <p className="text-[13px] text-muted">{label}</p>
      <p className={clsx('tnum mt-1 text-[22px] leading-tight font-semibold', tone === 'bad' && 'text-bad-700', tone === 'good' && 'text-good-700')}>
        {value}
      </p>
      {sub && <p className="mt-0.5 text-[12px] text-faint">{sub}</p>}
    </div>
  );
}

/** A table that stays readable on a phone by scrolling horizontally. */
export function TableWrap({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-full border-collapse text-[14px]">{children}</table>
    </div>
  );
}

export function Th({ children, className, align }: { children?: ReactNode; className?: string; align?: 'right' | 'center' }) {
  return (
    <th
      className={clsx(
        'border-b border-line bg-canvas px-4 py-2.5 text-[12.5px] font-semibold text-muted',
        align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left',
        className,
      )}
    >
      {children}
    </th>
  );
}

export function Td({ children, className, align }: { children?: ReactNode; className?: string; align?: 'right' | 'center' }) {
  return (
    <td
      className={clsx(
        'border-b border-line-soft px-4 py-2.5 align-middle',
        align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left',
        className,
      )}
    >
      {children}
    </td>
  );
}

/** An empty screen is an invitation to act, so it always names the act. */
export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="px-5 py-10 text-center">
      <p className="text-[15px] font-medium text-ink">{title}</p>
      {body && <p className="mx-auto mt-1 max-w-sm text-[13.5px] text-muted">{body}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function Notice({ tone = 'info', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <div
      className={clsx(
        'rounded-[8px] px-3.5 py-2.5 text-[13.5px]',
        tone === 'bad' && 'bg-bad-50 text-bad-700',
        tone === 'good' && 'bg-good-50 text-good-700',
        tone === 'warn' && 'bg-warn-50 text-warn-700',
        tone === 'info' && 'bg-brand-50 text-brand-700',
        tone === 'neutral' && 'bg-line-soft text-muted',
      )}
    >
      {children}
    </div>
  );
}

export function PageHead({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[20px] leading-tight font-semibold text-navy-900">{title}</h1>
        {description && <p className="mt-1 text-[14px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
