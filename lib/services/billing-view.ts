// The read model for the Billing screens: one item per bill with everything the lists need. Pure.
import { AGE_BUCKETS, daysBetween, type AgeBucket } from '@/lib/services/collections-math';
import { followUpState, promiseBroken, type DueState } from '@/lib/services/collections-cases';
import { deriveStage, paidInTally, reconcileClaims, type BillFacts, type ClaimFact, type ClaimStatus, type PaidTag, type Stage } from '@/lib/services/billing-claims';
import { CLAIM_EVENT_NOTE } from '@/lib/services/billing-reconcile';
import { bandFor, DEFAULT_SETTINGS, labelOf, type Bands, type FirmSettings } from '@/lib/services/firm-settings';
import { riskClass, type RiskClass } from '@/lib/services/billing-list';
import type { EventRow } from '@/lib/repositories/billing';

export interface BillInput {
  ledgerGuid: string;
  reference: string;
  clientId: string;
  status: 'open' | 'cleared';
  billDate: string;
  dueDate: string;
  originalAmount: number;
  openAmount: number;
  /** When a sync first brought the bill in, and when one last saw it. */
  firstSeenAt?: string | null;
  lastSeenAt?: string | null;
}

export interface TrackingInput {
  ledgerGuid: string;
  reference: string;
  assignedTo: string | null;
  sentOn: string | null;
  lastFollowUpOn: string | null;
  nextFollowUpDate: string | null;
  promiseDate: string | null;
  promiseAmount: number | null;
  acknowledgedExtra: number;
}

export interface ClaimInput {
  ledgerGuid: string;
  reference: string;
  id: string;
  amount: number;
  paidOn: string;
  status: ClaimStatus;
}

export interface BillItem {
  ledgerGuid: string;
  reference: string;
  clientId: string;
  clientName: string;
  groupName: string | null;
  status: 'open' | 'cleared';
  billDate: string;
  dueDate: string;
  originalAmount: number;
  openAmount: number;
  paidInTally: number;
  partlyPaid: boolean;
  daysOverdue: number;
  bucket: AgeBucket;
  stage: Stage;
  tag: PaidTag;
  /** Money Tally shows as paid beyond every confirmed claim. */
  extraPaid: number;
  /** Claims recorded but not yet confirmed by Tally. */
  claimedPending: number;
  assignedTo: string | null;
  assigneeName: string | null;
  sentOn: string | null;
  nextFollowUpDate: string | null;
  followUpState: DueState;
  promiseDate: string | null;
  promiseAmount: number | null;
  promiseMissed: boolean;
  /** First brought in by the latest sync, or in the 24 hours before it, so several syncs a day do not clear the tag. */
  isNew: boolean;
}

const NEW_FOR = 24 * 60 * 60 * 1000;

const key = (ledgerGuid: string, reference: string) => `${ledgerGuid}|${reference}`;

