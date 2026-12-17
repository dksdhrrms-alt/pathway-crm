/**
 * Inventory data layer — browser-side wrapper over /api/inventory/*.
 *
 * Pattern-C refactor (2026-12-17): used to read and write the four
 * inventory tables directly from the browser via the Supabase anon key.
 * It now calls the authenticated /api/inventory/[resource] routes,
 * which run server-side with the service role key and NextAuth session
 * gating. Exported shape is unchanged so the inventory pages don't need
 * to change.
 */

// ─── Types ───────────────────────────────────────────────────────
export interface Product {
  id: string;
  name: string;
  sku: string | null;
  unit: string;          // typically 'kg'
  costPerUnit: number | null;
  displayOrder: number;
  active: boolean;
}

export interface Location {
  id: string;
  code: string;
  name: string;
  color: string | null;
  displayOrder: number;
  active: boolean;
}

export type StockStatus = 'in_stock' | 'upcoming' | 'sold';

export interface StockLot {
  id: string;
  productId: string;
  locationId: string;
  manufacturer: string | null;
  quantity: number;
  unit: string;
  status: StockStatus;
  etaDate: string | null;
  containerNo: string | null;
  poNumber: string | null;
  comment: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ForecastDirection = 'in' | 'out';
export type ForecastScenario = 'best' | 'worst' | 'expected';

export interface ForecastRow {
  id: string;
  productId: string;
  locationId: string;
  month: string;
  direction: ForecastDirection;
  party: string | null;
  quantity: number;
  scenario: ForecastScenario;
  note: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

// ─── Row mappers ─────────────────────────────────────────────────
type ProductRow = { id: string; name: string; sku: string | null; unit: string;
  cost_per_unit: number | string | null; display_order: number; active: boolean };
type LocationRow = { id: string; code: string; name: string; color: string | null;
  display_order: number; active: boolean };
type StockLotRow = { id: string; product_id: string; location_id: string;
  manufacturer: string | null; quantity: number | string; unit: string;
  status: StockStatus; eta_date: string | null; container_no: string | null;
  po_number: string | null; comment: string | null; created_by: string | null;
  created_at: string; updated_at: string };
type ForecastRowRaw = { id: string; product_id: string; location_id: string;
  month: string; direction: ForecastDirection; party: string | null;
  quantity: number | string; scenario: ForecastScenario; note: string | null;
  created_by: string | null; created_at: string; updated_at: string };

function asProduct(r: ProductRow): Product {
  return {
    id: r.id, name: r.name, sku: r.sku, unit: r.unit,
    costPerUnit: r.cost_per_unit == null ? null : Number(r.cost_per_unit),
    displayOrder: r.display_order, active: r.active,
  };
}
function asLocation(r: LocationRow): Location {
  return {
    id: r.id, code: r.code, name: r.name, color: r.color,
    displayOrder: r.display_order, active: r.active,
  };
}
function asStockLot(r: StockLotRow): StockLot {
  return {
    id: r.id, productId: r.product_id, locationId: r.location_id,
    manufacturer: r.manufacturer, quantity: Number(r.quantity), unit: r.unit,
    status: r.status, etaDate: r.eta_date, containerNo: r.container_no,
    poNumber: r.po_number, comment: r.comment, createdBy: r.created_by,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}
function asForecast(r: ForecastRowRaw): ForecastRow {
  return {
    id: r.id, productId: r.product_id, locationId: r.location_id,
    month: r.month, direction: r.direction, party: r.party,
    quantity: Number(r.quantity), scenario: r.scenario, note: r.note,
    createdBy: r.created_by, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

// ─── Generic fetch helpers ───────────────────────────────────────
async function asError(res: Response): Promise<Error> {
  const payload = (await res.json().catch(() => null)) as { error?: string } | null;
  return new Error(payload?.error || `request failed (${res.status})`);
}

async function listRaw<T>(resource: string): Promise<T[]> {
  const res = await fetch(`/api/inventory/${resource}`, { cache: 'no-store' });
  if (!res.ok) throw await asError(res);
  const payload = (await res.json()) as { items?: T[] };
  return payload.items ?? [];
}

async function upsertRaw<T>(resource: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`/api/inventory/${resource}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await asError(res);
  const payload = (await res.json()) as { item?: T };
  if (!payload.item) throw new Error('empty response from inventory API');
  return payload.item;
}

async function deleteRaw(resource: string, id: string): Promise<void> {
  const res = await fetch(`/api/inventory/${resource}/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw await asError(res);
}

// ─── Products ────────────────────────────────────────────────────
export async function listProducts(): Promise<Product[]> {
  return (await listRaw<ProductRow>('products')).map(asProduct);
}
export async function upsertProduct(p: Partial<Product> & { name: string }): Promise<Product> {
  const payload: Record<string, unknown> = {
    name: p.name.trim(), sku: p.sku || null, unit: p.unit || 'kg',
    cost_per_unit: p.costPerUnit ?? null,
    display_order: p.displayOrder ?? 0, active: p.active ?? true,
  };
  if (p.id) payload.id = p.id;
  return asProduct(await upsertRaw<ProductRow>('products', payload));
}
export async function deleteProduct(id: string): Promise<void> {
  await deleteRaw('products', id);
}

// ─── Locations ───────────────────────────────────────────────────
export async function listLocations(): Promise<Location[]> {
  return (await listRaw<LocationRow>('locations')).map(asLocation);
}
export async function upsertLocation(l: Partial<Location> & { code: string; name: string }): Promise<Location> {
  const payload: Record<string, unknown> = {
    code: l.code.trim(), name: l.name.trim(),
    color: l.color || null,
    display_order: l.displayOrder ?? 0, active: l.active ?? true,
  };
  if (l.id) payload.id = l.id;
  return asLocation(await upsertRaw<LocationRow>('locations', payload));
}
export async function deleteLocation(id: string): Promise<void> {
  await deleteRaw('locations', id);
}

// ─── Stock lots ──────────────────────────────────────────────────
export async function listStockLots(): Promise<StockLot[]> {
  return (await listRaw<StockLotRow>('stock-lots')).map(asStockLot);
}
export async function upsertStockLot(s: Partial<StockLot> & { productId: string; locationId: string; quantity: number }): Promise<StockLot> {
  if (!s.productId) throw new Error('Pick a product before saving the lot.');
  if (!s.locationId) throw new Error('Pick a location before saving the lot.');
  const payload: Record<string, unknown> = {
    product_id: s.productId, location_id: s.locationId,
    manufacturer: s.manufacturer || null, quantity: s.quantity,
    unit: s.unit || 'kg', status: s.status || 'in_stock',
    eta_date: s.etaDate || null, container_no: s.containerNo || null,
    po_number: s.poNumber || null, comment: s.comment || null,
  };
  if (s.id) payload.id = s.id;
  return asStockLot(await upsertRaw<StockLotRow>('stock-lots', payload));
}
export async function deleteStockLot(id: string): Promise<void> {
  await deleteRaw('stock-lots', id);
}

// ─── Forecasts ───────────────────────────────────────────────────
export async function listForecasts(): Promise<ForecastRow[]> {
  return (await listRaw<ForecastRowRaw>('forecasts')).map(asForecast);
}
export async function upsertForecast(f: Partial<ForecastRow> & { productId: string; locationId: string; month: string; direction: ForecastDirection; quantity: number }): Promise<ForecastRow> {
  if (!f.productId) throw new Error('Pick a product before saving the forecast row.');
  if (!f.locationId) throw new Error('Pick a location before saving the forecast row.');
  const payload: Record<string, unknown> = {
    product_id: f.productId, location_id: f.locationId,
    month: f.month, direction: f.direction, party: f.party || null,
    quantity: f.quantity, scenario: f.scenario || 'expected',
    note: f.note || null,
  };
  if (f.id) payload.id = f.id;
  return asForecast(await upsertRaw<ForecastRowRaw>('forecasts', payload));
}
export async function deleteForecast(id: string): Promise<void> {
  await deleteRaw('forecasts', id);
}
