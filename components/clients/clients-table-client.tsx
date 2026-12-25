'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Mail, MapPin, Phone, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import BulkAssignSubService from '@/components/clients/bulk-assign-subservice';
import { ClientHoverCard } from '@/components/clients/client-hover-card';
import { DataList, type ListRow } from '@/components/list/DataList';
import { DockLink } from '@/components/shell/dock-link';
import BulkActionsBar from '@/components/sophistication/bulk-actions-bar';
import { EditableCell } from '@/components/tasks/editable-cell';
import { Pill } from '@/components/ui/pill';
import { useConfirm } from '@/components/ui/use-confirm';
import { bulkDeleteClients, updateClient } from '@/lib/actions/clients';
import type { ListColumn, ListStart } from '@/lib/services/list-layout';
import { useDockActions, useDockState } from '@/lib/state/dock-state';

export interface ListClient {
  id: string; business_name: string; pan: string | null; gstin: string | null; city: string | null; category?: string | null;
  primary_contact_person: string | null; primary_contact_email: string | null; primary_contact_phone: string | null;
  group_id: string | null; group_name: string | null; engagements: number; compliance: { open: number; overdue: number }; tally_synced?: boolean;
}
type Row = ListRow & { client: ListClient };

const NOUN = { one: 'client', many: 'clients' };
const START: ListStart = { sort: { columnId: 'name', dir: 'asc' }, density: 'comfortable' };
const HEIGHTS = { compact: 46, comfortable: 56 };
const NO_GROUP = '__none__';
const HEALTH = [{ value: 'overdue', label: 'Overdue' }, { value: 'open', label: 'Open work' }, { value: 'clear', label: 'Up to date' }];

