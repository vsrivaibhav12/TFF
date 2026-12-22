'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { ReviewTable } from '@/components/tally/ReviewTable';
import { BulkPreviewDialog, type BulkRow } from '@/components/tally/BulkPreviewDialog';
import { SnapshotUpload } from '@/components/tally/SnapshotUpload';
import {
  acceptAllGroupsAction, acceptAllNamesAction, linkAllReadyAction,
  previewAcceptAllGroupsAction, previewAcceptAllNamesAction, previewLinkAllReadyAction,
} from '@/lib/actions/tally-sync';
import type { ActionResult } from '@/lib/actions/result';
import type { ReviewRow, ReviewTab } from '@/lib/services/tally-match';

// Each action call handles one chunk so it stays well inside the server time limit.
const BULK_CHUNK = 50;

const TABS: Array<{ tab: ReviewTab; label: string }> = [
  { tab: 'name_differs', label: 'Name differs' },
  { tab: 'group_differs', label: 'Group differs' },
  { tab: 'ready_to_link', label: 'Ready to link' },
  { tab: 'needs_decision', label: 'Needs a decision' },
  { tab: 'tally_only', label: 'Tally only' },
  { tab: 'no_pan', label: 'No PAN' },
  { tab: 'not_in_tally', label: 'Not in Tally' },
  { tab: 'ledger_missing', label: 'Ledger missing' },
  { tab: 'in_sync', label: 'In sync' },
];

type ChunkResult = { done: number; failed: { clientId: string; message: string }[] };

interface Bulk {
  title: string;
  description: string;
  beforeHead: string;
  afterHead: string;
  confirmLabel: string;
  doneLabel: string;
  rows: BulkRow[];
  /** Items for the action, parallel to rows. */
  items: unknown[];
  run: (chunk: unknown[]) => Promise<ActionResult<ChunkResult>>;
}

interface Props {
  rows: ReviewRow[];
  counts: Record<ReviewTab, number>;
  lastRun: { performedAt: string; company: string } | null;
  children?: React.ReactNode;
}

