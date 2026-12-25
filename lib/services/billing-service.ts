import { ServiceError } from '@/lib/actions/result';
import type * as Repo from '@/lib/repositories/billing';
import { validateAttempt } from '@/lib/services/collections-cases';
import { daysBetween } from '@/lib/services/collections-math';
import { chaseAfter, quickNextFollowUp } from '@/lib/services/billing-followup';
import { DEFAULT_SETTINGS, offered, ownCode, type FirmSettings } from '@/lib/services/firm-settings';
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
  /** The current time, for the undo window. */
  now?: () => Date;
  /** The firm's own lists and day counts. Today's defaults when not given. */
  settings?: () => Promise<FirmSettings>;
}

export type QuickKind = 'sent' | 'followed_up';
export interface QuickResult { nextFollowUpDate: string; assignedToMe: boolean }

/** How long a one-click update can be undone. */
const UNDO_MS = 10 * 60_000;

export interface Actor { id: string }
interface BillKey { ledgerGuid: string; reference: string }

/** The firm's own names for how and what, kept beside the built-in values. Nothing when only built-in ones were used. */
const named = (own: { channel?: string; outcome?: string }) => (own.channel || own.outcome ? { own } : {});
const isDate = (v: string | null | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

export function makeBillingService({ repo, today, now = () => new Date(), settings = async () => DEFAULT_SETTINGS }: BillingDeps) {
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
    const firm = await settings();
    const how = offered(firm.channels, input.channel);
    if (!how) throw new ServiceError('Choose how it was sent', 'VALIDATION');
    if (input.note.length > 1000) throw new ServiceError('Keep the note under 1,000 characters', 'VALIDATION');

    // Sending a bill plans the first chase, unless one is already planned.
    const planned = (await repo.getTracking(b.ledgerGuid, b.reference))?.nextFollowUpDate;
    const chase = chaseAfter(input.sentOn, firm.follow_up_days);
    await repo.upsertTracking(b.ledgerGuid, b.reference, b.clientId, {
      sentOn: input.sentOn, ...(planned ? {} : { nextFollowUpDate: daysBetween(today(), chase) < 0 ? today() : chase }),
    });
    await repo.insertEvent({
      ledgerGuid: b.ledgerGuid, reference: b.reference, clientId: b.clientId, eventType: 'sent', occurredOn: input.sentOn,
      performedBy: actor.id, channel: how.means, outcome: null, note: input.note.trim() || null, promiseDate: null, promiseAmount: null, claimId: null, data: named({ channel: ownCode(how) }),
    });
  }

  async function logFollowUp(actor: Actor, input: BillKey & {
    channel: string; outcome: string; note: string; nextFollowUpDate: string | null; promiseDate: string | null; promiseAmount: number | null;
  }): Promise<void> {
    const b = await openBillOrThrow(input);
    // An entry of the firm's own is kept as the built-in one it means, with its own name beside it.
    const firm = await settings();
    const how = offered(firm.channels, input.channel);
    if (!how) throw new ServiceError('Choose how you got in touch', 'VALIDATION');
    const came = offered(firm.outcomes, input.outcome);
    if (!came) throw new ServiceError('Choose an outcome', 'VALIDATION');
    const outcome = came.means;
    const checked = validateAttempt({ channel: how.means, outcome, note: input.note, promiseDate: input.promiseDate, promiseAmount: input.promiseAmount, nextFollowUpDate: input.nextFollowUpDate });
    if (!checked.ok) throw new ServiceError(checked.error, 'VALIDATION');
    if (input.nextFollowUpDate && daysBetween(today(), input.nextFollowUpDate) < 0) throw new ServiceError('The next follow-up cannot be in the past', 'VALIDATION');
    if (outcome === 'promised') {
      if (input.promiseDate && daysBetween(today(), input.promiseDate) < 0) throw new ServiceError('The promised date cannot be in the past', 'VALIDATION');
      if (input.promiseAmount !== null && input.promiseAmount > b.openAmount) throw new ServiceError('The promised amount cannot be more than what is still open on the bill', 'VALIDATION');
    }

    const patch: { nextFollowUpDate?: string | null; promiseDate?: string | null; promiseAmount?: number | null; lastFollowUpOn?: string } = { lastFollowUpOn: today() };
    if (input.nextFollowUpDate) patch.nextFollowUpDate = input.nextFollowUpDate;
    if (outcome === 'promised') { patch.promiseDate = input.promiseDate; patch.promiseAmount = input.promiseAmount; }
    await repo.upsertTracking(b.ledgerGuid, b.reference, b.clientId, patch);
    await repo.insertEvent({
      ledgerGuid: b.ledgerGuid, reference: b.reference, clientId: b.clientId, eventType: 'follow_up', occurredOn: today(),
      performedBy: actor.id, channel: how.means, outcome, note: input.note.trim() || null,
      promiseDate: outcome === 'promised' ? input.promiseDate : null, promiseAmount: outcome === 'promised' ? input.promiseAmount : null, claimId: null, data: named({ channel: ownCode(how), outcome: ownCode(came) }),
    });
  }

  /** One click: log the bill as sent, or as followed up, today. Plans the next follow-up and takes an unassigned bill. */
  async function quickUpdate(actor: Actor, input: BillKey & { kind: QuickKind }): Promise<QuickResult> {
    const b = await openBillOrThrow(input);
    const before = await repo.getTracking(b.ledgerGuid, b.reference);
    const day = today();
    const sent = input.kind === 'sent';
    if ((sent ? before?.sentOn : before?.lastFollowUpOn) === day) {
      throw new ServiceError(sent ? 'This bill is already logged as sent today' : 'A follow-up is already logged today', 'ALREADY_LOGGED');
    }
    const nextFollowUpDate = quickNextFollowUp(day, before, (await settings()).follow_up_days);
    // Reminders go to the assignee, so a bill nobody holds goes to the person working on it, if they may hold it.
    const assignedToMe = !before?.assignedTo && (await repo.listEligibleAssignees(b.clientId)).some((e) => e.userId === actor.id);

    await repo.upsertTracking(b.ledgerGuid, b.reference, b.clientId, {
      nextFollowUpDate, ...(sent ? { sentOn: day } : { lastFollowUpOn: day }), ...(assignedToMe ? { assignedTo: actor.id } : {}),
    });
    await repo.insertEvent({
      ledgerGuid: b.ledgerGuid, reference: b.reference, clientId: b.clientId, eventType: sent ? 'sent' : 'follow_up', occurredOn: day,
      performedBy: actor.id, channel: sent ? 'whatsapp' : 'other', outcome: sent ? null : 'other', note: null, promiseDate: null, promiseAmount: null, claimId: null,
      data: {
        quick: input.kind, nextFollowUpDate, assignedToMe,
        before: { sentOn: before?.sentOn ?? null, lastFollowUpOn: before?.lastFollowUpOn ?? null, nextFollowUpDate: before?.nextFollowUpDate ?? null, assignedTo: before?.assignedTo ?? null },
      },
    });
    return { nextFollowUpDate, assignedToMe };
  }

  /** Take back your own one-click update, if nothing has happened on the bill since. The history keeps both. */
  async function undoQuick(actor: Actor, input: BillKey): Promise<void> {
    const b = await openBillOrThrow(input);
    const [last] = await repo.listBillEvents(b.ledgerGuid, b.reference, 1);
    const data = (last?.data ?? {}) as { quick?: QuickKind; before?: { sentOn: string | null; lastFollowUpOn: string | null; nextFollowUpDate: string | null; assignedTo: string | null } };
    if (!last || !data.quick || !data.before || last.performedBy !== actor.id || now().getTime() - Date.parse(last.createdAt) > UNDO_MS) {
      throw new ServiceError('This can no longer be undone. Open the bill to correct it', 'CANNOT_UNDO');
    }
    const { sentOn, lastFollowUpOn, nextFollowUpDate, assignedTo } = data.before;
    await repo.upsertTracking(b.ledgerGuid, b.reference, b.clientId, { sentOn, lastFollowUpOn, nextFollowUpDate, assignedTo });
    await repo.insertEvent({
      ledgerGuid: b.ledgerGuid, reference: b.reference, clientId: b.clientId, eventType: 'note', occurredOn: today(),
      performedBy: actor.id, channel: null, outcome: null, note: null, promiseDate: null, promiseAmount: null, claimId: null, data: { undo: data.quick },
    });
  }

  /** Run a one-click step over many bills, a few at a time. One bill failing never stops the rest. */
  async function overBills(bills: BillKey[], step: (b: BillKey) => Promise<unknown>) {
    const todo = [...new Map(bills.map((b) => [`${b.ledgerGuid}~${b.reference}`, b])).values()];
    const done: BillKey[] = []; let skipped = 0; let failed = 0;
    for (let i = 0; i < todo.length; i += 5) {
      const part = todo.slice(i, i + 5);
      const results = await Promise.allSettled(part.map(step));
      results.forEach((r, n) => {
        if (r.status === 'fulfilled') done.push({ ledgerGuid: part[n].ledgerGuid, reference: part[n].reference });
        else if (r.reason instanceof ServiceError && r.reason.code === 'ALREADY_LOGGED') skipped += 1;
        else failed += 1;
      });
    }
    return { done, skipped, failed };
  }
  const quickUpdateMany = (actor: Actor, bills: BillKey[], kind: QuickKind) => overBills(bills, (b) => quickUpdate(actor, { ledgerGuid: b.ledgerGuid, reference: b.reference, kind }));
  const undoQuickMany = async (actor: Actor, bills: BillKey[]) => ({ undone: (await overBills(bills, (b) => undoQuick(actor, b))).done.length });

  /** Record a payment someone says was received. A bill can have several (part payments). Tally confirms it at sync. */
  async function recordClaim(actor: Actor, input: BillKey & { amount: number; paidOn: string; mode: string; referenceNo: string | null; note: string }): Promise<string> {
    const b = await openBillOrThrow(input);
    const claims = await repo.listClaims(b.ledgerGuid, b.reference);
    const how = offered((await settings()).modes, input.mode);
    if (!how) throw new ServiceError('Choose how it was paid', 'VALIDATION');
    const checked = validateClaim({ amount: input.amount, paidOn: input.paidOn, mode: how.means }, b, claims, today());
    if (!checked.ok) throw new ServiceError(checked.error, 'VALIDATION');
    if (input.note.length > 1000) throw new ServiceError('Keep the note under 1,000 characters', 'VALIDATION');

    const id = await repo.insertClaim({
      ledgerGuid: b.ledgerGuid, reference: b.reference, clientId: b.clientId, amount: input.amount, paidOn: input.paidOn, mode: how.means,
      referenceNo: input.referenceNo?.trim() || null, note: input.note.trim() || null, claimedBy: actor.id,
    });
    await repo.upsertTracking(b.ledgerGuid, b.reference, b.clientId, {});
    await repo.insertEvent({
      ledgerGuid: b.ledgerGuid, reference: b.reference, clientId: b.clientId, eventType: 'claim', occurredOn: input.paidOn,
      performedBy: actor.id, channel: null, outcome: null, note: input.note.trim() || null, promiseDate: null, promiseAmount: null, claimId: id,
      data: { amount: input.amount, mode: how.code, referenceNo: input.referenceNo?.trim() || null },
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

  return { logSent, logFollowUp, quickUpdate, undoQuick, quickUpdateMany, undoQuickMany, recordClaim, voidClaim, acknowledge, assign, addNote };
}
