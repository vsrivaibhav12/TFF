'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapability } from '@/lib/auth/require-capability';
import { ok, fail, type ActionResult } from '@/lib/actions/result';

const toggleSchema = z.object({
  step_id: z.string().uuid(),
  task_id: z.string().uuid(),
  completed: z.boolean(),
  completion_note: z.string().optional(),
});

export async function toggleTaskStepAction(input: z.infer<typeof toggleSchema>): Promise<ActionResult<void>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'tasks.complete');
    const parsed = toggleSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.errors[0]?.message ?? 'Invalid input', 'VALIDATION');
    const sb = createClient();

    // 24-hour stage-uncomplete guardrail (v3 #9):
    // When uncompleting (completed=false), require either:
    //   (a) admin role, OR
    //   (b) the same user who completed it AND within 24h of completion.
    if (!parsed.data.completed) {
      const { data: existing, error: fetchErr } = await sb
        .from('task_steps')
        .select('completed_at, completed_by')
        .eq('id', parsed.data.step_id)
        .maybeSingle();
      if (fetchErr) return fail(fetchErr.message, 'DB');
      if (existing?.completed_at) {
        const completedAt = new Date(existing.completed_at).getTime();
        const ageMs = Date.now() - completedAt;
        const within24h = ageMs <= 24 * 60 * 60 * 1000;
        const sameUser = existing.completed_by === me.id;
        const isAdmin = (me as any).role === 'admin';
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
    revalidatePath(`/team/tasks/${parsed.data.task_id}`);
    revalidatePath(`/admin/tasks/${parsed.data.task_id}`);
    revalidatePath('/team/tasks');
    revalidatePath('/admin/tasks');
    return ok(undefined);
  } catch (e: any) {
    return fail(e?.message ?? 'unknown', e?.code ?? 'UNKNOWN');
  }
}
