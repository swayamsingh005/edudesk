import { redirect } from 'next/navigation';
import { supabaseServer } from '@/lib/supabase/server';

export type InstituteRole = 'owner' | 'teacher' | 'parent';

export interface Membership {
  institute_id: string;
  institute_name: string;
  institute_code: string;
  slug: string;
  role: InstituteRole;
  status: string;
  institute_status: string;
  permissions: string[];
}

export interface Viewer {
  id: string;
  email: string | null;
  fullName: string;
  isFounder: boolean;
  memberships: Membership[];
}

/**
 * Resolves who the viewer is and what they may reach — from the database,
 * never from a cookie, a query parameter or a role the client claims.
 * The server decides; the client is only told the outcome.
 */
export async function getViewer(): Promise<Viewer | null> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const [{ data: profile }, { data: memberships }] = await Promise.all([
    supabase.from('profiles').select('full_name, email, is_founder').eq('id', user.id).maybeSingle(),
    supabase.rpc('my_memberships'),
  ]);

  return {
    id: user.id,
    email: profile?.email ?? user.email ?? null,
    fullName: profile?.full_name || (user.email ?? 'EduDesk user'),
    isFounder: Boolean(profile?.is_founder),
    memberships: (memberships ?? []) as Membership[],
  };
}

export async function requireViewer(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect('/login');
  return viewer;
}

export async function requireFounder(): Promise<Viewer> {
  const viewer = await requireViewer();
  if (!viewer.isFounder) redirect('/dashboard');
  return viewer;
}

/**
 * Confirms the viewer holds the given role at the given institute.
 * A failure here only sends the person somewhere sensible — the
 * database would refuse the data regardless.
 */
export async function requireMembership(
  instituteId: string,
  role: InstituteRole,
): Promise<{ viewer: Viewer; membership: Membership }> {
  const viewer = await requireViewer();
  const membership = viewer.memberships.find(
    (m) => m.institute_id === instituteId && m.role === role,
  );
  if (!membership) redirect('/dashboard');
  return { viewer, membership };
}

/** Where a person goes after signing in, based on verified memberships. */
export function landingPath(viewer: Viewer): string {
  if (viewer.isFounder) return '/founder';
  const order: InstituteRole[] = ['owner', 'teacher', 'parent'];
  for (const role of order) {
    const m = viewer.memberships.find((x) => x.role === role);
    if (m) return `/${role}/${m.institute_id}`;
  }
  return '/dashboard';
}

export function can(membership: Membership, permission: string): boolean {
  if (membership.permissions?.includes(permission)) return true;
  const defaults: Record<InstituteRole, string[]> = {
    owner: [
      'institute.manage', 'student.manage', 'teacher.manage', 'batch.manage', 'fee.manage',
      'finance.view', 'exam.manage', 'exam.publish', 'attendance.view', 'attendance.record',
      'website.manage', 'enquiry.manage', 'announcement.manage',
    ],
    teacher: ['attendance.record', 'marks.enter', 'remark.write', 'batch.view'],
    parent: ['child.view'],
  };
  return defaults[membership.role].includes(permission);
}
