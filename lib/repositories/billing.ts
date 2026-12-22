import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/supabase/fetch-all';
import type { BillRow } from '@/lib/services/billing-service';
import type { ClaimStatus } from '@/lib/services/billing-claims';

// Database access only. Row level security decides who can read and write (grants plus capabilities);
// every write checks that a row came back.

const n = (v: unknown) => Number(v ?? 0);

export interface TrackingRow {
  id: string;
  ledgerGuid: string;
  reference: string;
  clientId: string;
  assignedTo: string | null;
  sentOn: string | null;
  lastFollowUpOn: string | null;
  nextFollowUpDate: string | null;
  promiseDate: string | null;
  promiseAmount: number | null;
  acknowledgedExtra: number;
}

export interface ClaimRow {
  id: string;
  amount: number;
  paidOn: string;
  status: ClaimStatus;
  claimedBy: string;
  claimedAt?: string;
  mode?: string;
  referenceNo?: string | null;
  note?: string | null;
}

export interface EventRow {
  id: string;
  ledgerGuid: string | null;
  reference: string | null;
  clientId: string;
  eventType: string;
  occurredOn: string;
  createdAt: string;
  performedBy: string;
  performedByName: string | null;
  channel: string | null;
  outcome: string | null;
  note: string | null;
  promiseDate: string | null;
  promiseAmount: number | null;
  claimId: string | null;
  data: Record<string, unknown>;
}

const toTracking = (r: any): TrackingRow => ({
  id: r.id, ledgerGuid: r.ledger_guid, reference: r.reference, clientId: r.client_id, assignedTo: r.assigned_to, sentOn: r.sent_on, lastFollowUpOn: r.last_follow_up_on ?? null,
  nextFollowUpDate: r.next_follow_up_date, promiseDate: r.promise_date, promiseAmount: r.promise_amount === null ? null : n(r.promise_amount),
  acknowledgedExtra: n(r.acknowledged_extra),
});

const toClaim = (r: any): ClaimRow => ({
  id: r.id, amount: n(r.amount), paidOn: r.paid_on, status: r.status, claimedBy: r.claimed_by, claimedAt: r.claimed_at,
  mode: r.mode, referenceNo: r.reference_no, note: r.note,
});

export async function getBill(ledgerGuid: string, reference: string): Promise<BillRow | null> {
  const sb = createClient();
  const { data, error } = await sb.from('tally_bills')
    .select('ledger_guid, reference, status, original_amount, amount, bill_date, due_date, tally_ledgers!inner(client_id)')
    .eq('ledger_guid', ledgerGuid).eq('reference', reference).maybeSingle();
  if (error) throw error;
  const clientId = (data as any)?.tally_ledgers?.client_id as string | null | undefined;
  if (!data || !clientId) return null;
  const open = data.status === 'open';
  return {
    ledgerGuid: data.ledger_guid, reference: data.reference, clientId, status: data.status, originalAmount: n(data.original_amount),
    openAmount: open ? Math.max(0, n(data.amount)) : 0, billDate: data.bill_date, dueDate: data.due_date,
  };
}

export async function getTracking(ledgerGuid: string, reference: string): Promise<TrackingRow | null> {
  const sb = createClient();
  const { data, error } = await sb.from('bill_tracking').select('*').eq('ledger_guid', ledgerGuid).eq('reference', reference).maybeSingle();
  if (error) throw error;
  return data ? toTracking(data) : null;
}

/** Create the tracking row if it is missing, otherwise change only the fields given. */
export async function upsertTracking(
  ledgerGuid: string, reference: string, clientId: string,
  patch: { assignedTo?: string | null; sentOn?: string | null; lastFollowUpOn?: string | null; nextFollowUpDate?: string | null; promiseDate?: string | null; promiseAmount?: number | null; acknowledgedExtra?: number },
): Promise<void> {
  const sb = createClient();
  const row: Record<string, unknown> = {};
  if (patch.assignedTo !== undefined) row.assigned_to = patch.assignedTo;
  if (patch.sentOn !== undefined) row.sent_on = patch.sentOn;
  if (patch.lastFollowUpOn !== undefined) row.last_follow_up_on = patch.lastFollowUpOn;
  if (patch.nextFollowUpDate !== undefined) row.next_follow_up_date = patch.nextFollowUpDate;
  if (patch.promiseDate !== undefined) row.promise_date = patch.promiseDate;
  if (patch.promiseAmount !== undefined) row.promise_amount = patch.promiseAmount;
  if (patch.acknowledgedExtra !== undefined) row.acknowledged_extra = patch.acknowledgedExtra;

  const existing = await getTracking(ledgerGuid, reference);
  if (!existing) {
    const { data, error } = await sb.from('bill_tracking').insert({ ledger_guid: ledgerGuid, reference, client_id: clientId, ...row }).select('id');
    if (error) throw error;
    if (!data || data.length === 0) throw new Error('track bill: no row returned');
    return;
  }
  if (Object.keys(row).length === 0) return;
  const { data, error } = await sb.from('bill_tracking').update(row).eq('id', existing.id).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('track bill: no row changed');
}