export function buildBillItems(input: {
  asOf: string;
  clients: Array<{ id: string; name: string; groupName: string | null }>;
  bills: BillInput[];
  tracking: TrackingInput[];
  claims: ClaimInput[];
  names: Map<string, string>;
  /** Where the age bands end. */
  bands?: Bands;
}): BillItem[] {
  const clientById = new Map(input.clients.map((c) => [c.id, c]));
  const trackingBy = new Map(input.tracking.map((t) => [key(t.ledgerGuid, t.reference), t]));
  const claimsBy = new Map<string, ClaimInput[]>();
  for (const c of input.claims) claimsBy.set(key(c.ledgerGuid, c.reference), [...(claimsBy.get(key(c.ledgerGuid, c.reference)) ?? []), c]);

  const at = (v: string | null | undefined) => (v ? Date.parse(v) : NaN);
  const latestSync = input.bills.reduce((max, b) => Math.max(max, at(b.lastSeenAt) || 0), 0);

  const items: BillItem[] = [];
  for (const b of input.bills) {
    const client = clientById.get(b.clientId);
    if (!client) continue;
    const k = key(b.ledgerGuid, b.reference);
    const t = trackingBy.get(k) ?? null;
    if (b.status === 'open' && b.openAmount <= 0) continue; // a credit or advance line: nothing owed on it
    if (b.status === 'cleared' && !t) continue; // a cleared bill nobody worked on has nothing to show

    const facts: BillFacts = { status: b.status, originalAmount: b.originalAmount, openAmount: b.status === 'open' ? b.openAmount : 0 };
    const claimFacts: ClaimFact[] = (claimsBy.get(k) ?? []).map((c) => ({ id: c.id, amount: c.amount, paidOn: c.paidOn, status: c.status }));
    const rec = reconcileClaims(facts, claimFacts, input.asOf, t?.acknowledgedExtra ?? 0);
    const reconciled: ClaimFact[] = claimFacts.map((c) => ({ ...c, status: rec.claims.find((r) => r.id === c.id)?.status ?? c.status }));

    const open = b.status === 'open';
    const daysOverdue = open ? daysBetween(b.dueDate, input.asOf) : 0;
    const stage = deriveStage(facts, { sentOn: t?.sentOn ?? null, followUps: t?.lastFollowUpOn ? 1 : 0, promiseDate: t?.promiseDate ?? null }, reconciled);
    const paid = paidInTally(facts);

    items.push({
      ledgerGuid: b.ledgerGuid, reference: b.reference, clientId: b.clientId, clientName: client.name, groupName: client.groupName,
      status: b.status, billDate: b.billDate, dueDate: b.dueDate, originalAmount: b.originalAmount, openAmount: facts.openAmount,
      paidInTally: paid, partlyPaid: open && paid > 1, daysOverdue, bucket: open ? bandFor(daysOverdue, input.bands) : 'not_due',
      stage, tag: rec.tag, extraPaid: rec.extraPaid,
      claimedPending: reconciled.filter((c) => c.status === 'claimed' || c.status === 'unposted').reduce((s, c) => s + c.amount, 0),
      assignedTo: t?.assignedTo ?? null, assigneeName: t?.assignedTo ? input.names.get(t.assignedTo) ?? null : null,
      sentOn: t?.sentOn ?? null, nextFollowUpDate: t?.nextFollowUpDate ?? null, followUpState: open ? followUpState(t?.nextFollowUpDate ?? null, input.asOf) : 'none',
      promiseDate: t?.promiseDate ?? null, promiseAmount: t?.promiseAmount ?? null,
      promiseMissed: open && !!t?.promiseDate && promiseBroken({ status: 'promised', promiseDate: t.promiseDate }, input.asOf),
      isNew: open && at(b.lastSeenAt) === latestSync && at(b.firstSeenAt) > latestSync - NEW_FOR,
    });
  }
  return items.sort((a, b) => (a.status === b.status ? 0 : a.status === 'open' ? -1 : 1) || a.dueDate.localeCompare(b.dueDate) || a.reference.localeCompare(b.reference));
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const openItems = (items: BillItem[]) => items.filter((i) => i.status === 'open');

export interface ClientRollup {
  clientId: string;
  clientName: string;
  groupName: string | null;
  open: number;
  overdue: number;
  bills: number;
  oldestOverdueDays: number;
  attention: number;
  newBills: number;
  buckets: Record<AgeBucket, number>;
  risk: RiskClass;
}

const emptyBuckets = (): Record<AgeBucket, number> => Object.fromEntries(AGE_BUCKETS.map((b) => [b, 0])) as Record<AgeBucket, number>;
const roundBuckets = (b: Record<AgeBucket, number>) => Object.fromEntries(AGE_BUCKETS.map((k) => [k, round2(b[k])])) as Record<AgeBucket, number>;

export function summarizeByClient(items: BillItem[], bands?: Bands): ClientRollup[] {
  const map = new Map<string, ClientRollup>();
  const missed = new Set<string>();
  for (const i of openItems(items)) {
    const r = map.get(i.clientId) ?? { clientId: i.clientId, clientName: i.clientName, groupName: i.groupName, open: 0, overdue: 0, bills: 0, oldestOverdueDays: 0, attention: 0, newBills: 0, buckets: emptyBuckets(), risk: 'current' as RiskClass };
    r.open += i.openAmount;
    r.buckets[i.bucket] += i.openAmount;
    if (i.promiseMissed) missed.add(i.clientId);
    if (i.daysOverdue > 0) { r.overdue += i.openAmount; r.oldestOverdueDays = Math.max(r.oldestOverdueDays, i.daysOverdue); }
    r.bills += 1;
    if (i.isNew) r.newBills += 1;
    if (i.tag !== 'none' || i.followUpState === 'overdue' || i.followUpState === 'today') r.attention += 1;
    map.set(i.clientId, r);
  }
  return [...map.values()].map((r) => ({ ...r, open: round2(r.open), overdue: round2(r.overdue), buckets: roundBuckets(r.buckets), risk: riskClass(r.oldestOverdueDays, missed.has(r.clientId), bands) })).sort((a, b) => b.open - a.open || a.clientName.localeCompare(b.clientName));
}

export interface GroupRollup { group: string; open: number; overdue: number; clients: number; bills: number; buckets: Record<AgeBucket, number> }

export function summarizeByGroup(items: BillItem[]): GroupRollup[] {
  const map = new Map<string, { open: number; overdue: number; clients: Set<string>; bills: number; buckets: Record<AgeBucket, number> }>();
  for (const i of openItems(items)) {
    const g = i.groupName ?? 'No group';
    const r = map.get(g) ?? { open: 0, overdue: 0, clients: new Set<string>(), bills: 0, buckets: emptyBuckets() };
    r.open += i.openAmount;
    r.buckets[i.bucket] += i.openAmount;
    if (i.daysOverdue > 0) r.overdue += i.openAmount;
    r.clients.add(i.clientId);
    r.bills += 1;
    map.set(g, r);
  }
  return [...map.entries()].map(([group, r]) => ({ group, open: round2(r.open), overdue: round2(r.overdue), clients: r.clients.size, bills: r.bills, buckets: roundBuckets(r.buckets) }))
    .sort((a, b) => b.open - a.open || a.group.localeCompare(b.group));
}

export interface BillTotals {
  open: number;
  overdue: number;
  /** Past the last age band: 90 days unless the firm changed it. */
  over90: number;
  billsOpen: number;
  followUpsDue: number;
  paymentReceived: number;
  claimsUnposted: number;
}

export function totalsFor(items: BillItem[]): BillTotals {
  const o = openItems(items);
  return {
    open: round2(o.reduce((s, i) => s + i.openAmount, 0)),
    overdue: round2(o.filter((i) => i.daysOverdue > 0).reduce((s, i) => s + i.openAmount, 0)),
    over90: round2(o.filter((i) => i.bucket === 'd90_plus').reduce((s, i) => s + i.openAmount, 0)),
    billsOpen: o.length,
    followUpsDue: o.filter((i) => i.followUpState === 'overdue' || i.followUpState === 'today').length,
    paymentReceived: items.filter((i) => i.tag === 'payment_received').length,
    claimsUnposted: items.filter((i) => i.tag === 'claim_unposted' || i.tag === 'claim_mismatch').length,
  };
}

const num = (n: unknown) => Number(n ?? 0).toLocaleString('en-IN');
const VIA: Record<string, string> = { whatsapp: ' by WhatsApp', email: ' by email', call: ' by call', visit: ' in person' };
/** Inside a sentence, unless it starts with an abbreviation. */
const inSentence = (s: string) => (/^[A-Z][a-z ]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** One plain line for the history window. The note, person and date are shown beside it. */
export function describeEvent(e: EventRow, lists: FirmSettings = DEFAULT_SETTINGS): string {
  const own = (e.data as { own?: { channel?: string; outcome?: string } } | null)?.own;
  const how = labelOf(lists.channels, own?.channel, e.channel);
  switch (e.eventType) {
    case 'sent': return `Bill sent${!how || how === labelOf(DEFAULT_SETTINGS.channels, null, e.channel) ? VIA[e.channel ?? ''] ?? '' : `, ${inSentence(how)}`}`;
    case 'follow_up': {
      if ((e.data as { quick?: string }).quick) return 'Followed up';
      const promise = e.outcome === 'promised' ? `${e.promiseAmount ? ` ${num(e.promiseAmount)}` : ''}${e.promiseDate ? ` by ${e.promiseDate}` : ''}` : '';
      return `${how || 'Follow-up'}: ${inSentence(labelOf(lists.outcomes, own?.outcome, e.outcome) || 'follow-up')}${promise}`;
    }
    case 'claim': {
      const mode = labelOf(lists.modes, (e.data as { mode?: string }).mode, null);
      return `Payment of ${num((e.data as { amount?: number }).amount)} received${mode ? ` by ${mode}` : ''}, waiting for Tally`;
    }
    case 'claim_void': return `Payment of ${num((e.data as { amount?: number }).amount)} withdrawn`;
    case 'acknowledge': return 'Payment seen in Tally acknowledged';
    case 'assign': return 'Assigned';
    case 'dispute': return 'Marked as disputed';
    case 'system': {
      const d = e.data as { kind?: string; amount?: number; to?: ClaimStatus };
      if (d.kind === 'claim_check' && d.to && CLAIM_EVENT_NOTE[d.to]) return `Payment of ${num(d.amount)}: ${CLAIM_EVENT_NOTE[d.to]!.toLowerCase()}`;
      return e.note ?? 'Update from Tally';
    }
    default: {
      const undo = (e.data as { undo?: string } | null)?.undo;
      return undo ? `Undone: ${undo === 'sent' ? 'bill sent' : 'followed up'}` : 'Note';
    }
  }
}
