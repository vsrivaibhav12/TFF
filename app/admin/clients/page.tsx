import { requireRole } from '@/lib/auth/require-role';
import { requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import { hasCapabilities } from '@/lib/auth/capabilities-cache';
import Link from 'next/link';
import NewClientDialog from '@/components/clients/new-client-dialog';
import { listClientGroups, countAccessibleClients } from '@/lib/repositories/clients';
import { Button } from '@/components/ui/button';
import { Upload, Users } from 'lucide-react';
import { ListOrSheet } from '@/components/list/ListOrSheet';
import { loadClientList } from '@/lib/services/client-list';
import EmptyState from '@/components/sophistication/empty-state';
import FilterBar from '@/components/sophistication/filter-bar';
import ClientsTableClient from '@/components/clients/clients-table-client';
import { FullExport } from '@/components/reports/full-export';
import { listSyncInputs } from '@/lib/repositories/tally-sync';
import { syncedClientIds, formatSyncSummary } from '@/lib/services/tally-match';


export default async function AdminClientsList({ searchParams: searchParamsPromise }: { searchParams: Promise<{ group?: string; city?: string; q?: string}> }) {
  const searchParams = await searchParamsPromise;
  const me = await requireRole('admin');
  await requireCapabilityOrRedirect(me, 'clients.read.all');

  const caps = await hasCapabilities(me, ['services.assign', 'clients.delete']);
  const canAssignServices = me.role === 'admin' || caps.has('services.assign');
  const canDelete = me.role === 'admin' || caps.has('clients.delete');

  const narrowed = !!(searchParams.group || searchParams.city);
  const [clients, groups, inputs, firmTotal] = await Promise.all([
    loadClientList({ groupId: searchParams.group, city: searchParams.city }),
    listClientGroups(),
    // Super admin only: which clients are linked to Tally with a matching name. If the Tally tables
    // are not there yet (migration not applied) or empty, the marker is simply not shown.
    me.is_prime_admin ? listSyncInputs().catch(() => null) : null,
    me.is_prime_admin && narrowed ? countAccessibleClients({}) : null,
  ]);

  const synced = inputs?.ledgers.length ? syncedClientIds({ ...inputs, clientGroups: [] }) : new Set<string>();
  const syncSummary = inputs?.ledgers.length ? formatSyncSummary(synced.size, firmTotal ?? clients.length) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="tff-page-title">Clients</h1>
          <p className="tff-page-subtitle">{clients.length.toLocaleString('en-IN')} client{clients.length !== 1 ? 's' : ''} in your firm&apos;s roster.{syncSummary ? ` ${syncSummary}.` : ''}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <FullExport source={{ kind: 'clients', filters: { group: searchParams.group, city: searchParams.city } }} label="clients" filename="clients" total={clients.length} />
          <Button variant="outline" asChild>
            <Link href="/admin/clients/groups"><Users className="h-4 w-4 mr-1" /> Groups</Link>
          </Button>
          <Button variant="outline" asChild data-testid="bulk-import-btn">
            <Link href="/admin/clients/import"><Upload className="h-4 w-4 mr-1" /> Bulk import</Link>
          </Button>
          <NewClientDialog groups={groups} />
        </div>
      </div>

      <FilterBar
        selects={[
          { key: 'group', placeholder: 'All groups', options: groups.map((g: any) => ({ value: g.id, label: g.name })) },
        ]}
        inputs={[
          { key: 'city', placeholder: 'City', type: 'text' },
        ]}
      />

      {clients.length === 0 ? (
        <EmptyState
          title="No clients found"
          body="Try adjusting your filters or onboard your first client."
          actionLabel="Create client"
          variant="clients"
        />
      ) : (
        <ClientsTableClient base="/admin" clients={clients.map((c) => ({ ...c, tally_synced: synced.has(c.id) }))} groups={groups} search={searchParams.q} tallyChecked={syncSummary !== null} showBulkAssign={canAssignServices} canDelete={canDelete} leading={<ListOrSheet base="/admin/clients" now="list" />} />
      )}
    </div>
  );
}
