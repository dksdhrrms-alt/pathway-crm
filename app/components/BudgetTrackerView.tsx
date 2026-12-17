'use client';

/**
 * Shared Budget Tracker view — used by /rnd-budget and /marketing-budget.
 *
 *   <BudgetTrackerView scope="rnd" title="R&D Budget Tracker" />
 *   <BudgetTrackerView scope="marketing" title="Marketing Budget Tracker" />
 *
 * Model (2026-12-17 redesign): budget is set ANNUALLY per team. The
 * grid shows each month's actual spend in YTD context.
 *
 *   ┌──────────┬────────────┬── J   F   M … D ──┬──────────────┐
 *   │  Team    │ Annual (✎) │  monthly spend bars │  YTD + %     │
 *   └──────────┴────────────┴─────────────────────┴──────────────┘
 *
 *   - Each month cell shows that month's spend amount; the fill height
 *     scales to annual/12 (red when a month blows past fair share).
 *   - The right column shows YTD spent / annual + a small progress bar.
 *   - A Total row at the bottom carries a big progress bar with a
 *     vertical "today" marker so you see pace vs year at a glance.
 *
 * All data flows through lib/budgetTracker → /api/db (service-role on
 * the server). Browser has no direct Supabase access.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import TopBar from '@/app/components/TopBar';
import Toast from '@/app/components/Toast';
import { Modal } from '@/app/components/ui/Modal';
import {
  teamsForScope, MONTHS_SHORT, MONTHS_LONG,
  buildTeamSummaries, summarize, fmtMoney,
  listPlans, upsertAnnualPlan, listExpenses, createExpense, deleteExpense,
  type BudgetScope, type BudgetPlan, type BudgetExpense, type TeamId,
} from '@/lib/budgetTracker';
import { Plus, Trash2, TrendingUp, Wallet } from 'lucide-react';

interface Props {
  scope: BudgetScope;
  title: string;
  /** optional subtitle under the H1 */
  subtitle?: string;
}

