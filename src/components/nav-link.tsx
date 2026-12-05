'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { clsx } from 'clsx';

function isActive(pathname: string, href: string): boolean {
  if (pathname === href) return true;
  // A section link stays active for its sub-pages, but the workspace
  // root must not light up for every page beneath it.
  const segments = href.split('/').filter(Boolean);
  if (segments.length <= 2) return false;
  return pathname.startsWith(`${href}/`);
}

export function NavLink({
  href,
  children,
  variant = 'rail',
}: {
  href: string;
  children: ReactNode;
  variant?: 'rail' | 'tab';
}) {
  const pathname = usePathname();
  const active = isActive(pathname, href);

  if (variant === 'tab') {
    return (
      <Link
        href={href}
        aria-current={active ? 'page' : undefined}
        className={clsx(
          'border-b-2 px-1 pb-2.5 text-[14px] font-medium whitespace-nowrap transition-colors',
          active
            ? 'border-brand-600 text-brand-700'
            : 'border-transparent text-muted hover:text-ink',
        )}
      >
        {children}
      </Link>
    );
  }

  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={clsx(
        'rounded-[8px] px-3 py-2 text-[14px] font-medium whitespace-nowrap transition-colors',
        active ? 'bg-navy-700 text-white' : 'text-navy-100/85 hover:bg-navy-800 hover:text-white',
      )}
    >
      {children}
    </Link>
  );
}

export function MobileNavLink({ href, children }: { href: string; children: ReactNode }) {
  const pathname = usePathname();
  const active = isActive(pathname, href);
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={clsx(
        'flex-1 px-1 py-3 text-center text-[12.5px] font-medium transition-colors',
        active ? 'text-brand-700' : 'text-muted',
      )}
    >
      <span
        className={clsx(
          'mx-auto mb-1 block h-0.5 w-7 rounded-full',
          active ? 'bg-brand-600' : 'bg-transparent',
        )}
      />
      {children}
    </Link>
  );
}
