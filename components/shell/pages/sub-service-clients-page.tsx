import { notFound } from 'next/navigation';
import { parseParams, IdParamSchema } from '@/lib/validation/params';
import Link from 'next/link';
import { DockLink } from '@/components/shell/dock-link';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import { createClient } from '@/lib/supabase/server';
import { listClientsBySubService } from '@/lib/repositories/services';
import { listAccessibleClients } from '@/lib/repositories/clients';
import { DataList } from '@/components/list/DataList';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ChevronLeft, Users, Briefcase } from 'lucide-react';

import LinkClientForm from '@/components/services/sub-services/[id]/clients/link-client-form';

interface Props {
  params: Promise<{ id: string }>;
  rolePrefix: string;
}

export default async function SubServiceClientsPage({ params: paramsPromise, rolePrefix }: Props) {
  const params = await paramsPromise;
  const { id } = parseParams(params, IdParamSchema);
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, 'services.manage');

  const sb = createClient();
  const { data: subService } = await sb
    .from('sub_services')
    .select('id, name, code, frequency, period_type, service_id, services!inner(name, code)')
    .eq('id', id)
    .eq('is_deleted', false)
    .maybeSingle();

  if (!subService) notFound();
  const serviceName = (subService as any).services?.name ?? (subService as any).services?.[0]?.name ?? 'Service';

  const [links, allClients] = await Promise.all([
    listClientsBySubService(id),
    listAccessibleClients({ limit: 5000 }),
  ]);

  const activeLinks = links.filter((l: any) => l.is_active !== false);

  return (
    <div className="space-y-8">
      <Link href={`${rolePrefix}/services`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ChevronLeft className="h-4 w-4" /> Services catalogue
      </Link>

      <PageHeader
        title={subService.name}
        subtitle={`${serviceName} › ${subService.code} · ${subService.frequency} · ${activeLinks.length} client${activeLinks.length !== 1 ? 's' : ''} linked`}
        actions={
          <>
            <Badge variant="outline" className="text-xs">{subService.frequency}</Badge>
            <LinkClientForm subServiceId={subService.id} allClients={allClients as any} linkedClientIds={activeLinks.map((l: any) => l.clients?.id).filter(Boolean)} />
          </>
        }
      />

      {activeLinks.length === 0 ? (
        <div className="tff-card p-8 text-center">
          <Users className="h-8 w-8 text-slate-300 mx-auto mb-3" />
          <h3 className="font-semibold text-slate-900">No clients linked yet</h3>
          <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
            Link clients to this sub-service using the button above, or from the client's profile page.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-6">
            <DataList id="service-clients" label="Linked clients" noun={{ one: 'client', many: 'clients' }} search="Search clients" fileName="linked-clients"
              columns={[
                { id: 'client', label: 'Client', kind: 'text', width: 220, fixed: true, grow: true },
                { id: 'pan', label: 'PAN', kind: 'reference', width: 120 },
                { id: 'gstin', label: 'GSTIN', kind: 'reference', width: 160 },
                { id: 'city', label: 'City', kind: 'text', width: 110 },
              ]}
              rows={activeLinks.map((link: any) => {
                const client = link.clients;
                return {
                  id: link.id, values: { client: client.business_name, pan: client.pan ?? null, gstin: client.gstin ?? null, city: client.city ?? null },
                  cells: { client: <DockLink item={{ type: 'client', id: client.id }} href={`${rolePrefix}/clients/${client.id}`} className="block truncate font-medium text-slate-900 hover:text-teal-700">{client.business_name}</DockLink> },
                };
              })} />
          </div>

          <aside className="space-y-4">
            <div className="tff-card p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Briefcase className="h-4 w-4 text-teal-600" />
                <h3 className="font-semibold text-sm">Bulk create tasks</h3>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Use the new 4-step Task Wizard to easily create tasks for all these linked clients in one go, complete with assignee mapping and template selection.
              </p>
              <Link href={`${rolePrefix}/tasks/bulk-create?sub_service_id=${subService.id}`} className="w-full flex">
                <Button className="w-full">
                  Launch Task Wizard
                </Button>
              </Link>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
