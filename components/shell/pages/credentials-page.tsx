import { DataList } from '@/components/list/DataList';
import { requireRole } from '@/lib/auth/require-role';
import { hasCapability, requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import Link from 'next/link';
import { listCredentials } from '@/lib/repositories/credentials';
import { listAccessibleClients } from '@/lib/repositories/clients';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import CredentialDialog from '@/components/credentials/credential-dialog';
import CredentialReveal from '@/components/credentials/credential-reveal';
import { ExternalLink, Upload } from 'lucide-react';
import EmptyState from '@/components/sophistication/empty-state';
import FilterBar from '@/components/sophistication/filter-bar';

interface Props {
  searchParams: Promise<{ query?: string }>;
}

export default async function CredentialsPage({ searchParams: searchParamsPromise }: Props) {
  const searchParams = await searchParamsPromise;
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, 'credentials.view');
  const [items, clients, canManage] = await Promise.all([listCredentials(), listAccessibleClients(), hasCapability(me, 'credentials.manage')]);

  let filteredItems = items;
  if (searchParams.query) {
    const q = searchParams.query.toLowerCase();
    filteredItems = items.filter((c: any) =>
      c.portal_name.toLowerCase().includes(q) ||
      (c.username ?? '').toLowerCase().includes(q) ||
      (c.clients?.business_name ?? '').toLowerCase().includes(q)
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Credentials vault"
        subtitle="Encrypted (AES-GCM). Every reveal is audited."
        actions={
          <>
            {canManage && <Button variant="outline" asChild><Link href={`/${me.role}/credentials/import`}><Upload className="h-4 w-4" /> Import</Link></Button>}
            <CredentialDialog clients={clients as any}><Button data-testid="cred-new">New credential</Button></CredentialDialog>
          </>
        }
      />
      <FilterBar inputs={[{ key: 'query', placeholder: 'Search portals, users, or clients...' }]} />
      {filteredItems.length === 0 ? (
        <EmptyState
          title="No credentials yet"
          body="Add a portal login to start tracking firm-wide access. Every reveal is audited."
          variant="key"
        />
      ) : (
        <DataList id="credentials" label="Credentials" noun={{ one: 'login', many: 'logins' }} fileName="credentials-export" actionsWidth={170}
          start={{ sort: { columnId: 'client', dir: 'asc' }, density: 'comfortable' }}
          columns={[
            { id: 'client', label: 'Client', kind: 'text', width: 230, fixed: true, grow: true },
            { id: 'portal', label: 'Portal', kind: 'text', width: 170, grow: true },
            { id: 'username', label: 'Username', kind: 'reference', width: 180 },
            { id: 'used', label: 'Last used', kind: 'date', width: 110 },
            { id: 'status', label: 'Status', kind: 'text', width: 100 },
          ]}
          rows={filteredItems.map((c: any) => ({
            id: c.id as string,
            values: { client: c.clients?.business_name ?? null, portal: c.portal_name, username: c.username, used: c.last_used_date?.slice(0, 10) ?? null, status: c.is_active ? 'Active' : 'Inactive' },
            cells: {
              portal: <span className="flex items-center gap-1"><span className="truncate">{c.portal_name}</span>{c.portal_url && <Link href={c.portal_url} target="_blank" aria-label={`Open ${c.portal_name}`} className="text-slate-500 hover:text-[#0D9488]"><ExternalLink className="h-3 w-3" /></Link>}</span>,
              used: c.last_used_date ? undefined : <span className="text-slate-500">Never</span>,
              status: <Badge variant={c.is_active ? 'success' : 'outline'}>{c.is_active ? 'Active' : 'Inactive'}</Badge>,
            },
            actions: <span className="flex items-center gap-3"><CredentialReveal id={c.id} /><CredentialDialog clients={clients as any} initial={c}><button className="text-xs font-medium text-[#0D9488] hover:underline">Edit</button></CredentialDialog></span>,
          }))} />
      )}
    </div>
  );
}
