import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { fetchAll, chunkArray } from '@/lib/supabase/fetch-all';
import type { LedgerRow, ClientRow, ClientGroupRow, GroupRow } from '@/lib/services/tally-match';

// Database access only. No logic. Every write checks that a row actually changed
// (row level security turns a blocked update into a silent zero-row success).

export type LedgerDbRow = LedgerRow & { aliases: string[] };

export interface LedgerUpsert {
  guid: string;
  name: string;
  group_name: string | null;
  pan: string | null;
  aliases: string[];
  last_seen_at: string;
  /** Signed rupees; positive = the client owes the firm. */
  closing_balance: number | null;
  balance_as_of: string | null;
}

export interface BillUpsert {
  ledger_guid: string;
  reference: string;
  bill_date: string;
  due_date: string;
  is_advance: boolean;
  amount: number;
  /** Kept by the database for a bill it already has, so it marks when the bill first came in. */
  first_seen_at: string;
  last_seen_at: string;
}

export interface GroupUpsert {
  guid: string;
  name: string;
  parent_name: string | null;
  last_seen_at: string;
}

function mustChange(data: unknown[] | null, what: string) {
  if (!data || data.length === 0) throw new Error(`${what}: no row changed`);
}

export async function listLedgers(): Promise<LedgerDbRow[]> {
  const sb = createClient();
  const rows = await fetchAll<any>(() => sb.from('tally_ledgers').select('guid, name, group_name, pan, aliases, client_id, is_present, ignored'), 50000, 1000, 'guid');
  return rows.map((r) => ({
    guid: r.guid, name: r.name, groupName: r.group_name, pan: r.pan, aliases: r.aliases ?? [],
    clientId: r.client_id, isPresent: r.is_present, ignored: r.ignored,
  }));
}

export async function getLedger(guid: string): Promise<LedgerDbRow | null> {
  const sb = createClient();
  const { data, error } = await sb.from('tally_ledgers')
    .select('guid, name, group_name, pan, aliases, client_id, is_present, ignored').eq('guid', guid).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    guid: data.guid, name: data.name, groupName: data.group_name, pan: data.pan, aliases: data.aliases ?? [],
    clientId: data.client_id, isPresent: data.is_present, ignored: data.ignored,
  };
}

export async function listGroups(): Promise<GroupRow[]> {
  const sb = createClient();
  const rows = await fetchAll<any>(() => sb.from('tally_groups').select('guid, name, parent_name, is_present'), 50000, 1000, 'guid');
  return rows.map((r) => ({ guid: r.guid, name: r.name, parentName: r.parent_name, isPresent: r.is_present }));
}

export async function upsertLedgers(rows: LedgerUpsert[]): Promise<void> {
  const sb = createClient();
  for (const part of chunkArray(rows, 500)) {
    // is_present is set back to true for every ledger seen in this snapshot.
    const { error } = await sb.from('tally_ledgers').upsert(part.map((r) => ({ ...r, is_present: true })), { onConflict: 'guid' });
    if (error) throw error;
  }
}

export async function upsertGroups(rows: GroupUpsert[]): Promise<void> {
  const sb = createClient();
  for (const part of chunkArray(rows, 500)) {
    const { error } = await sb.from('tally_groups').upsert(part.map((r) => ({ ...r, is_present: true })), { onConflict: 'guid' });
    if (error) throw error;
  }
}

/** Set is_present = false for every ledger and group whose guid is not in the seen lists. Returns how many ledgers were marked. */
export async function markMissing(seenLedgerGuids: string[], seenGroupGuids: string[]): Promise<number> {
  const sb = createClient();
  const seenL = new Set(seenLedgerGuids);
  const seenG = new Set(seenGroupGuids);
  const ledgers = await fetchAll<any>(() => sb.from('tally_ledgers').select('guid').eq('is_present', true), 50000, 1000, 'guid');
  const groups = await fetchAll<any>(() => sb.from('tally_groups').select('guid').eq('is_present', true), 50000, 1000, 'guid');
  const missL = ledgers.map((r) => r.guid as string).filter((g) => !seenL.has(g));
  const missG = groups.map((r) => r.guid as string).filter((g) => !seenG.has(g));
  for (const part of chunkArray(missL, 150)) {
    const { error } = await sb.from('tally_ledgers').update({ is_present: false }).in('guid', part);
    if (error) throw error;
  }
  for (const part of chunkArray(missG, 150)) {
    const { error } = await sb.from('tally_groups').update({ is_present: false }).in('guid', part);
    if (error) throw error;
  }
  return missL.length;
}

