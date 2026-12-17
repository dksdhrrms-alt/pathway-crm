/**
 * Product Library links — browser-side wrapper over
 * /api/db/product_library_links. Pattern-C refactor (2026-12-17):
 * replaces direct browser-side Supabase anon-key calls. Public export
 * shape unchanged.
 */

export interface ProductLink {
  id: string;
  label: string;
  url: string;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

type Row = {
  id: string;
  label: string;
  url: string;
  display_order: number;
  created_at: string;
  updated_at: string;
};

function asLink(r: Row): ProductLink {
  return {
    id: r.id,
    label: r.label,
    url: r.url,
    displayOrder: r.display_order,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

async function proxy<T = unknown>(body: unknown): Promise<T> {
  const res = await fetch('/api/db/product_library_links', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const e = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(e?.error || `product_links proxy failed (${res.status})`);
  }
  return res.json();
}

export async function listProductLinks(): Promise<ProductLink[]> {
  const { items } = await proxy<{ items: Row[] }>({
    action: 'select',
    order: [{ col: 'display_order' }, { col: 'label' }],
  });
  return (items ?? []).map(asLink);
}

export async function upsertProductLink(
  input: Partial<ProductLink> & { label: string; url: string },
): Promise<ProductLink> {
  const payload: Record<string, unknown> = {
    label: input.label.trim(),
    url: input.url.trim(),
    display_order: input.displayOrder ?? 0,
    updated_at: new Date().toISOString(),
  };
  if (input.id) payload.id = input.id;
  const { item } = await proxy<{ item: Row }>({
    action: 'upsert', row: payload, single: true,
  });
  return asLink(item);
}

export async function deleteProductLink(id: string): Promise<void> {
  await proxy({ action: 'delete', filters: [{ col: 'id', op: 'eq', val: id }] });
}
