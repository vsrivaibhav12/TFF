import 'server-only';
import { ServiceError } from '@/lib/actions/result';
import { createClient } from '@/lib/supabase/server';
import { getClientById } from '@/lib/repositories/clients';
import { updateClientRecord } from '@/lib/services/client-service';
import * as repo from '@/lib/repositories/gst-registrations';
import { getSubServiceForDeadline } from '@/lib/repositories/deadlines';
import { notNeededReasons } from '@/lib/repositories/trackers';
import { cleanGstin, filingRows, registrationNameProblem, registrationProblem, rowKey, type FilingRow } from '@/lib/services/gst-registrations';

/** The database checks the same rules again; its own messages are written for people, other failures are not shown. */
export function gstWriteError(e: unknown): unknown {
  const { code, message = '' } = (e ?? {}) as { code?: string; message?: string };
  if (code === '23514' && !message.includes('violates')) return new ServiceError(message, 'VALIDATION');
  if (code === '42501') return new ServiceError('You need permission to edit this client to change its GST registrations', 'NO_CAPABILITY');
  if (code === '23505') return new ServiceError(message.includes('duplicate key') ? 'Another client already has this GSTIN' : message, 'DUPLICATE');
  return e;
}

async function clientAndOthers(clientId: string) {
  const [client, others] = await Promise.all([getClientById(clientId), repo.listClientRegistrations(createClient(), clientId)]);
  if (!client) throw new ServiceError('Client not found', 'NOT_FOUND');
  return { client, others };
}

/** Add a GSTIN. The first one a client gets becomes its main one, on the client record itself. */
export async function addRegistration(clientId: string, gstinTyped: string, labelTyped: string | null, userId: string, separateBusiness = false): Promise<'main' | 'further'> {
  const gstin = cleanGstin(gstinTyped);
  const { client, others } = await clientAndOthers(clientId);
  // One that was closed is opened again, under its old name unless a new one is given.
  const closed = others.find((r) => r.gstin === gstin && !r.is_active);
  const label = labelTyped?.trim() || closed?.label || null;
  const problem = registrationProblem(client, others, gstin, label);
  if (problem) throw new ServiceError(problem, 'VALIDATION');
  try {
    if (!client.gstin) {
      await updateClientRecord(clientId, { gstin, separate_business: separateBusiness });
      return 'main';
    }
    if (closed) await repo.updateRegistration(createClient(), closed.id, clientId, { is_active: true, label });
    else await repo.insertRegistration(createClient(), { client_id: clientId, gstin, label, created_by: userId });
    return 'further';
  } catch (e: unknown) { throw gstWriteError(e); }
}

export async function renameRegistration(clientId: string, id: string, label: string | null): Promise<void> {
  const { client, others } = await clientAndOthers(clientId);
  const own = others.find((r) => r.id === id);
  const name = label?.trim() || null;
  const problem = own && registrationNameProblem(client, others, own.gstin, name);
  if (problem) throw new ServiceError(problem, 'VALIDATION');
  try {
    if (!own || !(await repo.updateRegistration(createClient(), id, clientId, { label: name }))) throw new ServiceError('Registration not found, or you cannot change it', 'NOT_FOUND');
  } catch (e: unknown) { throw gstWriteError(e); }
}

/** Close or reopen one. `id` null is the main one. At least one always stays open, so work is never left without a place. */
export async function setClosed(clientId: string, id: string | null, closed: boolean): Promise<void> {
  const { client, others } = await clientAndOthers(clientId);
  const open = [...(client.gstin && !client.main_gst_closed ? [null] : []), ...others.filter((r) => r.is_active).map((r) => r.id)];
  if (closed && !open.some((x) => x !== id)) throw new ServiceError('This is the only open GST registration. Take the GST services off the client instead', 'VALIDATION');
  const own = others.find((r) => r.id === id);
  const problem = own && !closed && registrationNameProblem(client, others, own.gstin, own.label);
  if (problem) throw new ServiceError(problem, 'VALIDATION');
  try {
    const changed = id ? await repo.updateRegistration(createClient(), id, clientId, { is_active: !closed }) : await repo.setMainGstClosed(createClient(), clientId, closed);
    if (!changed) throw new ServiceError('Registration not found, or you cannot change it', 'NOT_FOUND');
  } catch (e: unknown) { throw gstWriteError(e); }
}

/** For creating tasks in bulk: the rows of each client that has several registrations. Empty when the service is filed once. */
export async function filingRowsByClient(subServiceId: string): Promise<Record<string, FilingRow[]>> {
  const sb = createClient();
  const sub = await getSubServiceForDeadline(sb, subServiceId);
  if (!sub?.per_gst_registration) return {};
  const [further, notNeeded] = await Promise.all([repo.listOpenRegistrations(sb), notNeededReasons(sb, subServiceId)]);
  const clients = await repo.listGstClients(sb, [...further.keys()]);
  const out: Record<string, FilingRow[]> = {};
  for (const c of clients) {
    const rows = filingRows(c, further.get(c.id) ?? []).filter((r) => !notNeeded.has(rowKey(c.id, r.registration_id)));
    if (rows.length > 0) out[c.id] = rows;
  }
  return out;
}
