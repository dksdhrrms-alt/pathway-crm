'use client';

import React, { useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useCRM } from '@/lib/CRMContext';
import { useUsers } from '@/lib/UserContext';
import { AppUser, UserRole, UserStatus, getRoleLabel } from '@/lib/users';
import { MENU_ITEMS, MenuItem, menuItemToKey, getUserPerms, saveUserPerms, getUserDataVisibility, saveUserDataVisibility, PermState } from '@/lib/permissions';
import TopBar from '@/app/components/TopBar';
import Toast from '@/app/components/Toast';
import TrialsAdminPanel from '@/app/components/TrialsAdminPanel';
import { formatPhone } from '@/lib/phone';
import Link from 'next/link';

const TODAY = new Date().toISOString().split('T')[0];

const ASSIGNABLE_ROLES: UserRole[] = ['administrative_manager', 'admin', 'ceo', 'sales_director', 'coo', 'sales', 'marketing', 'technical_manager', 'intern'];

function formatCurrency(n: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);
}

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function getInitials(name: string): string {
  return name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2);
}

type StatusFilter = 'all' | 'pending' | 'active' | 'inactive';

const statusBadge: Record<UserStatus, { label: string; className: string }> = {
  active: { label: 'Active', className: 'bg-green-100 text-green-700' },
  pending: { label: 'Pending', className: 'bg-amber-100 text-amber-700' },
  inactive: { label: 'Inactive', className: 'bg-gray-100 text-gray-500' },
};

const roleColors: Record<string, string> = {
  administrative_manager: 'bg-green-100 text-green-800',
  admin: 'bg-blue-100 text-blue-800',
  ceo: 'bg-indigo-100 text-indigo-800',
  sales_director: 'bg-purple-100 text-purple-800',
  coo: 'bg-violet-100 text-violet-800',
  sales: 'bg-sky-100 text-sky-700',
  marketing: 'bg-amber-100 text-amber-700',
  technical_manager: 'bg-cyan-100 text-cyan-800',
  intern: 'bg-stone-100 text-stone-700',
};

