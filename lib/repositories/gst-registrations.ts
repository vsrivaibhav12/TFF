import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAll, readInChunks } from '@/lib/supabase/fetch-all';
import type { GstRegistration } from '@/lib/services/gst-registrations';

const FIELDS = 'id, client_id, gstin, label, is_active';

/** Every client's open further registrations, by client. */
export async function listOpenRegistrations(sb: SupabaseClient): Promise<Map<string, GstRegistration[]>> {
  const rows = await fetchAll<GstRegistration>(() => sb.from('client_gst_registrations').select(FIELDS).eq('is_active', true).order('gstin'));
  const out = new Map<string, GstRegistration[]>();
  for (const r of rows) out.set(r.client_id, [...(out.get(r.client_id) ?? []), r]);
  return out;
}

/** One client's further registrations, open ones first. */
export async function listClientRegistrations(sb: SupabaseClient, clientId: string): Promise<GstRegistration[]> {
  const { data, error } = await sb.from('client_gst_registrations').select(FIELDS).eq('client_id', clientId).order('is_active', { ascending: false }).order('gstin').limit(200);
  if (error) throw error;
  return (data ?? []) as GstRegistration[];
}

export async function insertRegistration(sb: SupabaseClient, r: { client_id: string; gstin: string; label: string | null; created_by: string }): Promise<string> {
  const { data, error } = await sb.from('client_gst_registrations').insert(r).select('id').single();
  if (error) throw error;
  return data.id as string;
}

/** False when no row changed: it is gone, or the person may not change it. */
export async function updateRegistration(sb: SupabaseClient, id: string, clientId: string, fields: Partial<Pick<GstRegistration, 'gstin' | 'label' | 'is_active'>>): Promise<boolean> {
  const { data, error } = await sb.from('client_gst_registrations').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', id).eq('client_id', clientId).select('id');
  if (error) throw error;
  return (data ?? []).length > 0;
}

export async function setMainGstClosed(sb: SupabaseClient, clientId: string, closed: boolean): Promise<boolean> {
  const { data, error } = await sb.from('clients').update({ main_gst_closed: closed, updated_at: new Date().toISOString() }).eq('id', clientId).select('id');
  if (error) throw error;
  return (data ?? []).length > 0;
}

/** Client ids whose further GSTIN contains the text, for searching. */
export async function findClientIdsByGstin(sb: SupabaseClient, like: string): Promise<string[]> {
  const { data, error } = await sb.from('client_gst_registrations').select('client_id').ilike('gstin', like).limit(50);
  if (error) throw error;
  return [...new Set((data ?? []).map((r) => r.client_id as string))];
}

export async function listGstClients(sb: SupabaseClient, ids: string[]): Promise<Array<{ id: string; business_name: string; gstin: string | null; main_gst_closed: boolean }>> {
  return readInChunks(ids, 150, async (part) => {
    const { data, error } = await sb.from('clients').select('id, business_name, gstin, main_gst_closed').in('id', part).eq('is_deleted', false);
    if (error) throw error;
    return data ?? [];
  });
}

/** Other clients with the same PAN that the person can see, with the services linked to each. */
export async function listSamePanClients(sb: SupabaseClient, pan: string, exceptId: string): Promise<Array<{ id: string; business_name: string; services: string[] }>> {
  const { data, error } = await sb.from('clients').select('id, business_name, client_sub_services(sub_service_id, is_active)').eq('pan', pan).eq('is_deleted', false).neq('id', exceptId).order('business_name').limit(50);
  if (error) throw error;
  return (data ?? []).map((c) => ({ id: c.id as string, business_name: c.business_name as string, services: ((c.client_sub_services ?? []) as Array<{ sub_service_id: string; is_active: boolean | null }>).filter((s) => s.is_active !== false).map((s) => s.sub_service_id) }));
}
