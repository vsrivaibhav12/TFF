'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapability } from '@/lib/auth/require-capability';
import { ok, fail, type ActionResult } from '@/lib/actions/result';
import { getTask } from '@/lib/repositories/tasks';
import { canEditTaskFields } from '@/lib/services/task-modify-guard';
import { signStage, undoStage } from '@/lib/services/tracker-service';

function refresh(taskId: string) {
  for (const base of ['/team', '/admin']) for (const p of [`/tasks/${taskId}`, '/tasks', '/trackers']) revalidatePath(base + p);
}

const toggleSchema = z.object({
  step_id: z.guid(),
  task_id: z.guid(),
  completed: z.boolean(),
  completion_note: z.string().optional(),
});

export async function toggleTaskStepAction(input: z.infer<typeof toggleSchema>): Promise<ActionResult<void>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'tasks.complete');
    const parsed = toggleSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');
    const sb = createClient();
    const isAdmin = me.role === 'admin';

    const task = await getTask(parsed.data.task_id);
    if (!task) return fail('Task not found', 'NOT_FOUND');
    const may = canEditTaskFields(task, ['its steps'], { isAdmin });
    if (!may.ok) return fail(may.reason, may.code);

    // Every column, so this also works before the tracker columns exist.
    const { data: existing, error: fetchErr } = await sb.from('task_steps').select('*').eq('id', parsed.data.step_id).eq('task_id', parsed.data.task_id).maybeSingle();
    if (fetchErr) return fail(fetchErr.message, 'DB');
    // A tracker stage follows the tracker's rules wherever it is ticked.
    if (existing?.tracker_stage_id) {
      const viewer = { id: me.id, isAdmin };
      if (parsed.data.completed) await signStage({ taskId: task.id, stageId: existing.tracker_stage_id }, viewer);
      else await undoStage(task.id, existing.tracker_stage_id, viewer);
      refresh(task.id);
      return ok(undefined);
    }

    // 24-hour stage-uncomplete guardrail (v3 #9):
    // When uncompleting (completed=false), require either:
    //   (a) admin role, OR
    //   (b) the same user who completed it AND within 24h of completion.
    if (!parsed.data.completed) {
      if (existing?.completed_at) {
        const completedAt = new Date(existing.completed_at).getTime();
        const ageMs = Date.now() - completedAt;
        const within24h = ageMs <= 24 * 60 * 60 * 1000;
        const sameUser = existing.completed_by === me.id;
        if (!isAdmin && !(sameUser && within24h)) {
          return fail(
            'Cannot uncomplete this step: only the user who signed it off can reopen it within 24 hours, or an admin can override.',
            'STEP_LOCKED',
          );
        }
      }
    }

    const update = parsed.data.completed
      ? {
          completed_at: new Date().toISOString(),
          completed_by: me.id,
          completion_note: parsed.data.completion_note ?? null,
        }
      : {
          completed_at: null,
          completed_by: null,
          completion_note: null,
        };
    // `.select('id')` is required: when RLS hides the row Postgres reports
    // success with zero rows updated, and the UI would show the step as done
    // even though nothing was saved.
    const { data: updated, error } = await sb
      .from('task_steps')
      .update(update)
      .eq('id', parsed.data.step_id)
      .eq('task_id', parsed.data.task_id)
      .select('id');
    if (error) return fail(error.message, 'DB');
    if (!updated || updated.length === 0) {
      return fail(
        'This step could not be saved. You may not have access to this client or task, or the step no longer exists.',
        'NOT_SAVED',
      );
    }

    // Activity entry so it shows in audit / activity timeline
    await sb.from('task_activity').insert({
      task_id: parsed.data.task_id,
      action: parsed.data.completed ? 'step_completed' : 'step_reopened',
      field_name: 'step',
      new_value: parsed.data.step_id,
      changed_by: me.id,
    });
    refresh(parsed.data.task_id);
    return ok(undefined);
  } catch (e: any) {
    return fail(e?.message ?? 'unknown', e?.code ?? 'UNKNOWN');
  }
}