export default function AdminPage() {
  const { data: session } = useSession();
  const currentUserId = session?.user?.id ?? '';

  const { opportunities, tasks, activities, accounts, saleRecords } = useCRM();
  const { users: allUsers, updateUserById } = useUsers();

  const [activeTab, setActiveTab] = useState<'overview' | 'users' | 'permissions' | 'health' | 'trials'>('overview');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [toast, setToast] = useState<string | null>(null);

  // Two-step confirm + completion-hide for destructive maintenance actions.
  // The cards are visible by default; clicking the primary button flips into
  // a confirm-state with a red "Yes, do it" button. After a successful API
  // response we hide the card so it can't be re-fired by accident.
  const [seeding, setSeeding] = useState(false);
  const [seedConfirm, setSeedConfirm] = useState(false);
  const [seedDone, setSeedDone] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [migrateConfirm, setMigrateConfirm] = useState(false);
  const [migrateDone, setMigrateDone] = useState(false);

  const totalOpenDeals = opportunities.filter((o) => o.stage !== 'Won' && o.stage !== 'Stalled or Lost').length;
  const totalPipeline = opportunities.filter((o) => o.stage !== 'Won' && o.stage !== 'Stalled or Lost').reduce((s, o) => s + o.amount, 0);
  const totalOverdue = tasks.filter((t) => t.status === 'Open' && t.dueDate < TODAY).length;

  const repStats = useMemo(
    () =>
      allUsers.map((user) => {
        const userOpps = opportunities.filter((o) => o.ownerId === user.id);
        const userTasks = tasks.filter((t) => t.ownerId === user.id);
        const userActs = activities.filter((a) => a.ownerId === user.id);
        const openDeals = userOpps.filter((o) => o.stage !== 'Won' && o.stage !== 'Stalled or Lost').length;
        const pipelineValue = userOpps.filter((o) => o.stage !== 'Won' && o.stage !== 'Stalled or Lost').reduce((s, o) => s + o.amount, 0);
        const openTaskCount = userTasks.filter((t) => t.status === 'Open').length;
        const overdueTaskCount = userTasks.filter((t) => t.status === 'Open' && t.dueDate < TODAY).length;
        const sortedActs = [...userActs].sort((a, b) => b.date.localeCompare(a.date));
        const lastActivity = sortedActs.length > 0 ? sortedActs[0].date : null;
        // lastLoginAt: ISO timestamp from users.last_login_at, stamped by auth.ts
        // on every successful sign-in. May be null for users who haven't logged
        // in since the column was introduced.
        const lastLoginAt = (user as { lastLoginAt?: string | null }).lastLoginAt ?? null;
        // lastSeenAt: 60s heartbeat from /api/me/seen — true presence
        // signal (browsing/clicking) rather than the credentials-only
        // sign-in moment. Empty until the user opens the CRM after
        // this column was introduced.
        const lastSeenAt = (user as { lastSeenAt?: string | null }).lastSeenAt ?? null;
        return { user, openDeals, pipelineValue, openTaskCount, overdueTaskCount, lastActivity, lastLoginAt, lastSeenAt };
      }),
    [allUsers, opportunities, tasks, activities]
  );

  const pendingCount = allUsers.filter((u) => u.status === 'pending').length;

  // Sales records whose account name doesn't match any CRM Account
  const orphanSalesAccounts = useMemo(() => {
    const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.,'"&()]/g, '');
    const acctSet = new Set(accounts.map((a) => norm(a.name)));
    const acctNorms = accounts.map((a) => ({ id: a.id, name: a.name, n: norm(a.name) }));
    const map = new Map<string, { name: string; recordCount: number; totalAmount: number; lastDate: string; suggestion: string | null }>();
    for (const r of saleRecords) {
      const raw = (r.accountName || '').trim();
      if (!raw) continue;
      const n = norm(raw);
      if (acctSet.has(n)) continue;
      // Fuzzy suggestion: find an account whose normalized name shares the longest prefix
      let suggestion: string | null = null;
      let bestLen = 0;
      for (const a of acctNorms) {
        if (n.includes(a.n) || a.n.includes(n)) {
          const overlap = Math.min(n.length, a.n.length);
          if (overlap > bestLen && overlap >= 4) { bestLen = overlap; suggestion = a.name; }
        }
      }
      const existing = map.get(n);
      if (existing) {
        existing.recordCount += 1;
        existing.totalAmount += r.amount || 0;
        if (r.date > existing.lastDate) existing.lastDate = r.date;
      } else {
        map.set(n, { name: raw, recordCount: 1, totalAmount: r.amount || 0, lastDate: r.date || '', suggestion });
      }
    }
    return [...map.values()].sort((a, b) => b.totalAmount - a.totalAmount);
  }, [saleRecords, accounts]);

  const orphanCount = orphanSalesAccounts.length;
  const orphanTotalAmount = orphanSalesAccounts.reduce((s, o) => s + o.totalAmount, 0);
  const orphanRecordCount = orphanSalesAccounts.reduce((s, o) => s + o.recordCount, 0);

  const filteredUsers = useMemo(() => {
    if (statusFilter === 'all') return allUsers;
    return allUsers.filter((u) => u.status === statusFilter);
  }, [allUsers, statusFilter]);

  function handleRoleChange(userId: string, newRole: UserRole, userName: string) {
    updateUserById(userId, { role: newRole });
    setToast(`${userName}'s role updated to ${getRoleLabel(newRole)}`);
  }

  function handleStatusChange(userId: string, newStatus: UserStatus) {
    updateUserById(userId, { status: newStatus });
  }

  const [showDeleteUser, setShowDeleteUser] = useState<{ id: string; name: string } | null>(null);
  const [showCreateUser, setShowCreateUser] = useState(false);

  async function handleRemoveUser(userId: string, userName: string) {
    setShowDeleteUser({ id: userId, name: userName });
  }

  async function confirmDeleteUser() {
    if (!showDeleteUser) return;
    try {
      const { dbDeleteUser } = await import('@/lib/db');
      await dbDeleteUser(showDeleteUser.id);
      // Also remove from context
      updateUserById(showDeleteUser.id, { status: 'inactive' });
      // Force remove from local state
      setToast(`${showDeleteUser.name} has been permanently deleted`);
    } catch { setToast('Failed to delete user'); }
    setShowDeleteUser(null);
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-slate-950">
      <TopBar />
      <main className="pt-16 px-6 pb-10">
        <div className="max-w-7xl mx-auto">
          <div className="mt-6 mb-6">
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Admin Panel</h1>
              <span className="text-xs px-2 py-0.5 rounded-full font-semibold text-white bg-purple-600">Admin</span>
            </div>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
              Pathway Intermediates Americas · Signed in as {session?.user?.name}
            </p>
          </div>

          {/* Seed Database (destructive: two-step confirm + hide on success) */}
          {!seedDone && (
            <div className="mb-6 bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-gray-100">Seed Database</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">Populate Supabase with demo data (only works if tables are empty)</p>
                </div>
                {!seedConfirm ? (
                  <button
                    onClick={() => setSeedConfirm(true)}
                    className="shrink-0 px-4 py-2 text-sm font-medium text-white rounded-lg hover:opacity-90 transition-opacity"
                    style={{ backgroundColor: 'var(--brand)' }}
                  >
                    Seed Database
                  </button>
                ) : (
                  <div className="flex gap-2 shrink-0">
                    <button
                      onClick={() => setSeedConfirm(false)}
                      disabled={seeding}
                      className="px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-slate-800 rounded-lg hover:bg-gray-200 dark:hover:bg-slate-700 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={async () => {
                        setSeeding(true);
                        try {
                          const res = await fetch('/api/seed', { method: 'POST' });
                          const data = await res.json();
                          setToast(data.message || 'Seed complete.');
                          if (res.ok) setSeedDone(true);
                        } catch {
                          setToast('Failed to seed database.');
                        } finally {
                          setSeeding(false);
                          setSeedConfirm(false);
                        }
                      }}
                      disabled={seeding}
                      className="px-3 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {seeding ? 'Seeding...' : 'Yes, seed now'}
                    </button>
                  </div>
                )}
              </div>
              {seedConfirm && !seeding && (
                <p className="mt-3 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  ⚠️ This inserts demo records into Supabase. Safe only on empty tables — there is no automatic rollback.
                </p>
              )}
            </div>
          )}

          {/* Migrate Passwords (one-time: two-step confirm + hide on success) */}
          {!migrateDone && (
            <div className="mb-6 bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-gray-100">Secure Passwords</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">Hash all plain-text passwords with bcrypt (one-time migration)</p>
                </div>
                {!migrateConfirm ? (
                  <button
                    onClick={() => setMigrateConfirm(true)}
                    className="shrink-0 px-4 py-2 text-sm font-medium border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-gray-200 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-800/60"
                  >
                    Migrate Passwords
                  </button>
                ) : (
                  <div className="flex gap-2 shrink-0">
                    <button
                      onClick={() => setMigrateConfirm(false)}
                      disabled={migrating}
                      className="px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-slate-800 rounded-lg hover:bg-gray-200 dark:hover:bg-slate-700 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={async () => {
                        setMigrating(true);
                        try {
                          const res = await fetch('/api/admin/migrate-passwords', { method: 'POST' });
                          const data = await res.json();
                          setToast(data.message || data.error || 'Migration finished.');
                          if (res.ok) setMigrateDone(true);
                        } catch {
                          setToast('Migration failed.');
                        } finally {
                          setMigrating(false);
                          setMigrateConfirm(false);
                        }
                      }}
                      disabled={migrating}
                      className="px-3 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {migrating ? 'Migrating...' : 'Yes, migrate now'}
                    </button>
                  </div>
                )}
              </div>
              {migrateConfirm && !migrating && (
                <p className="mt-3 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  ⚠️ This re-hashes any plain-text passwords still in the users table. It&rsquo;s a one-time job — running it twice is harmless but pointless.
                </p>
              )}
            </div>
          )}

          {/* Tabs */}
          <div className="flex gap-1 mb-6 bg-gray-100 dark:bg-slate-800 p-1 rounded-xl w-fit">
            <button
              onClick={() => setActiveTab('overview')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                activeTab === 'overview' ? 'bg-white dark:bg-slate-900 text-gray-900 dark:text-gray-100 shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
              }`}
            >
              Team Overview
            </button>
            <button
              onClick={() => setActiveTab('users')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${
                activeTab === 'users' ? 'bg-white dark:bg-slate-900 text-gray-900 dark:text-gray-100 shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
              }`}
            >
              User Management
              {pendingCount > 0 && (
                <span className="bg-red-500 text-white text-xs font-bold px-1.5 py-0.5 rounded-full min-w-[20px] text-center">
                  {pendingCount}
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveTab('permissions')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                activeTab === 'permissions' ? 'bg-white dark:bg-slate-900 text-gray-900 dark:text-gray-100 shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
              }`}
            >
              User Permissions
            </button>
            {/* Product Library tab was removed — moved to /admin-marketing.
                Marketing editors upload/edit there under an approval flow
                before changes appear in the public Products menu. */}
            <button
              onClick={() => setActiveTab('trials')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                activeTab === 'trials' ? 'bg-white dark:bg-slate-900 text-gray-900 dark:text-gray-100 shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
              }`}
            >
              Trials
            </button>
            <button
              onClick={() => setActiveTab('health')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${
                activeTab === 'health' ? 'bg-white dark:bg-slate-900 text-gray-900 dark:text-gray-100 shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
              }`}
            >
              Data Health
              {orphanCount > 0 && (
                <span className="bg-amber-500 text-white text-xs font-bold px-1.5 py-0.5 rounded-full min-w-[20px] text-center">
                  {orphanCount}
                </span>
              )}
            </button>
            {/* Announcements lives at its own route (/admin/announcements)
                — see app/admin/announcements/page.tsx. Keeping it out of
                the local tab state means the (much larger) admin page
                doesn't have to grow another panel and the navigation
                still feels native. */}
            <Link
              href="/admin/announcements"
              className="px-4 py-2 rounded-lg text-sm font-medium transition-all text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 inline-flex items-center gap-1"
            >
              Announcements
              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </Link>
          </div>

          {activeTab === 'overview' && (
            <>
              {/* Company totals */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
                <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm p-5">
                  <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Total Open Deals</p>
                  <p className="text-3xl font-bold text-gray-900 dark:text-gray-100 mt-1">{totalOpenDeals}</p>
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Across all reps</p>
                </div>
                <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm p-5">
                  <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Total Pipeline</p>
                  <p className="text-3xl font-bold mt-1" style={{ color: 'var(--brand)' }}><span className="dark:!text-emerald-400">{formatCurrency(totalPipeline)}</span></p>
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Sum of open deal values</p>
                </div>
                <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm p-5">
                  <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Overdue Tasks</p>
                  <p className={`text-3xl font-bold mt-1 ${totalOverdue > 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-gray-100'}`}>{totalOverdue}</p>
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Past due, still open</p>
                </div>
              </div>

              {/* Team table */}
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm overflow-hidden">
                <div className="px-6 py-4 border-b border-gray-100 dark:border-slate-800">
                  <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Team Overview</h2>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{allUsers.length} users</p>
                </div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 dark:border-slate-800 bg-gray-50 dark:bg-slate-800/50">
                      <th className="text-left px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide">User</th>
                      <th className="text-left px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide">Role</th>
                      <th className="text-right px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide">Open Deals</th>
                      <th className="text-right px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide">Pipeline Value</th>
                      <th className="text-right px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide">Open Tasks</th>
                      <th className="text-right px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide">Overdue</th>
                      <th className="text-left px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide">Last Activity</th>
                      <th className="text-left px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide" title="Heartbeat updated every ~60s while the user has the CRM tab open. Best signal that someone is actively using the system. Empty until they open the CRM after this column was introduced.">Last Active</th>
                      <th className="text-left px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide" title="Timestamp of the user's last sign-in event. Active sessions do NOT update this — only a fresh login does.">Last Login</th>
                    </tr>
                  </thead>
                  <tbody>
                    {repStats.map(({ user, openDeals, pipelineValue, overdueTaskCount, openTaskCount, lastActivity, lastLoginAt, lastSeenAt }) => {
                      const isCurrentUser = user.id === currentUserId;
                      return (
                        <tr key={user.id} className={`border-b border-gray-50 dark:border-slate-800 transition-colors ${isCurrentUser ? 'bg-green-50/40 dark:bg-green-900/20' : 'hover:bg-gray-50/60 dark:hover:bg-slate-800/60'}`}>
                          <td className="px-5 py-4">
                            <div className="flex items-center gap-3">
                              <div
                                className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-semibold flex-shrink-0 overflow-hidden"
                                style={{ backgroundColor: user.profilePhoto ? 'transparent' : 'var(--brand)' }}
                              >
                                {user.profilePhoto ? (
                                  <img src={user.profilePhoto} alt={user.name} width={32} height={32} loading="lazy" decoding="async" className="w-8 h-8 object-cover" />
                                ) : (
                                  getInitials(user.name)
                                )}
                              </div>
                              <div>
                                <p className="font-medium text-gray-900 dark:text-gray-100">
                                  {user.name}
                                  {isCurrentUser && <span className="ml-1.5 text-xs text-gray-400 dark:text-gray-500">(you)</span>}
                                </p>
                                <p className="text-xs text-gray-400 dark:text-gray-500">{user.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-5 py-4">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${roleColors[user.role] ?? 'bg-gray-100 text-gray-600'}`}>
                              {getRoleLabel(user.role)}
                            </span>
                          </td>
                          <td className="px-5 py-4 text-right">
                            <span className={`font-semibold ${openDeals > 0 ? 'text-gray-900 dark:text-gray-100' : 'text-gray-400 dark:text-gray-500'}`}>{openDeals}</span>
                          </td>
                          <td className="px-5 py-4 text-right">
                            <span className="font-medium" style={{ color: pipelineValue > 0 ? 'var(--brand)' : '#9ca3af' }}>
                              <span className={pipelineValue > 0 ? 'dark:!text-emerald-400' : 'dark:!text-gray-500'}>{pipelineValue > 0 ? formatCurrency(pipelineValue) : '—'}</span>
                            </span>
                          </td>
                          <td className="px-5 py-4 text-right text-gray-600 dark:text-gray-300">{openTaskCount}</td>
                          <td className="px-5 py-4 text-right">
                            <span className={`font-medium ${overdueTaskCount > 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-400 dark:text-gray-500'}`}>
                              {overdueTaskCount > 0 ? overdueTaskCount : '—'}
                            </span>
                          </td>
                          <td className="px-5 py-4 text-gray-500 dark:text-gray-400">{formatDate(lastActivity)}</td>
                          <td className="px-5 py-4 text-gray-500 dark:text-gray-400">
                            {lastSeenAt ? (() => {
                              // Tiered relative-time. <2min = green
                              // "Online now" pip; otherwise counts up to
                              // weeks before falling back to a date so the
                              // column reads like "is this rep around right
                              // now?" rather than just a stamp.
                              const d = new Date(lastSeenAt);
                              const seconds = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
                              let label: string;
                              let online = false;
                              if (seconds < 120) { label = 'Online now'; online = true; }
                              else if (seconds < 3600) label = `${Math.floor(seconds / 60)}m ago`;
                              else if (seconds < 86400) label = `${Math.floor(seconds / 3600)}h ago`;
                              else if (seconds < 86400 * 7) label = `${Math.floor(seconds / 86400)}d ago`;
                              else label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                              return (
                                <span title={d.toISOString()} className="inline-flex items-center gap-1.5">
                                  {online && <span className="w-2 h-2 rounded-full bg-emerald-500" aria-hidden />}
                                  <span className={online ? 'text-emerald-600 dark:text-emerald-400 font-medium' : ''}>{label}</span>
                                </span>
                              );
                            })() : (
                              <span className="text-gray-400 dark:text-gray-500 italic">never</span>
                            )}
                          </td>
                          <td className="px-5 py-4 text-gray-500 dark:text-gray-400">
                            {lastLoginAt ? (() => {
                              const d = new Date(lastLoginAt);
                              const days = Math.floor((Date.now() - d.getTime()) / 86400000);
                              const dateLabel = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                              const ago = days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days}d ago`;
                              return (
                                <span title={d.toISOString()}>
                                  <span className={days >= 30 ? 'text-amber-600 dark:text-amber-400 font-medium' : ''}>{dateLabel}</span>
                                  <span className="text-xs text-gray-400 dark:text-gray-500 ml-1">({ago})</span>
                                </span>
                              );
                            })() : (
                              <span className="text-gray-400 dark:text-gray-500 italic">never</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {activeTab === 'users' && (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm overflow-hidden">
              <div className="px-6 py-4 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">User Management</h2>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{allUsers.length} users</p>
                </div>
                <button onClick={() => setShowCreateUser(true)} className="px-4 py-2 text-sm font-medium text-white rounded-lg hover:opacity-90" style={{ backgroundColor: 'var(--brand)' }}>
                  + Create User
                </button>
              </div>

              {/* Status filter tabs */}
              <div className="flex gap-1 px-4 py-3 border-b border-gray-100 dark:border-slate-800 bg-gray-50 dark:bg-slate-800/50">
                {(['all', 'pending', 'active', 'inactive'] as StatusFilter[]).map((f) => {
                  const count = f === 'all' ? allUsers.length : allUsers.filter((u) => u.status === f).length;
                  return (
                    <button
                      key={f}
                      onClick={() => setStatusFilter(f)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 ${
                        statusFilter === f ? 'bg-white dark:bg-slate-900 text-gray-900 dark:text-gray-100 shadow-sm border border-gray-200 dark:border-slate-700' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
                      }`}
                    >
                      {f.charAt(0).toUpperCase() + f.slice(1)}
                      {f === 'pending' && count > 0 ? (
                        <span className="bg-red-500 text-white text-xs font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center leading-none">
                          {count}
                        </span>
                      ) : (
                        <span className="text-gray-400 dark:text-gray-500 text-xs">({count})</span>
                      )}
                    </button>
                  );
                })}
              </div>

              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 dark:border-slate-800 bg-gray-50 dark:bg-slate-800/50">
                    <th className="text-left px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide">User</th>
                    <th className="text-left px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide">Phone</th>
                    <th className="text-left px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide">Team</th>
                    <th className="text-left px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide">Role</th>
                    <th className="text-left px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide">Status</th>
                    <th className="text-center px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide" title="Weekday morning brief email">Daily Brief</th>
                    <th className="text-right px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((user) => {
                    const isCurrentUser = user.id === currentUserId;
                    const badge = statusBadge[user.status];
                    return (
                      <tr key={user.id} className="border-b border-gray-50 dark:border-slate-800 hover:bg-gray-50/60 dark:hover:bg-slate-800/60 transition-colors">
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-3">
                            <div
                              className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-semibold flex-shrink-0 overflow-hidden"
                              style={{ backgroundColor: user.profilePhoto ? 'transparent' : 'var(--brand)' }}
                            >
                              {user.profilePhoto ? (
                                <img src={user.profilePhoto} alt={user.name} width={36} height={36} loading="lazy" decoding="async" className="w-9 h-9 object-cover" />
                              ) : (
                                getInitials(user.name)
                              )}
                            </div>
                            <div>
                              <p className="font-medium text-gray-900 dark:text-gray-100">
                                {user.name}
                                {isCurrentUser && <span className="ml-1.5 text-xs text-gray-400 dark:text-gray-500">(you)</span>}
                              </p>
                              <p className="text-xs text-gray-400 dark:text-gray-500">{user.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-4 text-gray-500 dark:text-gray-400 text-xs">{user.phone || '—'}</td>
                        <td className="px-5 py-4">
                          <select value={(user as { team?: string }).team || ''} onChange={async (e) => {
                            const newTeam = e.target.value;
                            updateUserById(user.id, { team: newTeam } as Partial<Pick<import('@/lib/users').AppUser, 'role' | 'status' | 'name' | 'phone' | 'profilePhoto'>>);
                            // Pattern-C refactor: used to UPDATE users directly from
                            // the browser via the Supabase anon key. Now goes through
                            // /api/db/users (service role, session-gated).
                            try {
                              const res = await fetch('/api/db/users', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                  action: 'update',
                                  patch: { team: newTeam },
                                  filters: [{ col: 'id', op: 'eq', val: user.id }],
                                  returning: false,
                                }),
                              });
                              if (!res.ok) throw new Error(`update failed ${res.status}`);
                              setToast(`${user.name}'s team updated`);
                            } catch { setToast('Failed to update team'); }
                          }} className="text-xs border border-gray-200 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-green-500 bg-white">
                            <option value="">— No team —</option>
                            <option value="monogastrics">Monogastrics</option>
                            <option value="swine">↳ Swine</option>
                            <option value="ruminants">Ruminants</option>
                            <option value="latam">LATAM</option>
                            <option value="familyb2b">Family / B2B</option>
                            <option value="marketing">Marketing</option>
                            <option value="management">Management</option>
                          </select>
                        </td>
                        <td className="px-5 py-4">
                          <select
                            value={user.role}
                            onChange={(e) => handleRoleChange(user.id, e.target.value as UserRole, user.name)}
                            disabled={isCurrentUser}
                            className="text-xs border border-gray-200 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-green-500 disabled:opacity-50 disabled:cursor-not-allowed bg-white"
                          >
                            {ASSIGNABLE_ROLES.map((r) => (
                              <option key={r} value={r}>{getRoleLabel(r)}</option>
                            ))}
                          </select>
                        </td>
                        <td className="px-5 py-4">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${badge.className}`}>
                            {badge.label}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-center">
                          <input
                            type="checkbox"
                            checked={!!(user as { dailyEmail?: boolean }).dailyEmail}
                            onChange={(e) => updateUserById(user.id, { dailyEmail: e.target.checked } as Partial<AppUser>)}
                            className="rounded border-gray-300 dark:border-slate-600 cursor-pointer"
                            title="Send this user the weekday morning brief email"
                          />
                        </td>
                        <td className="px-5 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            {user.status === 'pending' && (
                              <button
                                onClick={() => handleStatusChange(user.id, 'active')}
                                className="text-xs px-2.5 py-1 rounded-lg bg-green-100 text-green-700 font-medium hover:bg-green-200 transition-colors"
                              >
                                Activate
                              </button>
                            )}
                            {user.status === 'active' && !isCurrentUser && (
                              <button
                                onClick={() => handleStatusChange(user.id, 'inactive')}
                                className="text-xs px-2.5 py-1 rounded-lg bg-gray-100 text-gray-600 font-medium hover:bg-gray-200 transition-colors"
                              >
                                Deactivate
                              </button>
                            )}
                            {user.status === 'inactive' && (
                              <button
                                onClick={() => handleStatusChange(user.id, 'active')}
                                className="text-xs px-2.5 py-1 rounded-lg bg-green-100 text-green-700 font-medium hover:bg-green-200 transition-colors"
                              >
                                Reactivate
                              </button>
                            )}
                            {!isCurrentUser && (
                              <button
                                onClick={() => handleRemoveUser(user.id, user.name)}
                                className="text-xs px-2.5 py-1 rounded-lg bg-red-50 text-red-600 font-medium hover:bg-red-100 transition-colors"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredUsers.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-sm text-gray-400 dark:text-gray-500">
                        No users match this filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'permissions' && (
            <UserPermissionsPanel users={allUsers} onSave={(msg) => setToast(msg)} />
          )}

          {/* Product Library panel moved to /admin-marketing route */}

          {activeTab === 'trials' && <TrialsAdminPanel />}

          {activeTab === 'health' && (
            <div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm p-5">
                  <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Orphan Account Names</p>
                  <p className={`text-3xl font-bold mt-1 ${orphanCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-gray-900 dark:text-gray-100'}`}>{orphanCount}</p>
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">In sales data but not in CRM</p>
                </div>
                <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm p-5">
                  <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Sales Records Affected</p>
                  <p className="text-3xl font-bold text-gray-900 dark:text-gray-100 mt-1">{orphanRecordCount.toLocaleString()}</p>
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Of {saleRecords.length.toLocaleString()} total</p>
                </div>
                <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm p-5">
                  <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Unattributed Revenue</p>
                  <p className="text-3xl font-bold mt-1" style={{ color: orphanTotalAmount > 0 ? '#b45309' : 'var(--brand)' }}><span className={orphanTotalAmount > 0 ? 'dark:!text-amber-400' : 'dark:!text-emerald-400'}>{formatCurrency(orphanTotalAmount)}</span></p>
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Not linked to any account</p>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm overflow-hidden">
                <div className="px-6 py-4 border-b border-gray-100 dark:border-slate-800">
                  <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Sales Data Without CRM Account</h2>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    {orphanCount === 0
                      ? 'All sales records are linked to a CRM Account. ✓'
                      : `${orphanCount} unique account name${orphanCount > 1 ? 's' : ''} in sales data have no matching CRM Account. Create the missing accounts to attribute their revenue properly.`}
                  </p>
                </div>
                {orphanCount > 0 ? (
                  <div className="overflow-x-auto" style={{ maxHeight: 600 }}>
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-gray-50 dark:bg-slate-800/50">
                        <tr className="border-b border-gray-100 dark:border-slate-800">
                          <th className="text-left px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide">Account Name (from Sales)</th>
                          <th className="text-right px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide">Records</th>
                          <th className="text-right px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide">Total Revenue</th>
                          <th className="text-left px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide">Last Sale</th>
                          <th className="text-left px-5 py-3 font-medium text-gray-500 dark:text-gray-400 uppercase text-xs tracking-wide">Possible Match?</th>
                        </tr>
                      </thead>
                      <tbody>
                        {orphanSalesAccounts.map((o, i) => (
                          <tr key={i} className="border-b border-gray-50 dark:border-slate-800 hover:bg-amber-50/30 dark:hover:bg-amber-900/10 transition-colors">
                            <td className="px-5 py-3">
                              <p className="font-medium text-gray-900 dark:text-gray-100">{o.name}</p>
                            </td>
                            <td className="px-5 py-3 text-right text-gray-700 dark:text-gray-200 font-medium">{o.recordCount.toLocaleString()}</td>
                            <td className="px-5 py-3 text-right font-semibold" style={{ color: 'var(--brand)' }}><span className="dark:!text-emerald-400">{formatCurrency(o.totalAmount)}</span></td>
                            <td className="px-5 py-3 text-sm text-gray-500 dark:text-gray-400">{formatDate(o.lastDate)}</td>
                            <td className="px-5 py-3">
                              {o.suggestion ? (
                                <span className="text-xs">
                                  <span className="text-gray-400 dark:text-gray-500">Did you mean </span>
                                  <span className="font-medium text-blue-700 dark:text-blue-400">{o.suggestion}</span>
                                  <span className="text-gray-400 dark:text-gray-500">?</span>
                                </span>
                              ) : (
                                <span className="text-xs text-gray-400 dark:text-gray-500">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="px-6 py-12 text-center">
                    <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-green-100 dark:bg-green-900/30 mb-3">
                      <svg className="w-6 h-6 text-green-600 dark:text-green-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                    </div>
                    <p className="text-sm font-medium text-gray-900 dark:text-gray-100">All clear!</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Every sales record is linked to a known CRM Account.</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Delete User Confirmation */}
      {showDeleteUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 rounded-xl shadow-2xl w-full max-w-sm mx-4 p-6">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-2">Delete User Permanently</h2>
            <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">Are you sure you want to permanently delete <strong>{showDeleteUser.name}</strong>? This will remove their account from the system completely. This action cannot be undone.</p>
            <div className="flex justify-end gap-3">
              <button onClick={() => setShowDeleteUser(null)} className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-slate-800 rounded-lg hover:bg-gray-200 dark:hover:bg-slate-700">Cancel</button>
              <button onClick={confirmDeleteUser} className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700">Delete Permanently</button>
            </div>
          </div>
        </div>
      )}

      {/* Create User Modal */}
      {showCreateUser && (
        <CreateUserModal onClose={() => setShowCreateUser(false)} onCreated={(name) => { setShowCreateUser(false); setToast(`${name} account created successfully`); }} />
      )}

      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </div>
  );
}

// ── User Permissions Panel ──────────────────────────────────────────────────

function UserPermissionsPanel({ users, onSave }: { users: import('@/lib/users').AppUser[]; onSave: (msg: string) => void }) {
  const [search, setSearch] = useState('');
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [userPerms, setUserPerms] = useState(() => getUserPerms());
  const [dataVis, setDataVis] = useState(() => getUserDataVisibility());

  const filteredUsers = users.filter((u) =>
    !search || u.name.toLowerCase().includes(search.toLowerCase()) || u.email.toLowerCase().includes(search.toLowerCase())
  );

  function cyclePerm(userId: string, menu: string) {
    const current = userPerms[userId]?.[menu] ?? 'default';
    const next: PermState = current === 'default' ? 'allow' : current === 'allow' ? 'deny' : 'default';
    setUserPerms((prev) => ({
      ...prev,
      [userId]: { ...(prev[userId] ?? {}), [menu]: next },
    }));
  }

  async function saveForUser(userId: string, userName: string) {
    console.log('SAVE CLICKED - userId:', userId, 'perms:', JSON.stringify(userPerms[userId]));
    // Save to localStorage as backup
    saveUserPerms(userPerms);
    saveUserDataVisibility(dataVis);

    // Pattern-C refactor (2026-12-17): used to delete + insert rows into
    // user_permissions from the browser via the anon key. Now PUTs the
    // full item list to /api/admin/user-permissions/[userId], which
    // enforces admin role server-side and performs the replace with the
    // service role key.
    try {
      const items = Object.entries(userPerms[userId] || {})
        .filter(([, perm]) => perm !== 'default')
        .map(([menuItem, permission]) => ({
          menuItem: menuItemToKey(menuItem),
          permission,
        }));

      const res = await fetch(`/api/admin/user-permissions/${encodeURIComponent(userId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        console.error('[PERMS] save failed:', err?.error || res.status);
      }
    } catch (e) { console.error('[PERMS] Failed:', e); }

    onSave(`Permissions updated for ${userName}`);
  }

  const overrideCount = (userId: string) => {
    const perms = userPerms[userId];
    if (!perms) return 0;
    return Object.values(perms).filter((v) => v !== 'default').length;
  };

  return (
    <div>
      <div className="mb-4">
        <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">User Permissions</h2>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Grant or restrict menu access for each individual user. Individual permissions override role defaults.</p>
      </div>

      <div className="mb-4">
        <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search users..."
          className="w-64 border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
      </div>

      <div className="space-y-2">
        {filteredUsers.map((user) => {
          const isExpanded = expandedUserId === user.id;
          const count = overrideCount(user.id);
          return (
            <div key={user.id} className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm overflow-hidden">
              <button onClick={() => setExpandedUserId(isExpanded ? null : user.id)}
                className="w-full flex items-center gap-3 px-5 py-3 hover:bg-gray-50 dark:hover:bg-slate-800/60 transition-colors text-left">
                <div className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-semibold flex-shrink-0"
                  style={{ backgroundColor: 'var(--brand)' }}>
                  {user.initials || user.name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)}
                </div>
                <div className="flex-1 min-w-0">
                  <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{user.name}</span>
                  <span className="ml-2 text-xs text-gray-400 dark:text-gray-500">{user.email}</span>
                </div>
                <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${roleColors[user.role] ?? 'bg-gray-100 text-gray-600'}`}>
                  {getRoleLabel(user.role)}
                </span>
                {count > 0 && <span className="text-xs text-amber-600 dark:text-amber-400 font-medium">{count} override{count > 1 ? 's' : ''}</span>}
                <svg className={`w-4 h-4 text-gray-400 dark:text-gray-500 transition-transform ${isExpanded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {isExpanded && (
                <div className="px-5 py-4 border-t border-gray-100 dark:border-slate-800 bg-gray-50/50 dark:bg-slate-800/40">
                  {/* Permission grid */}
                  <div className="overflow-x-auto mb-4">
                    <table className="w-full text-xs">
                      <thead><tr className="border-b border-gray-200 dark:border-slate-700">
                        {MENU_ITEMS.map((m) => <th key={m} className="text-center px-2 py-1.5 font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap">{m}</th>)}
                      </tr></thead>
                      <tbody><tr>
                        {MENU_ITEMS.map((menu) => {
                          const perm = (userPerms[user.id]?.[menu] ?? 'default') as PermState;
                          return (
                            <td key={menu} className="text-center px-2 py-2">
                              <button onClick={() => cyclePerm(user.id, menu)}
                                className={`px-2 py-1 rounded text-xs font-medium transition-colors ${
                                  perm === 'allow' ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300' :
                                  perm === 'deny' ? 'bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-300' :
                                  'bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-gray-300'
                                }`}>
                                {perm === 'allow' ? '✓ Allow' : perm === 'deny' ? '✗ Deny' : '— Default'}
                              </button>
                            </td>
                          );
                        })}
                      </tr></tbody>
                    </table>
                  </div>

                  {/* Data visibility */}
                  <div className="flex items-center gap-4 mb-4">
                    <span className="text-xs font-medium text-gray-700 dark:text-gray-200">Data visibility:</span>
                    {(['default', 'own', 'all'] as const).map((v) => (
                      <label key={v} className="flex items-center gap-1 text-xs text-gray-600 dark:text-gray-300">
                        <input type="radio" name={`vis-${user.id}`} checked={(dataVis[user.id] ?? 'default') === v}
                          onChange={() => setDataVis((prev) => ({ ...prev, [user.id]: v }))}
                          className="text-green-600" />
                        {v === 'default' ? 'Role default' : v === 'own' ? 'Own data only' : 'All data'}
                      </label>
                    ))}
                  </div>

                  <button onClick={() => saveForUser(user.id, user.name)}
                    className="px-4 py-1.5 text-xs font-medium text-white rounded-lg hover:opacity-90" style={{ backgroundColor: 'var(--brand)' }}>
                    Save permissions for {user.name}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Create User Modal ──────────────────────────────────────────────────────

function CreateUserModal({ onClose, onCreated }: { onClose: () => void; onCreated: (name: string) => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<UserRole>('sales');
  const [showPw, setShowPw] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = 'Name is required';
    if (!email.trim()) errs.email = 'Email is required';
    if (!password) errs.password = 'Password is required';
    else if (password.length < 8) errs.password = 'Min 8 characters';
    if (password !== confirmPw) errs.confirmPw = 'Passwords do not match';
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSaving(true);
    try {
      const res = await fetch('/api/admin/create-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), email: email.trim().toLowerCase(), password, phone: phone.trim(), role }),
      });
      const data = await res.json();
      if (!res.ok) { setErrors({ email: data.error || 'Failed to create user' }); setSaving(false); return; }
      onCreated(name.trim());
    } catch { setErrors({ email: 'Network error' }); setSaving(false); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-3">
      <div className="bg-white dark:bg-slate-900 rounded-xl shadow-2xl w-full max-w-md p-6 overflow-y-auto"
        style={{ maxHeight: 'calc(100dvh - 24px)', paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))', WebkitOverflowScrolling: 'touch' }}>
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">Create New User</h2>
        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Full Name *</label>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
            {errors.name && <p className="text-xs text-red-600 dark:text-red-400 mt-1">{errors.name}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Email *</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
            {errors.email && <p className="text-xs text-red-600 dark:text-red-400 mt-1">{errors.email}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Password *</label>
            <div className="relative">
              <input type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Min 8 characters"
                className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500 pr-10" />
              <button type="button" onClick={() => setShowPw(!showPw)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-gray-500 text-xs">{showPw ? 'Hide' : 'Show'}</button>
            </div>
            {errors.password && <p className="text-xs text-red-600 dark:text-red-400 mt-1">{errors.password}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Confirm Password *</label>
            <input type="password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
            {errors.confirmPw && <p className="text-xs text-red-600 dark:text-red-400 mt-1">{errors.confirmPw}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Phone</label>
            <input type="text" value={phone} onChange={(e) => setPhone(formatPhone(e.target.value))} placeholder="814-466-3366" className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Role *</label>
            <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500">
              {ASSIGNABLE_ROLES.map((r) => <option key={r} value={r}>{getRoleLabel(r)}</option>)}
            </select>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-slate-800 rounded-lg hover:bg-gray-200 dark:hover:bg-slate-700">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-sm font-medium text-white rounded-lg hover:opacity-90 disabled:opacity-50" style={{ backgroundColor: 'var(--brand)' }}>
              {saving ? 'Creating...' : 'Create User'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Product Catalog Panel ──────────────────────────────────────────
// LEGACY — kept temporarily for reference. All functionality moved to
// /admin-marketing (app/admin-marketing/page.tsx), which adds a
// drag-and-drop tree, species reparenting, and an approval workflow
// (draft/pending/approved/rejected) gated by the Marketing Approver
// permission. Safe to delete this entire block once /admin-marketing
// has been in production for a release.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function ProductCatalogPanel({ onSave }: { onSave: (msg: string) => void }) {
  type FileCat = 'presentation' | 'flyer' | 'calculator' | 'technical_bulletin' | 'document';
  type PInfoRow = { label: string; values: string[] };
  type PInfo = { columns: string[]; rows: PInfoRow[] };
  type PFile = { id: string; productId: string; category: FileCat; label: string; url: string; thumbnailUrl: string | null; displayOrder: number };
  type Prod = {
    id: string; slug: string; name: string;
    species: string | null;
    tagline: string | null; description: string | null;
    productInfo: PInfo; displayOrder: number; active: boolean;
    files: PFile[];
  };

  const CAT_META: { key: FileCat; label: string }[] = [
    { key: 'presentation',       label: 'Sales presentations' },
    { key: 'flyer',              label: 'Flyers' },
    { key: 'calculator',         label: 'Calculators' },
    { key: 'technical_bulletin', label: 'Technical bulletins' },
    { key: 'document',           label: 'Documents' },
  ];

  const [products, setProducts] = React.useState<Prod[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());
  const [newName, setNewName] = React.useState('');

  function formatErr(e: unknown): string {
    if (!e) return 'Unknown error';
    if (e instanceof Error) return e.message;
    if (typeof e === 'object') {
      const o = e as { message?: string; details?: string; hint?: string; code?: string };
      const parts = [o.message, o.details, o.hint, o.code].filter(Boolean);
      if (parts.length > 0) return parts.join(' — ');
    }
    return String(e);
  }

  async function load() {
    setLoading(true); setError(null);
    try {
      const { listProductsWithFiles } = await import('@/lib/productCatalog');
      const rows = await listProductsWithFiles();
      setProducts(rows.map((r) => ({
        id: r.id, slug: r.slug, name: r.name,
        species: r.species,
        tagline: r.tagline, description: r.description,
        productInfo: r.productInfo, displayOrder: r.displayOrder, active: r.active,
        files: r.files.map((f) => ({
          id: f.id, productId: f.productId, category: f.category,
          label: f.label, url: f.url,
          thumbnailUrl: f.thumbnailUrl,
          displayOrder: f.displayOrder,
        })),
      })));
    } catch (e) { setError(formatErr(e)); }
    finally { setLoading(false); }
  }
  React.useEffect(() => { load(); }, []);

  function toggleExpanded(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function addNewProduct() {
    const name = newName.trim();
    if (!name) { onSave('Enter a product name.'); return; }
    try {
      const { upsertProduct, toSlug } = await import('@/lib/productCatalog');
      const nextOrder = products.length > 0 ? Math.max(...products.map((p) => p.displayOrder)) + 10 : 0;
      await upsertProduct({ slug: toSlug(name), name, displayOrder: nextOrder });
      setNewName('');
      await load();
      onSave(`Added "${name}"`);
    } catch (e) { setError(formatErr(e)); }
  }

  async function saveProductMeta(p: Prod) {
    try {
      const { upsertProduct } = await import('@/lib/productCatalog');
      await upsertProduct({
        id: p.id, slug: p.slug, name: p.name,
        species: p.species,
        tagline: p.tagline, description: p.description,
        productInfo: p.productInfo, displayOrder: p.displayOrder, active: p.active,
      });
      onSave(`Saved "${p.name}"`);
    } catch (e) { setError(formatErr(e)); }
  }

  async function removeProduct(p: Prod) {
    if (!confirm(`Delete "${p.name}" and all its files?`)) return;
    try {
      const { deleteProduct } = await import('@/lib/productCatalog');
      await deleteProduct(p.id);
      await load();
      onSave(`Deleted "${p.name}"`);
    } catch (e) { setError(formatErr(e)); }
  }

  async function addFile(productId: string, category: FileCat) {
    const label = prompt('File label (e.g. "Lipidol Prime_Flyer_Swine_07 2026.pdf")\n\n(You can leave URL blank and use the ↑ Upload button on the row to attach a file directly.)')?.trim();
    if (!label) return;
    const url = prompt('File URL (paste a Pathway Library URL, OR leave blank and click ↑ Upload after)')?.trim() || '';
    // Thumbnail is optional — skip to leave the card icon-less.
    const thumbnailUrl = prompt('Preview thumbnail URL (optional — paste any image URL, or leave blank)')?.trim() || null;
    try {
      const { upsertFile } = await import('@/lib/productCatalog');
      const existing = products.find((p) => p.id === productId)?.files.filter((f) => f.category === category) || [];
      const nextOrder = existing.length > 0 ? Math.max(...existing.map((f) => f.displayOrder)) + 10 : 0;
      await upsertFile({ productId, category, label, url, thumbnailUrl, displayOrder: nextOrder });
      await load();
      onSave(`Added "${label}"${url ? '' : ' — now click ↑ Upload on the row to attach the file'}`);
    } catch (e) { setError(formatErr(e)); }
  }

  async function saveFile(f: PFile) {
    try {
      const { upsertFile } = await import('@/lib/productCatalog');
      await upsertFile({
        id: f.id, productId: f.productId, category: f.category,
        label: f.label, url: f.url,
        thumbnailUrl: f.thumbnailUrl,
        displayOrder: f.displayOrder,
      });
      onSave('File updated');
    } catch (e) { setError(formatErr(e)); }
  }

  async function removeFile(f: PFile) {
    if (!confirm(`Delete file "${f.label}"?`)) return;
    try {
      const { deleteFile } = await import('@/lib/productCatalog');
      await deleteFile(f.id);
      await load();
    } catch (e) { setError(formatErr(e)); }
  }

  // Local mutators — edit in state, then Save button pushes to DB.
  function updateProduct(id: string, patch: Partial<Prod>) {
    setProducts((prev) => prev.map((p) => p.id === id ? { ...p, ...patch } : p));
  }
  function updateFile(fileId: string, patch: Partial<PFile>) {
    setProducts((prev) => prev.map((p) => ({
      ...p, files: p.files.map((f) => f.id === fileId ? { ...f, ...patch } : f),
    })));
  }
  function updateInfoColumns(id: string, cols: string[]) {
    setProducts((prev) => prev.map((p) => p.id === id ? {
      ...p,
      productInfo: {
        columns: cols,
        // Realign each row's values to the new column count.
        rows: p.productInfo.rows.map((r) => {
          const values = [...r.values];
          while (values.length < cols.length) values.push('');
          values.length = cols.length;
          return { ...r, values };
        }),
      },
    } : p));
  }
  function addInfoRow(id: string) {
    setProducts((prev) => prev.map((p) => p.id === id ? {
      ...p,
      productInfo: {
        columns: p.productInfo.columns.length > 0 ? p.productInfo.columns : ['Value'],
        rows: [...p.productInfo.rows, {
          label: '',
          values: new Array(Math.max(1, p.productInfo.columns.length)).fill(''),
        }],
      },
    } : p));
  }
  function removeInfoRow(id: string, idx: number) {
    setProducts((prev) => prev.map((p) => p.id === id ? {
      ...p,
      productInfo: { ...p.productInfo, rows: p.productInfo.rows.filter((_, i) => i !== idx) },
    } : p));
  }
  function updateInfoRow(id: string, idx: number, patch: Partial<PInfoRow>) {
    setProducts((prev) => prev.map((p) => p.id === id ? {
      ...p,
      productInfo: {
        ...p.productInfo,
        rows: p.productInfo.rows.map((r, i) => i === idx ? { ...r, ...patch } : r),
      },
    } : p));
  }

  return (
    <div>
      <div className="mb-4">
        <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Product Library</h2>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
          Curate the products that appear under the sidebar&apos;s <span className="font-medium">Products</span> group.
          Each product opens an in-app catalog page with description, spec table, and file downloads pulled from the Pathway Library.
        </p>
      </div>

      {error && (
        <div className="mb-3 p-3 rounded-lg border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-900/30 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Add-new bar */}
      <div className="mb-4 flex items-center gap-2">
        <input value={newName} onChange={(e) => setNewName(e.target.value)}
          placeholder="New product name (e.g. Lipidol Prime)"
          className="flex-1 border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm" />
        <button onClick={addNewProduct}
          className="text-sm px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-medium">
          + Add Product
        </button>
      </div>

      {loading ? (
        <div className="py-8 text-center text-sm text-gray-400">Loading…</div>
      ) : products.length === 0 ? (
        <div className="py-8 text-center text-sm text-gray-400 italic">
          No products yet — add the first one above.
        </div>
      ) : (
        <div className="space-y-3">
          {products.map((p) => {
            const isOpen = expanded.has(p.id);
            return (
              <div key={p.id} className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-slate-800 shadow-sm overflow-hidden">
                {/* Header row */}
                <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100 dark:border-slate-800 bg-gray-50/60 dark:bg-slate-800/40">
                  <button onClick={() => toggleExpanded(p.id)}
                    className="text-gray-500 hover:text-gray-800 dark:hover:text-gray-100 text-sm">
                    {isOpen ? '▼' : '▶'}
                  </button>
                  <input value={p.name}
                    onChange={(e) => updateProduct(p.id, { name: e.target.value })}
                    className="flex-1 border border-transparent hover:border-gray-300 dark:hover:border-slate-600 focus:border-emerald-500 dark:bg-slate-900 dark:text-gray-100 rounded px-2 py-1 text-sm font-semibold" />
                  <input type="number" value={p.displayOrder}
                    onChange={(e) => updateProduct(p.id, { displayOrder: Number(e.target.value) || 0 })}
                    className="w-16 border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded px-2 py-1 text-xs" />
                  <span className="text-xs text-gray-400 dark:text-gray-500 font-mono">{p.slug}</span>
                  <button onClick={() => saveProductMeta(p)}
                    className="text-xs px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-medium">Save</button>
                  <button onClick={() => removeProduct(p)}
                    className="text-xs px-2 py-1 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 font-medium">×</button>
                </div>

                {isOpen && (
                  <div className="p-4 space-y-4">
                    {/* Species — top-level sidebar group. Free text
                        (datalist of what's already in use for easy
                        selection, but admin can type a new value). */}
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-1">Species (sidebar group)</label>
                      <input value={p.species || ''}
                        onChange={(e) => updateProduct(p.id, { species: e.target.value || null })}
                        placeholder="e.g. Turkey, Broiler, Swine, Dairy — leave blank for Ungrouped"
                        list="product-species-options"
                        className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm" />
                      <datalist id="product-species-options">
                        {Array.from(new Set(products.map((x) => x.species).filter(Boolean))).map((sp) => (
                          <option key={sp as string} value={sp as string} />
                        ))}
                      </datalist>
                      <p className="mt-1 text-[11px] text-gray-400 dark:text-gray-500">
                        The sidebar groups products under this label. Example: setting Turkey here makes <span className="font-mono">Products ▸ Turkey ▸ {p.name}</span>.
                      </p>
                    </div>

                    {/* Tagline + description */}
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-1">Tagline</label>
                      <input value={p.tagline || ''}
                        onChange={(e) => updateProduct(p.id, { tagline: e.target.value })}
                        placeholder="The First Absorption Accelerator"
                        className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-1">Description</label>
                      <textarea value={p.description || ''}
                        onChange={(e) => updateProduct(p.id, { description: e.target.value })}
                        rows={5}
                        placeholder="Long-form product description shown at the top of the catalog page."
                        className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm resize-y" />
                    </div>

                    {/* Product info table */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Product Information Table</label>
                        <button onClick={() => addInfoRow(p.id)}
                          className="text-xs px-2 py-1 rounded bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-200">+ Row</button>
                      </div>
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-[11px] text-gray-500 dark:text-gray-400">Columns (comma-separated):</span>
                        <ColumnsInput
                          initial={p.productInfo.columns.join(', ')}
                          onCommit={(cols) => updateInfoColumns(p.id, cols)}
                        />
                      </div>
                      {p.productInfo.rows.length > 0 && (
                        <table className="w-full text-xs mb-1">
                          <tbody>
                            {p.productInfo.rows.map((row, ri) => (
                              <tr key={ri} className="border-b border-gray-50 dark:border-slate-800">
                                <td className="py-1 pr-2 w-[30%]">
                                  <input value={row.label}
                                    onChange={(e) => updateInfoRow(p.id, ri, { label: e.target.value })}
                                    placeholder="Inclusion rate"
                                    className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded px-2 py-1 text-xs" />
                                </td>
                                {p.productInfo.columns.map((_, ci) => (
                                  <td key={ci} className="py-1 pr-2">
                                    <input value={row.values[ci] || ''}
                                      onChange={(e) => {
                                        const values = [...row.values];
                                        values[ci] = e.target.value;
                                        updateInfoRow(p.id, ri, { values });
                                      }}
                                      placeholder="0.6 lb/ton"
                                      className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded px-2 py-1 text-xs" />
                                  </td>
                                ))}
                                <td className="py-1 w-8 text-right">
                                  <button onClick={() => removeInfoRow(p.id, ri)}
                                    className="text-red-500 hover:text-red-700 text-xs">×</button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>

                    {/* Files by category */}
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">Sales Tools</label>
                      <div className="space-y-3">
                        {CAT_META.map((cat) => {
                          const catFiles = p.files.filter((f) => f.category === cat.key);
                          return (
                            <div key={cat.key} className="border border-gray-100 dark:border-slate-800 rounded-lg p-3">
                              <div className="flex items-center justify-between mb-2">
                                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 uppercase">{cat.label}</span>
                                <div className="flex items-center gap-1.5">
                                  {/* Direct upload — opens the file
                                      picker, uploads to Supabase, and
                                      creates the row with the filename
                                      as label. No URL prompt. */}
                                  <AddFileButton
                                    productId={p.id}
                                    category={cat.key}
                                    onUploaded={async (res) => {
                                      try {
                                        const { upsertFile } = await import('@/lib/productCatalog');
                                        const existing = products.find((pp) => pp.id === p.id)?.files.filter((f) => f.category === cat.key) || [];
                                        const nextOrder = existing.length > 0 ? Math.max(...existing.map((f) => f.displayOrder)) + 10 : 0;
                                        await upsertFile({
                                          productId: p.id, category: cat.key,
                                          label: res.filename, url: res.url,
                                          displayOrder: nextOrder,
                                        });
                                        await load();
                                        onSave(`Uploaded "${res.filename}"`);
                                      } catch (e) { setError(formatErr(e)); }
                                    }}
                                    onError={(msg) => setError(msg)}
                                  />
                                  {/* Fallback — prompt-based URL entry
                                      for admins who prefer to paste a
                                      Library URL instead of uploading. */}
                                  <button onClick={() => addFile(p.id, cat.key)}
                                    className="text-xs px-2 py-1 rounded border border-gray-300 dark:border-slate-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-800"
                                    title="Add a file by pasting an external URL instead of uploading">
                                    + URL
                                  </button>
                                </div>
                              </div>
                              {catFiles.length === 0 ? (
                                <div className="text-[11px] text-gray-400 dark:text-gray-500 italic">No files.</div>
                              ) : (
                                <ul className="space-y-2">
                                  {catFiles.map((f) => (
                                    <li key={f.id} className="flex items-start gap-2 p-2 rounded border border-gray-100 dark:border-slate-800">
                                      {/* Live thumbnail preview so admin
                                          knows the URL resolves before
                                          reps click it. eslint-disable
                                          because we want any external
                                          host without configuring
                                          next.config remote patterns. */}
                                      {f.thumbnailUrl ? (
                                        /* eslint-disable-next-line @next/next/no-img-element */
                                        <img src={f.thumbnailUrl} alt=""
                                          className="w-12 h-12 flex-shrink-0 object-cover rounded border border-gray-200 dark:border-slate-700 bg-white"
                                          onError={(e) => { (e.target as HTMLImageElement).style.opacity = '0.2'; }} />
                                      ) : (
                                        <div className="w-12 h-12 flex-shrink-0 rounded border border-dashed border-gray-300 dark:border-slate-700 flex items-center justify-center text-[9px] text-gray-400">
                                          no img
                                        </div>
                                      )}
                                      <div className="flex-1 min-w-0 space-y-1">
                                        <input value={f.label}
                                          onChange={(e) => updateFile(f.id, { label: e.target.value })}
                                          placeholder="File label"
                                          className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded px-2 py-1 text-xs" />
                                        {/* File URL — paste a Pathway
                                            Library URL OR click "Upload"
                                            to put the file directly in
                                            Supabase Storage. The latter
                                            lets reps click → direct
                                            download without Library
                                            login. */}
                                        <div className="flex items-center gap-1.5">
                                          <input value={f.url}
                                            onChange={(e) => updateFile(f.id, { url: e.target.value })}
                                            placeholder="File URL — paste Library URL or upload →"
                                            className="flex-1 border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded px-2 py-1 text-xs font-mono" />
                                          <ProductFileUploader
                                            productId={f.productId}
                                            onUploaded={async (res) => {
                                              // If the label is still a
                                              // placeholder (empty), seed
                                              // it with the filename for
                                              // a sensible default.
                                              const nextLabel = (f.label || '').trim() || res.filename;
                                              updateFile(f.id, { url: res.url, label: nextLabel });
                                              try {
                                                const { upsertFile } = await import('@/lib/productCatalog');
                                                await upsertFile({
                                                  id: f.id, productId: f.productId, category: f.category,
                                                  label: nextLabel, url: res.url,
                                                  thumbnailUrl: f.thumbnailUrl,
                                                  displayOrder: f.displayOrder,
                                                });
                                                onSave(`Uploaded "${res.filename}"`);
                                              } catch (e) { setError(formatErr(e)); }
                                            }}
                                            onError={(msg) => setError(msg)}
                                          />
                                        </div>
                                        {/* Thumbnail row — file upload
                                            OR keep the pasted URL. Prefer
                                            upload for stability (external
                                            URLs can rot). */}
                                        <div className="flex items-center gap-1.5">
                                          <input value={f.thumbnailUrl || ''}
                                            onChange={(e) => updateFile(f.id, { thumbnailUrl: e.target.value || null })}
                                            placeholder="Thumbnail URL — or upload →"
                                            className="flex-1 border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded px-2 py-1 text-xs font-mono" />
                                          <ThumbnailUploader
                                            productId={f.productId}
                                            onUploaded={async (url) => {
                                              updateFile(f.id, { thumbnailUrl: url });
                                              // Immediate save so the URL
                                              // persists even if the admin
                                              // forgets to click Save.
                                              try {
                                                const { upsertFile } = await import('@/lib/productCatalog');
                                                await upsertFile({
                                                  id: f.id, productId: f.productId, category: f.category,
                                                  label: f.label, url: f.url,
                                                  thumbnailUrl: url,
                                                  displayOrder: f.displayOrder,
                                                });
                                                onSave('Thumbnail uploaded');
                                              } catch (e) { setError(formatErr(e)); }
                                            }}
                                            onError={(msg) => setError(msg)}
                                          />
                                        </div>
                                      </div>
                                      <div className="flex flex-col gap-1">
                                        <button onClick={() => saveFile(f)}
                                          className="text-xs px-2 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-medium">Save</button>
                                        <button onClick={() => removeFile(f)}
                                          className="text-xs px-2 py-1 rounded text-red-600 hover:bg-red-50">Delete</button>
                                      </div>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="pt-2 flex justify-end">
                      <button onClick={() => saveProductMeta(p)}
                        className="text-sm px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-medium">
                        Save product metadata
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Text input for the Product Information "columns" list. The parent
// stores columns as `string[]`, but joining that back into
// `Imperial, Metric` for the input value and re-splitting on every
// keystroke strips whatever the user just typed after the trailing
// comma — so `Imperial,` becomes `Imperial` before they can type the
// second column name. This wrapper keeps a raw text buffer locally
// and only commits the parsed array on blur (or Enter).
function ColumnsInput({
  initial,
  onCommit,
}: {
  initial: string;
  onCommit: (cols: string[]) => void;
}) {
  const [text, setText] = React.useState(initial);
  // Re-sync when the caller's data changes (e.g. reload after save).
  React.useEffect(() => { setText(initial); }, [initial]);

  function commit() {
    const parsed = text.split(',').map((s) => s.trim()).filter(Boolean);
    onCommit(parsed);
  }

  return (
    <input
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.currentTarget.blur(); } }}
      placeholder="Imperial, Metric"
      className="flex-1 border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded px-2 py-1 text-xs"
    />
  );
}

// Small file-upload button used inline in the product-file editor.
// Hides the native file input behind a labeled button, uploads to
// Supabase Storage (bucket: product-thumbnails), and hands the
// resulting public URL back to the parent.
function ThumbnailUploader({
  productId,
  onUploaded,
  onError,
}: {
  productId: string;
  onUploaded: (publicUrl: string) => void;
  onError: (msg: string) => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  async function handlePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Reset the input so the same filename can be picked again later.
    if (inputRef.current) inputRef.current.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onError('Thumbnail must be an image (PNG / JPG / WEBP).');
      return;
    }
    // 3 MB cap — thumbnails are decorative, no need for full-size.
    if (file.size > 3 * 1024 * 1024) {
      onError('Thumbnail too large (max 3 MB).');
      return;
    }
    setBusy(true);
    try {
      const { uploadThumbnail } = await import('@/lib/productCatalog');
      const publicUrl = await uploadThumbnail(file, productId);
      onUploaded(publicUrl);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        onChange={handlePick}
        className="hidden"
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        className="text-xs px-2 py-1 rounded bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-200 disabled:opacity-50 whitespace-nowrap"
        title="Upload an image file to use as this file's thumbnail"
      >
        {busy ? '↑ …' : '↑ Upload'}
      </button>
    </>
  );
}

// Sibling of ThumbnailUploader — uploads an arbitrary product file
// (PDF, PPTX, XLSX, etc.) into the `product-files` Supabase bucket
// and hands the public URL back. Larger size cap than thumbnails
// since product decks are often 10-20 MB.
function ProductFileUploader({
  productId,
  onUploaded,
  onError,
}: {
  productId: string;
  onUploaded: (res: { url: string; filename: string; sizeBytes: number }) => void;
  onError: (msg: string) => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  async function handlePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (inputRef.current) inputRef.current.value = '';
    if (!file) return;
    // 50 MB — generous for sales decks and spec sheets but still
    // sane. Thumbnails stay at 3 MB (ThumbnailUploader).
    if (file.size > 50 * 1024 * 1024) {
      onError('File too large (max 50 MB). For bigger assets, paste a Library URL instead.');
      return;
    }
    setBusy(true);
    try {
      const { uploadProductFile } = await import('@/lib/productCatalog');
      const res = await uploadProductFile(file, productId);
      onUploaded(res);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        onChange={handlePick}
        className="hidden"
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        className="text-xs px-2 py-1 rounded bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-200 disabled:opacity-50 whitespace-nowrap"
        title="Upload a file to Supabase Storage so reps can download without logging into Library"
      >
        {busy ? '↑ …' : '↑ Upload'}
      </button>
    </>
  );
}

// "+ Upload" button for a Sales Tools category. Opens the file
// picker directly, uploads, and reports the resulting URL + filename
// back so the parent can insert the DB row. Replaces the old
// prompt-chain addFile flow — admins can now click once and pick a
// file instead of pasting a URL (which usually required logging into
// the Library site to copy from). The "+ URL" fallback stays for
// cases where admins want to link an external resource.
function AddFileButton({
  productId,
  category,
  onUploaded,
  onError,
}: {
  productId: string;
  category: string;
  onUploaded: (res: { url: string; filename: string; sizeBytes: number }) => void;
  onError: (msg: string) => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  async function handlePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (inputRef.current) inputRef.current.value = '';
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      onError('File too large (max 50 MB). Use the + URL button to link larger assets.');
      return;
    }
    setBusy(true);
    try {
      const { uploadProductFile } = await import('@/lib/productCatalog');
      const res = await uploadProductFile(file, productId);
      onUploaded(res);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input ref={inputRef} type="file" onChange={handlePick} className="hidden"
        aria-label={`Upload file for ${category}`} />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        className="text-xs px-2 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-medium disabled:opacity-50"
      >
        {busy ? '↑ Uploading…' : '+ Upload'}
      </button>
    </>
  );
}
