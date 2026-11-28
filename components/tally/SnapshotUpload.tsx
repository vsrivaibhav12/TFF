'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { uploadTallySnapshotAction } from '@/lib/actions/tally-sync';
import { snapshotFromConnectorFile } from '@/lib/services/tally-snapshot';

/**
 * Reads a snapshot file made from the Tally connector's group and ledger records.
 * On the first upload the reviewer confirms which Tally company this portal follows.
 */
export function SnapshotUpload({ needsConfirm }: { needsConfirm: boolean }) {
  const router = useRouter();
  const input = React.useRef<HTMLInputElement>(null);
  const [pending, setPending] = React.useState(false);

  async function onFile(file: File) {
    setPending(true);
    try {
      let raw: unknown;
      try { raw = JSON.parse(await file.text()); } catch { toast.error('That file is not valid JSON'); return; }
      const converted = snapshotFromConnectorFile(raw);
      if (!converted.ok) { toast.error(converted.error); return; }
      const { snapshot } = converted;

      let confirmedCompany: string | undefined;
      if (needsConfirm) {
        const ok = window.confirm(`Use ${snapshot.company} as the Tally company for this portal? Later snapshots for any other company will be refused.`);
        if (!ok) return;
        confirmedCompany = snapshot.company;
      }

      const result = await uploadTallySnapshotAction({ snapshot, confirmedCompany });
      if (!result.success) { toast.error(result.error); return; }
      const d = result.data;
      toast.success(`Loaded ${d.ledgers} ledgers and ${d.groups} groups`);
      if (d.missingSkippedReason) toast.message(`Missing ledgers were not checked. ${d.missingSkippedReason}`);
      router.refresh();
    } finally {
      setPending(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); }}
      />
      <Button variant="outline" onClick={() => input.current?.click()} disabled={pending}>
        <Upload className="mr-2 h-4 w-4" />
        {pending ? 'Loading snapshot' : 'Upload snapshot'}
      </Button>
      <p className="max-w-xs text-right text-xs text-zinc-500">
        JSON file with company, complete, groups and ledgers, where each group and ledger carries its tallyGuid
        from the connector. Set complete to true only when both fetches finished cleanly.
      </p>
    </div>
  );
}