export async function recordRun(run: { performedBy: string; source: 'upload' | 'live' | 'scheduled'; company: string; ledgerCount: number; groupCount: number; complete: boolean; asOf?: string | null; billCount?: number | null }): Promise<void> {
  const sb = createClient();
  const { error } = await sb.from('tally_sync_runs').insert({
    performed_by: run.performedBy, source: run.source, company: run.company,
    ledger_count: run.ledgerCount, group_count: run.groupCount, complete: run.complete,
    as_of: run.asOf ?? null, bill_count: run.billCount ?? null,
  });
  if (error) throw error;
}

export async function upsertBills(rows: BillUpsert[]): Promise<void> {
  const sb = createClient();
  for (const part of chunkArray(rows, 500)) {
    // A bill seen again is open (this reopens one that was cleared). original_amount is set by the database.
    const { error } = await sb.from('tally_bills').upsert(part.map((r) => ({ ...r, status: 'open', cleared_on: null })), { onConflict: 'ledger_guid,reference' });
    if (error) throw error;
  }
}

/** Open bills the sync that started at `syncStartedAt` did not see: paid or adjusted in Tally. */
export async function listStaleBills(syncStartedAt: string): Promise<Array<{ ledger_guid: string; reference: string }>> {
  const sb = createClient();
  const rows = await fetchAll<any>(() => sb.from('tally_bills').select('id, ledger_guid, reference').eq('status', 'open').lt('last_seen_at', syncStartedAt));
  return rows.map((r) => ({ ledger_guid: r.ledger_guid as string, reference: r.reference as string }));
}

/** Mark bills cleared on the given dates. Bills are never deleted: their history stays. */
export async function markBillsCleared(rows: Array<{ ledger_guid: string; reference: string; cleared_on: string }>): Promise<void> {
  const sb = createClient();
  for (const part of chunkArray(rows, 500)) {
    const { data, error } = await sb.rpc('tally_mark_bills_cleared', { p_rows: part });
    if (error) throw error;
    if (Number(data) !== part.length) throw new Error(`clear bills: ${data} of ${part.length} rows changed`);
  }
}

export async function getLastRun(): Promise<{ performedAt: string; company: string } | null> {
  const sb = createClient();
  const { data, error } = await sb.from('tally_sync_runs').select('performed_at, company').order('performed_at', { ascending: false }).limit(1);
  if (error) throw error;
  return data && data[0] ? { performedAt: data[0].performed_at, company: data[0].company } : null;
}

export async function getExpectedCompany(): Promise<string | null> {
  const sb = createClient();
  const { data, error } = await sb.from('tally_settings').select('expected_company').eq('id', true).maybeSingle();
  if (error) throw error;
  return data?.expected_company ?? null;
}

export async function setExpectedCompany(name: string): Promise<void> {
  const sb = createClient();
  const { data, error } = await sb.from('tally_settings').update({ expected_company: name }).eq('id', true).select('id');
  if (error) throw error;
  mustChange(data, 'set expected company');
}

export async function listClientsForReview(): Promise<ClientRow[]> {
  const sb = createClient();
  const clients = await fetchAll<any>(() => sb.from('clients')
    .select('id, business_name, pan, group_id, tally_not_billed_reason, is_deleted, client_groups!clients_group_id_fkey(name)'));
  // One grouped count in the database (includes tasks whose is_deleted is null), not every task row.
  const taskCounts = await fetchAll<any>(() => sb.rpc('tally_client_task_counts'), 50000, 1000, 'client_id');
  const counts = new Map<string, number>(taskCounts.map((t) => [t.client_id as string, Number(t.task_count)]));
  return clients.map((c) => ({
    id: c.id, name: c.business_name, pan: c.pan, groupId: c.group_id,
    groupName: c.client_groups?.name ?? null, notBilledReason: c.tally_not_billed_reason ?? null,
    taskCount: counts.get(c.id) ?? 0, isDeleted: !!c.is_deleted,
  }));
}

export async function getClient(id: string): Promise<{ id: string; name: string; groupId: string | null; isDeleted: boolean } | null> {
  const sb = createClient();
  const { data, error } = await sb.from('clients').select('id, business_name, group_id, is_deleted').eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? { id: data.id, name: data.business_name, groupId: data.group_id, isDeleted: !!data.is_deleted } : null;
}

