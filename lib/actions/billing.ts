'use server';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapability } from '@/lib/auth/require-capability';
import type { ActionResult } from '@/lib/actions/result';
import { guarded, parse, isoDate, uuid } from '@/lib/actions/run';
import { billing } from '@/lib/services/billing-wired';
import { CHANNELS, OUTCOMES } from '@/lib/services/collections-cases';
import { PAY_MODES } from '@/lib/services/billing-claims';

// Every action: role, then the collections.manage capability. The database (row level security and grants)
// is the real lock: a person can only touch bills of clients they have been granted.

const PATHS = ['/admin/billing', '/team/billing'];
const refresh = () => PATHS.forEach((p) => revalidatePath(p));

const bill = { ledgerGuid: z.string().min(1).max(100), reference: z.string().min(1).max(200) };
const channel = z.enum(CHANNELS.map((c) => c.value) as [string, ...string[]]);
const outcome = z.enum(OUTCOMES.map((o) => o.value) as [string, ...string[]]);
const note = z.string().max(1000).default('');

export async function logBillSentAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'collections.manage');
  const schema = z.object({ ...bill, sentOn: isoDate, channel, note });
  return guarded(async () => {
    const i = parse(schema, input);
    await billing.logSent(me, { ledgerGuid: i.ledgerGuid, reference: i.reference, sentOn: i.sentOn, channel: i.channel, note: i.note ?? '' });
    refresh();
  });
}

export async function logBillFollowUpAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'collections.manage');
  const schema = z.object({
    ...bill, channel, outcome, note,
    nextFollowUpDate: isoDate.nullable().optional(),
    promiseDate: isoDate.nullable().optional(),
    promiseAmount: z.number().positive().nullable().optional(),
  });
  return guarded(async () => {
    const i = parse(schema, input);
    await billing.logFollowUp(me, {
      ledgerGuid: i.ledgerGuid, reference: i.reference, channel: i.channel, outcome: i.outcome, note: i.note ?? '',
      nextFollowUpDate: i.nextFollowUpDate ?? null, promiseDate: i.promiseDate ?? null, promiseAmount: i.promiseAmount ?? null,
    });
    refresh();
  });
}

export async function recordPaymentClaimAction(input: unknown): Promise<ActionResult<string>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'collections.manage');
  const schema = z.object({
    ...bill,
    amount: z.number().positive(),
    paidOn: isoDate,
    mode: z.enum(PAY_MODES.map((m) => m.value) as [string, ...string[]]),
    referenceNo: z.string().max(100).nullable().optional(),
    note,
  });
  return guarded(async () => {
    const i = parse(schema, input);
    const id = await billing.recordClaim(me, { ledgerGuid: i.ledgerGuid, reference: i.reference, amount: i.amount, paidOn: i.paidOn, mode: i.mode, referenceNo: i.referenceNo ?? null, note: i.note ?? '' });
    refresh();
    return id;
  });
}

export async function voidPaymentClaimAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'collections.manage');
  const schema = z.object({ ...bill, claimId: uuid, note });
  return guarded(async () => {
    const i = parse(schema, input);
    await billing.voidClaim(me, { ledgerGuid: i.ledgerGuid, reference: i.reference, claimId: i.claimId, note: i.note ?? '' });
    refresh();
  });
}

export async function acknowledgePaymentAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'collections.manage');
  const schema = z.object(bill);
  return guarded(async () => {
    const i = parse(schema, input);
    await billing.acknowledge(me, { ledgerGuid: i.ledgerGuid, reference: i.reference });
    refresh();
  });
}

export async function assignBillAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'collections.manage');
  const schema = z.object({ ...bill, assignedTo: uuid });
  return guarded(async () => {
    const i = parse(schema, input);
    await billing.assign(me, { ledgerGuid: i.ledgerGuid, reference: i.reference, assignedTo: i.assignedTo });
    refresh();
  });
}

export async function addBillNoteAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'collections.manage');
  const schema = z.object({ clientId: uuid, ledgerGuid: z.string().min(1).max(100).nullable(), reference: z.string().min(1).max(200).nullable(), note: z.string().min(1).max(1000) });
  return guarded(async () => {
    const i = parse(schema, input);
    await billing.addNote(me, { clientId: i.clientId, ledgerGuid: i.ledgerGuid, reference: i.reference, note: i.note });
    refresh();
  });
}

/** One click from a list: the bill was sent, or was followed up, today. */
export async function quickBillUpdateAction(input: unknown): Promise<ActionResult<{ nextFollowUpDate: string; assignedToMe: boolean }>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'collections.manage');
  const schema = z.object({ ...bill, kind: z.enum(['sent', 'followed_up']) });
  return guarded(async () => {
    const i = parse(schema, input);
    const r = await billing.quickUpdate(me, { ledgerGuid: i.ledgerGuid, reference: i.reference, kind: i.kind });
    refresh();
    return r;
  });
}

export async function undoQuickBillUpdateAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'collections.manage');
  const schema = z.object(bill);
  return guarded(async () => {
    const i = parse(schema, input);
    await billing.undoQuick(me, { ledgerGuid: i.ledgerGuid, reference: i.reference });
    refresh();
  });
}

/** The same one-click update for the bills ticked in a list. */
export async function quickBillsUpdateAction(input: unknown): Promise<ActionResult<{ done: Array<{ ledgerGuid: string; reference: string }>; skipped: number; failed: number }>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'collections.manage');
  const schema = z.object({ bills: z.array(z.object(bill)).min(1).max(50), kind: z.enum(['sent', 'followed_up']) });
  return guarded(async () => {
    const i = parse(schema, input);
    const r = await billing.quickUpdateMany(me, i.bills, i.kind);
    refresh();
    return r;
  });
}

export async function undoQuickBillsUpdateAction(input: unknown): Promise<ActionResult<{ undone: number }>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'collections.manage');
  const schema = z.object({ bills: z.array(z.object(bill)).min(1).max(50) });
  return guarded(async () => {
    const i = parse(schema, input);
    const r = await billing.undoQuickMany(me, i.bills);
    refresh();
    return r;
  });
}
