import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/supabase/fetch-all';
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

  const [ledgerRows, invoiceRows, taskRows] = await Promise.all([
    fetchAll<any>(() => sb.from('tally_ledger_links').select('guid, client_id'), 50000, 1000, 'guid'),
    fetchAll<any>(() => sb.from('tally_invoices').select('guid, ledger_guid, invoice_date, amount'), 50000, 1000, 'guid'),
    fetchAll<any>(() => sb.from('tasks').select('id, client_id, completed_date, clients!tasks_client_id_fkey(id, business_name, is_deleted, client_groups!clients_group_id_fkey(name))').eq('status', 'completed').eq('is_deleted', false).gte('completed_date', fyStart)),
  ]);
  const clientByLedger = new Map<string, string>(ledgerRows.map((r) => [r.guid as string, r.client_id as string]));
  const linkedClientIds = new Set<string>(ledgerRows.map((r) => r.client_id as string));

  const invoices: InvoiceFact[] = [];
  for (const r of invoiceRows) {
    const clientId = clientByLedger.get(r.ledger_guid);
    if (clientId) invoices.push({ clientId, date: r.invoice_date, amount: Number(r.amount) });
  }

  const work: WorkFact[] = taskRows.filter((t) => t.completed_date).map((t) => ({ clientId: t.client_id as string, completedDate: String(t.completed_date).slice(0, 10) }));

  const byId = new Map<string, UnbilledClient>();
  for (const t of taskRows) {
    const c = t.completed_date ? t.clients : null;
    if (c && !c.is_deleted && linkedClientIds.has(c.id)) byId.set(c.id, { id: c.id, name: c.business_name, groupName: c.client_groups?.name ?? null });
  }
  const clients = [...byId.values()];
  return { clients, work, invoices, linkedClientIds };
}
