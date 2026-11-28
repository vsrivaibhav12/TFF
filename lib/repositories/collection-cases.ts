import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/supabase/fetch-all';
import type { CaseRow } from '@/lib/services/collections-service';
import type { ClosedReason } from '@/lib/services/collections-cases';

// Database access only. Row level security decides who can read and write; every write checks a row changed.

const CASE_COLUMNS = 'id, client_id, assigned_to, status, amount_at_open, next_follow_up_date, promise_date, promise_amount, closed_reason';

function toCase(r: any): CaseRow {
  return {
    id: r.id, clientId: r.client_id, assignedTo: r.assigned_to, status: r.status, amountAtOpen: Number(r.amount_at_open),
    nextFollowUpDate: r.next_follow_up_date, promiseDate: r.promise_date,
    promiseAmount: r.promise_amount === null || r.promise_amount === undefined ? null : Number(r.promise_amount),
    closedReason: r.closed_reason,
  };
}

export interface AttemptRow {
  id: string;
  caseId: string;
  performedBy: string;
  performedByName: string | null;
  performedAt: string;
  channel: string;
  outcome: string;
  note: string | null;
  promiseDate: string | null;
  promiseAmount: number | null;
  nextFollowUpDate: string | null;
}

export async function createCase(input: { clientId: string; assignedTo: string | null; nextFollowUpDate: string | null; amountAtOpen: number; createdBy: string }): Promise<string> {
  const sb = createClient();
  const { data, error } = await sb.from('collection_cases').insert({
    client_id: input.clientId, assigned_to: input.assignedTo, next_follow_up_date: input.nextFollowUpDate,
    amount_at_open: input.amountAtOpen, created_by: input.createdBy,
  }).select('id');
  if (error) throw error; // the service maps the unique-violation code to a clear message
  if (!data || data.length === 0) throw new Error('create case: no row returned');
  return data[0].id as string;
}

export async function getCase(id: string): Promise<CaseRow | null> {
  const sb = createClient();
  const { data, error } = await sb.from('collection_cases').select(CASE_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? toCase(data) : null;
}

export async function getOpenCaseForClient(clientId: string): Promise<CaseRow | null> {
  const sb = createClient();
  const { data, error } = await sb.from('collection_cases').select(CASE_COLUMNS).eq('client_id', clientId).neq('status', 'closed').maybeSingle();
  if (error) throw error;
  return data ? toCase(data) : null;
}

export async function listOpenCases(): Promise<CaseRow[]> {
  const sb = createClient();
  const rows = await fetchAll<any>(() => sb.from('collection_cases').select(CASE_COLUMNS).neq('status', 'closed'));
  return rows.map(toCase);
}

export async function updateCase(id: string, patch: { status?: string; assignedTo?: string | null; nextFollowUpDate?: string | null; promiseDate?: string | null; promiseAmount?: number | null }): Promise<void> {
  const sb = createClient();
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.status !== undefined) row.status = patch.status;
  if (patch.assignedTo !== undefined) row.assigned_to = patch.assignedTo;
  if (patch.nextFollowUpDate !== undefined) row.next_follow_up_date = patch.nextFollowUpDate;
  if (patch.promiseDate !== undefined) row.promise_date = patch.promiseDate;
  if (patch.promiseAmount !== undefined) row.promise_amount = patch.promiseAmount;
  const { data, error } = await sb.from('collection_cases').update(row).eq('id', id).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('update case: no row changed');
}

export async function closeCase(id: string, reason: ClosedReason): Promise<void> {
  const sb = createClient();
  const now = new Date().toISOString();
  const { data, error } = await sb.from('collection_cases')
    .update({ status: 'closed', closed_reason: reason, closed_at: now, updated_at: now })
    .eq('id', id).neq('status', 'closed').select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('close case: no row changed');
}

export async function insertAttempt(input: { caseId: string; performedBy: string; channel: string; outcome: string; note: string | null; promiseDate: string | null; promiseAmount: number | null; nextFollowUpDate: string | null }): Promise<void> {
  const sb = createClient();
  const { data, error } = await sb.from('collection_attempts').insert({
    case_id: input.caseId, performed_by: input.performedBy, channel: input.channel, outcome: input.outcome, note: input.note,
    promise_date: input.promiseDate, promise_amount: input.promiseAmount, next_follow_up_date: input.nextFollowUpDate,
  }).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('log attempt: no row returned');
}

export async function listAttempts(caseId: string): Promise<AttemptRow[]> {
  const sb = createClient();
  const { data, error } = await sb.from('collection_attempts')
    .select('id, case_id, performed_by, performed_at, channel, outcome, note, promise_date, promise_amount, next_follow_up_date, users_profile!collection_attempts_performed_by_fkey(full_name)')
    .eq('case_id', caseId).order('performed_at', { ascending: false }).limit(200);
  if (error) throw error;
  return (data ?? []).map((r: any) => ({
    id: r.id, caseId: r.case_id, performedBy: r.performed_by, performedByName: r.users_profile?.full_name ?? null, performedAt: r.performed_at,
    channel: r.channel, outcome: r.outcome, note: r.note, promiseDate: r.promise_date,
    promiseAmount: r.promise_amount === null ? null : Number(r.promise_amount), nextFollowUpDate: r.next_follow_up_date,
  }));
}

/** Open cases with the client name and assignee name, for the follow-ups list. */
export async function listOpenCasesWithNames(): Promise<Array<CaseRow & { clientName: string; assigneeName: string | null }>> {
  const sb = createClient();
  const rows = await fetchAll<any>(() => sb.from('collection_cases')
    .select(`${CASE_COLUMNS}, clients!collection_cases_client_id_fkey(business_name), users_profile!collection_cases_assigned_to_fkey(full_name)`)
    .neq('status', 'closed'));
  return rows.map((r) => ({ ...toCase(r), clientName: r.clients?.business_name ?? 'Unknown client', assigneeName: r.users_profile?.full_name ?? null }));
}