/** The clients list of both workspaces: every client the person can see, so sorting and filtering cover all of them. */
export default function ClientsTableClient({ base, clients, search, leading, showBulkAssign = false, canDelete = false, tallyChecked = false, groups }: {
  base: '/admin' | '/team'; clients: ListClient[]; groups: { id: string; name: string }[]; leading?: React.ReactNode;
  /** What the search box starts with, for links that look a client up. */
  search?: string;
  showBulkAssign?: boolean; canDelete?: boolean;
  /** Tally was compared for this person, so a client that is not matched can be pointed out. */
  tallyChecked?: boolean;
}) {
  const router = useRouter();
  const { push } = useDockActions();
  const dock = useDockState();
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [ConfirmDialog, confirm] = useConfirm();

  const columns = React.useMemo((): ListColumn[] => [
    { id: 'name', label: 'Client', kind: 'text', width: 320, fixed: true, grow: true },
    { id: 'group', label: 'Group', kind: 'text', width: 180, grow: true },
    { id: 'health', label: 'Compliance', kind: 'choice', width: 130, options: HEALTH },
    { id: 'work', label: 'Services', kind: 'amount', width: 100, hint: 'services' },
    { id: 'city', label: 'City', kind: 'text', width: 120, off: true },
    { id: 'category', label: 'Category', kind: 'text', width: 120, off: true },
    { id: 'person', label: 'Contact', kind: 'text', width: 150, off: true },
    { id: 'phone', label: 'Phone', kind: 'reference', width: 130, off: true },
    { id: 'email', label: 'Email', kind: 'reference', width: 200, off: true },
    { id: 'pan', label: 'PAN', kind: 'reference', width: 120, off: true },
    { id: 'gstin', label: 'GSTIN', kind: 'reference', width: 170, off: true },
    ...(tallyChecked ? [{ id: 'tally', label: 'In Tally', kind: 'yesno' as const, width: 95, off: true }] : []),
  ], [tallyChecked]);

  const rows = React.useMemo(() => clients.map((c): Row => {
    const health = c.compliance.overdue > 0 ? 'overdue' : c.compliance.open > 0 ? 'open' : 'clear';
    return {
      id: c.id, client: c,
      values: {
        name: c.business_name, group: c.group_name, health, work: c.engagements, city: c.city, category: c.category ?? null, person: c.primary_contact_person,
        phone: c.primary_contact_phone, email: c.primary_contact_email, pan: c.pan, gstin: c.gstin, tally: c.tally_synced ? 'Yes' : 'No',
      },
      // The most overdue first, then the most open.
      sorts: { health: -(c.compliance.overdue * 10_000 + c.compliance.open) },
    };
  }), [clients]);
  const groupOptions = React.useMemo(() => [{ value: NO_GROUP, label: '—', color: 'outline' }, ...groups.map((g) => ({ value: g.id, label: g.name, color: 'outline' }))], [groups]);

  async function setGroup(id: string, to: string) {
    const r = await updateClient({ id, group_id: to === NO_GROUP ? '' : to }).catch(() => null);
    if (r?.success) { router.refresh(); return true; }
    toast.error(r?.error ?? 'Could not change the group');
    return false;
  }

  const cell = ({ client: c }: Row, col: string): React.ReactNode => {
    if (col === 'name') return (
      <div className="min-w-0">
        <ClientHoverCard clientId={c.id}><DockLink item={{ type: 'client', id: c.id }} label={c.business_name} href={`${base}/clients/${c.id}`} className="block truncate text-sm font-medium text-slate-900 hover:text-teal-700">{c.business_name}</DockLink></ClientHoverCard>
        <div className="flex items-center gap-2 truncate text-xs text-slate-500">
          {tallyChecked && !c.tally_synced && <span className="shrink-0 font-medium text-amber-700">Not matched in Tally</span>}
          {c.city && <span className="flex shrink-0 items-center gap-0.5"><MapPin className="h-3 w-3" aria-hidden="true" />{c.city}</span>}
          {c.primary_contact_phone && <span className="flex shrink-0 items-center gap-0.5"><Phone className="h-3 w-3" aria-hidden="true" />{c.primary_contact_phone}</span>}
          {c.primary_contact_email && <span className="flex min-w-0 items-center gap-0.5"><Mail className="h-3 w-3 shrink-0" aria-hidden="true" /><span className="truncate">{c.primary_contact_email}</span></span>}
        </div>
      </div>
    );
    if (col === 'group') return <EditableCell value={c.group_id ?? NO_GROUP} options={groupOptions} onSave={(v) => setGroup(c.id, v)} type="text" />;
    if (col === 'health') return c.compliance.overdue > 0 ? <Pill tone="bad">{c.compliance.overdue} overdue</Pill> : c.compliance.open > 0 ? <Pill tone="accent">{c.compliance.open} open</Pill> : <Pill tone="good">Up to date</Pill>;
    return undefined;
  };

  const top = dock[dock.length - 1];
  const ids = [...selected];
  return (
    <>
      <ConfirmDialog />
      <DataList<Row> key={search ?? ''} id={`${base.slice(1)}-clients`} label="Clients" noun={NOUN} columns={columns} rows={rows} start={START} heights={HEIGHTS} cell={cell} leading={leading}
        search="Search name, PAN, GSTIN or phone" searchFor={search} openId={top?.type === 'client' ? top.id : null}
        onRow={(e, r) => { if (!(e.target as HTMLElement).closest('a,button,input,label,[role=button],[role=combobox],[role=option]')) push({ type: 'client', id: r.id }); }}
        selected={canDelete || showBulkAssign ? selected : undefined} onSelect={setSelected}
        card={(r) => <div className="space-y-1.5">{cell(r, 'name')}<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">{cell(r, 'health')}{r.client.group_name}</div></div>} />
      {(canDelete || showBulkAssign) && (
        <BulkActionsBar ids={ids} onClear={() => setSelected(new Set())}
          actions={canDelete ? [{ type: 'button', label: 'Delete clients', icon: Trash2, variant: 'danger', onApply: async (which) => {
            if (!(await confirm({ title: 'Delete clients', description: `Delete ${which.length} ${which.length === 1 ? 'client' : 'clients'}?` }))) return { success: 0, failed: 0 };
            const r = await bulkDeleteClients({ clientIds: which });
            if (!r.success) throw new Error(r.error);
            router.refresh();
            return { success: which.length, failed: 0 };
          } }] : []}>
          {showBulkAssign && <BulkAssignSubService selectedClientIds={ids} onDone={() => setSelected(new Set())} />}
        </BulkActionsBar>
      )}
    </>
  );
}
