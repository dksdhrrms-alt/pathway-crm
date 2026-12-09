'use client';

/**
 * /directory — company staff directory.
 *
 * Everyone can view (same permission tier as Accounts/Contacts).
 * Add / Edit / Delete are gated to admin tier (admin / ceo /
 * administrative_manager). The form captures name, title, email,
 * phone and month-day birthday; year is deliberately left out of
 * the schema.
 *
 * A separate "🎂 Upcoming birthdays" card at the top highlights
 * the next 30 days of birthdays so the UI pays off the same data
 * that the Daily Birthday cron uses to fire emails.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import TopBar from '@/app/components/TopBar';
import Toast from '@/app/components/Toast';
import { Modal } from '@/app/components/ui/Modal';
import { SkeletonTable } from '@/app/components/ui/Skeleton';
import EmptyState from '@/app/components/EmptyState';
import {
  listDirectory, upsertDirectoryEntry, deactivateDirectoryEntry, deleteDirectoryEntry,
  formatBirthday, daysUntilBirthday, type DirectoryEntry,
} from '@/lib/directory';
import { Cake, Pencil, Trash2, UserX, UserPlus, Phone, Mail } from 'lucide-react';

const ADMIN_TIER = new Set(['admin', 'ceo', 'coo', 'administrative_manager']);

export default function DirectoryPage() {
  const { data: session } = useSession();
  const role = ((session?.user as { role?: string })?.role || '').toLowerCase();
  const canEdit = ADMIN_TIER.has(role);

  const [entries, setEntries] = useState<DirectoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [showInactive, setShowInactive] = useState(false);
  const [search, setSearch] = useState('');
  const [editEntry, setEditEntry] = useState<DirectoryEntry | null>(null);
  const [adding, setAdding] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const list = await listDirectory({ includeInactive: showInactive });
      setEntries(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setLoading(false); }
  }, [showInactive]);

  useEffect(() => { load(); }, [load]);

  const q = search.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!q) return entries;
    return entries.filter((e) => {
      const hay = `${e.firstName} ${e.lastName} ${e.title ?? ''} ${e.email ?? ''} ${e.phone ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [entries, q]);

  // Next 30 days of birthdays, sorted by days-away.
  const upcoming = useMemo(() => {
    const today = new Date();
    return entries
      .filter((e) => e.active && e.birthMonth && e.birthDay)
      .map((e) => ({ entry: e, days: daysUntilBirthday(e.birthMonth, e.birthDay, today) ?? 999 }))
      .filter((x) => x.days <= 30)
      .sort((a, b) => a.days - b.days);
  }, [entries]);

  async function handleSave(patch: Partial<DirectoryEntry> & { firstName: string; lastName: string }) {
    try {
      await upsertDirectoryEntry(patch);
      await load();
      setEditEntry(null); setAdding(false);
      setToast(patch.id ? 'Entry updated' : 'Entry added');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function handleDeactivate(e: DirectoryEntry) {
    if (!confirm(`Mark "${e.firstName} ${e.lastName}" as inactive (left the company)?\n\nThis keeps their record for historical emails; use "Delete permanently" instead to remove entirely.`)) return;
    try { await deactivateDirectoryEntry(e.id); await load(); setToast('Marked inactive'); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
  }

  async function handleDelete(e: DirectoryEntry) {
    if (!confirm(`Permanently delete "${e.firstName} ${e.lastName}"? This cannot be undone.`)) return;
    try { await deleteDirectoryEntry(e.id); await load(); setToast(`Deleted ${e.firstName}`); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-slate-950">
        <TopBar searchValue={search} onSearchChange={setSearch} placeholder="Search directory..." />
        <main className="pt-16 px-6 pb-10">
          <div className="max-w-5xl mx-auto">
            <div className="mt-6 mb-6">
              <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Directory</h1>
              <p className="text-sm text-muted-fg mt-0.5">Loading…</p>
            </div>
            <SkeletonTable rows={8} cols={5} />
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-slate-950">
      <TopBar searchValue={search} onSearchChange={setSearch} placeholder="Search directory..." />
      <main className="pt-16 px-6 pb-10">
        <div className="max-w-5xl mx-auto">
          <div className="mt-6 mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Directory</h1>
              <p className="text-sm text-muted-fg mt-0.5">
                {filtered.length} {filtered.length === 1 ? 'person' : 'people'}
                {canEdit && <> &middot; <span className="text-brand">You can edit this list</span></>}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs text-muted-fg cursor-pointer">
                <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} className="accent-brand" />
                Show inactive
              </label>
              {canEdit && (
                <button
                  onClick={() => setAdding(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-brand text-white text-sm font-medium hover:opacity-90"
                >
                  <UserPlus className="w-4 h-4" /> Add person
                </button>
              )}
            </div>
          </div>

          {/* Upcoming birthdays */}
          {upcoming.length > 0 && (
            <div className="mb-5 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 p-4">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-amber-800 dark:text-amber-200 mb-2">
                <Cake className="w-4 h-4" /> Upcoming birthdays (next 30 days)
              </div>
              <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-amber-900 dark:text-amber-100">
                {upcoming.map(({ entry, days }) => (
                  <li key={entry.id}>
                    <strong>{entry.firstName} {entry.lastName}</strong>
                    <span className="text-amber-700 dark:text-amber-300 ml-1.5">
                      · {formatBirthday(entry.birthMonth, entry.birthDay)}
                      {days === 0 ? ' — today 🎉' : days === 1 ? ' — tomorrow' : ` — in ${days} days`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 text-red-800 px-3 py-2 text-sm">{error}</div>
          )}

          {filtered.length === 0 ? (
            <div className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900">
              <EmptyState icon="👥" title="No one here yet" description={canEdit ? 'Click "Add person" to seed the directory.' : 'No one matches your search.'} />
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-700 overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-slate-800 text-[11px] font-semibold text-muted-fg uppercase tracking-wide">
                  <tr>
                    <th className="text-left px-4 py-2.5">Name</th>
                    <th className="text-left px-4 py-2.5">Title</th>
                    <th className="text-left px-4 py-2.5">Email</th>
                    <th className="text-left px-4 py-2.5">Phone</th>
                    <th className="text-left px-4 py-2.5">Birthday</th>
                    {canEdit && <th className="w-24" />}
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((e) => {
                    const bday = formatBirthday(e.birthMonth, e.birthDay);
                    const isToday = e.birthMonth && e.birthDay && daysUntilBirthday(e.birthMonth, e.birthDay) === 0;
                    return (
                      <tr key={e.id}
                          className={`border-t border-gray-100 dark:border-slate-800 hover:bg-gray-50 dark:hover:bg-slate-800/40 ${e.active ? '' : 'opacity-50'}`}>
                        <td className="px-4 py-2.5 font-medium text-gray-900 dark:text-gray-100">
                          {e.firstName} {e.lastName}
                          {!e.active && <span className="ml-2 text-[10px] uppercase text-gray-400 bg-gray-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">Inactive</span>}
                        </td>
                        <td className="px-4 py-2.5 text-gray-600 dark:text-gray-300">{e.title ?? <span className="text-muted-fg">—</span>}</td>
                        <td className="px-4 py-2.5">
                          {e.email ? (
                            <a href={`mailto:${e.email}`} className="inline-flex items-center gap-1 text-brand dark:text-emerald-300 hover:underline">
                              <Mail className="w-3 h-3" />{e.email}
                            </a>
                          ) : <span className="text-muted-fg">—</span>}
                        </td>
                        <td className="px-4 py-2.5 text-gray-700 dark:text-gray-200">
                          {e.phone ? (
                            <a href={`tel:${e.phone.replace(/[^+\d]/g, '')}`} className="inline-flex items-center gap-1 hover:underline">
                              <Phone className="w-3 h-3" />{e.phone}
                            </a>
                          ) : <span className="text-muted-fg">—</span>}
                        </td>
                        <td className="px-4 py-2.5">
                          {bday ? (
                            <span className={isToday ? 'text-amber-700 dark:text-amber-300 font-semibold' : 'text-gray-700 dark:text-gray-200'}>
                              {isToday && '🎂 '}{bday}
                            </span>
                          ) : <span className="text-muted-fg italic text-xs">not set</span>}
                        </td>
                        {canEdit && (
                          <td className="px-4 py-2.5 text-right">
                            <div className="flex items-center justify-end gap-0.5">
                              <button onClick={() => setEditEntry(e)} className="p-1 rounded text-gray-400 hover:text-brand hover:bg-brand-tint" title="Edit"><Pencil className="w-3.5 h-3.5" /></button>
                              {e.active && (
                                <button onClick={() => handleDeactivate(e)} className="p-1 rounded text-gray-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40" title="Mark inactive (left company)"><UserX className="w-3.5 h-3.5" /></button>
                              )}
                              <button onClick={() => handleDelete(e)} className="p-1 rounded text-gray-400 hover:text-red-500 hover:bg-red-50" title="Delete permanently"><Trash2 className="w-3.5 h-3.5" /></button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>

      {(adding || editEntry) && (
        <DirectoryEntryModal
          initial={editEntry}
          onClose={() => { setAdding(false); setEditEntry(null); }}
          onSave={handleSave}
        />
      )}

      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────

const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];

function DirectoryEntryModal({ initial, onClose, onSave }: {
  initial: DirectoryEntry | null;
  onClose: () => void;
  onSave: (patch: Partial<DirectoryEntry> & { firstName: string; lastName: string }) => void;
}) {
  const [firstName, setFirst] = useState(initial?.firstName ?? '');
  const [lastName, setLast] = useState(initial?.lastName ?? '');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [email, setEmail] = useState(initial?.email ?? '');
  const [phone, setPhone] = useState(initial?.phone ?? '');
  const [birthMonth, setBM] = useState<number | ''>(initial?.birthMonth ?? '');
  const [birthDay, setBD] = useState<number | ''>(initial?.birthDay ?? '');
  const [active, setActive] = useState(initial?.active ?? true);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!firstName.trim() || !lastName.trim()) return;
    setSaving(true);
    try {
      await onSave({
        id: initial?.id,
        firstName, lastName, title, email, phone,
        birthMonth: birthMonth === '' ? null : Number(birthMonth),
        birthDay: birthDay === '' ? null : Number(birthDay),
        active,
      });
    } finally { setSaving(false); }
  }

  return (
    <Modal onClose={onClose} size="lg" blockBackdropClose={saving}>
      <Modal.Header
        title={initial ? 'Edit directory entry' : 'Add person'}
        subtitle="Name is required. Birthday is used by the daily birthday email — year is deliberately not stored."
        onClose={onClose}
      />
      <Modal.Body>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="First name" required>
              <input value={firstName} onChange={(e) => setFirst(e.target.value)} autoFocus
                className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm" />
            </Field>
            <Field label="Last name" required>
              <input value={lastName} onChange={(e) => setLast(e.target.value)}
                className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm" />
            </Field>
          </div>
          <Field label="Title">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Director of Monogastric Sales"
              className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Email">
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@pathway-intermediates.com"
                className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm" />
            </Field>
            <Field label="Phone">
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(555) 123-4567"
                className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm" />
            </Field>
          </div>
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-fg mb-1">Birthday <span className="font-normal normal-case lowercase text-gray-400">(month + day only — year is not stored)</span></div>
            <div className="grid grid-cols-2 gap-3">
              <select value={birthMonth} onChange={(e) => setBM(e.target.value === '' ? '' : Number(e.target.value))}
                className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm">
                <option value="">— month —</option>
                {MONTH_NAMES.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
              </select>
              <select value={birthDay} onChange={(e) => setBD(e.target.value === '' ? '' : Number(e.target.value))}
                className="w-full border border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100 rounded-lg px-3 py-2 text-sm">
                <option value="">— day —</option>
                {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
          </div>
          {initial && (
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="accent-brand" />
              Active (currently employed)
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} disabled={saving}
              className="px-4 py-2 text-sm border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-gray-200 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-800">Cancel</button>
            <button type="submit" disabled={saving || !firstName.trim() || !lastName.trim()}
              className="px-4 py-2 text-sm font-medium bg-brand text-white rounded-lg hover:opacity-90 disabled:opacity-50">
              {saving ? 'Saving…' : initial ? 'Save' : 'Add person'}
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
