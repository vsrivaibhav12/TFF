import { createClient } from '@/lib/supabase/server';
import { listClientRegistrations } from '@/lib/repositories/gst-registrations';
import { nameWithRegistration } from '@/lib/services/gst-registrations';
import type { PeriodContext } from '@/lib/services/task-period';

/** What is needed to check a task's period: its sub-service, the client's name and GST filing frequency. */
export async function getTaskPeriodContext(
  subServiceId: string | null | undefined,
  clientId: string,
  registrationId: string | null = null,
): Promise<PeriodContext> {
  const sb = createClient();
  const [sub, client, profile] = await Promise.all([
    subServiceId
      ? sb.from('sub_services').select('name, frequency, period_type, per_gst_registration').eq('id', subServiceId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    sb.from('clients').select('business_name, gstin, main_gst_closed').eq('id', clientId).maybeSingle(),
    sb.from('client_compliance_profiles').select('gst_filing_frequency').eq('client_id', clientId).maybeSingle(),
  ]);
  if (sub.error) throw sub.error;
  if (client.error) throw client.error;
  if (profile.error) throw profile.error;
  // Only a service filed for each GST registration keeps the registration; any other has one task for the client.
  const all = sub.data?.per_gst_registration ? await listClientRegistrations(sb, clientId) : [];
  const chosen = registrationId ? all.find((r) => r.id === registrationId) : undefined;
  const several = all.some((r) => r.is_active);
  const problem = !sub.data?.per_gst_registration ? null
    : registrationId && !chosen ? 'That GST registration does not belong to this client'
    : chosen && !chosen.is_active ? 'That GST registration is closed'
    : !registrationId && several && client.data?.main_gst_closed ? 'The main GST registration is closed. Choose another one' : null;
  const gst = chosen ?? (several && client.data?.gstin ? { gstin: client.data.gstin, label: null } : null);
  return {
    subService: sub.data ?? null,
    clientName: client.data ? nameWithRegistration(client.data.business_name, gst?.gstin, gst?.label) : null,
    registrationId: chosen?.id ?? null,
    registrationProblem: problem,
    gstFrequency: profile.data?.gst_filing_frequency ?? null,
  };
}

export async function getClientGstFrequency(clientId: string): Promise<string | null> {
  const sb = createClient();
  const { data, error } = await sb
    .from('client_compliance_profiles')
    .select('gst_filing_frequency')
    .eq('client_id', clientId)
    .maybeSingle();
  if (error) throw error;
  return data?.gst_filing_frequency ?? null;
}
