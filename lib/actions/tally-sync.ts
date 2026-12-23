'use server';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth/require-role';
import { ok, fail, ServiceError, type ActionResult } from '@/lib/actions/result';
import { tallySync } from '@/lib/services/tally-sync-wired';
import { tallySnapshotSchema } from '@/lib/services/tally-snapshot';
import { createSyncKey, revokeSyncKey } from '@/lib/services/tally-key-service';
import { NOT_BILLED_REASONS, type NameChange } from '@/lib/services/tally-sync-service';

// Every action: admin role first, then the service re-checks is_prime_admin (super admin only).

const SCREEN = '/admin/tally-sync';

async function guarded<T>(fn: () => Promise<T>, paths: string[] = [SCREEN]): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    for (const p of paths) revalidatePath(p);
    return ok(data);
  } catch (e: unknown) {
    if (e instanceof ServiceError) return fail(e.message, e.code);
    return fail('Something went wrong', 'UNKNOWN');
  }
}

const withClients = [SCREEN, '/admin/clients'];
const uuid = z.guid();
const guid = z.string().min(1).max(100);
const nameChangeItem = z.object({ clientId: uuid, ledgerGuid: guid, expectedTallyName: z.string().min(1).max(300) });

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) throw new ServiceError(r.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');
  return r.data;
}

const snapshotInput = z.object({ snapshot: tallySnapshotSchema, confirmedCompany: z.string().max(200).optional() });
type SnapshotResult = { ledgers: number; groups: number; markedMissing: number; missingSkippedReason?: string; billsStored: number; billsSkipped: number; billsCleared: number; receiptsStored: number; receiptsSkipped: number; receiptsDeleteSkippedReason?: string; casesClosed: number; invoicesStored: number; invoicesSkipped: number; billsDeleteSkippedReason?: string; invoicesDeleteSkippedReason?: string };

export async function uploadTallySnapshotAction(input: unknown): Promise<ActionResult<SnapshotResult>> {
  const me = await requireRole(['admin']);
  return guarded(() => { const i = parse(snapshotInput, input); return tallySync.ingestSnapshot(me, i.snapshot, 'upload', { confirmedCompany: i.confirmedCompany }); }, withClients);
}

export async function syncTallySnapshotAction(input: unknown): Promise<ActionResult<SnapshotResult>> {
  const me = await requireRole(['admin']);
  return guarded(() => { const i = parse(snapshotInput, input); return tallySync.ingestSnapshot(me, i.snapshot, 'live', { confirmedCompany: i.confirmedCompany }); }, withClients);
}

export async function acceptNameAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin']);
  return guarded(() => tallySync.acceptName(me, parse(nameChangeItem, input)), withClients);
}

export async function acceptGroupAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin']);
  const schema = z.object({ clientId: uuid, ledgerGuid: guid, expectedGroupName: z.string().max(200) });
  return guarded(() => tallySync.acceptGroup(me, parse(schema, input)), withClients);
}

export async function linkLedgerAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin']);
  return guarded(() => tallySync.linkLedger(me, parse(z.object({ clientId: uuid, ledgerGuid: guid }), input)), withClients);
}

export async function unlinkLedgerAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin']);
  return guarded(() => tallySync.unlinkLedger(me, parse(z.object({ ledgerGuid: guid }), input)), withClients);
}

export async function createClientFromLedgerAction(input: unknown): Promise<ActionResult<string>> {
  const me = await requireRole(['admin']);
  return guarded(() => tallySync.createClientFromLedger(me, parse(z.object({ ledgerGuid: guid, separateBusiness: z.boolean().optional() }), input)), withClients);
}

export async function archiveClientsAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin']);
  return guarded(() => tallySync.archiveClients(me, parse(z.object({ clientIds: z.array(uuid).min(1).max(500) }), input)), withClients);
}

export async function setNotBilledReasonAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin']);
  const schema = z.object({ clientId: uuid, reason: z.enum(NOT_BILLED_REASONS).nullable() });
  return guarded(() => tallySync.setNotBilledReason(me, parse(schema, input)), withClients);
}

export async function ignoreLedgerAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin']);
  const schema = z.object({ ledgerGuid: guid, reason: z.string().max(300).nullable() });
  return guarded(() => tallySync.ignoreLedger(me, parse(schema, input)));
}

export async function previewAcceptAllNamesAction(): Promise<ActionResult<NameChange[]>> {
  const me = await requireRole(['admin']);
  return guarded(() => tallySync.previewAcceptAllNames(me), []);
}

export async function acceptAllNamesAction(input: unknown): Promise<ActionResult<{ done: number; failed: { clientId: string; message: string }[] }>> {
  const me = await requireRole(['admin']);
  return guarded(() => tallySync.acceptAllNames(me, parse(z.object({ items: z.array(nameChangeItem).min(1).max(2000) }), input).items), withClients);
}


export async function previewLinkAllReadyAction(): Promise<ActionResult<{ clientId: string; ledgerGuid: string; clientName: string; ledgerName: string }[]>> {
  const me = await requireRole(['admin']);
  return guarded(() => tallySync.previewLinkAllReady(me), []);
}

export async function linkAllReadyAction(input: unknown): Promise<ActionResult<{ done: number; failed: { clientId: string; message: string }[] }>> {
  const me = await requireRole(['admin']);
  const schema = z.object({ items: z.array(z.object({ clientId: uuid, ledgerGuid: guid })).min(1).max(500) });
  return guarded(() => tallySync.linkAllReady(me, parse(schema, input).items), withClients);
}

export async function previewAcceptAllGroupsAction(): Promise<ActionResult<{ clientId: string; ledgerGuid: string; clientName: string; oldGroup: string; newGroup: string }[]>> {
  const me = await requireRole(['admin']);
  return guarded(() => tallySync.previewAcceptAllGroups(me), []);
}

export async function acceptAllGroupsAction(input: unknown): Promise<ActionResult<{ done: number; failed: { clientId: string; message: string }[] }>> {
  const me = await requireRole(['admin']);
  const schema = z.object({ items: z.array(z.object({ clientId: uuid, ledgerGuid: guid, expectedGroupName: z.string().max(200) })).min(1).max(500) });
  return guarded(() => tallySync.acceptAllGroups(me, parse(schema, input).items), withClients);
}

/** Makes the key for the automatic sync and switches off any earlier one. The key is returned once and never stored. */
export async function createSyncKeyAction(): Promise<ActionResult<string>> {
  const me = await requireRole(['admin']);
  return guarded(() => createSyncKey(me));
}

export async function revokeSyncKeyAction(): Promise<ActionResult<void>> {
  const me = await requireRole(['admin']);
  return guarded(() => revokeSyncKey(me));
}
