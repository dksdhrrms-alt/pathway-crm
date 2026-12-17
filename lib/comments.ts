/**
 * Comments — browser-side wrapper over /api/db/comments.
 * Pattern-C refactor (2026-12-17). Public exports unchanged.
 */

export interface Comment {
  id: string;
  parentType: 'activity' | 'task' | 'opportunity';
  parentId: string;
  body: string;
  authorId: string;
  authorName: string;
  createdAt: string;
}

type Row = {
  id: string; entity_type: string; entity_id: string;
  body: string; author_id: string | null; author_name: string | null;
  created_at: string;
};

function asComment(r: Row): Comment {
  return {
    id: r.id,
    parentType: r.entity_type as Comment['parentType'],
    parentId: r.entity_id,
    body: r.body,
    authorId: r.author_id || '',
    authorName: r.author_name || 'Unknown',
    createdAt: r.created_at,
  };
}

async function proxy<T = unknown>(body: unknown): Promise<T> {
  const res = await fetch('/api/db/comments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const e = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(e?.error || `comments proxy failed (${res.status})`);
  }
  return res.json();
}

export async function getComments(parentType: string, parentId: string): Promise<Comment[]> {
  try {
    const { items } = await proxy<{ items: Row[] }>({
      action: 'select',
      filters: [
        { col: 'entity_type', op: 'eq', val: parentType },
        { col: 'entity_id', op: 'eq', val: parentId },
      ],
      order: [{ col: 'created_at', ascending: true }],
    });
    return (items ?? []).map(asComment);
  } catch (err) {
    console.error('[COMMENTS] fetch error:', err);
    return [];
  }
}

export async function addComment(comment: Omit<Comment, 'createdAt'>): Promise<Comment | null> {
  const row = {
    id: comment.id,
    entity_type: comment.parentType,
    entity_id: comment.parentId,
    body: comment.body,
    author_id: comment.authorId || 'anonymous',
    author_name: comment.authorName || 'Unknown',
  };
  try {
    const { item } = await proxy<{ item: Row }>({
      action: 'insert', row, single: true,
    });
    if (!item) return { ...comment, createdAt: new Date().toISOString() };
    return asComment(item);
  } catch (err) {
    console.error('[COMMENTS] insert exception:', err);
    return { ...comment, createdAt: new Date().toISOString() };
  }
}

export async function getCommentCounts(
  parentType: 'activity' | 'task' | 'opportunity',
  parentIds: string[],
): Promise<Record<string, number>> {
  if (parentIds.length === 0) return {};
  try {
    const { items } = await proxy<{ items: { entity_id: string }[] }>({
      action: 'select',
      columns: 'entity_id',
      filters: [
        { col: 'entity_type', op: 'eq', val: parentType },
        { col: 'entity_id', op: 'in', val: parentIds },
      ],
    });
    const counts: Record<string, number> = {};
    for (const row of items ?? []) {
      counts[row.entity_id] = (counts[row.entity_id] || 0) + 1;
    }
    return counts;
  } catch (err) {
    console.error('[COMMENTS] count exception:', err);
    return {};
  }
}

export async function deleteComment(id: string): Promise<boolean> {
  try {
    await proxy({
      action: 'delete',
      filters: [{ col: 'id', op: 'eq', val: id }],
    });
    return true;
  } catch (err) {
    console.error('[COMMENTS] delete exception:', err);
    return false;
  }
}

export async function getRecentCommentsOnActivities(
  activityIds: string[],
  sinceIso: string,
): Promise<Comment[]> {
  if (activityIds.length === 0) return [];
  try {
    const { items } = await proxy<{ items: Row[] }>({
      action: 'select',
      filters: [
        { col: 'entity_type', op: 'eq', val: 'activity' },
        { col: 'entity_id', op: 'in', val: activityIds },
        { col: 'created_at', op: 'gte', val: sinceIso },
      ],
      order: [{ col: 'created_at', ascending: false }],
    });
    return (items ?? []).slice(0, 50).map(asComment);
  } catch (err) {
    console.error('[COMMENTS] recent exception:', err);
    return [];
  }
}
