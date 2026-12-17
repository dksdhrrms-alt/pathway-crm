/**
 * Browser-side DB wrapper over /api/db/[table].
 *
 * Pattern-C refactor (2026-12-17): this file used to talk to Supabase
 * directly via the browser anon key. All calls now go through the
 * authenticated /api/db proxy (lib/supabaseServer + lib/apiAuth), which
 * runs server-side with the service role key. The exported function
 * shapes are unchanged so the ~dozen consumers (CRMContext, UserContext,
 * RndExpenseModal, RndBudgetModal, BudgetTeamsModal, rnd page, etc.)
 * don't need edits.
 *
 * Server-side callers that need columns this proxy strips (e.g. the
 * `password` hash) import from lib/dbServer.ts instead.
 */
import type { Account, Contact, Opportunity, Activity, Task, AccountBudget, RndBudget, RndExpense, RndTeam, RndCategory, Project, BudgetTeam } from './data';
import type { AppUser } from './users';
import type { SaleRecord, UploadHistoryEntry } from './excelParser';
import type { BudgetEntry } from './budgetStore';

// `supabaseEnabled` was a boolean exported by lib/supabase.ts that
// gated database calls when no env config existed. We re-export it as
// `true` constant so legacy conditionals don't need to be removed;
// if the server lacks SUPABASE_URL / service-role key the API routes
// surface that at request time via a 500 (same effective behavior).
export const supabaseEnabled = true;

// ── snake_case ↔ camelCase helpers ──────────────────────────────────────────

const SNAKE_OVERRIDES: Record<string, string> = {
  linkedIn: 'linked_in', customerPO: 'customer_po', poNumber: 'po_number',
  isKeyMan: 'is_key_man', profilePhoto: 'profile_photo',
  contactIds: 'contact_ids', opportunityIds: 'opportunity_ids',
  annualRevenue: 'annual_revenue', ownerName: 'owner_name', ownerId: 'owner_id',
  accountId: 'account_id', accountName: 'account_name', firstName: 'first_name',
  lastName: 'last_name', closeDate: 'close_date', nextStep: 'next_step',
  leadSource: 'lead_source', createdDate: 'created_date', createdAt: 'created_at',
  dueDate: 'due_date', relatedAccountId: 'related_account_id',
  relatedContactId: 'related_contact_id', relatedOpportunityId: 'related_opportunity_id',
  contactId: 'contact_id', productName: 'product_name', volumeKg: 'volume_kg',
  unitPrice: 'unit_price', paymentDue: 'payment_due', paymentStatus: 'payment_status',
  uploadBatchId: 'upload_batch_id', uploadedAt: 'uploaded_at', uploadedBy: 'uploaded_by',
  fileName: 'file_name', recordCount: 'record_count', skippedCount: 'skipped_count',
  budgetAmount: 'budget_amount',
  billingStreet: 'billing_street', billingCity: 'billing_city', billingState: 'billing_state', billingZip: 'billing_zip',
  shippingStreet: 'shipping_street', shippingCity: 'shipping_city', shippingState: 'shipping_state', shippingZip: 'shipping_zip',
  physicalStreet: 'physical_street', physicalZip: 'physical_zip',
  companyType: 'company_type',
  expectedStartDate: 'expected_start_date',
  parentAccountId: 'parent_account_id',
  internalParticipants: 'internal_participants',
  startDate: 'start_date', endDate: 'end_date',
  completedAt: 'completed_at', sortOrder: 'sort_order',
  archivedAt: 'archived_at',
  subBars: 'sub_bars',
  annualAmount: 'annual_amount', updatedAt: 'updated_at',
  isSystem: 'is_system',
  lastLoginAt: 'last_login_at',
  lastSeenAt: 'last_seen_at',
  isImportant: 'is_important',
  actionItem: 'action_item',
  sourceActivityId: 'source_activity_id',
  roleInDeal: 'role_in_deal',
  reportsToContactId: 'reports_to_contact_id',
  influenceScore: 'influence_score',
  dailyEmail: 'daily_email',
};

const CAMEL_OVERRIDES: Record<string, string> = {};
for (const [camel, snake] of Object.entries(SNAKE_OVERRIDES)) CAMEL_OVERRIDES[snake] = camel;

