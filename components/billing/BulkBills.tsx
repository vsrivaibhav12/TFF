'use client';

import * as React from 'react';
import { PhoneCall, Send, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

import { useLogBills, type BillKeyLite } from '@/components/billing/use-log-bills';

export type { BillKeyLite };
const keyOf = (b: BillKeyLite) => `${b.ledgerGuid}~${b.reference}`;

const Ctx = React.createContext<{ picked: Set<string>; set: (next: Set<string>) => void; all: string[]; busy: boolean } | null>(null);

/** The ticked bills of the wrapper around a list. */
export const useBulkBills = () => React.useContext(Ctx);

/** Tick bills in the list inside and update them together. Wraps server-rendered rows; put a BillTick in each, or use a BillList. */
export function BulkBills({ bills, children }: { bills: BillKeyLite[]; children: React.ReactNode }) {
  const outer = React.useContext(Ctx);
  const [picked, set] = React.useState<Set<string>>(new Set());
  const { log: logBills, progress, busy } = useLogBills();

  // Only what is on screen counts: a filter can take a ticked bill out of the list.
  const chosen = bills.filter((b) => picked.has(keyOf(b)));
  const value = React.useMemo(() => ({ picked, set, all: bills.map(keyOf), busy }), [picked, bills, busy]);

  const log = async (kind: 'sent' | 'followed_up') => { if (await logBills(chosen, kind)) set(new Set()); };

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
