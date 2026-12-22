'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { PhoneCall, Send, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { quickBillsUpdateAction, undoQuickBillsUpdateAction } from '@/lib/actions/billing';

export interface BillKeyLite { ledgerGuid: string; reference: string }
const keyOf = (b: BillKeyLite) => `${b.ledgerGuid}~${b.reference}`;
/** Bills per request, so a long selection never runs into the server's time limit. */
const CHUNK = 25;

const Ctx = React.createContext<{ picked: Set<string>; set: (next: Set<string>) => void; all: string[]; busy: boolean } | null>(null);

/** Tick bills in the list inside and update them together. Wraps server-rendered rows; put a BillTick in each. */
export function BulkBills({ bills, children }: { bills: BillKeyLite[]; children: React.ReactNode }) {
  const outer = React.useContext(Ctx);
  const router = useRouter();
  const [picked, set] = React.useState<Set<string>>(new Set());
  const [progress, setProgress] = React.useState<string | null>(null);
  const [refreshing, startRefresh] = React.useTransition();
  const busy = progress !== null || refreshing;
  const refresh = () => startRefresh(() => router.refresh());

  // Only what is on screen counts: a filter can take a ticked bill out of the list.
  const chosen = bills.filter((b) => picked.has(keyOf(b)));
  const value = React.useMemo(() => ({ picked, set, all: bills.map(keyOf), busy }), [picked, bills, busy]);

  async function undo(done: BillKeyLite[]) {
    let undone = 0;
    for (let i = 0; i < done.length; i += CHUNK) {
      const r = await undoQuickBillsUpdateAction({ bills: done.slice(i, i + CHUNK) }).catch(() => null);
      if (r?.success) undone += r.data.undone;
    }
    if (undone === done.length) toast.success(`${undone} ${undone === 1 ? 'bill is' : 'bills are'} back as they were`);
    else toast.error(`${undone} of ${done.length} undone. Open the others to correct them`);
    refresh();
  }

  async function log(kind: 'sent' | 'followed_up') {
    const done: BillKeyLite[] = [];
    let skipped = 0; let failed = 0;
    for (let i = 0; i < chosen.length; i += CHUNK) {
      setProgress(`Saving ${Math.min(i + CHUNK, chosen.length)} of ${chosen.length}`);
      const part = chosen.slice(i, i + CHUNK).map(({ ledgerGuid, reference }) => ({ ledgerGuid, reference }));
      const r = await quickBillsUpdateAction({ bills: part, kind }).catch(() => null);
      if (r?.success) { done.push(...r.data.done); skipped += r.data.skipped; failed += r.data.failed; } else failed += part.length;
    }
    setProgress(null);
    const rest = [skipped && `${skipped} already logged today`, failed && `${failed} could not be saved`].filter(Boolean).join(', ');
    const what = kind === 'sent' ? 'logged as sent' : 'followed up';
    if (done.length > 0) {
      toast.success(`${done.length} ${done.length === 1 ? 'bill' : 'bills'} ${what}`, { description: rest || 'Next follow-up is planned for a week from today', duration: 12000, action: { label: 'Undo', onClick: () => void undo(done) } });
    } else toast.error(rest ? `Nothing changed: ${rest}` : 'Nothing changed');
    if (failed === 0) set(new Set());
    refresh();
  }

  // Two lists on one tab share the selection of the wrapper around them, so there is only ever one bar.
  if (outer) return <>{children}</>;
  return (
    <Ctx.Provider value={value}>
      {children}
      {chosen.length > 0 && (
        <div role="region" aria-label="Selected bills" className="fixed bottom-20 left-1/2 z-50 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-2xl border border-[#E8EAEE] bg-white p-2 pl-4 shadow-xl md:bottom-6">
          <span className="whitespace-nowrap text-sm font-medium tabular-nums text-slate-900" aria-live="polite">{progress ?? `${chosen.length} selected`}</span>
          <Button size="sm" variant="teal" disabled={busy} onClick={() => void log('sent')}><Send className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />Bill sent</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void log('followed_up')}><PhoneCall className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />Followed up</Button>
          <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" disabled={busy} onClick={() => set(new Set())} aria-label="Clear selection"><X className="h-4 w-4" /></Button>
        </div>
      )}
    </Ctx.Provider>
  );
}

const BOX = 'h-4 w-4 cursor-pointer rounded border-slate-300 accent-teal-600';

export function BillTick({ bill }: { bill: BillKeyLite }) {
  const ctx = React.useContext(Ctx);
  if (!ctx) return null;
  const k = keyOf(bill);
  return (
    <input type="checkbox" className={BOX} aria-label={`Select ${bill.reference}`} checked={ctx.picked.has(k)} disabled={ctx.busy}
      onChange={() => { const next = new Set(ctx.picked); if (!next.delete(k)) next.add(k); ctx.set(next); }} />
  );
}

export function BillTickAll({ label, bills }: { label?: string; bills?: BillKeyLite[] }) {
  const ctx = React.useContext(Ctx);
  const keys = bills ? bills.map(keyOf) : ctx?.all ?? [];
  if (!ctx || keys.length === 0) return null;
  const every = keys.every((k) => ctx.picked.has(k));
  const box = <input type="checkbox" className={BOX} aria-label="Select every bill shown" checked={every} disabled={ctx.busy} onChange={() => { const next = new Set(ctx.picked); keys.forEach((k) => (every ? next.delete(k) : next.add(k))); ctx.set(next); }} />;
  return label ? <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">{box}{label}</label> : box;
}