export function toSnake(obj: Record<string, unknown>): Record<string, unknown> {
  const r: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    r[SNAKE_OVERRIDES[k] || k] = v;
  }
  return r;
}

export function toCamel(obj: Record<string, unknown>): Record<string, unknown> {
  const r: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (CAMEL_OVERRIDES[k]) { r[CAMEL_OVERRIDES[k]] = v; continue; }
    const ck = k.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
    r[ck] = v;
  }
  return r;
}

function mapRows<T>(rows: Record<string, unknown>[]): T[] {
  return rows.map((r) => toCamel(r) as T);
}

function genId(): string {
  return Math.random().toString(36).substring(2, 9);
}

// ── /api/db proxy helpers ──────────────────────────────────────────────────

interface Filter { col: string; op: string; val: unknown }
interface Order { col: string; ascending?: boolean }

async function apiError(res: Response): Promise<Error> {
  const p = (await res.json().catch(() => null)) as { error?: string } | null;
  return new Error(p?.error || `request failed (${res.status})`);
}

async function dbSelect(
  table: string,
  opts: { columns?: string; filters?: Filter[]; order?: Order[]; range?: [number, number] } = {}
): Promise<Record<string, unknown>[]> {
  const res = await fetch(`/api/db/${table}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'select', ...opts }),
  });
  if (!res.ok) throw await apiError(res);
  const payload = (await res.json()) as { items?: Record<string, unknown>[] };
  return payload.items ?? [];
}

async function dbInsert(
  table: string,
  rowOrRows: Record<string, unknown> | Record<string, unknown>[],
  opts: { single?: boolean; returning?: boolean } = {},
): Promise<unknown> {
  const body: Record<string, unknown> = {
    action: 'insert',
    returning: opts.returning !== false,
    single: !!opts.single,
  };
  if (Array.isArray(rowOrRows)) body.rows = rowOrRows;
  else body.row = rowOrRows;
  const res = await fetch(`/api/db/${table}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await apiError(res);
  const payload = (await res.json()) as { item?: unknown };
  return payload.item;
}

async function dbUpsert(
  table: string,
  rowOrRows: Record<string, unknown> | Record<string, unknown>[],
  opts: { onConflict?: string; single?: boolean; returning?: boolean } = {},
): Promise<unknown> {
  const body: Record<string, unknown> = {
    action: 'upsert',
    returning: opts.returning !== false,
    single: !!opts.single,
  };
  if (opts.onConflict) body.onConflict = opts.onConflict;
  if (Array.isArray(rowOrRows)) body.rows = rowOrRows;
  else body.row = rowOrRows;
  const res = await fetch(`/api/db/${table}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await apiError(res);
  const payload = (await res.json()) as { item?: unknown };
  return payload.item;
}

async function dbUpdate(
  table: string,
  patch: Record<string, unknown>,
  filters: Filter[],
): Promise<void> {
  const res = await fetch(`/api/db/${table}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'update', patch, filters, returning: false }),
  });
  if (!res.ok) throw await apiError(res);
}