export default function BudgetTrackerView({ scope, title, subtitle }: Props) {
  const now = new Date();
  const thisYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1; // 1-12

  const [year, setYear] = useState<number>(thisYear);
  const [plans, setPlans] = useState<BudgetPlan[]>([]);
  const [expenses, setExpenses] = useState<BudgetExpense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [editingTeam, setEditingTeam] = useState<TeamId | null>(null);
  const [draftValue, setDraftValue] = useState<string>('');
  const [addingExpense, setAddingExpense] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [p, e] = await Promise.all([listPlans(scope, year), listExpenses(scope, year)]);
      setPlans(p); setExpenses(e);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally { setLoading(false); }
  }, [scope, year]);

  useEffect(() => { load(); }, [load]);

  const teams = useMemo(() => teamsForScope(scope), [scope]);
  const teamSummaries = useMemo(() => buildTeamSummaries(plans, expenses, scope), [plans, expenses, scope]);
  const { annualPlanned, ytdSpent, remaining } = useMemo(
    () => summarize(plans, expenses, scope),
    [plans, expenses, scope],
  );
  const yearFraction = useMemo(() => {
    if (year < thisYear) return 1;
    if (year > thisYear) return 0;
    // Days-elapsed / 365 is fine for pace comparison.
    const start = new Date(thisYear, 0, 1).getTime();
    const end = new Date(thisYear + 1, 0, 1).getTime();
    return Math.min(1, Math.max(0, (now.getTime() - start) / (end - start)));
  }, [year, thisYear, now]);
  const pctOfAnnual = annualPlanned > 0 ? ytdSpent / annualPlanned : 0;
  const paceHint =
    annualPlanned === 0 ? 'Set an annual budget'
    : pctOfAnnual > yearFraction + 0.05 ? 'Spending ahead of plan'
    : pctOfAnnual < yearFraction - 0.05 ? 'Spending below plan'
    : 'On track';

  async function saveDraft() {
    if (!editingTeam) return;
    const raw = draftValue.replace(/[^\d.-]/g, '');
    const amt = Number(raw);
    const prevTeam = teamSummaries.find((t) => t.team === editingTeam);
    const prev = prevTeam?.annual ?? 0;
    if (!Number.isFinite(amt) || amt < 0) { setEditingTeam(null); return; }
    if (amt === prev) { setEditingTeam(null); return; }
    try {
      await upsertAnnualPlan({ scope, team: editingTeam, year, plannedAmount: amt });
      await load();
      setToast(`${teams.find((t) => t.id === editingTeam)?.label} annual budget updated`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setEditingTeam(null);
  }

  // Cell fill height = monthly spend / (annual/12), capped at 120% for visual.
  function cellFill(amount: number, fairShare: number): { pct: number; over: boolean } {
    if (fairShare <= 0) return { pct: amount > 0 ? 1 : 0, over: amount > 0 };
    const over = amount > fairShare;
    return { pct: Math.min(1.2, amount / fairShare), over };
  }

  const recentExpenses = useMemo(
    () => [...expenses].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 10),
    [expenses],
  );

  const years = Array.from({ length: 5 }, (_, i) => thisYear + 1 - i);

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-slate-950">
      <TopBar />
      <main className="pt-16 px-6 pb-10">
        <div className="max-w-7xl mx-auto">

          {/* Header */}
          <div className="mt-6 mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
                <Wallet className="w-6 h-6 text-brand" />
                {title}
              </h1>
              {subtitle && <p className="text-sm text-muted-fg mt-0.5">{subtitle}</p>}
            </div>
            <div className="flex items-center gap-2">
              <select
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="h-9 px-3 text-sm border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg"
              >
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
              <button
                onClick={() => setAddingExpense(true)}
                className="h-9 px-4 inline-flex items-center gap-1.5 rounded-lg bg-brand text-white text-sm font-medium hover:opacity-90"
              >
                <Plus className="w-4 h-4" /> Log expense
              </button>
            </div>
          </div>

          {/* Summary cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
            <SummaryCard label="Annual planned" value={fmtMoney(annualPlanned)}
              hint={annualPlanned === 0 ? 'Click any annual cell to set' : `${teams.length} teams`} />
            <SummaryCard label="YTD spent" value={fmtMoney(ytdSpent)}
              hint={annualPlanned ? `${Math.round(pctOfAnnual * 100)}% of annual` : '—'} />
            <SummaryCard label="Remaining" value={fmtMoney(remaining)}
              tone={remaining < 0 ? 'danger' : 'success'} />
            <SummaryCard label="Pace" value={paceHint}
              hint={annualPlanned ? `${Math.round(yearFraction * 100)}% of year elapsed` : undefined}
              tone={paceHint === 'Spending ahead of plan' ? 'danger'
                : paceHint === 'On track' ? 'success' : undefined} />
          </div>

          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 text-red-800 px-3 py-2 text-sm">{error}</div>
          )}

          {/* Grid */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-700 overflow-hidden mb-6">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-slate-800 text-[11px] font-semibold text-muted-fg uppercase tracking-wider">
                  <tr>
                    <th className="text-left px-3 py-2 w-28">Team</th>
                    <th className="text-right px-3 py-2 w-28">Annual</th>
                    {MONTHS_SHORT.map((m, i) => (
                      <th key={i} className={`text-center px-1 py-2 ${i + 1 === currentMonth && year === thisYear ? 'bg-brand-tint text-brand' : ''}`}>
                        {m}
                      </th>
                    ))}
                    <th className="text-right px-3 py-2 w-40">YTD</th>
                  </tr>
                </thead>
                <tbody>
                  {teamSummaries.map((row) => {
                    const team = teams.find((t) => t.id === row.team)!;
                    const isEditing = editingTeam === row.team;
                    const pct = row.pctOfAnnual;
                    const pctColor =
                      pct > 1 ? 'text-red-600 dark:text-red-400'
                      : pct > yearFraction + 0.05 ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400';
                    return (
                      <tr key={row.team} className="border-t border-gray-100 dark:border-slate-800">
                        <td className="px-3 py-2 font-medium text-gray-900 dark:text-gray-100">{team.label}</td>

                        {/* Annual budget — inline editable */}
                        <td className="px-3 py-2 text-right">
                          {isEditing ? (
                            <input
                              type="number" inputMode="decimal" autoFocus
                              value={draftValue}
                              onChange={(e) => setDraftValue(e.target.value)}
                              onBlur={() => void saveDraft()}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') { e.preventDefault(); void saveDraft(); }
                                if (e.key === 'Escape') setEditingTeam(null);
                              }}
                              placeholder="0"
                              className="w-28 h-8 px-2 text-sm text-right bg-white dark:bg-slate-900 text-gray-900 dark:text-gray-100 border-2 border-brand rounded-md focus:outline-none"
                            />
                          ) : (
                            <button
                              onClick={() => {
                                setEditingTeam(row.team);
                                setDraftValue(row.annual > 0 ? String(Math.round(row.annual)) : '');
                              }}
                              className={`px-2 py-1 text-sm rounded-md border border-dashed ${row.annual > 0
                                ? 'border-gray-300 dark:border-slate-600 text-gray-900 dark:text-gray-100 font-semibold'
                                : 'border-gray-300 dark:border-slate-700 text-muted-fg italic'}
                                hover:border-brand hover:text-brand transition-colors`}
                              title="Click to edit the annual budget"
                            >
                              {row.annual > 0 ? fmtMoney(row.annual) : 'set'}
                            </button>
                          )}
                        </td>

                        {/* Month cells — monthly spend, read-only */}
                        {row.monthly.map((amt, i) => {
                          const { pct: fillPct, over } = cellFill(amt, row.monthlyFairShare);
                          const month = i + 1;
                          const isCur = month === currentMonth && year === thisYear;
                          return (
                            <td key={i} className="px-0.5 py-1.5 align-middle">
                              <div
                                className={`relative mx-auto rounded-md ${
                                  row.annual > 0 ? 'bg-emerald-50 dark:bg-emerald-950/40'
                                  : 'bg-gray-100 dark:bg-slate-800'
                                } ${isCur ? 'ring-1 ring-brand/40' : ''}`}
                                style={{ width: '38px', height: '40px' }}
                                title={amt > 0
                                  ? `${MONTHS_LONG[i]}: ${fmtMoney(amt)} spent${row.annual > 0 ? ` (fair share ${fmtMoney(row.monthlyFairShare)})` : ''}`
                                  : `${MONTHS_LONG[i]}: no spend logged`}
                              >
                                {amt > 0 && (
                                  <div
                                    className={`absolute bottom-0 left-0 right-0 rounded-md transition-all ${
                                      over ? 'bg-red-500 dark:bg-red-600' : 'bg-emerald-500 dark:bg-emerald-600'
                                    }`}
                                    style={{ height: `${fillPct * 100}%` }}
                                  />
                                )}
                                {amt > 0 && (
                                  <div className="absolute inset-0 flex items-center justify-center text-[10px] font-semibold text-emerald-900 dark:text-emerald-100 pointer-events-none">
                                    {fmtMoney(amt)}
                                  </div>
                                )}
                              </div>
                            </td>
                          );
                        })}

                        {/* YTD column */}
                        <td className="px-3 py-2 text-right">
                          <div className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                            {fmtMoney(row.ytdSpent)}
                            {row.annual > 0 && (
                              <span className={`ml-1 text-xs ${pctColor}`}>
                                · {Math.round(pct * 100)}%
                              </span>
                            )}
                          </div>
                          {row.annual > 0 && (
                            <div className="mt-1 h-1.5 w-full rounded-full bg-gray-100 dark:bg-slate-800 overflow-hidden">
                              <div
                                className={`h-full ${pct > 1 ? 'bg-red-500' : 'bg-emerald-500'}`}
                                style={{ width: `${Math.min(100, pct * 100)}%` }}
                              />
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}

                  {/* Total row with today marker */}
                  <tr className="border-t-2 border-gray-200 dark:border-slate-700 bg-gray-50/70 dark:bg-slate-800/40">
                    <td className="px-3 py-3 font-semibold text-gray-700 dark:text-gray-200">Total</td>
                    <td className="px-3 py-3 text-right font-semibold text-gray-700 dark:text-gray-200">{fmtMoney(annualPlanned)}</td>
                    <td colSpan={12} className="px-3 py-3">
                      <div className="relative h-2.5 bg-gray-200 dark:bg-slate-700 rounded-full overflow-hidden">
                        <div
                          className={`absolute left-0 top-0 bottom-0 ${pctOfAnnual > 1 ? 'bg-red-500' : 'bg-emerald-500'}`}
                          style={{ width: `${Math.min(100, pctOfAnnual * 100)}%` }}
                        />
                        {year === thisYear && (
                          <div
                            className="absolute top-[-3px] bottom-[-3px] w-0.5 bg-rose-500"
                            style={{ left: `${yearFraction * 100}%` }}
                            title={`Today — ${Math.round(yearFraction * 100)}% of the year`}
                          />
                        )}
                      </div>
                      <div className="flex justify-between text-[10px] text-muted-fg mt-1">
                        {MONTHS_SHORT.map((m, i) => <span key={i}>{m}</span>)}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                        {fmtMoney(ytdSpent)}
                        {annualPlanned > 0 && (
                          <span className={`ml-1 text-xs ${pctOfAnnual > yearFraction + 0.05 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                            · {Math.round(pctOfAnnual * 100)}%
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-muted-fg">{paceHint}</div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {loading && (
              <div className="px-4 py-3 text-xs text-muted-fg border-t border-gray-100 dark:border-slate-800">Loading…</div>
            )}

            <div className="px-4 py-2 text-[11px] text-muted-fg border-t border-gray-100 dark:border-slate-800 flex items-center gap-4 flex-wrap">
              <span className="inline-flex items-center gap-1.5"><span className="inline-block w-3 h-3 rounded bg-emerald-500" />Within monthly fair share</span>
              <span className="inline-flex items-center gap-1.5"><span className="inline-block w-3 h-3 rounded bg-red-500" />Over monthly fair share</span>
              <span className="inline-flex items-center gap-1.5"><span className="inline-block w-0.5 h-3.5 bg-rose-500" />Today</span>
              <span className="ml-auto">Click any annual amount to edit · Enter to save · Esc to cancel</span>
            </div>
          </div>

          {/* Recent expenses */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-700 p-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-brand" /> Recent expenses
              </h2>
              <span className="text-[11px] text-muted-fg">{recentExpenses.length} of {expenses.length} shown</span>
            </div>
            {recentExpenses.length === 0 ? (
              <div className="text-sm text-muted-fg py-4 text-center">
                No expenses yet for {year}. Click <strong>Log expense</strong> above to add one.
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-[11px] font-semibold text-muted-fg uppercase tracking-wider">
                  <tr className="border-b border-gray-100 dark:border-slate-800">
                    <th className="text-left py-2 px-2 w-20">Month</th>
                    <th className="text-left py-2 px-2 w-28">Team</th>
                    <th className="text-left py-2 px-2">Name</th>
                    <th className="text-right py-2 px-2 w-24">Amount</th>
                    <th className="w-8" />
                  </tr>
                </thead>
                <tbody>
                  {recentExpenses.map((e) => (
                    <tr key={e.id} className="border-b border-gray-50 dark:border-slate-800 last:border-b-0">
                      <td className="py-2 px-2 text-muted-fg">{MONTHS_LONG[e.month - 1].slice(0, 3)} {e.year}</td>
                      <td className="py-2 px-2 capitalize">{e.team}</td>
                      <td className="py-2 px-2">
                        <div className="font-medium text-gray-900 dark:text-gray-100">{e.name}</div>
                        {e.description && <div className="text-[11px] text-muted-fg">{e.description}</div>}
                      </td>
                      <td className="py-2 px-2 text-right font-semibold tabular-nums">{fmtMoney(e.amount)}</td>
                      <td className="py-2 px-2 text-right">
                        <button
                          onClick={async () => {
                            if (!confirm(`Remove expense "${e.name}"? This can be undone from the database if needed.`)) return;
                            try { await deleteExpense(e.id); await load(); setToast('Expense removed'); }
                            catch (err) { setError(err instanceof Error ? err.message : String(err)); }
                          }}
                          className="p-1 rounded text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                          title="Delete expense"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

        </div>
      </main>

      {addingExpense && (
        <LogExpenseModal
          scope={scope}
          year={year}
          onClose={() => setAddingExpense(false)}
          onSaved={async () => { setAddingExpense(false); await load(); setToast('Expense logged'); }}
        />
      )}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </div>
  );
}

// ─── Summary card ────────────────────────────────────────────

function SummaryCard({ label, value, hint, tone }: {
  label: string; value: string; hint?: string; tone?: 'danger' | 'success';
}) {
  const valueColor =
    tone === 'danger' ? 'text-red-600 dark:text-red-400'
    : tone === 'success' ? 'text-emerald-700 dark:text-emerald-400'
    : 'text-gray-900 dark:text-gray-100';
  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-700 p-4">
      <div className="text-xs text-muted-fg">{label}</div>
      <div className={`text-2xl font-semibold mt-1 ${valueColor}`}>{value}</div>
      {hint && <div className="text-[11px] text-muted-fg mt-0.5">{hint}</div>}
    </div>
  );
}

// ─── Log expense modal ───────────────────────────────────────

function LogExpenseModal({ scope, year, onClose, onSaved }: {
  scope: BudgetScope; year: number; onClose: () => void; onSaved: () => void;
}) {
  const [team, setTeam] = useState<TeamId>('poultry');
  const [month, setMonth] = useState<number>(new Date().getMonth() + 1);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !amount) { setErr('Name and amount are required.'); return; }
    const amt = Number(amount.replace(/[^\d.-]/g, ''));
    if (!Number.isFinite(amt) || amt <= 0) { setErr('Amount must be positive.'); return; }
    setSaving(true); setErr(null);
    try {
      await createExpense({
        scope, team, year, month,
        name, description: description || null,
        amount: amt,
      });
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setSaving(false); }
  }

  return (
    <Modal onClose={onClose} size="md" blockBackdropClose={saving}>
      <Modal.Header
        title="Log expense"
        subtitle={`${scope === 'rnd' ? 'R&D' : 'Marketing'} budget · ${year}`}
        onClose={onClose}
      />
      <Modal.Body>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Team" required>
              <select value={team} onChange={(e) => setTeam(e.target.value as TeamId)}
                className="w-full h-10 border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 text-sm">
                {teamsForScope(scope).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </Field>
            <Field label="Month" required>
              <select value={month} onChange={(e) => setMonth(Number(e.target.value))}
                className="w-full h-10 border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 text-sm">
                {MONTHS_LONG.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Expense name" required>
            <input value={name} onChange={(e) => setName(e.target.value)} autoFocus
              placeholder={scope === 'rnd' ? 'HPLC columns / Contract lab / Pilot batch' : 'IPPE 2027 booth / Trade print ad / LinkedIn campaign'}
              className="w-full h-10 border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 text-sm" />
          </Field>
          <Field label="Description">
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2}
              placeholder="Optional notes"
              className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm" />
          </Field>
          <Field label="Amount (USD)" required>
            <input value={amount} onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 3200"
              inputMode="decimal"
              className="w-full h-10 border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 text-sm" />
          </Field>
          {err && <div className="text-sm text-red-600 dark:text-red-400">{err}</div>}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} disabled={saving}
              className="px-4 h-10 text-sm border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-gray-200 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-800">Cancel</button>
            <button type="submit" disabled={saving || !name.trim() || !amount}
              className="px-4 h-10 text-sm font-medium bg-brand text-white rounded-lg hover:opacity-90 disabled:opacity-50">
              {saving ? 'Saving…' : 'Log expense'}
            </button>
          </div>
        </form>
      </Modal.Body>
    </Modal>
  );
}

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-semibold uppercase tracking-wide text-muted-fg mb-1">
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      {children}
    </div>
  );
}
