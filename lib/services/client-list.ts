import 'server-only';
import { countActiveEngagementsForClients } from '@/lib/repositories/client-sub-services';
import { getClientComplianceSummary } from '@/lib/repositories/compliance-tasks';
import { listAccessibleClients } from '@/lib/repositories/clients';
import { listOpenRegistrations } from '@/lib/repositories/gst-registrations';
import { createClient } from '@/lib/supabase/server';
import { todayIST } from '@/lib/utils';
import type { ListClient } from '@/components/clients/clients-table-client';

/** Every client this person can see, with their open work, services and further GSTINs. */
export async function loadClientList(filters: { groupId?: string; city?: string }): Promise<ListClient[]> {
  const [clients, further] = await Promise.all([listAccessibleClients(filters), listOpenRegistrations(createClient())]);
  const ids = clients.map((c) => c.id as string);
  const [compliance, services] = await Promise.all([getClientComplianceSummary(ids, todayIST()), countActiveEngagementsForClients(ids)]);
  return clients.map((c) => ({
    id: c.id, business_name: c.business_name, pan: c.pan, city: c.city, category: c.category, gstin: [c.gstin, ...(further.get(c.id) ?? []).map((r) => r.gstin)].filter(Boolean).join(', ') || null,
    primary_contact_person: c.primary_contact_person, primary_contact_email: c.primary_contact_email, primary_contact_phone: c.primary_contact_phone,
    group_id: c.group_id, group_name: c.client_groups?.name ?? null, compliance: compliance[c.id] ?? { open: 0, overdue: 0 }, engagements: services[c.id] ?? 0,
  }));
}
