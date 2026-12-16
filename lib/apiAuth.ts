/**
 * API route auth helpers.
 *
 * Every /app/api/**\/route.ts handler that touches user data should start by
 * calling one of these helpers to resolve the caller's identity and role.
 * They replace the ad-hoc copies of `const session = await auth()` scattered
 * across existing routes with a single canonical check so we can evolve the
 * policy in one place (e.g. add MFA enforcement later).
 *
 * All helpers return a Next `Response` on failure that the route can simply
 * `return` straight through — no exceptions thrown.
 *
 * Added as part of the Pattern-C refactor (see DEMO_SETUP.md / SECURITY.md).
 */

import 'server-only';
import { NextResponse } from 'next/server';
import { auth } from '@/auth';

/** The role strings the CRM actually uses. Mirror of lib/users.ts UserRole. */
export type Role =
  | 'admin'
  | 'administrative_manager'
  | 'ceo'
  | 'sales_director'
  | 'sdm'
  | 'sales'
  | 'marketing'
  | 'rnd';

/** Roles with admin-tier authoring rights (manage users, announcements, etc.). */
export const ADMIN_ROLES: Role[] = ['admin', 'administrative_manager', 'ceo'];

/** Roles with any manager view (reports, team data). */
export const MANAGER_ROLES: Role[] = [
  'admin',
  'administrative_manager',
  'ceo',
  'sales_director',
];

export interface AuthedUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

/**
 * Resolve the current signed-in user.
 * Returns either `{ user }` or `{ response }` (401 if not signed in).
 *
 * Usage:
 *   const r = await requireUser();
 *   if ('response' in r) return r.response;
 *   const { user } = r;
 */
export async function requireUser(): Promise<
  { user: AuthedUser } | { response: NextResponse }
> {
  const session = await auth();
  const u = session?.user as
    | { id?: string; email?: string; name?: string; role?: string }
    | undefined;
  if (!u?.id) {
    return {
      response: NextResponse.json({ error: 'unauthenticated' }, { status: 401 }),
    };
  }
  return {
    user: {
      id: u.id,
      email: u.email || '',
      name: u.name || '',
      role: (u.role as Role) || 'sales',
    },
  };
}

/**
 * Like requireUser(), but also checks the caller's role is in `allowed`.
 * Returns 403 if signed in but wrong role.
 *
 * Usage:
 *   const r = await requireRole(ADMIN_ROLES);
 *   if ('response' in r) return r.response;
 *   const { user } = r;
 */
export async function requireRole(
  allowed: Role[]
): Promise<{ user: AuthedUser } | { response: NextResponse }> {
  const r = await requireUser();
  if ('response' in r) return r;
  if (!allowed.includes(r.user.role)) {
    return {
      response: NextResponse.json({ error: 'forbidden' }, { status: 403 }),
    };
  }
  return r;
}

/** Convenience: is the given role admin-tier? */
export function isAdmin(role: Role | string | undefined): boolean {
  return ADMIN_ROLES.includes(role as Role);
}

/** Convenience: is the given role manager-tier (admin OR sales_director)? */
export function isManager(role: Role | string | undefined): boolean {
  return MANAGER_ROLES.includes(role as Role);
}
