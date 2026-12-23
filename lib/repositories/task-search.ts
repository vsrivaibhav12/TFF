import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { fetchAll, readInChunks } from '@/lib/supabase/fetch-all';
import { mergeById, wrapLike } from '@/lib/supabase/safe-search';

// Keep `.in()` lists short: very long URLs are rejected by the API gateway.
const ID_CHUNK = 200;

/**
 * Ids of the tasks matching a text search and labels (a sorted JSON list, so the arguments compare by value).
 * Use searchTaskIds from lib/tasks/search-once.ts, which asks once per request.
 */
export async function findTaskIds(term: string, labelsJson: string): Promise<string[] | undefined> {
  const sb = createClient();
  const opts = { q: term, labels: JSON.parse(labelsJson) as string[] };
  const hasQ = !!opts.q?.trim();
  // Fast path: one database call (see db/migrations/2026-11-12-search-task-ids.sql).
  // If the function has not been applied yet, fall through to the multi-query path below.
  try {
    const rows = await fetchAll<{ id: string }>(() =>
      sb.rpc('search_task_ids', {
        p_pattern: hasQ ? wrapLike(opts.q!.trim()) : null,
        p_labels: opts.labels?.length ? opts.labels : null,
      }),
    );
    return rows.map((r) => r.id);
  } catch {
    // fall back
  }

  let ids: Set<string> | undefined;

  if (opts.labels?.length) {
    const rows = await fetchAll<{ task_id: string }>(() =>
      sb.from('task_label_assignments').select('task_id').in('label_code', opts.labels!).order('task_id').order('label_code'),
      50000, 1000, null,
    );
    ids = new Set(rows.map((r) => r.task_id));
    if (ids.size === 0) return [];
  }

  if (opts.q?.trim()) {
    const term = wrapLike(opts.q.trim());
    // Separate queries (not .or()) so user text can never alter the filter syntax.
    const [titleM, numberM, clientM, subM] = await Promise.all([
      fetchAll<{ id: string }>(() => sb.from('tasks').select('id').ilike('title', term).eq('is_deleted', false).order('id')),
      fetchAll<{ id: string }>(() => sb.from('tasks').select('id').ilike('task_number', term).eq('is_deleted', false).order('id')),
      fetchAll<{ id: string }>(() => sb.from('clients').select('id').ilike('business_name', term).eq('is_deleted', false).order('id')),
      fetchAll<{ id: string }>(() => sb.from('sub_services').select('id').ilike('name', term).eq('is_deleted', false).order('id')),
    ]);
    const matched = new Set<string>(mergeById([titleM, numberM]).map((r) => r.id));

    // Tasks that belong to matching clients / sub-services.
    const clientIds = clientM.map((r) => r.id);
    const subIds = subM.map((r) => r.id);
    const tasksOf = (column: 'client_id' | 'sub_service_id', of: string[]) =>
      readInChunks(of, ID_CHUNK, (part) => fetchAll<{ id: string }>(() => sb.from('tasks').select('id').in(column, part).eq('is_deleted', false).order('id')));
    for (const rows of await Promise.all([tasksOf('client_id', clientIds), tasksOf('sub_service_id', subIds)])) rows.forEach((r) => matched.add(r.id));

    ids = ids ? new Set([...ids].filter((id) => matched.has(id))) : matched;
    if (ids.size === 0) return [];
  }

  return ids ? [...ids] : undefined;
}
