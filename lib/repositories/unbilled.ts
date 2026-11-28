import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { fetchAll, chunkArray } from '@/lib/supabase/fetch-all';
import type { InvoiceFact, UnbilledClient, WorkFact } from '@/lib/services/unbilled';

// Reads what the unbilled work report compares: tasks completed this financial year, and Tally sales invoices.
// Row level security decides what the signed-in person can see.

export interface UnbilledInputs {
  clients: UnbilledClient[];
  work: WorkFact[];
  invoices: InvoiceFact[];
  linkedClientIds: Set<string>;
}

export async function loadUnbilledInputs(fyStart: string): Promise<UnbilledInputs> {
  const sb = createClient();

  const ledgerRows = await fetchAll<any>(() => sb.from('tally_ledgers').select('guid, client_id').not('client_id', 'is', null).eq('is_present', true).eq('ignored', false), 50000, 1000, 'guid');
  const clientByLedger = new Map<string, string>(ledgerRows.map((r) => [r.guid as string, r.client_id as string]));
  const linkedClientIds = new Set<string>(ledgerRows.map((r) => r.client_id as string));

  const invoiceRows = await fetchAll<any>(() => sb.from('tally_invoices').select('guid, ledger_guid, invoice_date, amount'), 50000, 1000, 'guid');
  const invoices: InvoiceFact[] = [];
  for (const r of invoiceRows) {
    const clientId = clientByLedger.get(r.ledger_guid);
    if (clientId) invoices.push({ clientId, date: r.invoice_date, amount: Number(r.amount) });
  }

  const taskRows = await fetchAll<any>(() => sb.from('tasks').select('id, client_id, completed_date').eq('status', 'completed').eq('is_deleted', false).gte('completed_date', fyStart));
  const work: WorkFact[] = taskRows.filter((t) => t.completed_date).map((t) => ({ clientId: t.client_id as string, completedDate: String(t.completed_date).slice(0, 10) }));

  const clientIds = [...new Set(work.map((w) => w.clientId).filter((id) => linkedClientIds.has(id)))];
  const clients: UnbilledClient[] = [];
  for (const part of chunkArray(clientIds, 150)) {
    const { data, error } = await sb.from('clients').select('id, business_name, client_groups!clients_group_id_fkey(name)').in('id', part).eq('is_deleted', false);
    if (error) throw error;
    for (const c of data ?? []) clients.push({ id: c.id, name: c.business_name, groupName: (c as any).client_groups?.name ?? null });
  }
  return { clients, work, invoices, linkedClientIds };
}
