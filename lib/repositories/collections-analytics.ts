import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/supabase/fetch-all';
import type { AttemptFact, CaseFact, GroupRow, HistoryRow } from '@/lib/services/collections-analytics';

// Database access only. Row level security limits reads to admins and people with collections.reports.

const n = (v: unknown) => Number(v ?? 0);

export async function upsertHistory(r: HistoryRow): Promise<void> {
  const sb = createClient();
  const { data, error } = await sb.from('collections_history').upsert({
    as_of: r.asOf, recorded_at: new Date().toISOString(), owed: r.owed, credit: r.credit, overdue: r.overdue, not_due: r.notDue,
    d1_30: r.d1to30, d31_60: r.d31to60, d61_90: r.d61to90, d90_plus: r.d90Plus, clients_owing: r.clientsOwing,
    not_reconciling: r.notReconciling, open_cases: r.openCases, by_group: r.byGroup,
  }, { onConflict: 'as_of' }).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('record history: no row returned');
}

export async function listHistory(limit = 120): Promise<HistoryRow[]> {
  const sb = createClient();
  const { data, error } = await sb.from('collections_history').select('*').order('as_of', { ascending: false }).limit(limit);
  if (error) throw error;
  return (data ?? []).map((r: any) => ({
    asOf: r.as_of, owed: n(r.owed), credit: n(r.credit), overdue: n(r.overdue), notDue: n(r.not_due), d1to30: n(r.d1_30), d31to60: n(r.d31_60),
    d61to90: n(r.d61_90), d90Plus: n(r.d90_plus), clientsOwing: r.clients_owing, notReconciling: r.not_reconciling, openCases: r.open_cases,
    byGroup: (r.by_group ?? []) as GroupRow[],
  })).reverse();
}

export async function listCaseFacts(): Promise<CaseFact[]> {
  const sb = createClient();
  const rows = await fetchAll<any>(() => sb.from('collection_cases').select('id, client_id, assigned_to, status, amount_at_open, created_at, closed_at, closed_reason'));
  return rows.map((r) => ({
    id: r.id, clientId: r.client_id, assignedTo: r.assigned_to, status: r.status, amountAtOpen: n(r.amount_at_open),
    createdAt: r.created_at, closedAt: r.closed_at, closedReason: r.closed_reason,
  }));
}

export async function listAttemptFacts(): Promise<AttemptFact[]> {
  const sb = createClient();
  const rows = await fetchAll<any>(() => sb.from('collection_attempts').select('id, case_id, performed_by, performed_at, outcome, promise_date'));
  return rows.map((r) => ({ caseId: r.case_id, performedBy: r.performed_by, performedAt: r.performed_at, outcome: r.outcome, promiseDate: r.promise_date }));
}
