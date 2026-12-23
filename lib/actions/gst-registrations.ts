'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapability } from '@/lib/auth/require-capability';
import type { ActionResult } from '@/lib/actions/result';
import { guarded, parse, uuid } from '@/lib/actions/run';
import { writeAudit } from '@/lib/services/audit-service';
import * as service from '@/lib/services/gst-registration-service';
import type { FilingRow } from '@/lib/services/gst-registrations';

function refresh(clientId: string) {
  for (const p of [`/admin/clients/${clientId}`, `/team/clients/${clientId}`, '/admin/compliance', '/admin/trackers', '/team/trackers']) revalidatePath(p);
}

const label = z.string().max(60, 'Use a shorter name').nullable();

export async function addGstRegistrationAction(input: unknown): Promise<ActionResult<'main' | 'further'>> {
  const me = await requireRole(['admin', 'team']);
  return guarded(async () => {
    await requireCapability(me, 'clients.edit');
    const i = parse(z.object({ client_id: uuid, gstin: z.string().max(30), label, separate_business: z.boolean().optional() }), input);
    const kind = await service.addRegistration(i.client_id, i.gstin, i.label, me.id, i.separate_business);
    await writeAudit({ action: 'client.gst_registration_add', entity_type: 'client', entity_id: i.client_id, performed_by: me.id, details: { kind } });
    refresh(i.client_id);
    return kind;
  });
}

export async function renameGstRegistrationAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin', 'team']);
  return guarded(async () => {
    await requireCapability(me, 'clients.edit');
    const i = parse(z.object({ client_id: uuid, id: uuid, label }), input);
    await service.renameRegistration(i.client_id, i.id, i.label);
    await writeAudit({ action: 'client.gst_registration_rename', entity_type: 'client', entity_id: i.client_id, performed_by: me.id, details: { registration_id: i.id } });
    refresh(i.client_id);
  });
}

export async function closeGstRegistrationAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin', 'team']);
  return guarded(async () => {
    await requireCapability(me, 'clients.edit');
    const i = parse(z.object({ client_id: uuid, id: uuid.nullable(), closed: z.boolean() }), input);
    await service.setClosed(i.client_id, i.id, i.closed);
    await writeAudit({ action: i.closed ? 'client.gst_registration_close' : 'client.gst_registration_reopen', entity_type: 'client', entity_id: i.client_id, performed_by: me.id, details: { registration_id: i.id } });
    refresh(i.client_id);
  });
}

/** The rows of clients with several registrations, for creating one service's tasks in bulk. */
export async function filingRowsAction(subServiceId: string): Promise<ActionResult<Record<string, FilingRow[]>>> {
  const me = await requireRole(['admin', 'team']);
  return guarded(async () => {
    await requireCapability(me, 'tasks.create');
    return service.filingRowsByClient(parse(uuid, subServiceId));
  });
}
