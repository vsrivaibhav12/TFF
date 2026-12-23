import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { fetchAll, readInChunks } from '@/lib/supabase/fetch-all';
import type { OutBill, OutClient, OutLedger } from '@/lib/services/collections-view';

// Reads the outstanding data. Row level security decides what the signed-in user can see:
// the super admin and other admins see everything, staff with collections.view see only the
// clients they may already see (assigned, or all with clients.read.all).

export interface OutstandingInputs {
  ledgers: OutLedger[];
  bills: OutBill[];
  clients: OutClient[];
  /** The latest balance date among the ledgers, or null when nothing has been synced. */
  asOf: string | null;
}

export async function loadOutstandingInputs(opts: { clientId?: string } = {}): Promise<OutstandingInputs> {
  const sb = createClient();
  const ledgerRows = await fetchAll<any>(() => {
    let q = sb.from('tally_ledgers').select('guid, name, group_name, client_id, closing_balance, balance_as_of').not('client_id', 'is', null).eq('is_present', true).eq('ignored', false);
    if (opts.clientId) q = q.eq('client_id', opts.clientId);
    return q;
  }, 50000, 1000, 'guid');

  const ledgers: OutLedger[] = ledgerRows.map((r) => ({
    guid: r.guid, name: r.name, clientId: r.client_id, groupName: r.group_name,
    closingBalance: r.closing_balance === null || r.closing_balance === undefined ? null : Number(r.closing_balance),
  }));
  const asOf = ledgerRows.map((r) => r.balance_as_of as string | null).filter((d): d is string => !!d).sort().pop() ?? null;

  const guids = ledgers.map((l) => l.guid);
  const clientIds = [...new Set(ledgers.map((l) => l.clientId))];
  const [billRows, clientRows] = await Promise.all([
    readInChunks(guids, 150, (part) => fetchAll<any>(() => sb.from('tally_bills').select('id, ledger_guid, reference, bill_date, due_date, is_advance, amount').eq('status', 'open').in('ledger_guid', part))),
    readInChunks(clientIds, 150, async (part): Promise<any[]> => {
      const { data, error } = await sb.from('clients').select('id, business_name, client_groups!clients_group_id_fkey(name)').in('id', part).eq('is_deleted', false);
      if (error) throw error;
      return data ?? [];
    }),
  ]);
  const bills: OutBill[] = billRows.map((r) => ({ ledgerGuid: r.ledger_guid, reference: r.reference, billDate: r.bill_date, dueDate: r.due_date, amount: Number(r.amount), isAdvance: !!r.is_advance }));
  const clients: OutClient[] = clientRows.map((c) => ({ id: c.id, name: c.business_name, groupName: c.client_groups?.name ?? null }));
  return { ledgers, bills, clients, asOf };
}
