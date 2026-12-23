import 'server-only';
import { createClient } from '@/lib/supabase/server';

export async function listServiceCategories() {
  const sb = createClient();
  const { data, error } = await sb
    .from('service_categories')
    .select('id, name, description, display_order')
    .eq('is_deleted', false)
    .order('display_order');
  if (error) throw error;
  return data ?? [];
}

export async function listServices() {
  const sb = createClient();
  const { data, error } = await sb
    .from('services')
    .select('id, code, name, description, category_id, service_categories(name)')
    .eq('is_deleted', false)
    .order('code');
  if (error) throw error;
  return data ?? [];
}

export async function listSubServices(serviceId?: string) {
  const sb = createClient();
  let q = sb
    .from('sub_services')
    .select('id, code, name, frequency, period_type, due_day_of_month, is_billable, is_recurring, requires_client_input, is_compliance, per_gst_registration, is_active, service_id, services(code, name)')
    .eq('is_deleted', false)
    .eq('is_active', true)
    .order('code');
  if (serviceId) q = q.eq('service_id', serviceId);
  const { data, error } = await q;
  if (error) throw error;
  return data ?? [];
}

/** Services filed separately for each GST registration. */
export async function listPerRegistrationServiceIds(): Promise<string[]> {
  const { data, error } = await createClient().from('sub_services').select('id').eq('per_gst_registration', true).eq('is_deleted', false).limit(500);
  if (error) throw error;
  return (data ?? []).map((r) => r.id as string);
}

export async function listClientServices(clientId: string) {
  const sb = createClient();
  const { data, error } = await sb
    .from('client_services')
    .select('id, access_level, start_date, end_date, is_active, service_head_id, services(id, code, name, category_id), users_profile(full_name, email)')
    .eq('client_id', clientId)
    .eq('services.is_deleted', false)
    .order('start_date', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function listClientSubServices(clientId: string) {
  const sb = createClient();
  const { data, error } = await sb
    .from('client_sub_services')
    .select('id, sub_service_id, is_active, default_assignee_id, sub_services(id, code, name, frequency, is_compliance, per_gst_registration, service_id, services(code, name))')
    .eq('client_id', clientId)
    .eq('is_active', true)
    .eq('sub_services.is_deleted', false);
  if (error) throw error;
  for (const row of (data ?? []) as any[]) {
    if (Array.isArray(row.sub_services) && row.sub_services.length > 0) {
      row.sub_services = row.sub_services[0];
    } else if (Array.isArray(row.sub_services)) {
      row.sub_services = null;
    }
    if (row.sub_services && Array.isArray(row.sub_services.services) && row.sub_services.services.length > 0) {
      row.sub_services.services = row.sub_services.services[0];
    } else if (row.sub_services && Array.isArray(row.sub_services.services)) {
      row.sub_services.services = null;
    }
  }
  return data ?? [];
}

export async function listClientsBySubService(subServiceId: string) {
  const sb = createClient();
  const { data, error } = await sb
    .from('client_sub_services')
    .select('id, is_active, clients(id, business_name, pan, gstin, city)')
    .eq('sub_service_id', subServiceId)
    .eq('clients.is_deleted', false);
  if (error) throw error;
  return data ?? [];
}


