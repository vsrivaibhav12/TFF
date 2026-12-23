import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { readInChunks } from '@/lib/supabase/fetch-all';
import type { KnownClient } from '@/lib/services/client-import-plan';

const FIELDS = 'id, business_name, pan, gstin, client_gst_registrations(gstin, label, is_active)';

/** Live clients that use a PAN or GSTIN of these rows, or the one client asked for. Row level security applies. */
export async function listKnownClients(rows: Array<{ pan?: string; gstin?: string }>, clientId?: string): Promise<KnownClient[]> {
  const sb = createClient();
  const by = (column: 'id' | 'pan' | 'gstin', values: string[]) => readInChunks([...new Set(values)], 100, async (part) => {
    const { data, error } = await sb.from('clients').select(FIELDS).in(column, part).eq('is_deleted', false);
    if (error) throw error;
    return data ?? [];
  });
  const gstins = rows.flatMap((r) => (r.gstin ? [r.gstin] : []));
  const found = clientId ? await by('id', [clientId]) : (await Promise.all([
    by('pan', [...rows.flatMap((r) => (r.pan ? [r.pan] : [])), ...gstins.map((g) => g.slice(2, 12))]), by('gstin', gstins),
  ])).flat();
  return [...new Map(found.map((c) => [c.id as string, {
    id: c.id as string, name: c.business_name as string, pan: c.pan as string | null, gstin: c.gstin as string | null,
    others: ((c.client_gst_registrations ?? []) as Array<{ gstin: string; label: string | null; is_active: boolean }>).map(({ gstin, label, is_active }) => ({ gstin, label, closed: !is_active })),
  }])).values()];
}