export function TallySyncScreen({ rows, counts, lastRun, children }: Props) {
  const router = useRouter();
  const first = TABS.find((t) => t.tab !== 'in_sync' && counts[t.tab] > 0)?.tab ?? 'name_differs';
  const [active, setActive] = React.useState<ReviewTab>(first);
  const [bulk, setBulk] = React.useState<Bulk | null>(null);
  const [busy, setBusy] = React.useState(false);

  const byTab = React.useMemo(() => {
    const m = new Map<ReviewTab, ReviewRow[]>();
    for (const r of rows) m.set(r.tab, [...(m.get(r.tab) ?? []), r]);
    return m;
  }, [rows]);

  async function openNames() {
    setBusy(true);
    const r = await previewAcceptAllNamesAction();
    setBusy(false);
    if (!r.success) { toast.error(r.error); return; }
    setBulk({
      title: `Rename ${r.data.length} ${r.data.length === 1 ? 'client' : 'clients'} to match Tally`,
      description: 'TFF will take the Tally name for each client below. The old name is saved in the audit log.',
      beforeHead: 'Current TFF name', afterHead: 'New name from Tally', confirmLabel: `Rename ${r.data.length}`, doneLabel: 'renamed',
      rows: r.data.map((p) => ({ key: p.clientId, before: p.oldName, after: p.newName })),
      items: r.data.map((p) => ({ clientId: p.clientId, ledgerGuid: p.ledgerGuid, expectedTallyName: p.newName })),
      run: (chunk) => acceptAllNamesAction({ items: chunk }),
    });
  }

  async function openLinks() {
    setBusy(true);
    const r = await previewLinkAllReadyAction();
    setBusy(false);
    if (!r.success) { toast.error(r.error); return; }
    setBulk({
      title: `Link ${r.data.length} clients to their Tally ledgers`,
      description: 'Each pair below shares a PAN and has no other candidate. Linking does not rename anything.',
      beforeHead: 'TFF client', afterHead: 'Tally ledger', confirmLabel: `Link ${r.data.length}`, doneLabel: 'linked',
      rows: r.data.map((p) => ({ key: p.clientId, before: p.clientName, after: p.ledgerName })),
      items: r.data.map((p) => ({ clientId: p.clientId, ledgerGuid: p.ledgerGuid })),
      run: (chunk) => linkAllReadyAction({ items: chunk }),
    });
  }

  async function openGroups() {
    setBusy(true);
    const r = await previewAcceptAllGroupsAction();
    setBusy(false);
    if (!r.success) { toast.error(r.error); return; }
    setBulk({
      title: `Move ${r.data.length} clients to their Tally groups`,
      description: 'TFF groups with the same name as a Tally group are reused. Missing groups are created. Old groups are left in place.',
      beforeHead: 'Current TFF group', afterHead: 'Group from Tally', confirmLabel: `Move ${r.data.length}`, doneLabel: 'moved',
      rows: r.data.map((p) => ({ key: p.clientId, before: `${p.clientName}: ${p.oldGroup}`, after: p.newGroup })),
      items: r.data.map((p) => ({ clientId: p.clientId, ledgerGuid: p.ledgerGuid, expectedGroupName: p.newGroup })),
      run: (chunk) => acceptAllGroupsAction({ items: chunk }),
    });
  }

  async function confirmBulk() {
    if (!bulk) return;
    setBusy(true);
    let done = 0;
    const failed: { clientId: string; message: string }[] = [];
    const toastId = toast.loading(`Working on 0 of ${bulk.items.length}`);
    for (let i = 0; i < bulk.items.length; i += BULK_CHUNK) {
      const r = await bulk.run(bulk.items.slice(i, i + BULK_CHUNK));
      if (!r.success) { toast.error(r.error, { id: toastId }); setBusy(false); router.refresh(); return; }
      done += r.data.done;
      failed.push(...r.data.failed);
      toast.loading(`Working on ${Math.min(i + BULK_CHUNK, bulk.items.length)} of ${bulk.items.length}`, { id: toastId });
    }
    setBusy(false);
    if (failed.length) toast.error(`${done} ${bulk.doneLabel}, ${failed.length} failed. Refresh and review the rest.`, { id: toastId });
    else toast.success(`${done} ${bulk.doneLabel}`, { id: toastId });
    setBulk(null);
    router.refresh();
  }

  const bulkButton: Partial<Record<ReviewTab, { label: string; open: () => void }>> = {
    ready_to_link: { label: 'Link all ready pairs', open: openLinks },
    name_differs: { label: 'Accept all Tally names', open: openNames },
    group_differs: { label: 'Accept all Tally groups', open: openGroups },
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="tff-page-title">Tally sync</h1>
          <p className="tff-page-subtitle">
            {lastRun
              ? `Last snapshot ${new Date(lastRun.performedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} from ${lastRun.company}.`
              : 'No snapshot loaded yet. Upload one to start the review.'}
          </p>
        </div>
        <SnapshotUpload needsConfirm={lastRun === null} />
      </div>

      {children}

      <Tabs value={active} onValueChange={(v) => setActive(v as ReviewTab)}>
        <TabsList className="flex-wrap h-auto">
          {TABS.map(({ tab, label }) => (
            <TabsTrigger key={tab} value={tab}>
              {label} <span className="ml-1.5 text-xs text-slate-500">{counts[tab]}</span>
            </TabsTrigger>
          ))}
        </TabsList>
        {TABS.map(({ tab }) => (
          <TabsContent key={tab} value={tab} className="pt-4">
            {bulkButton[tab] && counts[tab] > 0 && (
              <div className="mb-3">
                <Button variant="outline" onClick={bulkButton[tab]!.open} disabled={busy}>{bulkButton[tab]!.label}</Button>
              </div>
            )}
            <ReviewTable tab={tab} rows={byTab.get(tab) ?? []} />
          </TabsContent>
        ))}
      </Tabs>

      <BulkPreviewDialog
        open={bulk !== null}
        onOpenChange={(o) => { if (!o) setBulk(null); }}
        title={bulk?.title ?? ''}
        description={bulk?.description ?? ''}
        beforeHead={bulk?.beforeHead ?? ''}
        afterHead={bulk?.afterHead ?? ''}
        confirmLabel={bulk?.confirmLabel ?? ''}
        rows={bulk?.rows ?? []}
        pending={busy}
        onConfirm={confirmBulk}
      />
    </div>
  );
}
