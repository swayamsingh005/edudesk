import Link from 'next/link';
import type { ReactNode } from 'react';
import { clsx } from 'clsx';
import { signOutAction } from '@/app/actions/auth';
import { Badge } from '@/components/ui';
import { NavLink, MobileNavLink } from '@/components/nav-link';

export interface NavItem {
  href: string;
  label: string;
  /** Short label for the phone tab bar. */
  short?: string;
}

function Wordmark({ onNavy = false }: { onNavy?: boolean }) {
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span
        className={clsx(
          'text-[17px] font-semibold tracking-tight',
          onNavy ? 'text-white' : 'text-navy-900',
        )}
      >
        EduDesk
      </span>
    </span>
  );
}

function SignOut({ onNavy = false }: { onNavy?: boolean }) {
  return (
    <form action={signOutAction}>
      <button
        type="submit"
        className={clsx(
          'rounded-[8px] px-2.5 py-1.5 text-[13px] font-medium transition-colors',
          onNavy ? 'text-navy-100 hover:bg-navy-800 hover:text-white' : 'text-muted hover:bg-line-soft',
        )}
      >
        Sign out
      </button>
    </form>
  );
}

/**
 * Desk shell: founder and owner work on a desktop or tablet, so the
 * navigation is a persistent left rail with the workspace named at the
 * top. Section 15 asks for exactly this split.
 */
export function DeskShell({
  nav,
  workspace,
  workspaceMeta,
  user,
  children,
  statusBadge,
}: {
  nav: NavItem[];
  workspace: string;
  workspaceMeta?: string;
  user: string;
  children: ReactNode;
  statusBadge?: ReactNode;
}) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="on-navy bg-navy-900 lg:sticky lg:top-0 lg:h-dvh lg:overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 lg:block">
          <div className="min-w-0">
            <Wordmark onNavy />
            <p className="mt-2 truncate text-[14px] font-medium text-white">{workspace}</p>
            {workspaceMeta && (
              <p className="truncate text-[12px] text-navy-100/70">{workspaceMeta}</p>
            )}
            {statusBadge && <div className="mt-2">{statusBadge}</div>}
          </div>
          <div className="lg:hidden">
            <SignOut onNavy />
          </div>
        </div>

        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 lg:mt-4 lg:flex-col lg:overflow-visible lg:px-3">
          {nav.map((item) => (
            <NavLink key={item.href} href={item.href} variant="rail">
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="hidden border-t border-navy-800 px-5 py-4 lg:block">
          <p className="truncate text-[12.5px] text-navy-100/80">{user}</p>
          <div className="mt-1 -ml-2.5">
            <SignOut onNavy />
          </div>
        </div>
      </aside>

      <main className="px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}

/**
 * Pocket shell: teachers mark attendance between classes and parents
 * check a result on the way home. Navigation sits at the bottom, within
 * thumb reach, and tap targets are generous.
 */
export function PocketShell({
  nav,
  workspace,
  user,
  children,
}: {
  nav: NavItem[];
  workspace: string;
  user: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-dvh pb-[76px]">
      <header className="on-navy sticky top-0 z-10 bg-navy-900 px-4 py-3">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold text-white">{workspace}</p>
            <p className="truncate text-[12px] text-navy-100/70">{user}</p>
          </div>
          <SignOut onNavy />
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-5">{children}</main>

      <nav className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-3xl">
          {nav.map((item) => (
            <MobileNavLink key={item.href} href={item.href}>
              {item.short ?? item.label}
            </MobileNavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}

/** Chrome for the public pages: the marketing site and sign-in. */
export function PublicShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link href="/">
            <Wordmark />
          </Link>
          <div className="flex items-center gap-4">
            <Badge tone="info">Built for coaching institutes in India</Badge>
            <Link
              href="/login"
              className="rounded-[8px] bg-navy-900 px-3.5 py-2 text-[14px] font-medium text-white hover:bg-navy-800"
            >
              Sign in
            </Link>
          </div>
        </div>
      </header>
      {children}
      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-[13px] text-muted sm:px-6">
          <p>EduDesk · Phase 1 development build</p>
          <Link href="/privacy" className="text-brand-600 hover:underline">
            How EduDesk handles student data
          </Link>
        </div>
      </footer>
    </div>
  );
}
