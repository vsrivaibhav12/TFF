'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { quickBillsUpdateAction, undoQuickBillsUpdateAction } from '@/lib/actions/billing';

export interface BillKeyLite { ledgerGuid: string; reference: string }
/** Bills per request, so a long selection never runs into the server's time limit. */
const CHUNK = 25;

/** Log one update on several bills together, with one Undo for all of them. Resolves to true when none failed. */
export function useLogBills() {
  const router = useRouter();
  const [progress, setProgress] = React.useState<string | null>(null);
  const [refreshing, startRefresh] = React.useTransition();
  const refresh = () => startRefresh(() => router.refresh());

  async function undo(done: BillKeyLite[]) {
    let undone = 0;
    for (let i = 0; i < done.length; i += CHUNK) {
      const r = await undoQuickBillsUpdateAction({ bills: done.slice(i, i + CHUNK) }).catch(() => null);
      if (r?.success) undone += r.data.undone;
    }
    if (undone === done.length) toast.success(`${undone} ${undone === 1 ? 'bill is back as it was' : 'bills are back as they were'}`);
    else toast.error(`${undone} of ${done.length} undone. Open the others to correct them`);
    refresh();
  }

  async function log(bills: BillKeyLite[], kind: 'sent' | 'followed_up', who?: string): Promise<boolean> {
    const done: BillKeyLite[] = [];
    let skipped = 0; let failed = 0;
    for (let i = 0; i < bills.length; i += CHUNK) {
      setProgress(`Saving ${Math.min(i + CHUNK, bills.length)} of ${bills.length}`);
      const part = bills.slice(i, i + CHUNK).map(({ ledgerGuid, reference }) => ({ ledgerGuid, reference }));
      const r = await quickBillsUpdateAction({ bills: part, kind }).catch(() => null);
      if (r?.success) { done.push(...r.data.done); skipped += r.data.skipped; failed += r.data.failed; } else failed += part.length;
    }
    setProgress(null);
    const rest = [skipped && `${skipped} already logged today`, failed && `${failed} could not be saved`].filter(Boolean).join(', ');
    const what = kind === 'sent' ? 'logged as sent' : 'followed up';
    if (done.length > 0) {
      toast.success(`${who ? `${who}: ` : ''}${done.length} ${done.length === 1 ? 'bill' : 'bills'} ${what}`, { description: rest || 'The next follow-up is planned', duration: 12000, action: { label: 'Undo', onClick: () => void undo(done) } });
    } else toast.error(rest ? `Nothing changed: ${rest}` : 'Nothing changed');
    refresh();
    return failed === 0;
  }
  return { log, progress, busy: progress !== null || refreshing };
}
