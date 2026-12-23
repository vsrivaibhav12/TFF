import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { chunkArray, fetchAll } from '@/lib/supabase/fetch-all';
import type { ExistingDsc } from '@/lib/services/vault-import';

export async function listDscRecords(filter?: { clientId?: string; status?: string }) {
  const sb = createClient();
  return fetchAll<any>(() => {
    let q = sb
    .from('dsc_records')
    .select('id, client_id, holder_name, holder_contact_email, dsc_class, dsc_type, certificate_serial, certificate_issuer, issued_date, expiry_date, registered_portals, status, custodian_name, physical_location, certificate_file_path, certificate_file_name, clients(business_name)')
    .eq('is_deleted', false)
    .order('expiry_date', { ascending: true });
  if (filter?.clientId) q = q.eq('client_id', filter.clientId);
  if (filter?.status) q = q.eq('status', filter.status);
    return q;
  });
}

/** Which certificates the vault already holds, to spot repeats in an import. */
export async function listExistingDsc(): Promise<ExistingDsc[]> {
  const sb = createClient();
  return fetchAll<ExistingDsc>(() => sb.from('dsc_records').select('id, client_id, holder_name, expiry_date, certificate_serial').eq('is_deleted', false));
}

/** Save a batch. Each part of 200 is saved whole or not at all; `failed` counts the rows of parts that were refused. */
export async function insertDscRecords(rows: Array<Record<string, unknown>>): Promise<{ ids: string[]; failed: number; error: string | null }> {
  const sb = createClient();
  const out = { ids: [] as string[], failed: 0, error: null as string | null };
  for (const part of chunkArray(rows, 200)) {
    const { data, error } = await sb.from('dsc_records').insert(part).select('id');
    if (error) { out.failed += part.length; out.error = error.message; } else out.ids.push(...(data ?? []).map((d) => d.id as string));
  }
  return out;
}

export async function listExpiringDsc(days = 30) {
  const sb = createClient();
  const { todayIST } = await import('@/lib/utils');
  const today = todayIST();
  const horizon = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(Date.now() + days * 86_400_000));
  const { data } = await sb
    .from('dsc_records')
    .select('id, client_id, holder_name, holder_contact_email, expiry_date, status, expiry_alert_sent, clients(business_name, primary_contact_email)')
    .eq('is_deleted', false)
    .eq('status', 'active')
    .gte('expiry_date', today)
    .lte('expiry_date', horizon);
  return data ?? [];
}
