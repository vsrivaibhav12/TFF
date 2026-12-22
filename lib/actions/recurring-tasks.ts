'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/require-role';
import { fail, ok, type ActionResult } from '@/lib/actions/result';
import { setAutoCreate } from '@/lib/repositories/recurring-tasks';
import { writeAudit } from '@/lib/services/audit-service';

const schema = z.object({ sub_service_id: z.string().uuid(), on: z.boolean() });

/** Admins only: decide whether a service creates its own tasks when a period ends. */
export async function setAutoCreateAction(input: z.infer<typeof schema>): Promise<ActionResult<void>> {
  try {
    const me = await requireRole('admin');
    const parsed = schema.safeParse(input);
    if (!parsed.success) return fail('Invalid input', 'VALIDATION');
    const changed = await setAutoCreate(createClient(), parsed.data.sub_service_id, parsed.data.on);
    if (!changed) return fail('That service was not found', 'NOT_FOUND');
    await writeAudit({ action: 'service.auto_create', entity_type: 'sub_service', entity_id: parsed.data.sub_service_id, performed_by: me.id, details: { on: parsed.data.on } });
    revalidatePath('/admin/compliance/recurring');
    return ok(undefined);
  } catch (e: unknown) {
    return fail(e instanceof Error ? e.message : 'Could not save the change', 'UNKNOWN');
  }
}
