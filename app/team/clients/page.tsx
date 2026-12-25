import { listClientGroups } from '@/lib/repositories/clients';
import { requireRole } from '@/lib/auth/require-role';
import { hasCapabilities } from '@/lib/auth/capabilities-cache';
import NewClientDialog from '@/components/clients/new-client-dialog';
import { Button } from '@/components/ui/button';
import { FullExport } from '@/components/reports/full-export';
import { ListOrSheet } from '@/components/list/ListOrSheet';
import { loadClientList } from '@/lib/services/client-list';
import EmptyState from '@/components/sophistication/empty-state';
import FilterBar from '@/components/sophistication/filter-bar';
import ClientsTableClient from '@/components/clients/clients-table-client';
import { PullToRefreshWrapper } from '@/components/ui/pull-to-refresh-wrapper';


export default async function TeamClientsList({ searchParams: searchParamsPromise }: { searchParams: Promise<{ group?: string; city?: string; q?: string}> }) {
  const searchParams = await searchParamsPromise;
  const me = await requireRole(['admin', 'team']);

  const caps = await hasCapabilities(me, ['clients.create', 'services.assign', 'clients.delete', 'clients.read.all', 'clients.edit']);
  const canSheet = me.role === 'admin' || caps.has('clients.read.all') || caps.has('clients.edit');
  const canCreate = me.role === 'admin' || caps.has('clients.create');
  const canDelete = me.role === 'admin' || caps.has('clients.delete');

  const [clients, groups] = await Promise.all([loadClientList({ groupId: searchParams.group, city: searchParams.city }), listClientGroups()]);

  return (
    <PullToRefreshWrapper>
      <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="tff-page-title">My clients</h1>
          <p className="tff-page-subtitle">{clients.length} client{clients.length !== 1 ? 's' : ''} assigned to you</p>
        </div>
        <div className="flex gap-2">
          <FullExport source={{ kind: 'clients', filters: { group: searchParams.group, city: searchParams.city } }} label="clients" filename="clients" total={clients.length} />
          {canCreate && (
            <Button asChild>
              <NewClientDialog groups={groups} />
            </Button>
          )}
        </div>
      </div>

      <FilterBar
        selects={[
          { key: 'group', placeholder: 'All groups', options: groups.map((g) => ({ value: g.id, label: g.name })) },
        ]}
        inputs={[
          { key: 'city', placeholder: 'City', type: 'text' },
        ]}
      />

      {clients.length === 0 ? (
        <EmptyState
          title="No clients found"
          body="Try adjusting your filters or ask an admin to assign you to a client."
          variant="clients"
        />
      ) : (
        <ClientsTableClient base="/team" clients={clients} groups={groups} search={searchParams.q} canDelete={canDelete} leading={canSheet ? <ListOrSheet base="/team/clients" now="list" /> : undefined} />
      )}
      </div>
    </PullToRefreshWrapper>
  );
}
