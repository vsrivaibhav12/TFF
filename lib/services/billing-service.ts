import { ServiceError } from '@/lib/actions/result';
import type * as Repo from '@/lib/repositories/billing';
import { CHANNELS, validateAttempt } from '@/lib/services/collections-cases';
import { daysBetween } from '@/lib/services/collections-math';
import { reconcileClaims, validateClaim, type BillFacts, type ClaimFact } from '@/lib/services/billing-claims';

// Logging what happens to a bill: sent, follow-ups, promises, payments received (in parts), acknowledgements.
// Every action writes an event and never changes an old one. Access is enforced by the database (row level
// security) and by the capability check in the actions; this layer holds the rules.

export interface BillRow extends BillFacts {
  ledgerGuid: string;
  reference: string;
  clientId: string;
  billDate: string;
  dueDate: string;
}

export interface BillingDeps {
  repo: typeof Repo;
  /** Today in IST, YYYY-MM-DD. Injected so tests are stable. */
  today: () => string;
}

export interface Actor { id: string }
interface BillKey { ledgerGuid: string; reference: string }

const isDate = (v: string | null | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

export function makeBillingService({ repo, today }: BillingDeps) {
  async function openBillOrThrow(key: BillKey): Promise<BillRow> {
    const b = await repo.getBill(key.ledgerGuid, key.reference);
    if (!b) throw new ServiceError('Bill not found', 'NOT_FOUND');
    if (b.status === 'cleared') throw new ServiceError('This bill is already cleared in Tally', 'BILL_CLEARED');
    return b;
  }

  async function logSent(actor: Actor, input: BillKey & { sentOn: string; channel: string; note: string }): Promise<void> {
    const b = await openBillOrThrow(input);
    if (!isDate(input.sentOn)) throw new ServiceError('Enter the date the bill was sent', 'VALIDATION');
    if (daysBetween(input.sentOn, today()) < 0) throw new ServiceError('The date sent cannot be in the future', 'VALIDATION');
    if (daysBetween(b.billDate, input.sentOn) < 0) throw new ServiceError('The bill cannot have been sent before its bill date', 'VALIDATION');
    if (!CHANNELS.some((c) => c.value === input.channel)) throw new ServiceError('Choose how it was sent', 'VALIDATION');
    if (input.note.length > 1000) throw new ServiceError('Keep the note under 1,000 characters', 'VALIDATION');

    await repo.upsertTracking(b.ledgerGuid, b.reference, b.clientId, { sentOn: input.sentOn });
    await repo.insertEvent({
      ledgerGuid: b.ledgerGuid, reference: b.reference, clientId: b.clientId, eventType: 'sent', occurredOn: input.sentOn,
      performedBy: actor.id, channel: input.channel, outcome: null, note: input.note.trim() || null, promiseDate: null, promiseAmount: null, claimId: null, data: {},
    });
  }

  async function logFollowUp(actor: Actor, input: BillKey & {
    channel: string; outcome: string; note: string; nextFollowUpDate: string | null; promiseDate: string | null; promiseAmount: number | null;
  }): Promise<void> {
    const b = await openBillOrThrow(input);
    const checked = validateAttempt({ channel: input.channel, outcome: input.outcome, note: input.note, promiseDate: input.promiseDate, promiseAmount: input.promiseAmount, nextFollowUpDate: input.nextFollowUpDate });
    if (!checked.ok) throw new ServiceError(checked.error, 'VALIDATION');
    if (input.nextFollowUpDate && daysBetween(today(), input.nextFollowUpDate) < 0) throw new ServiceError('The next follow-up cannot be in the past', 'VALIDATION');
    if (input.outcome === 'promised') {
      if (input.promiseDate && daysBetween(today(), input.promiseDate) < 0) throw new ServiceError('The promised date cannot be in the past', 'VALIDATION');
      if (input.promiseAmount !== null && input.promiseAmount > b.openAmount) throw new ServiceError('The promised amount cannot be more than what is still open on the bill', 'VALIDATION');
    }

    const patch: { nextFollowUpDate?: string | null; promiseDate?: string | null; promiseAmount?: number | null; lastFollowUpOn?: string } = { lastFollowUpOn: today() };
    if (input.nextFollowUpDate) patch.nextFollowUpDate = input.nextFollowUpDate;
    if (input.outcome === 'promised') { patch.promiseDate = input.promiseDate; patch.promiseAmount = input.promiseAmount; }
    await repo.upsertTracking(b.ledgerGuid, b.reference, b.clientId, patch);
    await repo.insertEvent({
      ledgerGuid: b.ledgerGuid, reference: b.reference, clientId: b.clientId, eventType: 'follow_up', occurredOn: today(),
      performedBy: actor.id, channel: input.channel, outcome: input.outcome, note: input.note.trim() || null,
      promiseDate: input.outcome === 'promised' ? input.promiseDate : null, promiseAmount: input.outcome === 'promised' ? input.promiseAmount : null, claimId: null, data: {},
    });
  }

  /** Record a payment someone says was received. A bill can have several (part payments). Tally confirms it at sync. */
  async function recordClaim(actor: Actor, input: BillKey & { amount: number; paidOn: string; mode: string; referenceNo: string | null; note: string }): Promise<string> {
    const b = await openBillOrThrow(input);
    const claims = await repo.listClaims(b.ledgerGuid, b.reference);
    const checked = validateClaim({ amount: input.amount, paidOn: input.paidOn, mode: input.mode }, b, claims, today());
    if (!checked.ok) throw new ServiceError(checked.error, 'VALIDATION');
    if (input.note.length > 1000) throw new ServiceError('Keep the note under 1,000 characters', 'VALIDATION');

    const id = await repo.insertClaim({
      ledgerGuid: b.ledgerGuid, reference: b.reference, clientId: b.clientId, amount: input.amount, paidOn: input.paidOn, mode: input.mode,
      referenceNo: input.referenceNo?.trim() || null, note: input.note.trim() || null, claimedBy: actor.id,
    });
    await repo.upsertTracking(b.ledgerGuid, b.reference, b.clientId, {});
    await repo.insertEvent({
      ledgerGuid: b.ledgerGuid, reference: b.reference, clientId: b.clientId, eventType: 'claim', occurredOn: input.paidOn,
      performedBy: actor.id, channel: null, outcome: null, note: input.note.trim() || null, promiseDate: null, promiseAmount: null, claimId: id,
      data: { amount: input.amount, mode: input.mode, referenceNo: input.referenceNo?.trim() || null },
    });
    return id;
  }

  async function voidClaim(actor: Actor, input: BillKey & { claimId: string; note: string }): Promise<void> {
    const b = await repo.getBill(input.ledgerGuid, input.reference);
    if (!b) throw new ServiceError('Bill not found', 'NOT_FOUND');
    const claims = await repo.listClaims(b.ledgerGuid, b.reference);
    const claim = claims.find((c) => c.id === input.claimId);
    if (!claim) throw new ServiceError('Claim not found', 'NOT_FOUND');
    if (claim.status !== 'claimed' && claim.status !== 'unposted') throw new ServiceError('Tally has already confirmed this payment, or it is already void', 'CLAIM_LOCKED');

    await repo.setClaimStatus(claim.id, 'void');
    await repo.insertEvent({
      ledgerGuid: b.ledgerGuid, reference: b.reference, clientId: b.clientId, eventType: 'claim_void', occurredOn: today(),
      performedBy: actor.id, channel: null, outcome: null, note: input.note.trim() || null, promiseDate: null, promiseAmount: null, claimId: claim.id,
      data: { amount: claim.amount },
    });
  }

  /** Accept the money Tally shows as paid beyond the claims, so the "payment received" tag goes away. */
  async function acknowledge(actor: Actor, input: BillKey): Promise<void> {
    const b = await repo.getBill(input.ledgerGuid, input.reference);
    if (!b) throw new ServiceError('Bill not found', 'NOT_FOUND');
    const [claims, tracking] = await Promise.all([repo.listClaims(b.ledgerGuid, b.reference), repo.getTracking(b.ledgerGuid, b.reference)]);
    const acknowledged = tracking?.acknowledgedExtra ?? 0;
    const r = reconcileClaims(b, claims as ClaimFact[], today(), acknowledged);
    if (r.extraPaid - acknowledged <= 1) throw new ServiceError('There is no new payment to acknowledge', 'NOTHING_TO_ACKNOWLEDGE');

    await repo.upsertTracking(b.ledgerGuid, b.reference, b.clientId, { acknowledgedExtra: r.extraPaid });
    await repo.insertEvent({
      ledgerGuid: b.ledgerGuid, reference: b.reference, clientId: b.clientId, eventType: 'acknowledge', occurredOn: today(),
      performedBy: actor.id, channel: null, outcome: null, note: null, promiseDate: null, promiseAmount: null, claimId: null,
      data: { acknowledged: r.extraPaid - acknowledged },
    });
  }

  async function assign(actor: Actor, input: BillKey & { assignedTo: string }): Promise<void> {
    const b = await repo.getBill(input.ledgerGuid, input.reference);
    if (!b) throw new ServiceError('Bill not found', 'NOT_FOUND');
    const eligible = await repo.listEligibleAssignees(b.clientId);
    if (!eligible.some((e) => e.userId === input.assignedTo)) throw new ServiceError('That person cannot be assigned: they need to manage collections for this client', 'NOT_ELIGIBLE');
    const before = await repo.getTracking(b.ledgerGuid, b.reference);
    await repo.upsertTracking(b.ledgerGuid, b.reference, b.clientId, { assignedTo: input.assignedTo });
    await repo.insertEvent({
      ledgerGuid: b.ledgerGuid, reference: b.reference, clientId: b.clientId, eventType: 'assign', occurredOn: today(),
      performedBy: actor.id, channel: null, outcome: null, note: null, promiseDate: null, promiseAmount: null, claimId: null,
      data: { from: before?.assignedTo ?? null, to: input.assignedTo },
    });
  }

  /** A note on a bill, or on the client as a whole (no bill). */
  async function addNote(actor: Actor, input: { clientId: string; ledgerGuid: string | null; reference: string | null; note: string }): Promise<void> {
    const text = input.note.trim();
    if (!text) throw new ServiceError('Write the note', 'VALIDATION');
    if (text.length > 1000) throw new ServiceError('Keep the note under 1,000 characters', 'VALIDATION');
    let clientId = input.clientId;
    if (input.ledgerGuid && input.reference) {
      const b = await repo.getBill(input.ledgerGuid, input.reference);
      if (!b) throw new ServiceError('Bill not found', 'NOT_FOUND');
      clientId = b.clientId;
    }
    await repo.insertEvent({
      ledgerGuid: input.ledgerGuid, reference: input.reference, clientId, eventType: 'note', occurredOn: today(),
      performedBy: actor.id, channel: null, outcome: null, note: text, promiseDate: null, promiseAmount: null, claimId: null, data: {},
    });
  }

  return { logSent, logFollowUp, recordClaim, voidClaim, acknowledge, assign, addNote };
}

export type BillingService = ReturnType<typeof makeBillingService>;
