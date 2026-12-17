/**
 * Product catalog — browser-side wrapper over /api/db/product_library_*
 * and /api/storage/{upload,remove}. Pattern-C refactor (2026-12-17):
 * previously this ran directly against Supabase + Storage from the
 * browser via the anon key. All DB and Storage access now goes through
 * authenticated server routes using the service role key. Public export
 * shape is unchanged so /admin-marketing and /products/[slug] work
 * without edits.
 */

// ── Types ─────────────────────────────────────────────────────────

export type FileCategory =
  | 'presentation'
  | 'flyer'
  | 'calculator'
  | 'technical_bulletin'
  | 'document';

export const FILE_CATEGORY_META: { key: FileCategory; label: string; emoji: string }[] = [
  { key: 'presentation',       label: 'Sales presentations', emoji: '🎬' },
  { key: 'flyer',              label: 'Flyers',              emoji: '📄' },
  { key: 'calculator',         label: 'Calculators',         emoji: '🧮' },
  { key: 'technical_bulletin', label: 'Technical bulletins', emoji: '📊' },
  { key: 'document',           label: 'Documents',           emoji: '📁' },
];

export interface ProductInfoRow {
  label: string;
  values: string[];
}
export interface ProductInfo {
  columns: string[];
  rows: ProductInfoRow[];
}

export type ApprovalStatus = 'draft' | 'pending' | 'approved' | 'rejected';

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  displayOrder: number;
}

export interface ProductFile {
  id: string;
  productId: string;
  category: FileCategory;
  label: string;
  url: string;
  thumbnailUrl: string | null;
  displayOrder: number;
  status: ApprovalStatus;
  createdBy: string | null;
  submittedAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  species: string | null;
  folderId: string | null;
  tagline: string | null;
  description: string | null;
  productInfo: ProductInfo;
  displayOrder: number;
  active: boolean;
  files: ProductFile[];
}

// ── Row shapes ────────────────────────────────────────────────────

type ProductRow = {
  id: string; slug: string; name: string;
  species: string | null;
  folder_id: string | null;
  tagline: string | null; description: string | null;
  product_info: unknown; display_order: number; active: boolean;
};
type FileRow = {
  id: string; product_id: string; category: FileCategory;
  label: string; url: string; thumbnail_url: string | null;
  display_order: number;
  status?: ApprovalStatus | null;
  created_by?: string | null;
  submitted_at?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  rejection_reason?: string | null;
};
type FolderRow = {
  id: string;
  name: string;
  parent_id: string | null;
  display_order: number;
};
type ApproverRow = { folder_id: string; user_id: string };

function asProductInfo(raw: unknown): ProductInfo {
  const def: ProductInfo = { columns: [], rows: [] };
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as { columns?: unknown; rows?: unknown };
  const cols = Array.isArray(r.columns) ? r.columns.map(String) : [];
  const rows = Array.isArray(r.rows)
    ? r.rows.filter((x): x is ProductInfoRow => !!x && typeof x === 'object')
        .map((x) => {
          const o = x as { label?: unknown; values?: unknown };
          return {
            label: String(o.label || ''),
            values: Array.isArray(o.values) ? o.values.map(String) : [],
          };
        })
    : [];
  return { columns: cols, rows };
}

function asProduct(r: ProductRow, files: ProductFile[] = []): Product {
  return {
    id: r.id, slug: r.slug, name: r.name,
    species: r.species,
    folderId: r.folder_id ?? null,
    tagline: r.tagline, description: r.description,
    productInfo: asProductInfo(r.product_info),
    displayOrder: r.display_order, active: r.active,
    files,
  };
}

function asFolder(r: FolderRow): Folder {
  return { id: r.id, name: r.name, parentId: r.parent_id, displayOrder: r.display_order };
}

function asFile(r: FileRow): ProductFile {
  return {
    id: r.id, productId: r.product_id, category: r.category,
    label: r.label, url: r.url,
    thumbnailUrl: r.thumbnail_url,
    displayOrder: r.display_order,
    status: (r.status as ApprovalStatus) ?? 'approved',
    createdBy: r.created_by ?? null,
    submittedAt: r.submitted_at ?? null,
    approvedBy: r.approved_by ?? null,
    approvedAt: r.approved_at ?? null,
    rejectionReason: r.rejection_reason ?? null,
  };
}

// ── /api/db proxy helpers ─────────────────────────────────────────

interface Filter { col: string; op: string; val: unknown }
interface Order { col: string; ascending?: boolean }

async function apiError(res: Response): Promise<Error> {
  const p = (await res.json().catch(() => null)) as { error?: string } | null;
  return new Error(p?.error || `request failed (${res.status})`);
}

