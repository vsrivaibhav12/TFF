import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { forPerson, MINE } from '@/lib/repositories/task-people';

/** Up to 100 open tasks of one person, soonest due first, plus the task being timed if it is not among them. */
export async function listTimerTasks(userId: string, currentTaskId: string | null): Promise<Array<{ id: string; label: string }>> {
  const sb = createClient();
  const [mine, current] = await Promise.all([
    forPerson(sb.from('tasks').select(`id, title, ${MINE}`), userId).eq('is_deleted', false).in('status', ['pending', 'in_progress'])
      .order('due_date', { ascending: true, nullsFirst: false }).order('id').limit(100),
    currentTaskId ? sb.from('tasks').select('id, title').eq('id', currentTaskId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  if (mine.error) throw mine.error;
  const rows = (mine.data ?? []) as Array<{ id: string; title: string }>;
  const cur = current.data as { id: string; title: string } | null;
  const all = cur && !rows.some((r) => r.id === cur.id) ? [cur, ...rows] : rows;
  return all.map((r) => ({ id: r.id, label: r.title }));
}