export async function listClientGroups(): Promise<ClientGroupRow[]> {
  const sb = createClient();
  const rows = await fetchAll<any>(() => sb.from('client_groups').select('id, name, tally_group_guid').eq('is_deleted', false));
  return rows.map((r) => ({ id: r.id, name: r.name, tallyGroupGuid: r.tally_group_guid ?? null }));
}

export async function setLedgerClient(guid: string, clientId: string | null): Promise<void> {
  const sb = createClient();
  const { data, error } = await sb.from('tally_ledgers').update({ client_id: clientId }).eq('guid', guid).select('guid');
  if (error) throw error;
  mustChange(data, 'link ledger');
}

export async function setLedgerIgnored(guid: string, ignored: boolean, reason: string | null): Promise<void> {
  const sb = createClient();
  const { data, error } = await sb.from('tally_ledgers').update({ ignored, ignored_reason: reason }).eq('guid', guid).select('guid');
  if (error) throw error;
  mustChange(data, 'ignore ledger');
}

export async function renameClient(id: string, name: string): Promise<void> {
  const sb = createClient();
  const { data, error } = await sb.from('clients').update({ business_name: name }).eq('id', id).select('id');
  if (error) throw error;
  mustChange(data, 'rename client');
}

export async function setClientGroup(id: string, groupId: string | null): Promise<void> {
  const sb = createClient();
  const { data, error } = await sb.from('clients').update({ group_id: groupId }).eq('id', id).select('id');
  if (error) throw error;
  mustChange(data, 'set client group');
}

export async function findActiveClientIdByPan(pan: string): Promise<string | null> {
  const sb = createClient();
  const { data, error } = await sb.from('clients').select('id').eq('pan', pan).eq('is_deleted', false).limit(1);
  if (error) throw error;
  return data && data[0] ? (data[0].id as string) : null;
}

export async function createClientFromLedger(input: { name: string; pan: string | null; groupId: string | null }): Promise<string> {
  const sb = createClient();
  const { data, error } = await sb.from('clients')
    .insert({ business_name: input.name, pan: input.pan, group_id: input.groupId }).select('id');
  if (error) throw error;
  mustChange(data, 'create client');
  return data![0].id as string;
}

export async function archiveClients(ids: string[], by: string): Promise<void> {
  const sb = createClient();
  for (const part of chunkArray(ids, 150)) {
    const { data, error } = await sb.from('clients')
      .update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_by: by }).in('id', part).select('id');
    if (error) throw error;
    if (!data || data.length !== part.length) throw new Error('archive clients: not every row changed');
  }
}

export async function setNotBilledReason(id: string, reason: string | null): Promise<void> {
  const sb = createClient();
  const { data, error } = await sb.from('clients').update({ tally_not_billed_reason: reason }).eq('id', id).select('id');
  if (error) throw error;
  mustChange(data, 'set reason');
}

export async function upsertClientGroup(input: { id?: string; name: string; tallyGroupGuid: string }): Promise<string> {
  const sb = createClient();
  if (input.id) {
    const { data, error } = await sb.from('client_groups')
      .update({ name: input.name, tally_group_guid: input.tallyGroupGuid }).eq('id', input.id).select('id');
    if (error) throw error;
    mustChange(data, 'update group');
    return input.id;
  }
  const { data, error } = await sb.from('client_groups')
    .insert({ name: input.name, tally_group_guid: input.tallyGroupGuid }).select('id');
  if (error) throw error;
  mustChange(data, 'create group');
  return data![0].id as string;
}

/** Linked ledgers and the clients they point at: just enough to work out which clients are synced. */
export async function listSyncInputs(): Promise<{ ledgers: LedgerRow[]; clients: ClientRow[] }> {
  const sb = createClient();
  const rows = await fetchAll<any>(() => sb.from('tally_ledgers').select('guid, name, group_name, pan, client_id, is_present, ignored').not('client_id', 'is', null), 50000, 1000, 'guid');
  const ledgers: LedgerRow[] = rows.map((r) => ({ guid: r.guid, name: r.name, groupName: r.group_name, pan: r.pan, clientId: r.client_id, isPresent: r.is_present, ignored: r.ignored }));
  const ids = [...new Set(ledgers.map((l) => l.clientId as string))];
  const clients: ClientRow[] = [];
  for (const part of chunkArray(ids, 150)) {
    const { data, error } = await sb.from('clients').select('id, business_name, is_deleted').in('id', part);
    if (error) throw error;
    for (const c of data ?? []) clients.push({ id: c.id, name: c.business_name, pan: null, groupId: null, groupName: null, notBilledReason: null, taskCount: 0, isDeleted: !!c.is_deleted });
  }
  return { ledgers, clients };
}

