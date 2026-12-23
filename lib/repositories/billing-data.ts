import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { fetchAll, readInChunks } from '@/lib/supabase/fetch-all';
import { listAllTracking, listActiveClaims } from '@/lib/repositories/billing';
import { listTeamUsers } from '@/lib/repositories/clients';
import type { BillInput, ClaimInput, TrackingInput } from '@/lib/services/billing-view';

// Everything the Billing screens need, in one place. Row level security decides what each person sees:
// admins see everything; staff see the clients they have been granted (all, groups, or chosen clients).

export interface BillingData {
  asOf: string | null;
  clients: Array<{ id: string; name: string; groupName: string | null; groupId: string | null }>;
  bills: BillInput[];
  tracking: TrackingInput[];
  claims: ClaimInput[];
  names: Map<string, string>;
}

export async function loadBillingData(): Promise<BillingData> {
  const sb = createClient();

  const BILL_COLUMNS = 'id, ledger_guid, reference, status, bill_date, due_date, original_amount, amount, first_seen_at, last_seen_at';
  const tracking = listAllTracking();
  const [ledgerRows, openRows, trackingRows, clearedRows, claimRows, staff] = await Promise.all([
    fetchAll<any>(() => sb.from('tally_ledgers').select('guid, client_id, balance_as_of, clients(id, business_name, group_id, is_deleted, client_groups!clients_group_id_fkey(name))').not('client_id', 'is', null).eq('is_present', true).eq('ignored', false), 50000, 1000, 'guid'),
    fetchAll<any>(() => sb.from('tally_bills').select(BILL_COLUMNS).eq('status', 'open')),
    tracking,
    // Cleared bills matter only where someone worked on them.
    tracking.then((rows) => readInChunks([...new Set(rows.map((t) => t.ledgerGuid))], 150, (part) =>
      fetchAll<any>(() => sb.from('tally_bills').select(BILL_COLUMNS).eq('status', 'cleared').in('ledger_guid', part)))),
    listActiveClaims(),
    listTeamUsers(),
  ]);
  const clientByLedger = new Map<string, string>(ledgerRows.map((r) => [r.guid as string, r.client_id as string]));
  const asOf = ledgerRows.map((r) => r.balance_as_of as string | null).filter((d): d is string => !!d).sort().pop() ?? null;
  const trackedKeys = new Set(trackingRows.map((t) => `${t.ledgerGuid}|${t.reference}`));

  // Every open bill, plus cleared bills that someone worked on (they may carry a "payment received" tag).
  const bills: BillInput[] = [];
  for (const r of [...openRows, ...clearedRows]) {
    const clientId = clientByLedger.get(r.ledger_guid);
    if (!clientId) continue;
    if (r.status === 'cleared' && !trackedKeys.has(`${r.ledger_guid}|${r.reference}`)) continue;
    bills.push({
      ledgerGuid: r.ledger_guid, reference: r.reference, clientId, status: r.status, billDate: r.bill_date, dueDate: r.due_date,
      originalAmount: Number(r.original_amount), openAmount: r.status === 'open' ? Number(r.amount) : 0,
      firstSeenAt: r.first_seen_at, lastSeenAt: r.last_seen_at,
    });
  }

  const withBills = new Set(bills.map((b) => b.clientId));
  const byId = new Map<string, BillingData['clients'][number]>();
  for (const { clients: c } of ledgerRows) {
    if (c && !c.is_deleted && withBills.has(c.id)) byId.set(c.id, { id: c.id, name: c.business_name, groupId: c.group_id ?? null, groupName: c.client_groups?.name ?? null });
  }
  const clients = [...byId.values()];

  return {
    asOf,
    clients,
    bills,
    tracking: trackingRows.map((t): TrackingInput => ({
      ledgerGuid: t.ledgerGuid, reference: t.reference, assignedTo: t.assignedTo, sentOn: t.sentOn, lastFollowUpOn: t.lastFollowUpOn,
      nextFollowUpDate: t.nextFollowUpDate, promiseDate: t.promiseDate, promiseAmount: t.promiseAmount, acknowledgedExtra: t.acknowledgedExtra,
    })),
    claims: claimRows.map((c): ClaimInput => ({ ledgerGuid: c.ledgerGuid, reference: c.reference, id: c.id, amount: c.amount, paidOn: c.paidOn, status: c.status })),
    names: new Map(staff.map((s: any) => [s.id as string, s.full_name as string])),
  };
}
