'use client';

import { useMemo, useState, useEffect } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { ActivityType, Stage } from '@/lib/data';
import { useCRM } from '@/lib/CRMContext';
import { useUsers } from '@/lib/UserContext';
import MetricCard from '@/app/components/MetricCard';
import TodayMarketCard from '@/app/components/TodayMarketCard';
import DashboardKpiRow from '@/app/components/DashboardKpiRow';
import IndustryNewsCard from '@/app/components/IndustryNewsCard';
import TopBar from '@/app/components/TopBar';
import LoadingSpinner from '@/app/components/LoadingSpinner';
import Toast from '@/app/components/Toast';
import EmptyState from '@/app/components/EmptyState';
import QuickLogModal from '@/app/components/QuickLogModal';
import NewTaskModal from '@/app/components/NewTaskModal';
import ProspectingPaceCard from '@/app/components/dashboard/ProspectingPaceCard';
import NewOpportunityModal from '@/app/components/NewOpportunityModal';
import NewAccountModal from '@/app/components/NewAccountModal';
import NewContactModal from '@/app/components/NewContactModal';
import AnnouncementPopup from '@/app/components/AnnouncementPopup';
import HolidayGreeting from '@/app/components/HolidayGreeting';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  LineChart, Line, Legend,
} from 'recharts';

const TODAY = new Date().toISOString().split('T')[0];
const CURRENT_MONTH = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })();

const typeIcon: Record<ActivityType, string> = {
  Call: '📞', Meeting: '🤝', Email: '📧', Note: '📝',
};

// Fallback color palette that covers both the refined stages and any
// legacy labels still living in the DB (rewritten on migrate but old
// tabs cached in memory can still hold them briefly).
const stageColors: Record<string, string> = {
  // Refined 7-stage set (STAGE_COLORS in lib/data.ts stays the source
  // of truth; duplicated here so this file doesn't need extra imports).
  Prospect: '#94a3b8',
  Qualified: '#06b6d4',
  'Trial Started': '#14b8a6',
  'Trial Ended': '#3b82f6',
  'Results Successful': '#8b5cf6',
  Won: '#22c55e',
  'Stalled or Lost': '#ef4444',
  // Legacy — same colors as their remapped equivalents.
  Prospecting: '#94a3b8',
  Qualification: '#06b6d4',
  Proposal: '#3b82f6',
  Negotiation: '#8b5cf6',
};

function formatDate(dateStr: string): string {
  return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatCurrency(n: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);
}

