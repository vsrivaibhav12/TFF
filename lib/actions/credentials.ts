'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapability } from '@/lib/auth/require-capability';
import { encryptString, decryptString } from '@/lib/services/encryption';
import { writeAudit } from '@/lib/services/audit-service';
import { rateLimitByUser } from '@/lib/rate-limit';
import { ok, fail, type ActionResult } from '@/lib/actions/result';

const credSchema = z.object({
  id: z.guid().optional(),
  client_id: z.guid(),
  portal_name: z.string().min(1),
  portal_url: z.string().optional(),
  username: z.string().optional(),
  password: z.string().optional(),
  security_question: z.string().optional(),
  security_answer: z.string().optional(),
  is_active: z.boolean().default(true),
});
export type CredentialInput = z.infer<typeof credSchema>;

export async function upsertCredentialAction(input: CredentialInput): Promise<ActionResult<{ id: string }>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'credentials.manage');
    const parsed = credSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');
    const { id, password, security_answer, ...rest } = parsed.data;
    const sb = createClient();
    const encFields: any = {};
    if (password) encFields.encrypted_password = encryptString(password);
    if (security_answer) encFields.encrypted_security_answer = encryptString(security_answer);

    if (id) {
      // Update path: prevent client_id mutation — vault records must stay bound to their client.
      const { client_id: _drop, ...updateFields } = rest;
      const payload = { ...updateFields, ...encFields, updated_at: new Date().toISOString() };
      const { error } = await sb.from('credentials').update(payload).eq('id', id);
      if (error) return fail(error.message, 'DB');
      await writeAudit({ action: 'credential.update', entity_type: 'credential', entity_id: id, performed_by: me.id, details: { client_id: rest.client_id, portal_name: rest.portal_name } });
      revalidatePath('/admin/credentials');
      revalidatePath('/team/credentials');
      return ok({ id });
    }
    // Insert path: client_id must be included.
    const payload = { ...rest, ...encFields, updated_at: new Date().toISOString() };
    const { data, error } = await sb.from('credentials').insert(payload).select('id').single();
    if (error) return fail(error.message, 'DB');
    await writeAudit({ action: 'credential.create', entity_type: 'credential', entity_id: data.id, performed_by: me.id, details: { client_id: rest.client_id, portal_name: rest.portal_name } });
    revalidatePath('/admin/credentials');
    revalidatePath('/team/credentials');
    return ok({ id: data.id });
  } catch (e: any) {
    return fail(e?.message ?? 'unknown', e?.code ?? 'UNKNOWN');
  }
}

export async function deleteCredentialAction(id: string): Promise<ActionResult<void>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'credentials.manage');
    const sb = createClient();
    const { error } = await sb.from('credentials').update({ is_deleted: true, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return fail(error.message, 'DB');
    await writeAudit({ action: 'credential.delete', entity_type: 'credential', entity_id: id, performed_by: me.id });
    revalidatePath('/admin/credentials');
    revalidatePath('/team/credentials');
    return ok(undefined);
  } catch (e: any) {
    return fail(e?.message ?? 'unknown', e?.code ?? 'UNKNOWN');
  }
}

/**
 * Audited decrypt action. Every successful reveal writes:
 *   action: 'credential.decrypt', entity_type: 'credential', entity_id: id
 */
export async function revealCredentialAction(id: string): Promise<ActionResult<{ password: string; security_answer: string | null }>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'credentials.manage');
    const rl = await rateLimitByUser(me.id, 'credential:reveal', { maxRequests: 10, windowMs: 60_000 });
    if (!rl.allowed) return fail('Too many credential reveals. Please try again later.', 'RATE_LIMITED');
    const sb = createClient();
    const { data, error } = await sb
      .from('credentials')
      .select('id, client_id, portal_name, encrypted_password, encrypted_security_answer, is_deleted')
      .eq('id', id)
      .maybeSingle();
    if (error || !data) return fail('Not found', 'NOT_FOUND');
    const cred = data as { id: string; client_id: string; portal_name: string; encrypted_password: string | null; encrypted_security_answer: string | null; is_deleted: boolean };
    if (cred.is_deleted) return fail('Credential has been deleted', 'DELETED');
    let password = '';
    let security_answer: string | null = null;
    try {
      password = cred.encrypted_password ? decryptString(cred.encrypted_password) : '';
      security_answer = cred.encrypted_security_answer ? decryptString(cred.encrypted_security_answer) : null;
    } catch (e: any) {
      return fail('Decryption failed: ' + (e?.message ?? 'unknown'), 'DECRYPT');
    }
    const { todayIST } = await import('@/lib/utils');
    await sb.from('credentials').update({ last_used_date: todayIST() }).eq('id', id);
    await writeAudit({
      action: 'credential.decrypt',
      entity_type: 'credential',
      entity_id: id,
      performed_by: me.id,
      details: { client_id: cred.client_id, portal_name: cred.portal_name },
    });
    return ok({ password, security_answer });
  } catch (e: any) {
    return fail(e?.message ?? 'unknown', e?.code ?? 'UNKNOWN');
  }
}
