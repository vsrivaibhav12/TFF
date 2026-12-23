'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapability } from '@/lib/auth/require-capability';
import { encryptString } from '@/lib/services/encryption';
import { writeAudit } from '@/lib/services/audit-service';
import { ok, fail, type ActionResult } from '@/lib/actions/result';

const dscSchema = z.object({
  id: z.guid().optional(),
  client_id: z.guid(),
  holder_name: z.string().min(1),
  holder_contact_email: z.string().email().or(z.literal('')).optional(),
  holder_phone: z.string().optional(),
  dsc_class: z.enum(['Class 2', 'Class 3']),
  dsc_type: z.enum(['eSign', 'eToken']),
  certificate_serial: z.string().optional(),
  certificate_issuer: z.string().optional(),
  issued_date: z.string().optional(),
  expiry_date: z.string().min(1),
  status: z.enum(['active', 'revoked', 'suspended', 'expired']).default('active'),
  custodian_name: z.string().optional(),
  custodian_phone: z.string().optional(),
  physical_location: z.string().optional(),
  registered_portals: z.array(z.string()).optional(),
  pin: z.string().optional(),
  password: z.string().optional(),
});
export type DscInput = z.infer<typeof dscSchema>;

export async function upsertDscAction(input: DscInput): Promise<ActionResult<{ id: string }>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'dsc.manage');
    const parsed = dscSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');
    const { id, pin, password, ...rest } = parsed.data;
    const sb = createClient();
    const payload: any = {
      ...rest,
      updated_by: me.id,
      updated_at: new Date().toISOString(),
    };
    // A blank box means "not known". An empty text is not a date, and two empty serial numbers would clash.
    for (const k of ['holder_contact_email', 'holder_phone', 'certificate_serial', 'certificate_issuer', 'issued_date'] as const) {
      if (typeof payload[k] === 'string' && payload[k].trim() === '') payload[k] = null;
    }
    if (pin) payload.encrypted_pin = encryptString(pin);
    if (password) payload.encrypted_password = encryptString(password);

    if (id) {
      // A certificate stays with its client: only a new one takes the client from the form.
      delete payload.client_id;
      const { error } = await sb.from('dsc_records').update(payload).eq('id', id);
      if (error) return fail(error.message, 'DB');
      await writeAudit({ action: 'dsc.update', entity_type: 'dsc', entity_id: id, performed_by: me.id, details: { client_id: rest.client_id, holder_name: rest.holder_name } });
      revalidatePath('/admin/dsc');
      revalidatePath('/team/dsc');
      return ok({ id });
    }
    payload.created_by = me.id;
    const { data, error } = await sb.from('dsc_records').insert(payload).select('id').single();
    if (error) return fail(error.message, 'DB');
    await writeAudit({ action: 'dsc.create', entity_type: 'dsc', entity_id: data.id, performed_by: me.id, details: { client_id: rest.client_id, holder_name: rest.holder_name } });
    revalidatePath('/admin/dsc');
    revalidatePath('/team/dsc');
    return ok({ id: data.id });
  } catch (e: any) {
    return fail(e?.message ?? 'unknown', e?.code ?? 'UNKNOWN');
  }
}

export async function deleteDscAction(id: string): Promise<ActionResult<void>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'dsc.manage');
    const sb = createClient();
    const { error } = await sb.from('dsc_records').update({ is_deleted: true, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return fail(error.message, 'DB');
    await writeAudit({ action: 'dsc.delete', entity_type: 'dsc', entity_id: id, performed_by: me.id });
    revalidatePath('/admin/dsc');
    revalidatePath('/team/dsc');
    return ok(undefined);
  } catch (e: any) {
    return fail(e?.message ?? 'unknown', e?.code ?? 'UNKNOWN');
  }
}