function formatCompact(n: number): string {
  if (n >= 1000000) return `$${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `$${(n / 1000).toFixed(0)}K`;
  return `$${n}`;
}

export default function DashboardPage() {
  const { data: session } = useSession();
  const role = (session?.user as { role?: string })?.role ?? '';
  const userId = session?.user?.id ?? '';
  const userName = session?.user?.name ?? '';
  const isAdminCeo = ['administrative_manager', 'admin', 'ceo'].includes(role);
  const canViewCompany = isAdminCeo;
  // Team view tier — see hooks/useViewFilter.ts for the canonical
  // list. technical_manager joined so the per-team Tech Manager can
  // see Activities/Opportunities for their team on the dashboard.
  const canViewTeam = isAdminCeo || ['sales_director', 'coo', 'technical_manager'].includes(role);

  const { opportunities: allOpps, tasks: allTasks, activities: allActivities, accounts, contacts, toggleTask, loading } = useCRM();
  const { users } = useUsers();

  const [activeTab, setActiveTab] = useState<'company' | 'team' | 'personal'>(
    canViewCompany ? 'company' : canViewTeam ? 'team' : 'personal'
  );

  // Auto-correct if state ever holds an unauthorized view
  useEffect(() => {
    if (activeTab === 'company' && !canViewCompany) setActiveTab(canViewTeam ? 'team' : 'personal');
    else if (activeTab === 'team' && !canViewTeam) setActiveTab('personal');
  }, [activeTab, canViewCompany, canViewTeam]);
  const [toast, setToast] = useState<string | null>(null);
  const [quotaTarget, setQuotaTarget] = useState(500000);
  const [showQuotaModal, setShowQuotaModal] = useState(false);
  const [quotaInput, setQuotaInput] = useState('500000');
  const [quickLogType, setQuickLogType] = useState<ActivityType | null>(null);
  const [showNewTask, setShowNewTask] = useState(false);
  const [showNewOpp, setShowNewOpp] = useState(false);
  const [showNewAccount, setShowNewAccount] = useState(false);
  const [showNewContact, setShowNewContact] = useState(false);

  // Date/greeting must be computed client-side only — calling `new Date()` directly
  // inside JSX caused React hydration error #418 because SSR and CSR ran at
  // different wall-clock instants (different date strings + different hour buckets).
  const [currentTimeLabel, setCurrentTimeLabel] = useState<{ date: string; greeting: string }>({ date: '', greeting: 'Good morning' });
  useEffect(() => {
    const now = new Date();
    const h = now.getHours();
    setCurrentTimeLabel({
      date: now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }),
      greeting: h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening',
    });
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('quota_target');
      if (saved) { setQuotaTarget(parseInt(saved)); setQuotaInput(saved); }
    } catch { /* ignore */ }
  }, []);

  // Team info
  const currentUser = users.find((u) => u.id === userId || u.name === userName);
  const currentTeam = (currentUser as { team?: string })?.team ?? '';
  const dashboardTeam = currentTeam === 'swine' ? 'monogastrics' : currentTeam;
  const MONO_GROUP = ['monogastrics', 'swine'];
  const teamLabel = dashboardTeam ? ({ monogastrics: 'Monogastrics', ruminants: 'Ruminants', latam: 'LATAM', familyb2b: 'Family / B2B', marketing: 'Marketing', management: 'Management' }[dashboardTeam] || dashboardTeam) : 'Team';
  const teamMembers = useMemo(() => {
    if (!dashboardTeam) return [];
    if (dashboardTeam === 'monogastrics') return users.filter((u) => MONO_GROUP.includes((u as { team?: string }).team || ''));
    return users.filter((u) => (u as { team?: string }).team === dashboardTeam);
  }, [users, dashboardTeam]);
  const teamMemberIds = useMemo(() => new Set(teamMembers.map((u) => u.id)), [teamMembers]);

  // Scoped data based on active tab
  const opportunities = useMemo(() => {
    if (activeTab === 'company') return allOpps;
    if (activeTab === 'team') return allOpps.filter((o) => teamMemberIds.has(o.ownerId));
    return allOpps.filter((o) => o.ownerId === userId);
  }, [allOpps, activeTab, teamMemberIds, userId]);

  const scopedTasks = useMemo(() => {
    if (activeTab === 'company') return allTasks;
    if (activeTab === 'team') return allTasks.filter((t) => teamMemberIds.has(t.ownerId));
    return allTasks.filter((t) => t.ownerId === userId);
  }, [allTasks, activeTab, teamMemberIds, userId]);

  const scopedActivities = useMemo(() => {
    if (activeTab === 'company') return allActivities;
    if (activeTab === 'team') return allActivities.filter((a) => teamMemberIds.has(a.ownerId));
    return allActivities.filter((a) => a.ownerId === userId);
  }, [allActivities, activeTab, teamMemberIds, userId]);

  const openOpps = opportunities.filter((o) => o.stage !== 'Won' && o.stage !== 'Stalled or Lost');
  const pipelineValue = openOpps.reduce((sum, o) => sum + o.amount, 0);
  const dueTodayCount = scopedTasks.filter((t) => t.dueDate === TODAY && t.status === 'Open').length;
  const overdueCount = scopedTasks.filter((t) => t.dueDate < TODAY && t.status === 'Open').length;

  const taskList = scopedTasks.filter((t) => t.status === 'Open').sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const recentActivities = [...scopedActivities].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 10);

  // Charts
  const pipelineByStage = useMemo(() => {
    const stages: Stage[] = ['Prospect', 'Qualified', 'Trial Started', 'Trial Ended', 'Results Successful', 'Won'];
    return stages.map((stage) => ({
      stage, amount: opportunities.filter((o) => o.stage === stage).reduce((s, o) => s + o.amount, 0), fill: stageColors[stage],
    }));
  }, [opportunities]);

  const activityTrend = useMemo(() => {
    const now = new Date();
    const months: string[] = [];
    const labels: string[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
      labels.push(d.toLocaleString('en-US', { month: 'short' }));
    }
    // Single-pass bucketization: O(activities + months) instead of the previous
    // O(months × activities × 2) (one .filter() per month per type).
    const buckets: Record<string, { Calls: number; Meetings: number }> = {};
    for (const m of months) buckets[m] = { Calls: 0, Meetings: 0 };
    for (const a of scopedActivities) {
      if (!a.date) continue;
      const prefix = a.date.slice(0, 7); // "YYYY-MM"
      const bucket = buckets[prefix];
      if (!bucket) continue;
      if (a.type === 'Call') bucket.Calls++;
      else if (a.type === 'Meeting') bucket.Meetings++;
    }
    return months.map((m, i) => ({ month: labels[i], Calls: buckets[m].Calls, Meetings: buckets[m].Meetings }));
  }, [scopedActivities]);

  // ── Activity Leaderboard ────────────────────────────────────────────────
  // The leaderboard UI is currently disabled in render (gated behind a literal
  // `false &&` near line ~450). Computing this on every dashboard render was
  // the heaviest hot loop on the page — O(activeUsers × allActivities) plus
  // tasks + opps scans, ~12 × ~99 + ... per render. Short-circuit to an empty
  // array; flip the gate below AND remove this early-return to re-enable.
  const ACT_POINTS: Record<string, number> = { Call: 3, Meeting: 5, Email: 2, Note: 1 };
  const TASK_COMPLETE_PTS = 2;
  const OPP_WON_PTS = 2;
  const SHOW_LEADERBOARD = false;
  type LeaderEntry = {
    user: typeof users[number]; points: number; prevPoints: number; total: number;
    calls: number; meetings: number; emails: number; notes: number;
    tasksCompleted: number; oppsWon: number;
  };
  const leaderboard = useMemo<LeaderEntry[]>(() => {
    if (!SHOW_LEADERBOARD) return [];
    const curPrefix = CURRENT_MONTH;
    const prevDate = new Date(); prevDate.setMonth(prevDate.getMonth() - 1);
    const prevPrefix = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
    const activeUsersList = users.filter((u) => u.status === 'active');
    return activeUsersList.map((u) => {
      const curActs = allActivities.filter((a) => a.ownerId === u.id && a.date?.startsWith(curPrefix) && !a.subject?.startsWith('[SYSTEM]'));
      const prevActs = allActivities.filter((a) => a.ownerId === u.id && a.date?.startsWith(prevPrefix) && !a.subject?.startsWith('[SYSTEM]'));
      // Tasks completed (status=Completed, dueDate in current or recent month)
      const tasksCompleted = allTasks.filter((t) => t.ownerId === u.id && t.status === 'Completed' && (t.dueDate?.startsWith(curPrefix) || t.dueDate?.startsWith(prevPrefix))).length;
      // New opportunities created this month
      const oppsWon = allOpps.filter((o) => o.ownerId === u.id && o.createdDate?.startsWith(curPrefix)).length;
      const actPts = curActs.reduce((s, a) => s + (ACT_POINTS[a.type] || 1), 0);
      const curPts = actPts + (tasksCompleted * TASK_COMPLETE_PTS) + (oppsWon * OPP_WON_PTS);
      const prevPts = prevActs.reduce((s, a) => s + (ACT_POINTS[a.type] || 1), 0);
      const calls = curActs.filter((a) => a.type === 'Call').length;
      const meetings = curActs.filter((a) => a.type === 'Meeting').length;
      const emails = curActs.filter((a) => a.type === 'Email').length;
      const notes = curActs.filter((a) => a.type === 'Note').length;
      return { user: u, points: curPts, prevPoints: prevPts, total: curActs.length, calls, meetings, emails, notes, tasksCompleted, oppsWon };
    }).filter((x) => x.total > 0 || x.points > 0 || x.prevPoints > 0 || x.tasksCompleted > 0 || x.oppsWon > 0)
      .sort((a, b) => b.points - a.points);
  }, [allActivities, allTasks, allOpps, users]);

  // ── Quota ───────────────────────────────────────────────────────────────
  const wonThisMonth = opportunities.filter((o) => o.stage === 'Won' && o.closeDate?.startsWith(CURRENT_MONTH));
  const lostThisMonth = opportunities.filter((o) => o.stage === 'Stalled or Lost' && o.closeDate?.startsWith(CURRENT_MONTH));
  const wonAmount = wonThisMonth.reduce((s, o) => s + o.amount, 0);
  const quotaPct = quotaTarget > 0 ? Math.round((wonAmount / quotaTarget) * 100) : 0;
  const quotaColor = quotaPct >= 80 ? '#22c55e' : quotaPct >= 50 ? '#f59e0b' : '#ef4444';
  const winRate = wonThisMonth.length + lostThisMonth.length > 0
    ? Math.round((wonThisMonth.length / (wonThisMonth.length + lostThisMonth.length)) * 100)
    : 0;

  function getAccountName(id?: string) { return id ? (accounts.find((a) => a.id === id)?.name ?? '') : ''; }
  function getContactName(id?: string) { if (!id) return ''; const c = contacts.find((x) => x.id === id); return c ? `${c.firstName} ${c.lastName}` : ''; }

  function saveQuota() {
    const val = parseInt(quotaInput) || 500000;
    setQuotaTarget(val);
    localStorage.setItem('quota_target', String(val));
    setShowQuotaModal(false);
  }

  // Notification counts
  const overdueTaskCount = allTasks.filter(
    (t) => t.ownerId === userId && t.status !== 'Completed' && t.dueDate && new Date(t.dueDate + 'T00:00:00') < new Date(),
  ).length;
  const closingTodayCount = allOpps.filter((o) => {
    if (!o.closeDate || o.stage === 'Won' || o.stage === 'Stalled or Lost') return false;
    if (o.ownerId !== userId) return false;
    const days = Math.floor((new Date(o.closeDate + 'T00:00:00').getTime() - new Date().getTime()) / 86400000);
    return days >= 0 && days <= 1;
  }).length;

  if (loading) return <LoadingSpinner />;

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-slate-950">
      <TopBar placeholder="Search CRM..." />
      {/* Admin announcement popup — renders on every Home entry; the
          component returns null when no announcement applies. */}
      <AnnouncementPopup />
      <main className="pt-16 px-6 pb-10">
        <div className="max-w-7xl mx-auto">

          {/* Urgent alert banner \u2014 replaced by My Focus panel */}

          {/* Seasonal banner — self-gates on date + opt-out, renders
              nothing outside Dec 1 → Jan 7. See lib/holiday.ts. */}
          <HolidayGreeting firstName={userName.split(' ')[0]} />

          {/* ============ NEW HEADER ============ */}
          <div className="mt-6 mb-5 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-1">{currentTimeLabel.date}</p>
              <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">
                {currentTimeLabel.greeting},{' '}
                <span className="text-brand dark:text-emerald-300">{userName.split(' ')[0] || 'there'}</span>
                <span className="text-gray-400">.</span>
              </h1>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                {activeTab === 'company' ? '🏢 Company-wide view' : activeTab === 'team' ? `👥 ${teamLabel} team view` : '👤 Your personal view'}
                <span className="text-gray-300 dark:text-gray-600 ml-2">·</span> <span className="text-gray-400 dark:text-gray-500">Last updated just now</span>
              </p>
            </div>
            {/* View tabs */}
            {(canViewCompany || canViewTeam) && (
              <div className="flex gap-1 bg-gray-100 dark:bg-slate-800 p-1 rounded-lg">
                {canViewCompany && (
                  <button onClick={() => setActiveTab('company')}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-all ${activeTab === 'company' ? 'bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100 shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'}`}
                    style={activeTab === 'company' ? { backgroundColor: 'var(--brand)', color: 'white' } : {}}>
                    Company-wide
                  </button>
                )}
                {canViewTeam && (
                  <button onClick={() => setActiveTab('team')}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-all ${activeTab === 'team' ? 'bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100 shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'}`}
                    style={activeTab === 'team' ? { backgroundColor: 'var(--brand)', color: 'white' } : {}}>
                    {teamLabel || 'Team'}
                  </button>
                )}
                <button onClick={() => setActiveTab('personal')}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-all ${activeTab === 'personal' ? 'bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100 shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'}`}
                  style={activeTab === 'personal' ? { backgroundColor: 'var(--brand)', color: 'white' } : {}}>
                  Personal
                </button>
              </div>
            )}
          </div>

          {/* ============ KPI ROW — Linear-style 4 metrics at top ============
              Takes its scope from the Company-wide / Team / Personal
              toggle above. Without this prop (default), the row renders
              as "Personal" so flipping the toggle actually changes what
              you see. */}
          <DashboardKpiRow
            scope={
              activeTab === 'company'  ? 'company'
              : activeTab === 'team' && dashboardTeam ? { team: dashboardTeam }
              : 'personal'
            }
          />

          {/* ============ TODAY'S MARKET + INDUSTRY NEWS ============ */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6 items-stretch">
            <TodayMarketCard />
            <IndustryNewsCard />
          </div>

          {/* ============ QUICK ACTIONS — open modals directly ============ */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-6">
            {[
              { id: 'log', label: 'Log Activity', sub: 'Quick log a call/meeting', emoji: '📝', onClick: () => setQuickLogType('Call') },
              { id: 'task', label: 'New Task', sub: 'Schedule a follow-up', emoji: '✅', onClick: () => setShowNewTask(true) },
              { id: 'opp', label: 'New Opportunity', sub: 'Add a deal', emoji: '🎯', onClick: () => setShowNewOpp(true) },
              { id: 'account', label: 'New Account', sub: 'Add a customer', emoji: '🏢', onClick: () => setShowNewAccount(true) },
              { id: 'contact', label: 'New Contact', sub: 'Add a person', emoji: '👤', onClick: () => setShowNewContact(true) },
            ].map((a) => (
              <button key={a.id} onClick={a.onClick} className="text-left">
                <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 hover:border-green-400 dark:hover:border-green-500 hover:shadow-md transition-all rounded-xl p-4 cursor-pointer h-full">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-lg flex items-center justify-center text-xl flex-shrink-0" style={{ backgroundColor: '#f0f7ee' }}>{a.emoji}</div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">+ {a.label}</p>
                      <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">{a.sub}</p>
                    </div>
                  </div>
                </div>
              </button>
            ))}
          </div>

          {/* Team members chips */}
          {activeTab === 'team' && teamMembers.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-4 items-center">
              <span className="text-xs text-gray-400 dark:text-gray-500">Team members:</span>
              {teamMembers.map((m) => (
                <span key={m.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-full text-xs text-gray-700 dark:text-gray-200">
                  <span className="w-5 h-5 rounded-full flex items-center justify-center text-white text-[9px] font-semibold" style={{ backgroundColor: 'var(--brand)' }}>
                    {m.name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)}
                  </span>
                  {m.name}
                  {(m as { team?: string }).team === 'swine' && (
                    <span className="text-[10px] px-1 py-0.5 rounded" style={{ backgroundColor: '#E6F1FB', color: '#185FA5' }}>Swine</span>
                  )}
                </span>
              ))}
            </div>
          )}
          {activeTab === 'team' && !currentTeam && (
            <div className="mb-4 px-4 py-3 rounded-lg text-sm dark:bg-amber-950/40 dark:text-amber-300" style={{ backgroundColor: '#FAEEDA', color: '#854F0B' }}>
              You are not assigned to a team yet. Contact your admin to be added to a team.
            </div>
          )}

          {/* ============ MY FOCUS + MY DEALS ============ */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
            {/* MY FOCUS — left column */}
            <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-gray-100 dark:border-slate-800 overflow-hidden">
              <div className="px-5 py-3 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">🎯 My Focus</h2>
                  <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5">What needs your attention today</p>
                </div>
              </div>
              <div className="divide-y divide-gray-50 dark:divide-slate-800">
                {(() => {
                  const todayMs = new Date().getTime();
                  const items: Array<{ icon: string; label: string; sub: string; count: number; link: string; color: string }> = [];
                  // Overdue tasks (own)
                  const myOverdue = allTasks.filter((t) => t.ownerId === userId && t.status !== 'Completed' && t.dueDate && t.dueDate < TODAY);
                  if (myOverdue.length > 0) items.push({ icon: '⚠️', label: 'Overdue tasks', sub: `Past due deadline`, count: myOverdue.length, link: '/tasks', color: '#dc2626' });
                  // Due today
                  const myDueToday = allTasks.filter((t) => t.ownerId === userId && t.status !== 'Completed' && t.dueDate === TODAY);
                  if (myDueToday.length > 0) items.push({ icon: '📋', label: 'Tasks due today', sub: 'Wrap up by end of day', count: myDueToday.length, link: '/tasks', color: '#d97706' });
                  // Closing within 7 days (own)
                  const myClosing = allOpps.filter((o) => {
                    if (o.ownerId !== userId || !o.closeDate || o.stage === 'Won' || o.stage === 'Stalled or Lost') return false;
                    const days = Math.floor((new Date(o.closeDate + 'T00:00:00').getTime() - todayMs) / 86400000);
                    return days >= 0 && days <= 7;
                  });
                  if (myClosing.length > 0) items.push({ icon: '🎯', label: 'Deals closing this week', sub: `${formatCompact(myClosing.reduce((s, o) => s + (Number(o.amount) || 0), 0))} at stake`, count: myClosing.length, link: '/opportunities', color: '#2563eb' });
                  // Complexes neglected (own children, 60+ days)
                  const myNeglectedChildren = accounts
                    .filter((a) => a.parentAccountId && a.ownerId === userId)
                    .filter((a) => {
                      const acts = allActivities.filter((x) => x.accountId === a.id);
                      const last = acts.length > 0 ? acts.map((x) => x.date).sort().reverse()[0] : '';
                      const days = last ? Math.floor((todayMs - new Date(last + 'T00:00:00').getTime()) / 86400000) : 999;
                      return days >= 60;
                    });
                  if (myNeglectedChildren.length > 0) {
                    // For single neglected complex → go to that account directly.
                    // For multiple → go to the parent integration's detail (shows full Complex table with status).
                    const first = myNeglectedChildren[0];
                    const allSameParent = myNeglectedChildren.every((c) => c.parentAccountId === first.parentAccountId);
                    const targetId = (myNeglectedChildren.length === 1 || !allSameParent) ? first.id : (first.parentAccountId || first.id);
                    items.push({ icon: '◆', label: 'Complexes neglected', sub: 'No contact in 60+ days', count: myNeglectedChildren.length, link: `/accounts/${targetId}`, color: '#7c3aed' });
                  }
                  // Birthdays this week
                  const today = new Date();
                  const upcomingBirthdays = contacts.filter((c) => {
                    if (!c.birthday) return false;
                    const md = c.birthday.substring(5);
                    const eventDate = new Date(today.getFullYear(), parseInt(md.split('-')[0]) - 1, parseInt(md.split('-')[1]));
                    const diff = Math.floor((eventDate.getTime() - today.getTime()) / 86400000);
                    return diff >= 0 && diff <= 7;
                  });
                  if (upcomingBirthdays.length > 0) items.push({ icon: '🎂', label: 'Birthdays this week', sub: 'Send a quick note', count: upcomingBirthdays.length, link: '/contacts', color: '#db2777' });

                  if (items.length === 0) {
                    return (
                      <EmptyState
                        icon="🌟"
                        title="All clear!"
                        description="Nothing urgent today. Great work."
                      />
                    );
                  }
                  return items.map((item, i) => (
                    <Link key={i} href={item.link} className="flex items-center gap-3 px-5 py-3 hover:bg-gray-50 dark:hover:bg-slate-800 transition-colors">
                      <span className="text-xl flex-shrink-0">{item.icon}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-800 dark:text-gray-200">{item.label}</p>
                        <p className="text-[11px] text-gray-400 dark:text-gray-500">{item.sub}</p>
                      </div>
                      <span className="text-base font-bold flex-shrink-0" style={{ color: item.color }}>{item.count}</span>
                      <span className="text-gray-300 dark:text-gray-600">→</span>
                    </Link>
                  ));
                })()}
              </div>
            </div>

            {/* MY DEALS — right column (spans 2) */}
            <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-gray-100 dark:border-slate-800 overflow-hidden">
              <div className="px-5 py-3 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">💼 My Deals</h2>
                  <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5">Pipeline snapshot</p>
                </div>
                <Link href="/opportunities" className="text-xs font-medium hover:underline text-brand dark:text-emerald-300">View all →</Link>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-gray-50 dark:divide-slate-800">
                <div className="p-5">
                  <p className="text-[10px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider">Open Deals</p>
                  <p className="text-2xl font-bold text-gray-900 dark:text-gray-100 mt-1">{openOpps.length}</p>
                  <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5">Active pipeline</p>
                </div>
                <div className="p-5">
                  <p className="text-[10px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider">Pipeline Value</p>
                  <p className="text-2xl font-bold mt-1 text-brand dark:text-white">{formatCompact(pipelineValue)}</p>
                  <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5">Sum of open</p>
                </div>
                <div className="p-5">
                  <p className="text-[10px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider">Weighted</p>
                  <p className="text-2xl font-bold text-blue-700 dark:text-blue-400 mt-1">{formatCompact(openOpps.reduce((s, o) => s + (Number(o.amount) || 0) * ((Number(o.probability) || 0) / 100), 0))}</p>
                  <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5">× probability</p>
                </div>
                <div className="p-5">
                  <p className="text-[10px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider">Won This Month</p>
                  <p className="text-2xl font-bold text-green-600 dark:text-green-400 mt-1">{wonThisMonth.length}</p>
                  <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5">{formatCompact(wonAmount)}</p>
                </div>
              </div>
              {/* Mini stage strip */}
              <div className="px-5 py-3 bg-gray-50 dark:bg-slate-800 border-t border-gray-100 dark:border-slate-800">
                <p className="text-[10px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">Stage Distribution</p>
                <div className="flex gap-1 h-3 rounded-full overflow-hidden bg-gray-200 dark:bg-slate-700">
                  {pipelineByStage.filter((s) => s.amount > 0 && s.stage !== 'Won').map((s) => (
                    <div
                      key={s.stage}
                      style={{ width: `${pipelineValue > 0 ? (s.amount / pipelineValue) * 100 : 0}%`, backgroundColor: s.fill }}
                      title={`${s.stage}: ${formatCurrency(s.amount)}`}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2">
                  {pipelineByStage.filter((s) => s.amount > 0 && s.stage !== 'Won').map((s) => (
                    <div key={s.stage} className="flex items-center gap-1 text-[11px]">
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.fill }} />
                      <span className="text-gray-600 dark:text-gray-300">{s.stage}</span>
                      <span className="text-gray-400 dark:text-gray-500">· {formatCompact(s.amount)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Prospecting Pace — sales-director-requested self-coaching
              mirror. Shows Call/Email/Meeting rates per business week
              over 1/2/4 week windows so a rep can spot a sustained
              slowdown. Managers get a per-teammate + Team-total
              picker. Placed right below My Focus / My Deals so it
              lands above the fold on first login. */}
          <ProspectingPaceCard
            activities={allActivities}
            opportunities={allOpps}
            currentUserId={userId}
            currentUserName={userName}
            isManager={canViewTeam}
            // Company-wide viewers (admin / administrative_manager /
            // ceo) get EVERY active sales-oriented user in their
            // picker regardless of their own team. Their own team
            // (usually "management") has no sales activities to look
            // at, so filtering to it hid the reps we actually want to
            // inspect. Non-admin managers keep their scoped team list.
            teamMembers={
              canViewCompany
                ? users.filter((u) => u.status === 'active' && ['sales', 'sales_director', 'marketing', 'technical_manager', 'coo'].includes(u.role))
                : teamMembers
            }
          />

          {/* Activity Leaderboard — DISABLED per redesign. Set to `true` to re-enable. */}
          {false && leaderboard.length > 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-gray-100 dark:border-slate-800 overflow-hidden mb-6">
              <div className="px-6 py-4 border-b border-gray-100 dark:border-slate-800">
                <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Activity Leaderboard</h2>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Call=3 Meeting=5 Email=2 Note=1 Task Done=2 New Opp=2</p>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 dark:border-slate-800 bg-gray-50 dark:bg-slate-800">
                    <th className="w-10 text-center px-3 py-2.5 text-xs text-gray-500 dark:text-gray-400">#</th>
                    <th className="text-left px-4 py-2.5 text-xs text-gray-500 dark:text-gray-400 font-medium">Team Member</th>
                    <th className="text-center px-2 py-2.5 text-xs text-gray-500 dark:text-gray-400 font-medium">Calls</th>
                    <th className="text-center px-2 py-2.5 text-xs text-gray-500 dark:text-gray-400 font-medium">Meetings</th>
                    <th className="text-center px-2 py-2.5 text-xs text-gray-500 dark:text-gray-400 font-medium">Emails</th>
                    <th className="text-center px-2 py-2.5 text-xs text-gray-500 dark:text-gray-400 font-medium">Notes</th>
                    <th className="text-center px-2 py-2.5 text-xs text-gray-500 dark:text-gray-400 font-medium">Tasks</th>
                    <th className="text-center px-2 py-2.5 text-xs text-gray-500 dark:text-gray-400 font-medium">Opps</th>
                    <th className="text-right px-3 py-2.5 text-xs text-gray-500 dark:text-gray-400 font-medium">Points</th>
                    <th className="text-right px-3 py-2.5 text-xs text-gray-500 dark:text-gray-400 font-medium">vs LM</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderboard.slice(0, 10).map((entry, i) => {
                    const trend = entry.prevPoints > 0 ? Math.round(((entry.points - entry.prevPoints) / entry.prevPoints) * 100) : null;
                    const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '';
                    return (
                      <tr key={entry.user.id} className="border-b border-gray-50 dark:border-slate-800 hover:bg-gray-50/60 dark:hover:bg-slate-800/40">
                        <td className="text-center px-3 py-3 text-xs text-gray-400 dark:text-gray-500">{medal || i + 1}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-full flex items-center justify-center text-white text-[10px] font-semibold flex-shrink-0" style={{ backgroundColor: 'var(--brand)' }}>
                              {entry.user.name.split(' ').map((n: string) => n[0]).join('').toUpperCase().slice(0, 2)}
                            </div>
                            <span className="font-medium text-gray-800 dark:text-gray-200">{entry.user.name}</span>
                          </div>
                        </td>
                        <td className="text-center px-2 py-3 text-blue-600 dark:text-blue-400 font-medium">{entry.calls || '-'}</td>
                        <td className="text-center px-2 py-3 text-purple-600 dark:text-purple-400 font-medium">{entry.meetings || '-'}</td>
                        <td className="text-center px-2 py-3 text-green-600 dark:text-green-400 font-medium">{entry.emails || '-'}</td>
                        <td className="text-center px-2 py-3 text-gray-500 dark:text-gray-400">{entry.notes || '-'}</td>
                        <td className="text-center px-2 py-3 text-amber-600 dark:text-amber-400 font-medium">{entry.tasksCompleted || '-'}</td>
                        <td className="text-center px-2 py-3 text-teal-600 dark:text-teal-400 font-medium">{entry.oppsWon || '-'}</td>
                        <td className="text-right px-3 py-3 font-bold text-brand dark:text-white">{entry.points}</td>
                        <td className="text-right px-3 py-3">
                          {trend !== null ? (
                            <span className={`text-xs font-medium ${trend >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500 dark:text-red-400'}`}>{trend >= 0 ? '↑' : '↓'}{Math.abs(trend)}%</span>
                          ) : entry.points > 0 ? (
                            <span className="text-xs text-green-600 dark:text-green-400 font-medium">NEW</span>
                          ) : <span className="text-xs text-gray-400 dark:text-gray-500">-</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* ============ Recent Activity + My Tasks 2-column ============ */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Recent Activity — each row links directly to its account */}
            <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-gray-100 dark:border-slate-800 p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Recent Activity</h2>
                <span className="text-xs text-gray-400 dark:text-gray-500">Click to open</span>
              </div>
              {recentActivities.length === 0 ? (
                <EmptyState
                  icon="📭"
                  title="No recent activity yet"
                  description="Logged calls, meetings, and notes will appear here."
                  variant="compact"
                />
              ) : (
                <ul className="space-y-1">
                  {recentActivities.map((act) => {
                    const contactName = getContactName(act.contactId);
                    const accountName = getAccountName(act.accountId);
                    const row = (
                      <div className="flex gap-3 px-2 py-2 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-800 transition-colors">
                        <span className="text-lg flex-shrink-0 mt-0.5">{typeIcon[act.type]}</span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-medium text-gray-800 dark:text-gray-200 leading-tight line-clamp-1">{act.subject}</p>
                            <span className="text-xs text-gray-400 dark:text-gray-500 whitespace-nowrap flex-shrink-0">{formatDate(act.date)}</span>
                          </div>
                          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                            {contactName && <span>{contactName}</span>}
                            {contactName && accountName && <span className="text-gray-300 dark:text-gray-600"> · </span>}
                            {accountName && <span className="font-medium text-brand dark:text-emerald-300">{accountName}</span>}
                          </p>
                          <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5 line-clamp-1">{act.description}</p>
                        </div>
                      </div>
                    );
                    // Prefer the account link (most actionable — the account page
                    // shows everything: contacts, opps, activities). Fall back to
                    // the contact link when the activity only carries a contact
                    // (e.g. BCC emails to a person whose Contact lacks an Account).
                    const linkHref = act.accountId
                      ? `/accounts/${act.accountId}`
                      : act.contactId
                        ? `/contacts/${act.contactId}`
                        : null;
                    return (
                      <li key={act.id} className="border-b border-gray-50 dark:border-slate-800 last:border-0">
                        {linkHref ? (
                          <Link href={linkHref} className="block">{row}</Link>
                        ) : row}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* My Tasks — open tasks, sorted by due date with overdue / due-today badges */}
            <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-gray-100 dark:border-slate-800 p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">My Tasks</h2>
                <Link href="/tasks" className="text-xs font-medium hover:underline text-brand dark:text-emerald-300">View all →</Link>
              </div>
              {taskList.length === 0 ? (
                <EmptyState
                  icon="✅"
                  title="All caught up!"
                  description="No open tasks right now."
                  variant="compact"
                />
              ) : (
                <ul className="space-y-1">
                  {taskList.slice(0, 12).map((task) => {
                    const isOverdue = task.dueDate < TODAY;
                    const isDueToday = task.dueDate === TODAY;
                    const accountName = getAccountName(task.relatedAccountId);
                    const priorityColor = task.priority === 'High' ? 'bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300' : task.priority === 'Medium' ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-300' : 'bg-gray-50 dark:bg-slate-800 text-gray-500 dark:text-gray-400';
                    return (
                      <li key={task.id} className={`flex items-start gap-3 px-2 py-2 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-800 transition-colors border-b border-gray-50 dark:border-slate-800 last:border-0 ${isOverdue ? 'bg-red-50/30 dark:bg-red-950/20' : ''}`}>
                        <button
                          onClick={(e) => { e.preventDefault(); toggleTask(task.id); setToast('Task completed'); }}
                          className="mt-0.5 flex-shrink-0 w-4 h-4 rounded border-2 border-gray-300 dark:border-gray-600 hover:border-green-500 hover:bg-green-50 dark:hover:border-green-500 dark:hover:bg-green-950/40 transition-colors"
                          aria-label="Mark complete"
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-gray-800 dark:text-gray-200 truncate">{task.subject}</p>
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            <span className={`text-xs ${isOverdue ? 'text-red-600 dark:text-red-400 font-medium' : isDueToday ? 'text-amber-600 dark:text-amber-400 font-medium' : 'text-gray-400 dark:text-gray-500'}`}>
                              {isDueToday ? 'Due today' : isOverdue ? `Overdue · ${formatDate(task.dueDate)}` : `Due ${formatDate(task.dueDate)}`}
                            </span>
                            {accountName && <span className="text-xs text-gray-400 dark:text-gray-500 truncate">· {accountName}</span>}
                          </div>
                        </div>
                        <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium flex-shrink-0 ${priorityColor}`}>
                          {task.priority}
                        </span>
                      </li>
                    );
                  })}
                  {taskList.length > 12 && (
                    <li className="text-center pt-2">
                      <Link href="/tasks" className="text-xs text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 underline">+{taskList.length - 12} more</Link>
                    </li>
                  )}
                </ul>
              )}
            </div>
          </div>

        </div>
      </main>

      {toast && <Toast message={toast} onDone={() => setToast(null)} />}

      {quickLogType && (
        <QuickLogModal
          onClose={() => setQuickLogType(null)}
          initialType={quickLogType}
        />
      )}

      {showNewTask && (
        <NewTaskModal
          onClose={() => setShowNewTask(false)}
          onSave={() => { setShowNewTask(false); setToast('Task created'); }}
        />
      )}

      {showNewOpp && (
        <NewOpportunityModal
          onClose={() => setShowNewOpp(false)}
          onSave={() => { setShowNewOpp(false); setToast('Opportunity created'); }}
        />
      )}

      {showNewAccount && (
        <NewAccountModal
          onClose={() => setShowNewAccount(false)}
          onSave={() => { setShowNewAccount(false); setToast('Account created'); }}
        />
      )}

      {showNewContact && (
        <NewContactModal
          onClose={() => setShowNewContact(false)}
          onSave={() => { setShowNewContact(false); setToast('Contact created'); }}
        />
      )}
    </div>
  );
}
