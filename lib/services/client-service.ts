import 'server-only';
import * as clientRepo from '@/lib/repositories/clients';
import { ServiceError } from '@/lib/actions/result';
import { GSTIN_PATTERN } from '@/lib/services/gst-registrations';

/** A GSTIN holds the PAN, so a client saved with only a GSTIN still falls under the shared PAN rule. */
export const panOf = (c: { pan?: string | null; gstin?: string | null }): string | null => c.pan || (c.gstin && GSTIN_PATTERN.test(c.gstin) ? c.gstin.slice(2, 12) : null);

/**
 * Two clients may share a PAN only when somebody has said they are different businesses. Returns whether the PAN is
 * shared; throws PAN_SHARED, naming the others, until that is confirmed.
 */
export async function checkSharedPan(pan: string | null, exceptId: string | null, separateBusiness: boolean): Promise<boolean> {
  if (!pan) return false;
  const { count, names } = await clientRepo.clientsWithPan(pan, exceptId);
  if (count === 0) return false;
  if (!separateBusiness) {
    const hidden = count - names.length;
    const who = [...names, ...(hidden > 0 ? [`${hidden} ${hidden === 1 ? 'client' : 'clients'} you cannot see`] : [])].join(', ');
    throw new ServiceError(`This PAN is already used by ${who}`, 'PAN_SHARED');
  }
  return true;
}

/** Database refusals in words. The PAN triggers already write theirs for people. */
export function clientWriteError(e: unknown): unknown {
  const { code, message = '' } = (e ?? {}) as { code?: string; message?: string };
  if (code === '23514' && !message.includes('violates')) return new ServiceError(message, 'VALIDATION');
  if (code !== '23505') return e;
  if (message.includes('uq_clients_pan_name')) return new ServiceError('A client with this PAN and name already exists', 'DUPLICATE');
  if (message.includes('clients_pan')) return new ServiceError('A client with this PAN already exists', 'DUPLICATE');
  return new ServiceError(message.includes('duplicate key') ? 'A client with these details already exists' : message, 'DUPLICATE');
}

export async function createClientRecord(data: any) {
  // Business logic here (e.g. formatting, defaults)
  const {
    portal_email: _portalEmail,
    portal_password: _portalPassword,
    created_by,
    separate_business: separateBusiness,
    ...clientPayload
  } = data;

  // Format PAN and GSTIN to uppercase
  if (clientPayload.pan) clientPayload.pan = clientPayload.pan.toUpperCase();
  if (clientPayload.gstin) clientPayload.gstin = clientPayload.gstin.toUpperCase();

  // Handle empty strings as nulls for DB
  if (clientPayload.pan === '') clientPayload.pan = null;
  if (clientPayload.gstin === '') clientPayload.gstin = null;
  if (clientPayload.primary_contact_email === '') clientPayload.primary_contact_email = null;
  if (clientPayload.group_id === '') clientPayload.group_id = null;
  if (clientPayload.primary_owner_id === '') clientPayload.primary_owner_id = null;
  if (clientPayload.category === '') clientPayload.category = null;


  // Map internal_notes → notes (live schema uses 'notes')
  if (clientPayload.internal_notes !== undefined) {
    clientPayload.notes = clientPayload.internal_notes || null;
    delete clientPayload.internal_notes;
  }

  // 1. Create client record
  clientPayload.pan = panOf(clientPayload);
  if (await checkSharedPan(clientPayload.pan, null, !!separateBusiness)) clientPayload.shares_pan = true;
  try {
    return await clientRepo.createClientRecord(clientPayload);
  } catch (e: unknown) { throw clientWriteError(e); }
}

export async function updateClientRecord(id: string, data: any) {
  const { separate_business: separateBusiness, ...fields } = data;
  const payload = { ...fields, updated_at: new Date().toISOString() };

  if (payload.pan) payload.pan = payload.pan.toUpperCase();
  if (payload.gstin) payload.gstin = payload.gstin.toUpperCase();

  if (payload.pan === '') payload.pan = null;
  if (payload.gstin === '') payload.gstin = null;
  if (payload.primary_contact_email === '') payload.primary_contact_email = null;
  if (payload.group_id === '') payload.group_id = null;
  if (payload.primary_owner_id === '') payload.primary_owner_id = null;
  if (payload.category === '') payload.category = null;

  // Asked only when the PAN itself changes, so an ordinary edit of a client that shares one is not questioned again.
  if (payload.pan !== undefined || payload.gstin) {
    const current = await clientRepo.getClientById(id);
    if (!current) throw new ServiceError('Client not found', 'NOT_FOUND');
    payload.pan = panOf({ pan: payload.pan === undefined ? current.pan : payload.pan, gstin: payload.gstin === undefined ? current.gstin : payload.gstin });
    if ((current.pan ?? null) !== payload.pan) {
      const shared = await checkSharedPan(payload.pan, id, !!separateBusiness);
      if (shared || current.shares_pan) payload.shares_pan = shared;
    }
  }
  try {
    return await clientRepo.updateClientRecord(id, payload);
  } catch (e: unknown) { throw clientWriteError(e); }
}

export async function assignTeamMember(clientId: string, teamUserId: string, role: string) {
  return await clientRepo.assignTeamMember(clientId, teamUserId, role);
}

export async function unassignTeamMember(assignmentId: string) {
  return await clientRepo.unassignTeamMember(assignmentId);
}

export async function createClientGroupRecord(payload: { name: string; description?: string | null }) {
  return await clientRepo.createClientGroupRecord(payload);
}

export async function updateClientGroupRecord(id: string, payload: { name?: string; description?: string | null }) {
  return await clientRepo.updateClientGroupRecord(id, payload);
}

export async function softDeleteClientGroupRecord(id: string) {
  return await clientRepo.softDeleteClientGroupRecord(id);
}
