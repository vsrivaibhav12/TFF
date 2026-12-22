import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth/require-role';
import { canOpenClients } from '@/lib/auth/client-access';
import { requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import { getClientById } from '@/lib/repositories/clients';
import { loadClientOverview } from '@/lib/services/client-overview-service';
import { parseParams, IdParamSchema } from '@/lib/validation/params';
import BackButton from '@/components/sophistication/back-button';
import ClientPage from '@/components/clients/client-page';

export const dynamic = 'force-dynamic';

export default async function ClientDetailPage({ params: paramsPromise, rolePrefix }: { params: Promise<{ id: string }>; rolePrefix: string }) {
  const params = await paramsPromise;
  const { id } = parseParams(params, IdParamSchema);
  const me = await requireRole(['admin', 'team']);
  if (!(await canOpenClients(me))) await requireCapabilityOrRedirect(me, 'clients.read.all');
  if (!(await getClientById(id))) notFound();
  const data = await loadClientOverview(me, id);
  return (
    <div className="space-y-4">
      <BackButton href={`${rolePrefix}/clients`} label="Clients" />
      <ClientPage data={data} />
    </div>
  );
}