async function dbDelete(table: string, filters: Filter[]): Promise<void> {
  const res = await fetch(`/api/db/${table}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'delete', filters }),
  });
  if (!res.ok) throw await apiError(res);
}

// ── Users ───────────────────────────────────────────────────────────────────

export async function dbGetUsers(): Promise<AppUser[]> {
  // Explicit column list — never SELECT *. The /api/db proxy also
  // strips `password` / `password_hash` from users responses, but the
  // explicit list keeps the wire payload tight.
  const cols = 'id, name, email, role, status, initials, team, phone, profile_photo, daily_email, trial_access_teams, created_at, last_login_at, last_seen_at';
  const rows = await dbSelect('users', {
    columns: cols,
    order: [{ col: 'name' }],
    range: [0, 9999],
  });
  return mapRows<AppUser>(rows);
}

/**
 * Browser-safe user lookup — never returns the password hash (the
 * /api/db proxy strips it). For a server-side auth flow that needs
 * the hash, import `dbGetUserByEmailServer` from `./dbServer` instead.
 */
export async function dbGetUserByEmail(email: string): Promise<AppUser | null> {
  const rows = await dbSelect('users', {
    filters: [{ col: 'email', op: 'eq', val: email.toLowerCase().trim() }],
  });
  if (!rows.length) return null;
  return toCamel(rows[0]) as unknown as AppUser;
}

export async function dbCreateUser(user: Omit<AppUser, 'id'>): Promise<AppUser> {
  const id = genId();
  const row = { id, ...toSnake(user as unknown as Record<string, unknown>) };
  const item = await dbInsert('users', row, { single: true });
  return toCamel(item as Record<string, unknown>) as unknown as AppUser;
}

export async function dbUpdateUser(id: string, updates: Partial<AppUser>): Promise<void> {
  await dbUpdate(
    'users',
    toSnake(updates as unknown as Record<string, unknown>),
    [{ col: 'id', op: 'eq', val: id }],
  );
}

export async function dbDeleteUser(id: string): Promise<void> {
  await dbDelete('users', [{ col: 'id', op: 'eq', val: id }]);
}

// ── Accounts ────────────────────────────────────────────────────────────────

export async function dbGetAccounts(): Promise<Account[]> {
  const rows = await dbSelect('accounts', { order: [{ col: 'name' }], range: [0, 9999] });
  return mapRows<Account>(rows);
}

export async function dbCreateAccount(acct: Account): Promise<Account> {
  const item = await dbInsert('accounts', toSnake(acct as unknown as Record<string, unknown>), { single: true });
  return toCamel(item as Record<string, unknown>) as unknown as Account;
}

export async function dbUpdateAccount(id: string, updates: Partial<Account>): Promise<void> {
  await dbUpdate(
    'accounts',
    toSnake(updates as unknown as Record<string, unknown>),
    [{ col: 'id', op: 'eq', val: id }],
  );
}

export async function dbDeleteAccounts(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  // Clean up children first (same sequence as the old code).
  for (const id of ids) {
    await dbDelete('contacts', [{ col: 'account_id', op: 'eq', val: id }]);
    await dbDelete('opportunities', [{ col: 'account_id', op: 'eq', val: id }]);
    await dbDelete('activities', [{ col: 'account_id', op: 'eq', val: id }]);
    await dbDelete('tasks', [{ col: 'related_account_id', op: 'eq', val: id }]);
  }
  await dbDelete('accounts', [{ col: 'id', op: 'in', val: ids }]);
}

// ── Contacts ────────────────────────────────────────────────────────────────

export async function dbGetContacts(): Promise<Contact[]> {
  const rows = await dbSelect('contacts', {
    filters: [{ col: 'archived_at', op: 'is', val: null }],
    order: [{ col: 'first_name' }],
    range: [0, 9999],
  });
  return mapRows<Contact>(rows);
}

export async function dbCreateContact(contact: Contact): Promise<Contact> {
  const item = await dbInsert('contacts', toSnake(contact as unknown as Record<string, unknown>), { single: true });
  return toCamel(item as Record<string, unknown>) as unknown as Contact;
}

export async function dbUpdateContact(id: string, updates: Partial<Contact>): Promise<void> {
  await dbUpdate(
    'contacts',
    toSnake(updates as unknown as Record<string, unknown>),
    [{ col: 'id', op: 'eq', val: id }],
  );
}

export async function dbDeleteContacts(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await dbDelete('contacts', [{ col: 'id', op: 'in', val: ids }]);
}

// ── Opportunities ───────────────────────────────────────────────────────────

export async function dbGetOpportunities(): Promise<Opportunity[]> {
  const rows = await dbSelect('opportunities', {
    order: [{ col: 'created_date', ascending: false }],
    range: [0, 9999],
  });
  return mapRows<Opportunity>(rows);
}

export async function dbCreateOpportunity(opp: Opportunity): Promise<Opportunity> {
  const item = await dbInsert('opportunities', toSnake(opp as unknown as Record<string, unknown>), { single: true });
  return toCamel(item as Record<string, unknown>) as unknown as Opportunity;
}

export async function dbUpdateOpportunity(id: string, updates: Partial<Opportunity>): Promise<void> {
  await dbUpdate(
    'opportunities',
    toSnake(updates as unknown as Record<string, unknown>),
    [{ col: 'id', op: 'eq', val: id }],
  );
}

export async function dbDeleteOpportunity(id: string): Promise<void> {
  await dbDelete('opportunities', [{ col: 'id', op: 'eq', val: id }]);
}

// ── Tasks ───────────────────────────────────────────────────────────────────

export async function dbGetTasks(): Promise<Task[]> {
  const rows = await dbSelect('tasks', {
    order: [{ col: 'due_date' }],
    range: [0, 9999],
  });
  return mapRows<Task>(rows);
}

export async function dbCreateTask(task: Task): Promise<Task> {
  const item = await dbInsert('tasks', toSnake(task as unknown as Record<string, unknown>), { single: true });
  return toCamel(item as Record<string, unknown>) as unknown as Task;
}

export async function dbUpdateTask(id: string, updates: Partial<Task>): Promise<void> {
  await dbUpdate(
    'tasks',
    toSnake(updates as unknown as Record<string, unknown>),
    [{ col: 'id', op: 'eq', val: id }],
  );
}

export async function dbDeleteTask(id: string): Promise<void> {
  await dbDelete('tasks', [{ col: 'id', op: 'eq', val: id }]);
}

// ── Activities ──────────────────────────────────────────────────────────────

export async function dbGetActivities(): Promise<Activity[]> {
  const rows = await dbSelect('activities', {
    filters: [{ col: 'archived_at', op: 'is', val: null }],
    order: [{ col: 'date', ascending: false }],
    range: [0, 9999],
  });
  return mapRows<Activity>(rows);
}

export async function dbCreateActivity(act: Activity): Promise<Activity> {
  const item = await dbInsert('activities', toSnake(act as unknown as Record<string, unknown>), { single: true });
  return toCamel(item as Record<string, unknown>) as unknown as Activity;
}

export async function dbDeleteActivity(id: string): Promise<void> {
  await dbDelete('activities', [{ col: 'id', op: 'eq', val: id }]);
}

export async function dbUpdateActivity(id: string, updates: Partial<Activity>): Promise<void> {
  await dbUpdate(
    'activities',
    toSnake(updates as unknown as Record<string, unknown>),
    [{ col: 'id', op: 'eq', val: id }],
  );
}

// ── Sale Records ────────────────────────────────────────────────────────────

export async function dbGetSaleRecords(): Promise<SaleRecord[]> {
  // Supabase default max_rows is 1000; the old code pulled three
  // ranges in parallel. Mirror that behavior over the API proxy.
  const [r1, r2, r3] = await Promise.all([
    dbSelect('sale_records', { order: [{ col: 'date', ascending: false }], range: [0, 999] }),
    dbSelect('sale_records', { order: [{ col: 'date', ascending: false }], range: [1000, 1999] }),
    dbSelect('sale_records', { order: [{ col: 'date', ascending: false }], range: [2000, 2999] }),
  ]);
  return mapRows<SaleRecord>([...r1, ...r2, ...r3]);
}

export async function dbCreateSaleRecords(records: SaleRecord[]): Promise<void> {
  if (records.length === 0) return;
  const rows = records.map((r) => toSnake(r as unknown as Record<string, unknown>));
  for (let i = 0; i < rows.length; i += 500) {
    const batch = rows.slice(i, i + 500);
    await dbInsert('sale_records', batch, { returning: false });
  }
}

export async function dbDeleteSaleRecordsByBatch(batchId: string): Promise<void> {
  await dbDelete('sale_records', [{ col: 'upload_batch_id', op: 'eq', val: batchId }]);
}

export async function dbDeleteAllSaleRecords(): Promise<void> {
  // Guard-rail in the proxy requires filters, so send a "match
  // everything" filter.
  await dbDelete('sale_records', [{ col: 'id', op: 'neq', val: '' }]);
}

// ── Upload History ──────────────────────────────────────────────────────────

export async function dbGetUploadHistory(): Promise<UploadHistoryEntry[]> {
  const rows = await dbSelect('upload_history', {
    order: [{ col: 'uploaded_at', ascending: false }],
    range: [0, 9999],
  });
  return mapRows<UploadHistoryEntry>(rows);
}

export async function dbCreateUploadHistory(entry: UploadHistoryEntry): Promise<void> {
  await dbInsert('upload_history', toSnake(entry as unknown as Record<string, unknown>), { returning: false });
}

export async function dbDeleteUploadHistory(id: string): Promise<void> {
  await dbDelete('upload_history', [{ col: 'id', op: 'eq', val: id }]);
}

export async function dbDeleteAllUploadHistory(): Promise<void> {
  await dbDelete('upload_history', [{ col: 'id', op: 'neq', val: '' }]);
}

// ── Sales Budgets ───────────────────────────────────────────────────────────

export async function dbGetBudgets(year: number, category: string): Promise<BudgetEntry[]> {
  const rows = await dbSelect('sales_budgets', {
    filters: [
      { col: 'year', op: 'eq', val: year },
      { col: 'category', op: 'eq', val: category },
    ],
  });
  return mapRows<BudgetEntry>(rows);
}

export async function dbUpsertBudget(entry: BudgetEntry): Promise<void> {
  await dbUpsert(
    'sales_budgets',
    toSnake(entry as unknown as Record<string, unknown>),
    { onConflict: 'id', returning: false },
  );
}

// ── Account Budgets ─────────────────────────────────────────────────────────

export async function dbGetAccountBudgets(): Promise<AccountBudget[]> {
  try {
    const rows = await dbSelect('account_budgets');
    return mapRows<AccountBudget>(rows);
  } catch (e) {
    console.error('[DB] account_budgets error:', (e as Error).message);
    return [];
  }
}

export async function dbUpsertAccountBudget(
  accountName: string, year: number, month: number, amount: number, category: string
): Promise<void> {
  const id = `ab-${accountName}-${year}-${month}`.replace(/[^a-zA-Z0-9-]/g, '_');
  await dbUpsert(
    'account_budgets',
    { id, account_name: accountName, year, month, budget_amount: amount, category },
    { onConflict: 'id', returning: false },
  );
}

// ── R&D Budgets ─────────────────────────────────────────────────────────────

export async function dbGetRndBudgets(): Promise<RndBudget[]> {
  try {
    const rows = await dbSelect('rnd_budgets', { order: [{ col: 'year', ascending: false }] });
    return mapRows<RndBudget>(rows);
  } catch (e) {
    console.error('[DB] rnd_budgets error:', (e as Error).message);
    return [];
  }
}

export async function dbUpsertRndBudget(
  year: number, team: RndTeam, category: RndCategory, annualAmount: number, notes?: string
): Promise<void> {
  const id = `rnd-budget-${year}-${team}-${category}`;
  await dbUpsert(
    'rnd_budgets',
    { id, year, team, category, annual_amount: annualAmount, notes: notes ?? null, updated_at: new Date().toISOString() },
    { onConflict: 'id', returning: false },
  );
}

// ── R&D Expenses ────────────────────────────────────────────────────────────

export async function dbGetRndExpenses(): Promise<RndExpense[]> {
  try {
    const rows = await dbSelect('rnd_expenses', {
      filters: [{ col: 'archived_at', op: 'is', val: null }],
      order: [
        { col: 'year', ascending: false },
        { col: 'month', ascending: true },
      ],
    });
    return mapRows<RndExpense>(rows);
  } catch (e) {
    console.error('[DB] rnd_expenses error:', (e as Error).message);
    return [];
  }
}

export async function dbCreateRndExpense(expense: RndExpense): Promise<RndExpense> {
  const item = await dbInsert(
    'rnd_expenses',
    toSnake(expense as unknown as Record<string, unknown>),
    { single: true },
  );
  return toCamel(item as Record<string, unknown>) as unknown as RndExpense;
}

export async function dbUpdateRndExpense(id: string, updates: Partial<RndExpense>): Promise<void> {
  await dbUpdate(
    'rnd_expenses',
    toSnake(updates as unknown as Record<string, unknown>),
    [{ col: 'id', op: 'eq', val: id }],
  );
}

export async function dbDeleteRndExpense(id: string): Promise<void> {
  // Soft delete via archived_at — preserves history.
  await dbUpdate(
    'rnd_expenses',
    { archived_at: new Date().toISOString() },
    [{ col: 'id', op: 'eq', val: id }],
  );
}

// ── Budget Tracker — dynamic team labels ────────────────────────────────────

export async function dbListBudgetTeams(): Promise<BudgetTeam[]> {
  try {
    const rows = await dbSelect('budget_teams', { order: [{ col: 'sort_order' }] });
    return mapRows<BudgetTeam>(rows);
  } catch (e) {
    console.error('[DB] budget_teams list error:', (e as Error).message);
    return [];
  }
}

export async function dbCreateBudgetTeam(team: BudgetTeam): Promise<BudgetTeam | null> {
  try {
    const row = toSnake({ ...team, isSystem: team.isSystem ?? false } as unknown as Record<string, unknown>);
    const item = await dbInsert('budget_teams', row, { single: true });
    return toCamel(item as Record<string, unknown>) as unknown as BudgetTeam;
  } catch (e) {
    console.error('[DB] budget_teams create error:', (e as Error).message);
    throw e;
  }
}

export async function dbUpdateBudgetTeam(id: string, updates: Partial<BudgetTeam>): Promise<void> {
  const payload = toSnake({ ...updates, updatedAt: new Date().toISOString() } as unknown as Record<string, unknown>);
  await dbUpdate('budget_teams', payload, [{ col: 'id', op: 'eq', val: id }]);
}

export async function dbDeleteBudgetTeam(id: string, reassignTo: string = 'other'): Promise<void> {
  if (id === reassignTo) throw new Error('cannot reassign team to itself');
  // 1) delete rnd_budgets rows belonging to the team being removed
  await dbDelete('rnd_budgets', [{ col: 'team', op: 'eq', val: id }]);
  // 2) reassign rnd_expenses to the fallback team
  await dbUpdate('rnd_expenses', { team: reassignTo }, [{ col: 'team', op: 'eq', val: id }]);
  // 3) remove the team row (is_system=false double-protection)
  await dbDelete('budget_teams', [
    { col: 'id', op: 'eq', val: id },
    { col: 'is_system', op: 'eq', val: false },
  ]);
}

// ── Projects (marketing tracker) ────────────────────────────────────────────

export async function dbGetProjects(): Promise<Project[]> {
  try {
    const rows = await dbSelect('projects', {
      filters: [{ col: 'archived_at', op: 'is', val: null }],
      order: [{ col: 'sort_order' }, { col: 'created_at' }],
    });
    return mapRows<Project>(rows);
  } catch (e) {
    console.error('[DB] projects error:', (e as Error).message);
    return [];
  }
}

export async function dbCreateProject(project: Project): Promise<Project> {
  const item = await dbInsert('projects', toSnake(project as unknown as Record<string, unknown>), { single: true });
  return toCamel(item as Record<string, unknown>) as unknown as Project;
}

export async function dbUpdateProject(id: string, updates: Partial<Project>): Promise<void> {
  // Auto-stamp completed_at on stage transitions — same policy as before.
  const patch: Partial<Project> = { ...updates };
  if (Object.prototype.hasOwnProperty.call(updates, 'stage')) {
    if (updates.stage === 'completed') {
      patch.completedAt = patch.completedAt ?? new Date().toISOString();
    } else {
      patch.completedAt = null;
    }
  }
  await dbUpdate(
    'projects',
    toSnake(patch as unknown as Record<string, unknown>),
    [{ col: 'id', op: 'eq', val: id }],
  );
}

export async function dbDeleteProject(id: string): Promise<void> {
  await dbUpdate(
    'projects',
    { archived_at: new Date().toISOString() },
    [{ col: 'id', op: 'eq', val: id }],
  );
}

export async function dbReorderProjects(orderedIds: string[]): Promise<void> {
  if (orderedIds.length === 0) return;
  await Promise.all(
    orderedIds.map((id, idx) =>
      dbUpdate('projects', { sort_order: idx }, [{ col: 'id', op: 'eq', val: id }]),
    ),
  );
}

// ── Connection test ─────────────────────────────────────────────────────────

export async function testConnection(): Promise<boolean> {
  try {
    await dbSelect('users', { columns: 'id', range: [0, 0] });
    return true;
  } catch {
    return false;
  }
}
