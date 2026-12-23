'use server';
import { requireRole } from '@/lib/auth/require-role';
import { ok, fail, type ActionResult } from '@/lib/actions/result';
import { listTimerTasks } from '@/lib/repositories/timer';

/** The signed-in person's own open tasks, to choose from in the floating timer. */
export async function listTimerTasksAction(currentTaskId: string | null): Promise<ActionResult<Array<{ id: string; label: string }>>> {
  try {
    const me = await requireRole(['admin', 'team']);
    const current = typeof currentTaskId === 'string' && /^[0-9a-f-]{36}$/i.test(currentTaskId) ? currentTaskId : null;
    return ok(await listTimerTasks(me.id, current));
  } catch (e: unknown) {
    return fail(e instanceof Error ? e.message : 'unknown', 'UNKNOWN');
  }
}