export interface InvoiceUpsert {
  guid: string;
  ledger_guid: string;
  number: string;
  invoice_date: string;
  voucher_type: string;
  amount: number;
  /** The part booked to income, without GST or recovered expenses. Null when it could not be read. */
  fee: number | null;
  last_seen_at: string;
}

export async function upsertInvoices(rows: InvoiceUpsert[]): Promise<void> {
  const sb = createClient();
  for (const part of chunkArray(rows, 500)) {
    let { error } = await sb.from('tally_invoices').upsert(part, { onConflict: 'guid' });
    // Until the 2026-12-24 migration is applied there is no fee column; the rest of the invoice still saves.
    if (error?.code === 'PGRST204') ({ error } = await sb.from('tally_invoices').upsert(part.map(({ fee: _fee, ...r }) => r), { onConflict: 'guid' }));
    if (error) throw error;
  }
}

/** Remove every invoice not refreshed by the sync that started at `syncStartedAt` (cancelled or deleted in Tally). */
export async function deleteUnseenInvoices(syncStartedAt: string): Promise<number> {
  const sb = createClient();
  const { data, error } = await sb.from('tally_invoices').delete().lt('last_seen_at', syncStartedAt).select('guid');
  if (error) throw error;
  return data?.length ?? 0;
}

/** How many open bills were not refreshed by the sync that started at `syncStartedAt`. */
export async function countStaleBills(syncStartedAt: string): Promise<number> {
  const sb = createClient();
  const { count, error } = await sb.from('tally_bills').select('id', { count: 'exact', head: true }).eq('status', 'open').lt('last_seen_at', syncStartedAt);
  if (error) throw error;
  return count ?? 0;
}

/** How many stored invoices were not refreshed by the sync that started at `syncStartedAt`. */
export async function countStaleInvoices(syncStartedAt: string): Promise<number> {
  const sb = createClient();
  const { count, error } = await sb.from('tally_invoices').select('guid', { count: 'exact', head: true }).lt('last_seen_at', syncStartedAt);
  if (error) throw error;
  return count ?? 0;
}

export interface ReceiptUpsert {
  guid: string;
  ledger_guid: string;
  receipt_date: string;
  amount: number;
  allocations: Array<{ reference: string; amount: number }>;
  last_seen_at: string;
}

export async function upsertReceipts(rows: ReceiptUpsert[]): Promise<void> {
  const sb = createClient();
  for (const part of chunkArray(rows, 500)) {
    const { error } = await sb.from('tally_receipts').upsert(part, { onConflict: 'guid' });
    if (error) throw error;
  }
}

/** How many stored receipts the sync that started at `syncStartedAt` did not see (cancelled or deleted in Tally). */
export async function countStaleReceipts(syncStartedAt: string): Promise<number> {
  const sb = createClient();
  const { count, error } = await sb.from('tally_receipts').select('guid', { count: 'exact', head: true }).lt('last_seen_at', syncStartedAt);
  if (error) throw error;
  return count ?? 0;
}

export async function deleteUnseenReceipts(syncStartedAt: string): Promise<number> {
  const sb = createClient();
  const { data, error } = await sb.from('tally_receipts').delete().lt('last_seen_at', syncStartedAt).select('guid');
  if (error) throw error;
  return data?.length ?? 0;
}

export interface CashAccountUpsert { guid: string; name: string; kind: 'bank' | 'cash'; balance: number; as_of: string | null; last_seen_at: string }

/** Store the current bank and cash accounts, and drop accounts this sync no longer sees. */
export async function replaceCashAccounts(rows: CashAccountUpsert[], syncStartedAt: string): Promise<void> {
  const sb = createClient();
  if (rows.length > 0) {
    const { error } = await sb.from('tally_cash_accounts').upsert(rows, { onConflict: 'guid' });
    if (error) throw error;
    const { error: delError } = await sb.from('tally_cash_accounts').delete().lt('last_seen_at', syncStartedAt);
    if (delError) throw delError;
  }
}

export async function upsertMonthlyOutflows(rows: Array<{ month: string; amount: number }>): Promise<void> {
  if (rows.length === 0) return;
  const sb = createClient();
  const { error } = await sb.from('tally_monthly_outflows').upsert(rows.map((r) => ({ month: r.month, amount: r.amount, updated_at: new Date().toISOString() })), { onConflict: 'month' });
  if (error) throw error;
}