export async function listClaims(ledgerGuid: string, reference: string): Promise<ClaimRow[]> {
  const sb = createClient();
  const { data, error } = await sb.from('bill_claims').select('*').eq('ledger_guid', ledgerGuid).eq('reference', reference).order('paid_on').order('id');
  if (error) throw error;
  return (data ?? []).map(toClaim);
}

export async function insertClaim(c: { ledgerGuid: string; reference: string; clientId: string; amount: number; paidOn: string; mode: string; referenceNo: string | null; note: string | null; claimedBy: string }): Promise<string> {
  const sb = createClient();
  const { data, error } = await sb.from('bill_claims').insert({
    ledger_guid: c.ledgerGuid, reference: c.reference, client_id: c.clientId, amount: c.amount, paid_on: c.paidOn, mode: c.mode,
    reference_no: c.referenceNo, note: c.note, claimed_by: c.claimedBy,
  }).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('record payment: no row returned');
  return data[0].id as string;
}

export async function setClaimStatus(id: string, status: ClaimStatus): Promise<void> {
  const sb = createClient();
  const { data, error } = await sb.from('bill_claims').update({ status, status_changed_at: new Date().toISOString() }).eq('id', id).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('update payment claim: no row changed');
}

export async function insertEvent(e: {
  ledgerGuid: string | null; reference: string | null; clientId: string; eventType: string; occurredOn: string; performedBy: string;
  channel: string | null; outcome: string | null; note: string | null; promiseDate: string | null; promiseAmount: number | null; claimId: string | null; data: Record<string, unknown>;
}): Promise<void> {
  const sb = createClient();
  const { data, error } = await sb.from('bill_events').insert({
    ledger_guid: e.ledgerGuid, reference: e.reference, client_id: e.clientId, event_type: e.eventType, occurred_on: e.occurredOn,
    performed_by: e.performedBy, channel: e.channel, outcome: e.outcome, note: e.note, promise_date: e.promiseDate,
    promise_amount: e.promiseAmount, claim_id: e.claimId, data: e.data,
  }).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('log event: no row returned');
}

export async function listEligibleAssignees(clientId: string): Promise<Array<{ userId: string; fullName: string }>> {
  const sb = createClient();
  const { data, error } = await sb.rpc('collections_eligible_assignees', { p_client_id: clientId });
  if (error) throw error;
  return ((data ?? []) as Array<{ user_id: string; full_name: string }>).map((r) => ({ userId: r.user_id, fullName: r.full_name }));
}

export async function countFollowUps(ledgerGuid: string, reference: string): Promise<number> {
  const sb = createClient();
  const { count, error } = await sb.from('bill_events').select('id', { count: 'exact', head: true }).eq('ledger_guid', ledgerGuid).eq('reference', reference).eq('event_type', 'follow_up');
  if (error) throw error;
  return count ?? 0;
}

/** A client's whole history (all bills plus client-level notes), newest first. */
export async function listClientEvents(clientId: string, limit = 500): Promise<EventRow[]> {
  const sb = createClient();
  const { data, error } = await sb.from('bill_events')
    .select('*, users_profile!bill_events_performed_by_fkey(full_name)')
    .eq('client_id', clientId).order('created_at', { ascending: false }).limit(limit);
  if (error) throw error;
  return (data ?? []).map(toEvent);
}

/** One bill's history, newest first. */
export async function listBillEvents(ledgerGuid: string, reference: string, limit = 300): Promise<EventRow[]> {
  const sb = createClient();
  const { data, error } = await sb.from('bill_events')
    .select('*, users_profile!bill_events_performed_by_fkey(full_name)')
    .eq('ledger_guid', ledgerGuid).eq('reference', reference).order('created_at', { ascending: false }).limit(limit);
  if (error) throw error;
  return (data ?? []).map(toEvent);
}

function toEvent(r: any): EventRow {
  return {
    id: r.id, ledgerGuid: r.ledger_guid, reference: r.reference, clientId: r.client_id, eventType: r.event_type, occurredOn: r.occurred_on,
    createdAt: r.created_at, performedBy: r.performed_by, performedByName: r.users_profile?.full_name ?? null, channel: r.channel,
    outcome: r.outcome, note: r.note, promiseDate: r.promise_date, promiseAmount: r.promise_amount === null ? null : n(r.promise_amount),
    claimId: r.claim_id, data: (r.data ?? {}) as Record<string, unknown>,
  };
}

/** Every tracking row the signed-in person may see (row level security limits it). Paged. */
export async function listAllTracking(): Promise<TrackingRow[]> {
  const sb = createClient();
  const rows = await fetchAll<any>(() => sb.from('bill_tracking').select('*'));
  return rows.map(toTracking);
}

/** Every claim that is not void, for the bills the signed-in person may see. */
export async function listActiveClaims(): Promise<Array<ClaimRow & { ledgerGuid: string; reference: string }>> {
  const sb = createClient();
  const rows = await fetchAll<any>(() => sb.from('bill_claims').select('*').neq('status', 'void'));
  return rows.map((r) => ({ ...toClaim(r), ledgerGuid: r.ledger_guid as string, reference: r.reference as string }));
}
