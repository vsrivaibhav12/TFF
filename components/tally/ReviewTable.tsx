'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ClientSearchCombobox } from '@/components/clients/client-search-combobox';
import {
  acceptGroupAction, acceptNameAction, archiveClientsAction, createClientFromLedgerAction, ignoreLedgerAction,
  linkLedgerAction, setNotBilledReasonAction, unlinkLedgerAction,
} from '@/lib/actions/tally-sync';
import type { ActionResult } from '@/lib/actions/result';
import type { ReviewRow, ReviewTab } from '@/lib/services/tally-match';

const PAGE = 50;

const REASONS: Array<{ value: string; label: string }> = [
  { value: 'new_client', label: 'New client' },
  { value: 'not_billed_yet', label: 'Not billed yet' },
  { value: 'dormant', label: 'Dormant' },
  { value: 'other', label: 'Other' },
];

const EMPTY: Record<ReviewTab, string> = {
  name_differs: 'No name differences. Every linked client already uses the Tally name.',
  group_differs: 'No group differences.',
  ready_to_link: 'Nothing is waiting to be linked.',
  needs_decision: 'No shared PANs need a decision.',
  tally_only: 'Every Tally ledger with a PAN has a client.',
  no_pan: 'Everything here has a PAN.',
  not_in_tally: 'Every client has a Tally ledger.',
  ledger_missing: 'No linked ledger has gone missing.',
  in_sync: 'Nothing is in sync yet.',
};

/** A ledger with the PAN of a client becomes a client of its own only once it is confirmed to be another business. */
function NewClientButton({ ledger, others, pending, create }: { ledger: { name: string }; others: string[]; pending: boolean; create: (separateBusiness: boolean) => void }) {
  const [asking, setAsking] = React.useState(false);
  return (
    <>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => (others.length > 0 ? setAsking(true) : create(false))}>New client</Button>
      <ConfirmDialog
        open={asking} onOpenChange={setAsking} title="Is this a separate business?" confirmText="Yes, separate business"
        description={`${others.join(', ')} already ${others.length === 1 ? 'uses' : 'use'} this PAN. Create ${ledger.name} as its own client only if it is a different business. Income tax is filed once for a PAN, so link it to one of them.`}
        onConfirm={() => { setAsking(false); create(true); }}
      />
    </>
  );
}

function useRun() {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  async function run(fn: () => Promise<ActionResult<unknown>>, done: string) {
    setPending(true);
    try {
      const r = await fn();
      if (r.success) toast.success(done);
      else if (r.code === 'STALE') toast.error('Tally changed since this page loaded. Refresh and review again.');
      else toast.error(r.error);
    } finally {
      setPending(false);
      router.refresh();
    }
  }
  return { run, pending };
}

function LinkPicker({ ledgerGuid, label = 'Link' }: { ledgerGuid: string; label?: string }) {
  const { run, pending } = useRun();
  const [clientId, setClientId] = React.useState('');
  return (
    <div className="flex items-center gap-2">
      <div className="w-56">
        <ClientSearchCombobox async value={clientId} onChange={setClientId} placeholder="Choose client" />
      </div>
      <Button size="sm" variant="outline" disabled={!clientId || pending}
        onClick={() => run(() => linkLedgerAction({ clientId, ledgerGuid }), 'Linked')}>{label}</Button>
    </div>
  );
}

