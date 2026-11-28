'use server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapability } from '@/lib/auth/require-capability';
import { ServiceError, type ActionResult } from '@/lib/actions/result';
import { guarded, parse, isoDate, uuid } from '@/lib/actions/run';
import { collections } from '@/lib/services/collections-wired';
import { loadOutstandingInputs } from '@/lib/repositories/collections';
import { buildOutstanding } from '@/lib/services/collections-view';
import { CHANNELS, OUTCOMES, CLOSED_REASONS } from '@/lib/services/collections-cases';
import { todayIST } from '@/lib/utils';

// Every action: role, then the collections.manage capability. The database (row level security)
// is the real lock: a person can only touch cases for clients they can already see.

const PATHS = ['/admin/collections', '/team/collections'];
const clientPaths = (clientId: string) => [...PATHS, `/admin/collections/${clientId}`, `/team/collections/${clientId}`];

export async function openCaseAction(input: unknown): Promise<ActionResult<string>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'collections.manage');
  const schema = z.object({ clientId: uuid, assignedTo: uuid.nullable().optional(), nextFollowUpDate: isoDate });
  return guarded(async () => {
    const i = parse(schema, input);
    // The amount owed is read through the person's own access, so they cannot open a case on a client they cannot see.
    const data = await loadOutstandingInputs({ clientId: i.clientId });
    const view = buildOutstanding({ asOf: data.asOf ?? todayIST(), clients: data.clients, ledgers: data.ledgers, bills: data.bills });
    const owed = view.clients[0]?.summary.owed ?? 0;
    if (owed <= 0) throw new ServiceError('This client does not owe anything right now', 'NOTHING_OWED');
    return collections.openCase(me, { clientId: i.clientId, assignedTo: i.assignedTo ?? me.id, nextFollowUpDate: i.nextFollowUpDate, amountAtOpen: owed });
  }, clientPaths(typeof (input as any)?.clientId === 'string' ? (input as any).clientId : ''));
}

export async function logAttemptAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'collections.manage');
  const schema = z.object({
    caseId: uuid,
    channel: z.enum(CHANNELS.map((c) => c.value) as [string, ...string[]]),
    outcome: z.enum(OUTCOMES.map((o) => o.value) as [string, ...string[]]),
    note: z.string().max(1000).default(''),
    promiseDate: isoDate.nullable().optional(),
    promiseAmount: z.number().nonnegative().nullable().optional(),
    nextFollowUpDate: isoDate.nullable().optional(),
    clientId: uuid.optional(),
  });
  return guarded(async () => {
    const i = parse(schema, input);
    await collections.logAttempt(me, {
      caseId: i.caseId, channel: i.channel, outcome: i.outcome, note: i.note ?? '',
      promiseDate: i.promiseDate ?? null, promiseAmount: i.promiseAmount ?? null, nextFollowUpDate: i.nextFollowUpDate ?? null,
    });
  }, i2paths(input));
}

export async function assignCaseAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'collections.manage');
  const schema = z.object({ caseId: uuid, assignedTo: uuid.nullable(), clientId: uuid.optional() });
  return guarded(async () => {
    const i = parse(schema, input);
    await collections.assignCase(me, { caseId: i.caseId, assignedTo: i.assignedTo });
  }, i2paths(input));
}

export async function closeCaseAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'collections.manage');
  const schema = z.object({ caseId: uuid, reason: z.enum(CLOSED_REASONS.map((r) => r.value) as [string, ...string[]]), clientId: uuid.optional() });
  return guarded(async () => {
    const i = parse(schema, input);
    await collections.closeCase(me, { caseId: i.caseId, reason: i.reason as (typeof CLOSED_REASONS)[number]['value'] });
  }, i2paths(input));
}

function i2paths(input: unknown): string[] {
  const id = typeof (input as any)?.clientId === 'string' ? (input as any).clientId : '';
  return clientPaths(id);
}
