'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapability } from '@/lib/auth/require-capability';
import { ok, fail, type ActionResult } from '@/lib/actions/result';

// ---------- Service Category ----------
const categorySchema = z.object({
  id: z.guid().optional(),
  name: z.string().min(1).max(60),
  description: z.string().max(255).optional(),
  display_order: z.number().int().optional().nullable(),
});
export async function upsertServiceCategoryAction(input: z.infer<typeof categorySchema>): Promise<ActionResult<{ id: string }>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'services.manage');
    const parsed = categorySchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');
    const sb = createClient();
    const { id, ...rest } = parsed.data;
    if (id) {
      const { error } = await sb.from('service_categories').update({ ...rest, updated_at: new Date().toISOString() }).eq('id', id);
      if (error) return fail(error.message, 'DB');
      revalidatePath('/admin/services');
      return ok({ id });
    }
    const { data, error } = await sb.from('service_categories').insert(rest).select('id').single();
    if (error) return fail(error.message, 'DB');
    revalidatePath('/admin/services');
    return ok({ id: data.id });
  } catch (e: unknown) {
    return fail(e instanceof Error ? e.message : 'unknown', (e as { code?: string })?.code ?? 'UNKNOWN');
  }
}

export async function deleteServiceCategoryAction(id: string): Promise<ActionResult<void>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'services.manage');
    const sb = createClient();
    // Soft delete: also uncategorise linked services
    await sb.from('services').update({ category_id: null }).eq('category_id', id);
    const { error } = await sb.from('service_categories').update({ is_deleted: true }).eq('id', id);
    if (error) return fail(error.message, 'DB');
    revalidatePath('/admin/services');
    return ok(undefined);
  } catch (e: unknown) {
    return fail(e instanceof Error ? e.message : 'unknown', (e as { code?: string })?.code ?? 'UNKNOWN');
  }
}

// ---------- Service ----------
const serviceSchema = z.object({
  id: z.guid().optional(),
  category_id: z.guid().optional().nullable(),
  name: z.string().min(1),
  code: z.string().min(1).max(40).regex(/^[A-Z0-9_]+$/, 'Code must be uppercase letters, digits, underscore'),
  description: z.string().optional(),
  service_kind: z.enum(['gst', 'tds', 'income_tax', 'compliance', 'notice', 'other']).optional().nullable(),
});
export async function upsertServiceAction(input: z.infer<typeof serviceSchema>): Promise<ActionResult<{ id: string }>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'services.manage');
    const parsed = serviceSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');
    const sb = createClient();
    const { id, ...rest } = parsed.data;
    if (id) {
      const { error } = await sb.from('services').update({ ...rest, updated_at: new Date().toISOString() }).eq('id', id);
      if (error) return fail(error.message, 'DB');
      revalidatePath('/admin/services');
      return ok({ id });
    }
    const { data, error } = await sb.from('services').insert(rest).select('id').single();
    if (error) return fail(error.message, 'DB');
    revalidatePath('/admin/services');
    return ok({ id: data.id });
  } catch (e: unknown) {
    return fail(e instanceof Error ? e.message : 'unknown', (e as { code?: string })?.code ?? 'UNKNOWN');
  }
}

export async function deleteServiceAction(id: string): Promise<ActionResult<void>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'services.manage');
    const sb = createClient();
    const { error } = await sb.from('services').update({ is_deleted: true }).eq('id', id);
    if (error) return fail(error.message, 'DB');
    revalidatePath('/admin/services');
    return ok(undefined);
  } catch (e: unknown) {
    return fail(e instanceof Error ? e.message : 'unknown', (e as { code?: string })?.code ?? 'UNKNOWN');
  }
}

// ---------- Sub-service ----------
const subServiceSchema = z.object({
  id: z.guid().optional(),
  service_id: z.guid(),
  name: z.string().min(1),
  code: z.string().min(1).max(40),
  description: z.string().optional(),
  frequency: z.enum(['monthly', 'quarterly', 'annually', 'on_demand']),
  period_type: z.enum(['none', 'monthly', 'quarterly', 'half_yearly', 'yearly', 'gst_frequency']).optional(),
  due_day_of_month: z.number().int().min(1).max(31).optional().nullable(),
  due_day_of_quarter: z.number().int().min(1).max(31).optional().nullable(),
  due_month: z.number().int().min(1).max(12).optional().nullable(),
  is_recurring: z.boolean().default(true),
  requires_client_input: z.boolean().default(true),
  is_compliance: z.boolean().default(false),
  per_gst_registration: z.boolean().optional(),
  is_active: z.boolean().default(true),
});
export async function upsertSubServiceAction(input: z.infer<typeof subServiceSchema>): Promise<ActionResult<{ id: string }>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'services.manage');
    const parsed = subServiceSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');
    const sb = createClient();
    const { id, ...rest } = parsed.data;
    if (id) {
      const { error } = await sb.from('sub_services').update({ ...rest, updated_at: new Date().toISOString() }).eq('id', id);
      if (error) return fail(error.message, 'DB');
      revalidatePath('/admin/services');
      return ok({ id });
    }
    const { data, error } = await sb.from('sub_services').insert(rest).select('id').single();
    if (error) return fail(error.message, 'DB');
    revalidatePath('/admin/services');
    return ok({ id: data.id });
  } catch (e: unknown) {
    return fail(e instanceof Error ? e.message : 'unknown', (e as { code?: string })?.code ?? 'UNKNOWN');
  }
}

export async function deleteSubServiceAction(id: string): Promise<ActionResult<void>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'services.manage');
    const sb = createClient();
    const { error } = await sb.from('sub_services').update({ is_deleted: true, is_active: false }).eq('id', id);
    if (error) return fail(error.message, 'DB');
    revalidatePath('/admin/services');
    return ok(undefined);
  } catch (e: unknown) {
    return fail(e instanceof Error ? e.message : 'unknown', (e as { code?: string })?.code ?? 'UNKNOWN');
  }
}