function RowActions({ row }: { row: ReviewRow }) {
  const { run, pending } = useRun();
  const ledger = row.ledgers[0];
  const client = row.clients[0];

  switch (row.tab) {
    case 'name_differs':
      return <Button size="sm" disabled={pending}
        onClick={() => run(() => acceptNameAction({ clientId: client.id, ledgerGuid: ledger.guid, expectedTallyName: ledger.name }), 'Name updated')}>Accept Tally name</Button>;
    case 'group_differs':
      return <Button size="sm" disabled={pending}
        onClick={() => run(() => acceptGroupAction({ clientId: client.id, ledgerGuid: ledger.guid, expectedGroupName: ledger.groupName ?? '' }), 'Group updated')}>Accept Tally group</Button>;
    case 'ready_to_link':
      return <Button size="sm" disabled={pending}
        onClick={() => run(() => linkLedgerAction({ clientId: client.id, ledgerGuid: ledger.guid }), 'Linked')}>Link</Button>;
    case 'needs_decision':
      return (
        <div className="space-y-2">
          {row.ledgers.map((l) => (
            <div key={l.guid} className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500 max-w-[12rem] truncate">{l.name}</span>
              {row.clients.map((c) => (
                <Button key={c.id} size="sm" variant="outline" disabled={pending}
                  onClick={() => run(() => linkLedgerAction({ clientId: c.id, ledgerGuid: l.guid }), 'Linked')}>
                  Link to {c.name.length > 22 ? `${c.name.slice(0, 22)}...` : c.name}
                </Button>
              ))}
              <NewClientButton ledger={l} others={row.clients.map((c) => c.name)} pending={pending} create={(separateBusiness) => run(() => createClientFromLedgerAction({ ledgerGuid: l.guid, separateBusiness }), 'Client created')} />
              <Button size="sm" variant="ghost" disabled={pending}
                onClick={() => run(() => ignoreLedgerAction({ ledgerGuid: l.guid, reason: 'Ignored during review' }), 'Ledger ignored')}>Ignore</Button>
            </div>
          ))}
        </div>
      );
    case 'tally_only':
      return (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={pending}
            onClick={() => run(() => createClientFromLedgerAction({ ledgerGuid: ledger.guid }), 'Client created')}>Create client</Button>
          <LinkPicker ledgerGuid={ledger.guid} />
          <Button size="sm" variant="ghost" disabled={pending}
            onClick={() => run(() => ignoreLedgerAction({ ledgerGuid: ledger.guid, reason: 'Ignored during review' }), 'Ledger ignored')}>Ignore</Button>
        </div>
      );
    case 'no_pan':
      if (!ledger && client) return <Link className="text-sm text-teal-700 hover:text-teal-800" href={`/admin/clients/${client.id}`}>Open client to add a PAN</Link>;
      return (
        <div className="flex flex-wrap items-center gap-2">
          <LinkPicker ledgerGuid={ledger.guid} />
          <Button size="sm" variant="ghost" disabled={pending}
            onClick={() => run(() => ignoreLedgerAction({ ledgerGuid: ledger.guid, reason: 'Ignored during review' }), 'Ledger ignored')}>Ignore</Button>
        </div>
      );
    case 'not_in_tally':
      return (
        <Select
          value={client.notBilledReason ?? 'none'}
          onValueChange={(v) => run(() => setNotBilledReasonAction({ clientId: client.id, reason: v === 'none' ? null : v }), 'Reason saved')}
          disabled={pending}
        >
          <SelectTrigger className="h-8 w-44"><SelectValue placeholder="Reason" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">No reason</SelectItem>
            {REASONS.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
          </SelectContent>
        </Select>
      );
    case 'ledger_missing':
      return (
        <div className="flex flex-wrap items-center gap-2">
          <LinkPicker ledgerGuid={ledger.guid} label="Relink" />
          <Button size="sm" variant="ghost" disabled={pending}
            onClick={() => run(() => unlinkLedgerAction({ ledgerGuid: ledger.guid }), 'Unlinked')}>Unlink</Button>
        </div>
      );
    case 'in_sync':
      return <span className="text-xs text-slate-500">Synced</span>;
  }
}

export function ReviewTable({ tab, rows }: { tab: ReviewTab; rows: ReviewRow[] }) {
  const { run, pending } = useRun();
  const [filter, setFilter] = React.useState('');
  const [shown, setShown] = React.useState(PAGE);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [confirmArchive, setConfirmArchive] = React.useState(false);

  const visible = React.useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => [...r.clients.map((c) => c.name), ...r.ledgers.map((l) => l.name), r.ledgers[0]?.pan ?? '', r.clients[0]?.pan ?? '']
      .some((s) => s.toLowerCase().includes(q)));
  }, [rows, filter]);

  const archivable = visible.filter((r) => r.tab === 'not_in_tally' && r.detail === 'no_tasks');
  const selectedNames = archivable.filter((r) => selected.has(r.clients[0].id)).map((r) => r.clients[0].name);

  if (rows.length === 0) return <p className="py-10 text-center text-sm text-slate-500">{EMPTY[tab]}</p>;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Input className="h-9 w-64" placeholder="Search name or PAN" value={filter} onChange={(e) => { setFilter(e.target.value); setShown(PAGE); }} />
        <span className="text-xs text-slate-500">{visible.length} of {rows.length}</span>
        {tab === 'not_in_tally' && archivable.length > 0 && (
          <>
            <Button size="sm" variant="outline" onClick={() => setSelected(new Set(archivable.map((r) => r.clients[0].id)))}>Select clients with no tasks ({archivable.length})</Button>
            <Button size="sm" disabled={selected.size === 0 || pending} onClick={() => setConfirmArchive(true)}>Archive selected ({selected.size})</Button>
          </>
        )}
      </div>

      <div className="tff-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              {tab === 'not_in_tally' && <th className="w-8 px-3 py-2" />}
              <th className="px-3 py-2 font-medium">TFF client</th>
              <th className="px-3 py-2 font-medium">Tally ledger</th>
              <th className="px-3 py-2 font-medium">PAN</th>
              <th className="px-3 py-2 font-medium">TFF group</th>
              <th className="px-3 py-2 font-medium">Tally group</th>
              <th className="px-3 py-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {visible.slice(0, shown).map((r) => (
              <tr key={r.key} className="border-t border-slate-100 align-top">
                {tab === 'not_in_tally' && (
                  <td className="px-3 py-2">
                    {r.detail === 'no_tasks' && (
                      <Checkbox
                        checked={selected.has(r.clients[0].id)}
                        onCheckedChange={(v) => setSelected((prev) => { const n = new Set(prev); if (v) n.add(r.clients[0].id); else n.delete(r.clients[0].id); return n; })}
                        aria-label={`Select ${r.clients[0].name}`}
                      />
                    )}
                  </td>
                )}
                <td className="px-3 py-2 text-slate-900">
                  {r.clients.length ? r.clients.map((c) => <div key={c.id}>{c.name}{tab === 'not_in_tally' && <span className="ml-2 text-xs text-slate-500">{c.taskCount} tasks</span>}</div>) : <span className="text-slate-400">None</span>}
                </td>
                <td className="px-3 py-2 text-slate-900">
                  {r.ledgers.length ? r.ledgers.map((l) => <div key={l.guid}>{l.name}</div>) : <span className="text-slate-400">None</span>}
                </td>
                <td className="px-3 py-2 font-mono text-xs text-slate-500">{r.ledgers[0]?.pan ?? r.clients[0]?.pan ?? 'None'}</td>
                <td className="px-3 py-2 text-slate-500">{r.clients[0]?.groupName ?? 'None'}</td>
                <td className="px-3 py-2 text-slate-500">{r.ledgers[0]?.groupName ?? 'None'}</td>
                <td className="px-3 py-2"><RowActions row={r} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {visible.length > shown && (
        <Button variant="outline" size="sm" onClick={() => setShown((n) => n + PAGE)}>Show more</Button>
      )}

      <ConfirmDialog
        open={confirmArchive}
        onOpenChange={setConfirmArchive}
        title={`Archive ${selected.size} clients`}
        description={`These clients have no tasks and no Tally ledger: ${selectedNames.slice(0, 8).join(', ')}${selectedNames.length > 8 ? ` and ${selectedNames.length - 8} more` : ''}. They are archived, not deleted.`}
        confirmText="Archive clients"
        onConfirm={() => run(() => archiveClientsAction({ clientIds: [...selected] }), 'Clients archived').then(() => setSelected(new Set()))}
      />
    </div>
  );
}
