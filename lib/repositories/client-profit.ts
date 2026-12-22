import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { chunkArray, fetchAll } from '@/lib/supabase/fetch-all';
import type { ProfitClient, ProfitInvoice, ProfitWork } from '@/lib/services/client-profit';

// What profit by client reads. Row level security: Tally and pay tables answer super admins only.

/** The first day anyone logged work on or after `from`. */
export async function firstLoggedOn(from: string): Promise<string | null> {
  const { data, error } = await createClient().from('task_workdone').select('work_date').gte('work_date', from).order('work_date').limit(1);
  if (error) throw error;
  return data?.[0]?.work_date ?? null;
}

export async function listProfitInvoices(from: string, to: string): Promise<{ invoices: ProfitInvoice[]; linkedClientIds: Set<string> }> {
  const sb = createClient();
  const links = await fetchAll<any>(() => sb.from('tally_ledger_links').select('guid, client_id'), 50000, 1000, 'guid');
  const clientBy = new Map<string, string>(links.map((l) => [l.guid, l.client_id]));
  const read = (columns: string) => fetchAll<any>(() => sb.from('tally_invoices').select(columns).gte('invoice_date', from).lte('invoice_date', to), 50000, 1000, 'guid');
  let rows: any[];
  // The fee column arrives with the 2026-12-24 migration; without it every fee is simply not known yet.
  try { rows = await read('guid, ledger_guid, invoice_date, amount, fee'); }
  catch (e: any) { if (e?.code !== '42703') throw e; rows = await read('guid, ledger_guid, invoice_date, amount'); }
  const invoices = rows.flatMap((r) => {
    const clientId = clientBy.get(r.ledger_guid);
    return clientId ? [{ clientId, date: r.invoice_date as string, amount: Number(r.amount), fee: r.fee === null || r.fee === undefined ? null : Number(r.fee) }] : [];
  });
  return { invoices, linkedClientIds: new Set(clientBy.values()) };
}

export async function listProfitWork(from: string, to: string): Promise<ProfitWork[]> {
  const sb = createClient();
  const rows = await fetchAll<any>(() => sb.from('task_workdone').select('id, user_id, client_id, work_date, duration_minutes, tasks(client_id)').gte('work_date', from).lte('work_date', to), 50000);
  return rows.map((r) => ({ clientId: r.client_id ?? r.tasks?.client_id ?? null, userId: r.user_id, date: r.work_date, minutes: Number(r.duration_minutes) || 0 }));
}

export async function listProfitClients(ids: string[]): Promise<ProfitClient[]> {
  const sb = createClient();
  const parts = await Promise.all(chunkArray(ids, 150).map(async (part) => {
    const { data, error } = await sb.from('clients').select('id, business_name, client_groups!clients_group_id_fkey(name)').in('id', part);
    if (error) throw error;
    return data ?? [];
  }));
  return parts.flat().map((c: any) => ({ id: c.id, name: c.business_name, groupName: c.client_groups?.name ?? null }));
}
