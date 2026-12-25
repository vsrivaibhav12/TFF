import { DataList } from '@/components/list/DataList';
import { requireRole } from '@/lib/auth/require-role';
import Link from 'next/link';
import { Upload } from 'lucide-react';
import { hasCapability, requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import { listDscRecords } from '@/lib/repositories/dsc';
import { listAccessibleClients } from '@/lib/repositories/clients';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import DscDialog from '@/components/dsc/dsc-dialog';
import EmptyState from '@/components/sophistication/empty-state';
import { formatDateIST } from '@/lib/utils';
import { differenceInDays, parseISO } from 'date-fns';

import FilterBar from '@/components/sophistication/filter-bar';
import { ViewTabs } from '@/components/ui/view-tabs';

interface Props {
  searchParams: Promise<{ query?: string; v?: string }>;
}

export default async function DscPage({ searchParams: searchParamsPromise }: Props) {
  const searchParams = await searchParamsPromise;
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, 'dsc.view');
  const [items, clients, canManage] = await Promise.all([listDscRecords(), listAccessibleClients(), hasCapability(me, 'dsc.manage')]);
  const today = new Date();

  let filteredItems = items;
  if (searchParams.query) {
    const q = searchParams.query.toLowerCase();
    filteredItems = items.filter((d: any) =>
      d.holder_name?.toLowerCase().includes(q) ||
      (d.clients?.business_name ?? '').toLowerCase().includes(q)
    );
  }

  // Views: expiring within 30 days, expired, or everything. Counts follow the search.
  const daysTo = (d: any) => (d.expiry_date ? differenceInDays(parseISO(d.expiry_date), today) : null);
  const counts = {
    all: filteredItems.length,
    soon: filteredItems.filter((d: any) => { const n = daysTo(d); return n !== null && n >= 0 && n <= 30; }).length,
    expired: filteredItems.filter((d: any) => { const n = daysTo(d); return n !== null && n < 0; }).length,
  };
  const view = searchParams.v === 'soon' || searchParams.v === 'expired' ? searchParams.v : 'all';
  if (view === 'soon') filteredItems = filteredItems.filter((d: any) => { const n = daysTo(d); return n !== null && n >= 0 && n <= 30; });
  if (view === 'expired') filteredItems = filteredItems.filter((d: any) => { const n = daysTo(d); return n !== null && n < 0; });
  const tabHref = (v: string) => {
    const qs = new URLSearchParams();
    if (searchParams.query) qs.set('query', searchParams.query);
    if (v !== 'all') qs.set('v', v);
    const s = qs.toString();
    return s ? `?${s}` : '?';
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="DSC vault"
        subtitle="Digital signature certificates across the firm. Alerts fire 30 days before expiry."
        actions={
          <>
            {canManage && <Button variant="outline" asChild><Link href={`/${me.role}/dsc/import`}><Upload className="h-4 w-4" /> Import</Link></Button>}
            <DscDialog clients={clients as any}><Button data-testid="dsc-new">New DSC</Button></DscDialog>
          </>
        }
      />

      <ViewTabs
        label="DSC views"
        tabs={[
          { key: 'all', label: 'All certificates', count: counts.all, href: tabHref('all'), active: view === 'all' },
          { key: 'soon', label: 'Expiring in 30 days', count: counts.soon, href: tabHref('soon'), active: view === 'soon', tone: 'warning' },
          { key: 'expired', label: 'Expired', count: counts.expired, href: tabHref('expired'), active: view === 'expired', tone: 'danger' },
        ]}
      />

      <FilterBar inputs={[{ key: 'query', placeholder: 'Search holder or client...' }]} />

      {filteredItems.length === 0 ? (
        <EmptyState
          title={view === 'all' && !searchParams.query ? 'No DSCs registered' : 'No certificates match'}
          body={view === 'all' && !searchParams.query ? 'Add the first digital signature certificate to start tracking expiries.' : 'Try another view or clear the search.'}
          variant="key"
        />
      ) : (
        <DataList id="dsc" label="DSC" noun={{ one: 'certificate', many: 'certificates' }} fileName="dsc-export" actionsWidth={60}
          start={{ sort: { columnId: 'expiry', dir: 'asc' } }}
          columns={[
            { id: 'client', label: 'Client', kind: 'text', width: 230, fixed: true, grow: true },
            { id: 'holder', label: 'Holder', kind: 'text', width: 180, grow: true },
            { id: 'class', label: 'Class', kind: 'text', width: 100 },
            { id: 'type', label: 'Type', kind: 'text', width: 110 },
            { id: 'expiry', label: 'Expiry', kind: 'date', width: 185 },
            { id: 'days', label: 'Days left', kind: 'amount', width: 100, off: true, hint: 'days' },
            { id: 'status', label: 'Status', kind: 'text', width: 95 },
          ]}
          rows={filteredItems.map((d: any) => {
            const days = daysTo(d);
            return {
              id: d.id as string,
              values: { client: d.clients?.business_name ?? null, holder: d.holder_name, class: d.dsc_class, type: d.dsc_type, expiry: d.expiry_date, days, status: d.status },
              cells: {
                expiry: d.expiry_date ? <span className="flex items-center gap-2">{formatDateIST(d.expiry_date)}{days !== null && <Badge variant={days < 0 ? 'danger' : days <= 30 ? 'warning' : 'success'}>{days < 0 ? `${Math.abs(days)}d ago` : `${days}d left`}</Badge>}</span> : undefined,
                status: <Badge variant={d.status === 'active' ? 'success' : 'outline'}>{d.status}</Badge>,
              },
              actions: <DscDialog clients={clients as any} initial={d}><button className="text-xs font-medium text-[#0D9488] hover:underline">Edit</button></DscDialog>,
            };
          })} />
      )}
    </div>
  );
}
