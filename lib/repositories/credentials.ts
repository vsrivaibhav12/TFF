import 'server-only';
import { createClient } from '@/lib/supabase/server';

export async function listCredentials(clientId?: string) {
  const sb = createClient();
  let q = sb
    .from('credentials')
    .select('id, client_id, portal_name, portal_url, username, is_active, last_used_date, updated_at, clients(business_name)')
    .eq('is_deleted', false)
    .order('updated_at', { ascending: false });
  if (clientId) q = q.eq('client_id', clientId);
  const { data, error } = await q;
  if (error) throw error;
  return data ?? [];
}
