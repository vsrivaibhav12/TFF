'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapability } from '@/lib/auth/require-capability';
import { createClient } from '@/lib/supabase/server';
import { fetchAll, chunkArray } from '@/lib/supabase/fetch-all';
import { ok, fail, type ActionResult } from '@/lib/actions/result';
import { templateHasTracker } from '@/lib/repositories/trackers';

/** Editing the old checklist would rename or remove tracker stages on open tasks, signed ones included. */
const USE_TRACKER = 'This service has a tracker. Change its stages there: open Trackers, then Edit tracker';

/**
 * Ids of all open (not completed / cancelled) tasks for a sub-service or template.
 * Paged so it stays complete beyond 1,000 rows.
 */
async function listOpenTaskIds(sb: ReturnType<typeof createClient>, column: 'sub_service_id' | 'task_template_id', value: string): Promise<string[]> {
  const rows = await fetchAll<{ id: string }>(() =>
    sb.from('tasks').select('id').eq(column, value).eq('is_deleted', false).not('status', 'in', '("completed","cancelled")'),
  );
  return rows.map((r) => r.id);
}

const taskTemplateSchema = z.object({
  id: z.guid().optional(),
  sub_service_id: z.guid(),
  title: z.string().min(1),
  description: z.string().optional(),
  frequency: z.enum(['monthly', 'quarterly', 'annually', 'on_demand']),
  due_day_of_month: z.number().int().min(1).max(31).optional().nullable(),
  estimated_days: z.number().int().min(1).optional().nullable(),
  default_assignee_id: z.guid().optional().nullable(),
  default_reviewer_id: z.guid().optional().nullable(),
  is_active: z.boolean().default(true),
});

export async function upsertTaskTemplateAction(input: z.infer<typeof taskTemplateSchema>): Promise<ActionResult<{ id: string }>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'services.manage');
    const parsed = taskTemplateSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');

    const sb = createClient();
    const payload: any = { ...parsed.data, updated_at: new Date().toISOString() };
    if (!parsed.data.id) {
      delete payload.id;
      payload.created_at = new Date().toISOString();
    }
    const { data, error } = await sb.from('task_templates').upsert(payload, { onConflict: 'id' }).select('id').single();
    if (error) return fail(error.message, 'DB');
    revalidatePath('/admin/services');
    return ok({ id: (data as any).id });
  } catch (e: any) {
    return fail(e?.message ?? 'unknown', e?.code ?? 'UNKNOWN');
  }
}

export async function deleteTaskTemplateAction(id: string): Promise<ActionResult<void>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'services.manage');
    const sb = createClient();
    const { error } = await sb.from('task_templates').update({ is_deleted: true, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return fail(error.message, 'DB');
    revalidatePath('/admin/services');
    return ok(undefined);
  } catch (e: any) {
    return fail(e?.message ?? 'unknown', e?.code ?? 'UNKNOWN');
  }
}

const stepSchema = z.object({
  id: z.guid().optional(),
  task_template_id: z.guid(),
  step_order: z.number().int().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  is_required: z.boolean().default(true),
  guidance_notes: z.string().optional(),
});

