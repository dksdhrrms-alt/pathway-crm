'use client';

import { useSession } from 'next-auth/react';
import { useEffect, useState, useCallback } from 'react';

// Pattern-C refactor (2026-12-17): used to read user_permissions straight
// from the browser via the Supabase anon key. Now hits /api/me/permissions,
// which runs server-side with the service role key and uses the NextAuth
// session to resolve "me" — the anon key never needs to see this table.

// `archive` is everyone's own personal log — included in every role's
// default set so each user can always see their own activity history.
// Admin/CEO/etc. additionally get a user picker on the Archive page to
// view other people's archives (gated server-side / page-side, not here).
const ROLE_DEFAULTS: Record<string, Set<string>> = {
  administrative_manager: new Set(['home', 'accounts', 'contacts', 'opportunities', 'tasks', 'archive', 'rnd', 'trials', 'reports', 'insights', 'sales', 'sales_dashboard', 'inventory', 'directory', 'rnd_budget', 'marketing_budget', 'marketing', 'marketing_approver', 'admin']),
  admin: new Set(['home', 'accounts', 'contacts', 'opportunities', 'tasks', 'archive', 'rnd', 'trials', 'reports', 'insights', 'sales', 'sales_dashboard', 'inventory', 'directory', 'rnd_budget', 'marketing_budget', 'marketing', 'marketing_approver', 'admin']),
  ceo: new Set(['home', 'accounts', 'contacts', 'opportunities', 'tasks', 'archive', 'rnd', 'trials', 'reports', 'insights', 'sales', 'sales_dashboard', 'inventory', 'directory', 'rnd_budget', 'marketing_budget', 'marketing', 'marketing_approver', 'admin']),
  coo: new Set(['home', 'accounts', 'contacts', 'opportunities', 'tasks', 'archive', 'rnd', 'trials', 'reports', 'insights', 'sales', 'sales_dashboard', 'inventory', 'directory', 'rnd_budget', 'marketing_budget']),
  sales_director: new Set(['home', 'accounts', 'contacts', 'opportunities', 'tasks', 'archive', 'rnd', 'trials', 'reports', 'insights', 'sales', 'sales_dashboard', 'directory']),
  sales: new Set(['home', 'accounts', 'contacts', 'opportunities', 'tasks', 'archive', 'rnd', 'trials', 'directory']),
  marketing: new Set(['home', 'accounts', 'contacts', 'opportunities', 'tasks', 'archive', 'rnd', 'trials', 'reports', 'insights', 'marketing', 'directory', 'marketing_budget']),
  // Technical Manager — same surface as marketing (R&D + Reports +
  // Insights) plus full CRM access. Also gets R&D Budget by default
  // since the R&D budget is their operational responsibility.
  technical_manager: new Set(['home', 'accounts', 'contacts', 'opportunities', 'tasks', 'archive', 'rnd', 'trials', 'reports', 'insights', 'directory', 'rnd_budget']),
  // Intern — deliberately narrow. Accounts + Contacts only, plus
  // their own Archive (every role gets that). No Home/Dashboard,
  // no Opportunities/Tasks pipeline visibility, nothing further.
  // Admins can widen per-user via user_permissions.
  intern: new Set(['accounts', 'contacts', 'archive']),
};

const FULL_ACCESS = ['admin', 'administrative_manager', 'ceo'];

export function useMenuAccess() {
  const { data: session, status } = useSession();
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);

  const userId = (session?.user as { id?: string })?.id;
  const role = ((session?.user as { role?: string })?.role ?? '').toLowerCase().trim();

  const loadPerms = useCallback(async () => {
    if (!userId) { setLoaded(true); return; }
    try {
      const res = await fetch('/api/me/permissions', { cache: 'no-store' });
      if (res.ok) {
        const payload = (await res.json()) as {
          items?: { menu_item: string; permission: string }[];
        };
        const map: Record<string, string> = {};
        (payload.items ?? []).forEach((r) => {
          // Normalize: "Sales Dashboard" → "sales_dashboard", "Sales" → "sales"
          const key = r.menu_item.toLowerCase().replace(/ /g, '_');
          map[key] = r.permission;
        });
        setOverrides(map);
      }
    } catch { /* silent — hook has to fail open to 'role defaults' */ }
    setLoaded(true);
  }, [userId]);

  useEffect(() => {
    if (status === 'authenticated') loadPerms();
    else if (status === 'unauthenticated') setLoaded(true);
  }, [status, loadPerms]);

  const canAccess = useCallback((menuItem: string): boolean => {
    if (FULL_ACCESS.includes(role)) return true;
    if (!loaded) return false;
    const o = overrides[menuItem];
    if (o === 'allow') return true;
    if (o === 'deny') return false;
    return ROLE_DEFAULTS[role]?.has(menuItem) ?? false;
  }, [role, overrides, loaded]);

  return { canAccess, loaded };
}