async function dbCall<T = unknown>(table: string, body: unknown): Promise<T> {
  const res = await fetch(`/api/db/${table}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await apiError(res);
  return res.json();
}

async function dbSelect<T>(
  table: string,
  opts: { columns?: string; filters?: Filter[]; order?: Order[]; range?: [number, number] } = {},
): Promise<T[]> {
  const r = await dbCall<{ items?: T[] }>(table, { action: 'select', ...opts });
  return r.items ?? [];
}

async function dbInsert<T>(table: string, row: Record<string, unknown> | Record<string, unknown>[], opts: { single?: boolean; returning?: boolean } = {}): Promise<T> {
  const body: Record<string, unknown> = { action: 'insert', returning: opts.returning !== false, single: !!opts.single };
  if (Array.isArray(row)) body.rows = row; else body.row = row;
  const r = await dbCall<{ item?: T }>(table, body);
  return r.item as T;
}

async function dbUpsert<T>(table: string, row: Record<string, unknown>, opts: { onConflict?: string; single?: boolean; returning?: boolean } = {}): Promise<T> {
  const body: Record<string, unknown> = {
    action: 'upsert', row, returning: opts.returning !== false, single: !!opts.single,
  };
  if (opts.onConflict) body.onConflict = opts.onConflict;
  const r = await dbCall<{ item?: T }>(table, body);
  return r.item as T;
}

async function dbUpdate(table: string, patch: Record<string, unknown>, filters: Filter[]): Promise<void> {
  await dbCall(table, { action: 'update', patch, filters, returning: false });
}

async function dbDelete(table: string, filters: Filter[]): Promise<void> {
  await dbCall(table, { action: 'delete', filters });
}

// ── /api/storage helpers ──────────────────────────────────────────

async function storageUpload(bucket: string, path: string, file: File): Promise<{ url: string; path: string }> {
  const form = new FormData();
  form.append('bucket', bucket);
  form.append('path', path);
  form.append('file', file, file.name);
  const res = await fetch('/api/storage/upload', { method: 'POST', body: form });
  if (!res.ok) throw await apiError(res);
  return res.json();
}

async function storageRemove(bucket: string, paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const res = await fetch('/api/storage/remove', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bucket, paths }),
  });
  if (!res.ok) throw await apiError(res);
}

// ── Reads ─────────────────────────────────────────────────────────

export async function listProducts(): Promise<Product[]> {
  const rows = await dbSelect<ProductRow>('product_library_products', {
    order: [{ col: 'display_order' }, { col: 'name' }],
  });
  return rows.map((r) => asProduct(r));
}

export async function listProductsWithFiles(): Promise<Product[]> {
  const [products, files] = await Promise.all([
    dbSelect<ProductRow>('product_library_products', {
      order: [{ col: 'display_order' }, { col: 'name' }],
    }),
    dbSelect<FileRow>('product_library_files', {
      order: [{ col: 'display_order' }, { col: 'label' }],
    }),
  ]);
  const byProduct = new Map<string, ProductFile[]>();
  for (const row of files) {
    const arr = byProduct.get(row.product_id) || [];
    arr.push(asFile(row));
    byProduct.set(row.product_id, arr);
  }
  return products.map((r) => asProduct(r, byProduct.get(r.id) || []));
}

export async function getProductBySlug(slug: string): Promise<Product | null> {
  const [row] = await dbSelect<ProductRow>('product_library_products', {
    filters: [{ col: 'slug', op: 'eq', val: slug }],
  });
  if (!row) return null;
  const files = await dbSelect<FileRow>('product_library_files', {
    filters: [
      { col: 'product_id', op: 'eq', val: row.id },
      { col: 'status', op: 'eq', val: 'approved' },
    ],
    order: [{ col: 'display_order' }, { col: 'label' }],
  });
  return asProduct(row, files.map(asFile));
}

// ── Folders ───────────────────────────────────────────────────────

export async function listFolders(): Promise<Folder[]> {
  const rows = await dbSelect<FolderRow>('product_library_folders', {
    order: [{ col: 'display_order' }, { col: 'name' }],
  });
  return rows.map(asFolder);
}

export async function createFolder(
  name: string, parentId: string | null, displayOrder = 0,
): Promise<Folder> {
  const row = await dbInsert<FolderRow>('product_library_folders', {
    name: name.trim(),
    parent_id: parentId,
    display_order: displayOrder,
  }, { single: true });
  return asFolder(row);
}

export async function renameFolder(id: string, name: string): Promise<void> {
  await dbUpdate('product_library_folders',
    { name: name.trim(), updated_at: new Date().toISOString() },
    [{ col: 'id', op: 'eq', val: id }],
  );
}

export async function moveFolder(
  id: string, newParentId: string | null, displayOrder?: number,
): Promise<void> {
  if (newParentId === id) throw new Error('A folder cannot be its own parent.');
  const patch: Record<string, unknown> = {
    parent_id: newParentId,
    updated_at: new Date().toISOString(),
  };
  if (typeof displayOrder === 'number') patch.display_order = displayOrder;
  await dbUpdate('product_library_folders', patch, [{ col: 'id', op: 'eq', val: id }]);
}

export async function reorderFolders(ids: string[]): Promise<void> {
  const now = new Date().toISOString();
  await Promise.all(ids.map((id, i) =>
    dbUpdate('product_library_folders',
      { display_order: i, updated_at: now },
      [{ col: 'id', op: 'eq', val: id }],
    ),
  ));
}

export async function deleteFolder(id: string): Promise<void> {
  await dbDelete('product_library_folders', [{ col: 'id', op: 'eq', val: id }]);
}

// ── Folder approvers ──────────────────────────────────────────────

export interface FolderApprover { folderId: string; userId: string }

export async function listFolderApprovers(): Promise<FolderApprover[]> {
  const rows = await dbSelect<ApproverRow>('product_library_folder_approvers', {
    columns: 'folder_id, user_id',
  });
  return rows.map((r) => ({ folderId: r.folder_id, userId: r.user_id }));
}

export async function setFolderApprovers(
  folderId: string, userIds: string[],
): Promise<void> {
  const unique = Array.from(new Set(userIds.map((s) => s.trim()).filter(Boolean)));
  await dbDelete('product_library_folder_approvers',
    [{ col: 'folder_id', op: 'eq', val: folderId }],
  );
  if (unique.length === 0) return;
  const rows = unique.map((user_id) => ({ folder_id: folderId, user_id }));
  await dbInsert('product_library_folder_approvers', rows, { returning: false });
}

export function ancestorFolderIds(folders: Folder[], folderId: string | null): string[] {
  if (!folderId) return [];
  const byId = new Map(folders.map((f) => [f.id, f] as const));
  const result: string[] = [];
  const seen = new Set<string>();
  let cur: Folder | undefined = byId.get(folderId);
  while (cur && !seen.has(cur.id)) {
    result.push(cur.id);
    seen.add(cur.id);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return result;
}

export function userApprovesFolder(
  folders: Folder[], approvers: FolderApprover[],
  userId: string, folderId: string | null,
): boolean {
  if (!userId || !folderId) return false;
  const chain = new Set(ancestorFolderIds(folders, folderId));
  return approvers.some((a) => a.userId === userId && chain.has(a.folderId));
}

export async function moveProductToFolder(
  id: string, folderId: string | null, displayOrder?: number,
): Promise<void> {
  const patch: Record<string, unknown> = {
    folder_id: folderId,
    updated_at: new Date().toISOString(),
  };
  if (typeof displayOrder === 'number') patch.display_order = displayOrder;
  await dbUpdate('product_library_products', patch, [{ col: 'id', op: 'eq', val: id }]);
}

// ── Product writes ────────────────────────────────────────────────

export async function upsertProduct(
  input: Partial<Product> & { slug: string; name: string },
): Promise<Product> {
  const payload: Record<string, unknown> = {
    slug: input.slug.trim(),
    name: input.name.trim(),
    species: input.species ? String(input.species).trim() || null : null,
    folder_id: input.folderId ?? null,
    tagline: input.tagline || null,
    description: input.description || null,
    product_info: input.productInfo ?? { columns: [], rows: [] },
    display_order: input.displayOrder ?? 0,
    active: input.active ?? true,
    updated_at: new Date().toISOString(),
  };
  if (input.id) payload.id = input.id;
  const row = await dbUpsert<ProductRow>('product_library_products', payload, { single: true });
  return asProduct(row);
}

export async function deleteProduct(id: string): Promise<void> {
  await dbDelete('product_library_products', [{ col: 'id', op: 'eq', val: id }]);
}

export async function cloneProduct(
  sourceId: string, targetFolderId: string | null,
): Promise<Product> {
  const [srcRows, files] = await Promise.all([
    dbSelect<ProductRow>('product_library_products', {
      filters: [{ col: 'id', op: 'eq', val: sourceId }],
    }),
    dbSelect<FileRow>('product_library_files', {
      filters: [{ col: 'product_id', op: 'eq', val: sourceId }],
    }),
  ]);
  const src = srcRows[0];
  if (!src) throw new Error('Source product not found.');

  const base = src.slug;
  let slug = base;
  for (let i = 2; i < 100; i++) {
    const hit = await dbSelect<{ id: string }>('product_library_products', {
      columns: 'id',
      filters: [{ col: 'slug', op: 'eq', val: slug }],
    });
    if (hit.length === 0) break;
    slug = `${base}-${i}`;
  }

  const siblings = await dbSelect<{ display_order: number }>(
    'product_library_products',
    {
      columns: 'display_order',
      filters: [{ col: 'folder_id', op: targetFolderId == null ? 'is' : 'eq', val: targetFolderId }],
    },
  );
  const nextOrder = siblings.length
    ? Math.max(...siblings.map((s) => s.display_order ?? 0)) + 10
    : 0;

  const inserted = await dbInsert<ProductRow>('product_library_products', {
    slug,
    name: src.name,
    species: src.species,
    folder_id: targetFolderId,
    tagline: src.tagline,
    description: src.description,
    product_info: src.product_info,
    display_order: nextOrder,
    active: src.active,
  }, { single: true });
  const clone = asProduct(inserted);

  if (files.length > 0) {
    const rows = files.map((f) => ({
      product_id: clone.id,
      category: f.category,
      label: f.label,
      url: f.url,
      thumbnail_url: f.thumbnail_url,
      display_order: f.display_order,
      status: f.status ?? 'approved',
    }));
    await dbInsert('product_library_files', rows, { returning: false });
  }

  return clone;
}

export async function upsertFile(
  input: Partial<ProductFile> & { productId: string; category: FileCategory; label: string; url: string },
): Promise<ProductFile> {
  const payload: Record<string, unknown> = {
    product_id: input.productId,
    category: input.category,
    label: input.label.trim(),
    url: input.url.trim(),
    thumbnail_url: input.thumbnailUrl ? String(input.thumbnailUrl).trim() : null,
    display_order: input.displayOrder ?? 0,
    updated_at: new Date().toISOString(),
  };
  if (input.id) payload.id = input.id;
  const row = await dbUpsert<FileRow>('product_library_files', payload, { single: true });
  return asFile(row);
}

export async function deleteFile(id: string): Promise<void> {
  await dbDelete('product_library_files', [{ col: 'id', op: 'eq', val: id }]);
}

export function toSlug(name: string): string {
  return name.trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// ── Storage ───────────────────────────────────────────────────────

const THUMBNAIL_BUCKET = 'product-thumbnails';
const FILES_BUCKET = 'product-files';

export async function uploadThumbnail(file: File, productId: string): Promise<string> {
  const safeName = file.name.replace(/[^a-zA-Z0-9.\-_]/g, '_');
  const path = `${productId}/${Date.now()}-${safeName}`;
  const { url } = await storageUpload(THUMBNAIL_BUCKET, path, file);
  return url;
}

export async function deleteThumbnailByUrl(url: string): Promise<void> {
  if (!url) return;
  const marker = `/${THUMBNAIL_BUCKET}/`;
  const idx = url.indexOf(marker);
  if (idx < 0) return;
  const path = url.slice(idx + marker.length);
  try { await storageRemove(THUMBNAIL_BUCKET, [path]); } catch { /* ignore */ }
}

export async function uploadProductFile(
  file: File, productId: string,
): Promise<{ url: string; filename: string; sizeBytes: number }> {
  const safeName = file.name.replace(/[^a-zA-Z0-9.\-_]/g, '_');
  const path = `${productId}/${Date.now()}-${safeName}`;
  const { url } = await storageUpload(FILES_BUCKET, path, file);
  return { url, filename: file.name, sizeBytes: file.size };
}

export function isUploadedProductFile(url: string): boolean {
  return !!url && url.includes(`/${FILES_BUCKET}/`);
}

// ── Approval workflow ─────────────────────────────────────────────

export async function submitFileForApproval(id: string, userId: string): Promise<void> {
  await dbUpdate('product_library_files', {
    status: 'pending',
    submitted_at: new Date().toISOString(),
    created_by: userId,
  }, [{ col: 'id', op: 'eq', val: id }]);
}

export async function approveFile(id: string, approverId: string): Promise<void> {
  await dbUpdate('product_library_files', {
    status: 'approved',
    approved_by: approverId,
    approved_at: new Date().toISOString(),
    rejection_reason: null,
  }, [{ col: 'id', op: 'eq', val: id }]);
}

export async function rejectFile(
  id: string, approverId: string, reason: string,
): Promise<void> {
  await dbUpdate('product_library_files', {
    status: 'rejected',
    approved_by: approverId,
    approved_at: new Date().toISOString(),
    rejection_reason: reason || null,
  }, [{ col: 'id', op: 'eq', val: id }]);
}

export async function reorderProducts(ids: string[]): Promise<void> {
  const now = new Date().toISOString();
  await Promise.all(ids.map((id, i) =>
    dbUpdate('product_library_products',
      { display_order: i, updated_at: now },
      [{ col: 'id', op: 'eq', val: id }],
    ),
  ));
}

export async function deleteProductFileByUrl(url: string): Promise<void> {
  if (!url) return;
  const marker = `/${FILES_BUCKET}/`;
  const idx = url.indexOf(marker);
  if (idx < 0) return;
  const path = url.slice(idx + marker.length);
  try { await storageRemove(FILES_BUCKET, [path]); } catch { /* ignore */ }
}