export async function upsertTaskTemplateStepAction(input: z.infer<typeof stepSchema>): Promise<ActionResult<{ id: string }>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'services.manage');
    const parsed = stepSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');
    if (await templateHasTracker(parsed.data.task_template_id)) return fail(USE_TRACKER, 'USE_TRACKER');

    const sb = createClient();
    const payload: any = { ...parsed.data, updated_at: new Date().toISOString() };
    if (!parsed.data.id) {
      delete payload.id;
      payload.created_at = new Date().toISOString();
      // Auto-assign step_order to avoid unique-constraint collision on (task_template_id, step_order)
      const { data: maxRow } = await sb
        .from('task_template_steps')
        .select('step_order')
        .eq('task_template_id', parsed.data.task_template_id)
        .eq('is_deleted', false)
        .order('step_order', { ascending: false })
        .limit(1)
        .maybeSingle();
      payload.step_order = (maxRow?.step_order ?? 0) + 1;
    }
    const { data, error } = await sb.from('task_template_steps').upsert(payload, { onConflict: 'id' }).select('id').single();
    if (error) return fail(error.message, 'DB');

    // Smart Sync
    const stepId = data.id;
    const isUpdate = !!parsed.data.id;
    const openTaskIds = await listOpenTaskIds(sb, 'task_template_id', parsed.data.task_template_id);
    
    if (openTaskIds.length > 0) {
      const taskIds = openTaskIds;
      if (isUpdate) {
        for (const ids of chunkArray(taskIds, 150)) await sb.from('task_steps')
          .update({
            title: payload.title,
            description: payload.description || null,
            guidance_notes: payload.guidance_notes || null,
            is_required: payload.is_required
          })
          .eq('source_template_step_id', stepId)
          .in('task_id', ids);
      } else {
        const rows = taskIds.map((tid: string) => ({
          task_id: tid,
          step_order: payload.step_order,
          title: payload.title,
          description: payload.description || null,
          guidance_notes: payload.guidance_notes || null,
          is_required: payload.is_required ?? true,
          source_template_step_id: stepId,
        }));
        for (const part of chunkArray(rows, 500)) await sb.from('task_steps').insert(part);
      }
    }

    revalidatePath('/admin/services');
    return ok({ id: stepId });
  } catch (e: any) {
    return fail(e?.message ?? 'unknown', e?.code ?? 'UNKNOWN');
  }
}

export async function deleteTaskTemplateStepAction(id: string): Promise<ActionResult<void>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'services.manage');
    const sb = createClient();
    const { data: step } = await sb.from('task_template_steps').select('task_template_id').eq('id', id).single();
    if (step && await templateHasTracker(step.task_template_id)) return fail(USE_TRACKER, 'USE_TRACKER');
    
    const { error } = await sb.from('task_template_steps').update({ is_deleted: true, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return fail(error.message, 'DB');

    // Smart Sync
    if (step) {
      const openTaskIds = await listOpenTaskIds(sb, 'task_template_id', step.task_template_id);
      if (openTaskIds.length > 0) {
        const taskIds = openTaskIds;
        for (const ids of chunkArray(taskIds, 150)) await sb.from('task_steps').delete().eq('source_template_step_id', id).in('task_id', ids);
      }
    }

    revalidatePath('/admin/services');
    return ok(undefined);
  } catch (e: any) {
    return fail(e?.message ?? 'unknown', e?.code ?? 'UNKNOWN');
  }
}

export async function reorderTaskTemplateStepsAction({
  task_template_id,
  ids_in_order,
}: {
  task_template_id: string;
  ids_in_order: string[];
}): Promise<ActionResult<void>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'services.manage');
    if (await templateHasTracker(task_template_id)) return fail(USE_TRACKER, 'USE_TRACKER');
    const sb = createClient();
    // Two-pass update to avoid unique-constraint collision on (task_template_id, step_order)
    // Pass 1: shift all reordered steps to negative temporary values
    for (let i = 0; i < ids_in_order.length; i++) {
      await sb.from('task_template_steps')
        .update({ step_order: -(i + 1) })
        .eq('id', ids_in_order[i])
        .eq('task_template_id', task_template_id);
    }
    // Pass 2: set final positive values
    for (let i = 0; i < ids_in_order.length; i++) {
      await sb.from('task_template_steps')
        .update({ step_order: i + 1 })
        .eq('id', ids_in_order[i])
        .eq('task_template_id', task_template_id);
    }

    // Smart Sync
    const openTaskIds = await listOpenTaskIds(sb, 'task_template_id', task_template_id);
    if (openTaskIds.length > 0) {
      const taskIds = openTaskIds;
      for (let i = 0; i < ids_in_order.length; i++) {
        for (const ids of chunkArray(taskIds, 150)) await sb.from('task_steps')
          .update({ step_order: i + 1 })
          .eq('source_template_step_id', ids_in_order[i])
          .in('task_id', ids);
      }
    }

    revalidatePath('/admin/services');
    return ok(undefined);
  } catch (e: any) {
    return fail(e?.message ?? 'unknown', e?.code ?? 'UNKNOWN');
  }
}
