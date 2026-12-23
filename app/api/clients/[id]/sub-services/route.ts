import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth/require-role';
import { listClientSubServices } from '@/lib/repositories/client-sub-services';
import { getClientById } from '@/lib/repositories/clients';
import { createClient } from '@/lib/supabase/server';
import { listClientRegistrations } from '@/lib/repositories/gst-registrations';
import { listPerRegistrationServiceIds } from '@/lib/repositories/services';
import { registrationChoices } from '@/lib/services/gst-registrations';
import { getClientGstFrequency } from '@/lib/repositories/periods';

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ items: [], client: null }, { status: 401 });
  const [items, client, gstFrequency, further] = await Promise.all([
    listClientSubServices(params.id),
    getClientById(params.id),
    getClientGstFrequency(params.id),
    listClientRegistrations(createClient(), params.id),
  ]);
  const registrations = registrationChoices(client, further).filter((r) => r.id || !client?.main_gst_closed);
  const perRegistration = registrations.length > 0 ? await listPerRegistrationServiceIds() : [];
  return NextResponse.json({ items, gstFrequency, registrations, perRegistration, client: client ? { id: client.id, business_name: client.business_name, pan: client.pan } : null });
}
