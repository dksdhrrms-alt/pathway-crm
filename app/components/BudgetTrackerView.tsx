'use client';

/**
 * Shared Budget Tracker view — used by /rnd-budget and /marketing-budget.
 *
 *   <BudgetTrackerView scope="rnd" title="R&D Budget Tracker" />
 *   <BudgetTrackerView scope="marketing" title="Marketing Budget Tracker" />
 *
 * Layout:
 *   - 4 summary cards at the top (annual plan, YTD spent, remaining, overage)
 *   - 4 teams × 12 months grid
 *       · inline-editable `planned` amount per cell
 *       · colored "spent" fill bar overlay (green ≤ plan, red > plan)
 *       · click a cell to edit planned
 *       · click "Log expense" to add an actual expense
 *   - Recent expenses list below the grid (last 10)
 *
 * All data flows through lib/budgetTracker → /api/db (service-role on
 * the server). Browser has no direct Supabase access.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import TopBar from '@/app/components/TopBar';
import Toast from '@/app/components/Toast';
import { Modal } from '@/app/components/ui/Modal';
import {
  BUDGET_TEAMS, MONTHS_SHORT, MONTHS_LONG,
  buildGrid, summarize, fmtMoney,
  listPlans, upsertPlan, listExpenses, createExpense, deleteExpense,
  type BudgetScope, type BudgetPlan, type BudgetExpense, type TeamId,
} from '@/lib/budgetTracker';
import { Calendar, Plus, Trash2, TrendingUp, Wallet } from 'lucide-react';

interface Props {
  scope: BudgetScope;
  title: string;
  /** optional subtitle under the H1 */
  subtitle?: string;
}

