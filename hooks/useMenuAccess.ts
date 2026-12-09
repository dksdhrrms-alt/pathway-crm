'use client';

import { useSession } from 'next-auth/react';
import { useEffect, useState, useCallback } from 'react';
import { supabase, supabaseEnabled } from '@/lib/supabase';

// `archive` is everyone's own personal log — included in every role's
// default set so each user can always see their own activity history.
// Admin/CEO/etc. additionally get a user picker on the Archive page to
// view other people's archives (gated server-side / page-side, not here).
const ROLE_DEFAULTS: Record<string, Set<string>> = {
  administrative_manager: new Set(['home', 'accounts', 'contacts', 'opportunities', 'tasks', 'archive', 'rnd', 'trials', 'reports', 'insights', 'sales', 'sales_dashboard', 'inventory', 'directory', 'marketing', 'marketing_approver', 'admin']),
  admin: new Set(['home', 'accounts', 'contacts', 'opportunities', 'tasks', 'archive', 'rnd', 'trials', 'reports', 'insights', 'sales', 'sales_dashboard', 'inventory', 'directory', 'marketing', 'marketing_approver', 'admin']),
  ceo: new Set(['home', 'accounts', 'contacts', 'opportunities', 'tasks', 'archive', 'rnd', 'trials', 'reports', 'insights', 'sales', 'sales_dashboard', 'inventory', 'directory', 'marketing', 'marketing_approver', 'admin']),
  coo: new Set(['home', 'accounts', 'contacts', 'opportunities', 'tasks', 'archive', 'rnd', 'trials', 'reports', 'insights', 'sales', 'sales_dashboard', 'inventory', 'directory']),
  sales_director: new Set(['home', 'accounts', 'contacts', 'opportunities', 'tasks', 'archive', 'rnd', 'trials', 'reports', 'insights', 'sales', 'sales_dashboard', 'directory']),
  sales: new Set(['home', 'accounts', 'contacts', 'opportunities', 'tasks', 'archive', 'rnd', 'trials', 'directory']),
  marketing: new Set(['home', 'accounts', 'contacts', 'opportunities', 'tasks', 'archive', 'rnd', 'trials', 'reports', 'insights', 'marketing', 'directory']),
  // Technical Manager — same surface as marketing (R&D + Reports +
  // Insights) plus full CRM access. Not granted /admin or sales_dashboard
  // by default; can still be unlocked per-user via user_permissions.
  technical_manager: new Set(['home', 'accounts', 'contacts', 'opportunities', 'tasks', 'archive', 'rnd', 'trials', 'reports', 'insights', 'directory']),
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
    if (!userId || !supabaseEnabled) { setLoaded(true); return; }
    try {
      const { data } = await supabase.from('user_permissions').select('menu_item, permission').eq('user_id', userId);
      const map: Record<string, string> = {};
      data?.forEach((r) => {
        // Normalize: "Sales Dashboard" → "sales_dashboard", "Sales" → "sales"
        const key = r.menu_item.toLowerCase().replace(/ /g, '_');
        map[key] = r.permission;
      });
      setOverrides(map);
    } catch { /* */ }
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
