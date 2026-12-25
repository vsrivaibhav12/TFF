import 'server-only';
import { ServiceError } from '@/lib/actions/result';
import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { listTeamUsers } from '@/lib/repositories/clients';
import { isNotApplied } from '@/lib/repositories/trackers';
import type { SaveReply } from '@/lib/services/billing-sheet-service';
import type { BillColumn, ClientColumn, RowPlan, TrackingValues } from '@/lib/services/billing-sheet';

// The firm's own columns on bills. Kept apart from the billing loader on purpose: the Tally sync uses that one, and
// must never depend on anything here (see __tests__/tally-safety.test.ts).

const COLUMN = 'id, name, kind, options, formula, is_archived';

/** The firm's own bill columns, hidden ones too, or null while the database update waits. */
export async function listBillColumns(): Promise<BillColumn[] | null> {
  const { data, error } = await createClient().from('tracker_columns').select(COLUMN).eq('scope', 'bill').order('created_at').order('id').limit(1000);
  if (error) { if (isNotApplied(error)) return null; throw error; }
  return (data ?? []) as BillColumn[];
}

export async function insertBillColumn(c: { name: string; kind: string; options: string[]; formula: string | null; created_by: string }): Promise<BillColumn> {
  const { data, error } = await createClient().from('tracker_columns').insert({ ...c, scope: 'bill' }).select(COLUMN).single();
  if (error) throw error;
  return data as BillColumn;
}

export async function updateBillColumn(id: string, fields: Partial<Pick<BillColumn, 'name' | 'options' | 'formula' | 'is_archived'>>): Promise<BillColumn | null> {
  const { data, error } = await createClient().from('tracker_columns').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', id).eq('scope', 'bill').select(COLUMN).maybeSingle();
  if (error) throw error;
  return (data as BillColumn | null) ?? null;
}

export async function listBillValues(): Promise<Array<{ ledgerGuid: string; reference: string; columnId: string; value: string }>> {
  const rows = await fetchAll<any>(() => createClient().from('bill_values').select('ledger_guid, reference, column_id, value').order('ledger_guid').order('reference').order('column_id'), 50000, 1000, null);
  return rows.map((r) => ({ ledgerGuid: r.ledger_guid, reference: r.reference, columnId: r.column_id, value: r.value }));
}

/** Facts about clients kept on the trackers, to show beside their bills. For a yearly fact, the latest year. */
export async function listClientFacts(): Promise<{ columns: ClientColumn[]; values: Array<{ clientId: string; columnId: string; value: string }> }> {
  const sb = createClient();
  const [{ data, error }, rows] = await Promise.all([
    sb.from('tracker_columns').select('id, name, kind, options').in('scope', ['client', 'client_year']).eq('is_archived', false).order('name').limit(1000),
    fetchAll<any>(() => sb.from('tracker_client_values').select('client_id, column_id, fy, value').order('fy').order('client_id').order('column_id'), 50000, 1000, null),
  ]);
  if (error) throw error;
  const latest = new Map<string, { clientId: string; columnId: string; value: string }>();
  for (const r of rows) latest.set(`${r.client_id}|${r.column_id}`, { clientId: r.client_id, columnId: r.column_id, value: r.value });
  return { columns: (data ?? []) as ClientColumn[], values: [...latest.values()] };
}

export const listPeopleIds = async (): Promise<string[]> => (await listTeamUsers()).map((u) => u.id as string);

/** Save one bill, all of it or none of it. The database refuses a cleared bill, a bill out of reach, and a newer change. */
export async function saveBillRow(ledgerGuid: string, reference: string, plan: RowPlan): Promise<SaveReply> {
  const { data, error } = await createClient().rpc('save_bill_row', {
    p_ledger_guid: ledgerGuid, p_reference: reference, p_expected: plan.expected, p_tracking: plan.tracking, p_values: plan.values, p_events: plan.events,
  });
  if (error) {
    // Only the refusals written for people to read; anything else is not theirs to puzzle over.
    if (error.code === 'TFB01') throw new ServiceError(error.message, 'REFUSED');
    throw error;
  }
  return data as SaveReply;
}

/** How the follow-up fields were before one of this person's own edits, from the history entry that edit wrote. */
export async function findSheetEdit(ledgerGuid: string, reference: string, editId: string, performedBy: string): Promise<{ before: Partial<TrackingValues>; after: Partial<TrackingValues> } | null> {
  const { data, error } = await createClient().from('bill_events').select('data').eq('ledger_guid', ledgerGuid).eq('reference', reference)
    .eq('performed_by', performedBy).eq('data->>edit', editId).limit(1);
  if (error) throw error;
  const d = data?.[0]?.data as { before?: Partial<TrackingValues>; after?: Partial<TrackingValues> } | undefined;
  return d?.before && d.after ? { before: d.before, after: d.after } : null;
}

export interface ValueChange { id: string; column: string; kind: BillColumn['kind']; from: string | null; to: string | null; by: string | null; at: string }

/** One bill's own columns: what they hold, and the latest 100 changes. Empty while the database update waits. */
export async function billOwnColumns(ledgerGuid: string, reference: string): Promise<{ values: Array<{ column: string; kind: BillColumn['kind']; value: string }>; changes: ValueChange[] }> {
  const sb = createClient();
  const [values, changes] = await Promise.all([
    sb.from('bill_values').select('value, tracker_columns(name, kind)').eq('ledger_guid', ledgerGuid).eq('reference', reference).limit(200),
    sb.from('bill_value_history').select('id, old_value, new_value, changed_at, tracker_columns(name, kind), users_profile(full_name)')
      .eq('ledger_guid', ledgerGuid).eq('reference', reference).order('changed_at', { ascending: false }).limit(100),
  ]);
  const error = values.error ?? changes.error;
  if (error) { if (isNotApplied(error)) return { values: [], changes: [] }; throw error; }
  return {
    values: (values.data ?? []).map((r: any) => ({ column: r.tracker_columns?.name ?? '', kind: r.tracker_columns?.kind ?? 'text', value: r.value })),
    changes: (changes.data ?? []).map((r: any) => ({ id: r.id, column: r.tracker_columns?.name ?? '', kind: r.tracker_columns?.kind ?? 'text', from: r.old_value, to: r.new_value, by: r.users_profile?.full_name ?? null, at: r.changed_at })),
  };
}
