import { notify } from '@/lib/services/notification-service';

/** Who to tell about new work: not the person who gave it, not somebody who already had it, and each person once. */
export function peopleToTell(assigned: Array<string | null | undefined>, byId: string, alreadyHad: Array<string | null | undefined> = []): string[] {
  const skip = new Set([byId, ...alreadyHad]);
  return [...new Set(assigned)].filter((id): id is string => !!id && !skip.has(id));
}

/**
 * Tell people they have been given work: one notification each, however many tasks. The tasks are already saved, so a
 * notice that fails is logged and nothing else.
 */
export async function noticeTasksAssigned(input: {
  counts: Map<string, number>;
  by: { full_name: string | null; email: string };
  /** The task's name, or what the tasks have in common. */
  label: string | null;
  /** Set when it is a single task, so the notification opens it. */
  taskId?: string;
}): Promise<void> {
  const who = input.by.full_name ?? input.by.email;
  await Promise.all([...input.counts].map(async ([user_id, n]) => {
    try {
      await notify({
        user_id,
        type: 'task_assigned',
        title: n === 1 ? 'New task for you' : `${n} new tasks for you`,
        message: input.label ? `${input.label}. Assigned by ${who}.` : `Assigned by ${who}.`,
        related_entity_type: input.taskId ? 'task' : 'task_list',
        related_entity_id: input.taskId,
      });
    } catch (e: unknown) {
      console.error('[task-notices] not sent', e instanceof Error ? e.message : e);
    }
  }));
}
