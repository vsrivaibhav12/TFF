'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { RefreshCw, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { syncTallySnapshotAction, uploadTallySnapshotAction } from '@/lib/actions/tally-sync';
import { snapshotFromConnectorFile, type TallySnapshot } from '@/lib/services/tally-snapshot';
import { fetchSnapshotFromConnector, ConnectorError } from '@/lib/services/tally-connector-client';

/**
 * Reads a snapshot file made from the Tally connector's group and ledger records.
 * On the first upload the reviewer confirms, in a dialog on the page, which Tally company this portal follows.
 */
export function SnapshotUpload({ needsConfirm }: { needsConfirm: boolean }) {
  const router = useRouter();
  const input = React.useRef<HTMLInputElement>(null);
  const [pending, setPending] = React.useState(false);
  const [awaiting, setAwaiting] = React.useState<{ snapshot: TallySnapshot; source: 'upload' | 'live' } | null>(null);

  async function send(snapshot: TallySnapshot, confirmedCompany: string | undefined, source: 'upload' | 'live') {
    setPending(true);
    try {
      const result = await (source === 'live' ? syncTallySnapshotAction : uploadTallySnapshotAction)({ snapshot, confirmedCompany });
      if (!result.success) { toast.error(result.error); return; }
      const d = result.data;
      toast.success(`Loaded ${d.ledgers} ledgers, ${d.groups} groups, ${d.billsStored} pending bills and ${d.invoicesStored} invoices`);
      if (d.casesClosed > 0) toast.message(`${d.casesClosed} follow-up cases closed because the clients have paid`);
      if (d.billsDeleteSkippedReason) toast.message(d.billsDeleteSkippedReason);
      if (d.invoicesDeleteSkippedReason) toast.message(d.invoicesDeleteSkippedReason);
      if (d.missingSkippedReason) toast.message(`Missing ledgers were not checked. ${d.missingSkippedReason}`);
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  async function onFile(file: File) {
    let raw: unknown;
    try { raw = JSON.parse(await file.text()); } catch { toast.error('That file is not valid JSON'); return; }
    const converted = snapshotFromConnectorFile(raw);
    if (!converted.ok) { toast.error(converted.error); return; }
    if (needsConfirm) setAwaiting({ snapshot: converted.snapshot, source: 'upload' });
    else await send(converted.snapshot, undefined, 'upload');
  }

  /** Sync now: read the connector on this computer, then hand the result to the server like an upload. */
  async function syncNow() {
    setPending(true);
    let snapshot: TallySnapshot;
    try {
      snapshot = await fetchSnapshotFromConnector();
    } catch (e) {
      toast.error(e instanceof ConnectorError ? e.message : 'Could not read from the Tally connector');
      setPending(false);
      return;
    }
    setPending(false);
    if (needsConfirm) setAwaiting({ snapshot, source: 'live' });
    else await send(snapshot, undefined, 'live');
  }

  return (
    <div className="flex flex-col gap-1 sm:items-end">
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onFile(f);
          e.target.value = '';
        }}
      />
      <div className="flex gap-2">
        <Button onClick={syncNow} disabled={pending}>
          <RefreshCw className="mr-2 h-4 w-4" />
          {pending ? 'Working' : 'Sync now'}
        </Button>
        <Button variant="outline" onClick={() => input.current?.click()} disabled={pending}>
          <Upload className="mr-2 h-4 w-4" />
          Upload snapshot
        </Button>
      </div>
      <p className="max-w-xs text-xs sm:text-right text-slate-500">
        Sync now reads Tally through the connector on this computer. Or upload a JSON file with company, complete,
        groups and ledgers, where each group and ledger carries its tallyGuid from the connector.
      </p>

      <ConfirmDialog
        open={awaiting !== null}
        onOpenChange={(o) => { if (!o) setAwaiting(null); }}
        title="Confirm the Tally company"
        description={`Use ${awaiting?.snapshot.company ?? ''} as the Tally company for this portal? Later snapshots for any other company will be refused.`}
        confirmText="Use this company"
        isDestructive={false}
        onConfirm={() => { const a = awaiting; setAwaiting(null); if (a) void send(a.snapshot, a.snapshot.company, a.source); }}
      />
    </div>
  );
}