export default function BudgetTrackerView({ scope, title, subtitle }: Props) {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState<number>(thisYear);
  const [plans, setPlans] = useState<BudgetPlan[]>([]);
  const [expenses, setExpenses] = useState<BudgetExpense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ team: TeamId; month: number } | null>(null);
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

  const grid = useMemo(() => buildGrid(plans, expenses), [plans, expenses]);
  const { annualPlanned, ytdSpent, remaining } = summarize(plans, expenses);
  const overage = expenses.reduce((s, e) => {
    const cell = grid.get(`${e.team}:${e.month}`);
    return cell && cell.over ? s + Math.max(0, cell.spent - cell.planned) : s;
  }, 0);

  async function saveDraft() {
    if (!editing) return;
    const raw = draftValue.replace(/[^\d.-]/g, '');
    const amt = Number(raw);
    if (!Number.isFinite(amt) || amt < 0) {
      setEditing(null); return;
    }
    const prev = grid.get(`${editing.team}:${editing.month}`)?.planned ?? 0;
    if (amt === prev) { setEditing(null); return; }
    try {
      await upsertPlan({
        scope, team: editing.team, year,
        month: editing.month, plannedAmount: amt,
      });
      await load();
      setToast('Monthly budget updated');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setEditing(null);
  }

  function teamRowTotal(team: TeamId): { planned: number; spent: number } {
    let planned = 0, spent = 0;
    for (let m = 1; m <= 12; m++) {
      const c = grid.get(`${team}:${m}`);
      if (c) { planned += c.planned; spent += c.spent; }
    }
    return { planned, spent };
  }

  function monthColumnTotal(m: number): number {
    let s = 0;
    for (const t of BUDGET_TEAMS) {
      const c = grid.get(`${t.id}:${m}`);
      if (c) s += c.spent;
    }
    return s;
  }

  const recentExpenses = useMemo(
    () => [...expenses].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 10),
    [expenses],
  );

  const years = Array.from({ length: 5 }, (_, i) => thisYear + 1 - i);
  const currentMonth = new Date().getMonth() + 1;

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
              hint={annualPlanned === 0 ? 'Click any cell to set' : `${BUDGET_TEAMS.length} teams × 12 months`} />
            <SummaryCard label="YTD spent" value={fmtMoney(ytdSpent)}
              hint={annualPlanned ? `${Math.round((ytdSpent / annualPlanned) * 100)}% of plan` : '—'} />
            <SummaryCard label="Remaining" value={fmtMoney(remaining)}
              tone={remaining < 0 ? 'danger' : 'success'} />
            <SummaryCard label="Over-budget months" value={fmtMoney(overage)}
              hint={overage > 0 ? 'Exceeded monthly plan' : 'All within plan'}
              tone={overage > 0 ? 'danger' : undefined} />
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
                    <th className="text-left px-3 py-2 w-40">Team</th>
                    {MONTHS_SHORT.map((m, i) => (
                      <th key={i} className={`text-center px-1 py-2 ${i + 1 === currentMonth ? 'bg-brand-tint text-brand' : ''}`}>
                        {m}
                      </th>
                    ))}
                    <th className="text-right px-3 py-2 w-28">Annual</th>
                  </tr>
                </thead>
                <tbody>
                  {BUDGET_TEAMS.map((team) => {
                    const row = teamRowTotal(team.id);
                    const pct = row.planned > 0 ? row.spent / row.planned : 0;
                    return (
                      <tr key={team.id} className="border-t border-gray-100 dark:border-slate-800">
                        <td className="px-3 py-2">
                          <div className="font-medium text-gray-900 dark:text-gray-100">{team.label}</div>
                          <div className="text-[11px] text-muted-fg">
                            {fmtMoney(row.spent)} / {fmtMoney(row.planned)}
                            {row.planned > 0 && (
                              <span className={`ml-1 ${pct > 1 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                                · {Math.round(pct * 100)}%
                              </span>
                            )}
                          </div>
                        </td>

                        {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => {
                          const cell = grid.get(`${team.id}:${month}`) ?? { planned: 0, spent: 0, over: false, pctOfPlan: 0 };
                          const isEditing = editing?.team === team.id && editing?.month === month;
                          const isPast = year < thisYear || (year === thisYear && month < currentMonth);
                          const fillPct = Math.min(1.2, cell.pctOfPlan); // cap bar at 120%
                          return (
                            <td key={month} className="px-0.5 py-1.5 align-middle">
                              <div
                                className={`relative mx-auto rounded-md cursor-pointer transition-colors
                                  ${cell.planned > 0 ? 'bg-emerald-100 dark:bg-emerald-950/50' : 'bg-gray-100 dark:bg-slate-800'}
                                  ${isPast && cell.planned === 0 ? 'opacity-50' : ''}
                                  hover:ring-2 hover:ring-brand/30`}
                                style={{ width: '42px', height: '44px' }}
                                onClick={() => {
                                  if (!isEditing) {
                                    setEditing({ team: team.id, month });
                                    setDraftValue(cell.planned > 0 ? String(Math.round(cell.planned)) : '');
                                  }
                                }}
                                title={cell.planned > 0
                                  ? `${MONTHS_LONG[month - 1]}: ${fmtMoney(cell.spent)} spent of ${fmtMoney(cell.planned)} planned`
                                  : `${MONTHS_LONG[month - 1]}: click to set monthly budget`}
                              >
                                {/* Spent bar overlay (grows from bottom) */}
                                {cell.spent > 0 && cell.planned > 0 && (
                                  <div
                                    className={`absolute bottom-0 left-0 right-0 rounded-md transition-all ${
                                      cell.over ? 'bg-red-500 dark:bg-red-600' : 'bg-emerald-500 dark:bg-emerald-600'
                                    }`}
                                    style={{ height: `${fillPct * 100}%` }}
                                  />
                                )}
                                {/* No-plan spent (red bar, no backdrop) */}
                                {cell.spent > 0 && cell.planned === 0 && (
                                  <div className="absolute inset-0 rounded-md bg-red-400/60 dark:bg-red-700/60" />
                                )}
                                {/* Inline edit input */}
                                {isEditing && (
                                  <input
                                    type="number"
                                    inputMode="decimal"
                                    autoFocus
                                    value={draftValue}
                                    onChange={(e) => setDraftValue(e.target.value)}
                                    onBlur={() => void saveDraft()}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') { e.preventDefault(); void saveDraft(); }
                                      if (e.key === 'Escape') setEditing(null);
                                    }}
                                    placeholder="0"
                                    className="absolute inset-0 w-full h-full px-1 text-center text-xs bg-white dark:bg-slate-900 text-gray-900 dark:text-gray-100 border-2 border-brand rounded-md focus:outline-none"
                                  />
                                )}
                                {/* Amount label (hidden when editing or empty) */}
                                {!isEditing && cell.planned > 0 && (
                                  <div className="absolute inset-0 flex items-center justify-center text-[10px] font-semibold text-emerald-900 dark:text-emerald-100 pointer-events-none">
                                    {fmtMoney(cell.planned)}
                                  </div>
                                )}
                              </div>
                            </td>
                          );
                        })}

                        <td className="px-3 py-2 text-right">
                          <div className="font-semibold text-gray-900 dark:text-gray-100">{fmtMoney(row.planned)}</div>
                          <div className="text-[11px] text-muted-fg">{fmtMoney(row.spent)} spent</div>
                        </td>
                      </tr>
                    );
                  })}

                  {/* Column totals footer */}
                  <tr className="border-t-2 border-gray-200 dark:border-slate-700 bg-gray-50/60 dark:bg-slate-800/40">
                    <td className="px-3 py-2 text-[11px] font-semibold text-muted-fg uppercase tracking-wider">Monthly spent</td>
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                      <td key={m} className={`text-center text-[10px] tabular-nums px-0.5 py-1 ${m === currentMonth ? 'text-brand font-semibold' : 'text-gray-500 dark:text-gray-400'}`}>
                        {monthColumnTotal(m) > 0 ? fmtMoney(monthColumnTotal(m)) : '—'}
                      </td>
                    ))}
                    <td className="px-3 py-2 text-right text-[11px] font-semibold text-gray-700 dark:text-gray-200">
                      {fmtMoney(ytdSpent)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {loading && (
              <div className="px-4 py-3 text-xs text-muted-fg border-t border-gray-100 dark:border-slate-800">
                Loading…
              </div>
            )}

            <div className="px-4 py-2 text-[11px] text-muted-fg border-t border-gray-100 dark:border-slate-800 flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5"><span className="inline-block w-3 h-3 rounded bg-emerald-500" />Within plan</span>
              <span className="inline-flex items-center gap-1.5"><span className="inline-block w-3 h-3 rounded bg-red-500" />Over plan</span>
              <span className="inline-flex items-center gap-1.5"><span className="inline-block w-3 h-3 rounded bg-emerald-100 dark:bg-emerald-950/50" />Planned, nothing spent</span>
              <span className="ml-auto">Click any cell to set a monthly budget · Enter to save · Esc to cancel</span>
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
                {BUDGET_TEAMS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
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

// Un-used import keeper so lucide-react doesn't tree-shake the icon
// subset we might want for future variants.
export const _unused = Calendar;
