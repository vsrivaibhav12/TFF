'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { addPayrollAdjustmentAction, removePayrollAdjustmentAction } from '@/lib/actions/payroll';
import { formatCurrencyINR } from '@/lib/utils';
import type { Adjustment } from '@/lib/services/payroll-adjustments';

const field = 'h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm';

export function AdjustmentsPanel({ userId, month, items, locked }: { userId: string; month: string; items: Adjustment[]; locked: boolean }) {
  const router = useRouter();
  const [label, setLabel] = React.useState('');
  const [kind, setKind] = React.useState<'addition' | 'deduction'>('addition');
  const [amount, setAmount] = React.useState('');
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await addPayrollAdjustmentAction({ userId, month, label, kind, amount: Number(amount), note });
    setBusy(false);
    if (!r.success) { toast.error(r.error); return; }
    setLabel(''); setAmount(''); setNote('');
    toast.success('Adjustment added');
    router.refresh();
  }

  async function remove(id: string) {
    setBusy(true);
    const r = await removePayrollAdjustmentAction({ id });
    setBusy(false);
    if (!r.success) { toast.error(r.error); return; }
    toast.success('Adjustment removed');
    router.refresh();
  }

  return (
    <section className="space-y-3 rounded-xl border border-zinc-200 p-4">
      <div>
        <h2 className="text-sm font-medium text-zinc-900">One-off adjustments</h2>
        <p className="text-sm text-zinc-500">A bonus, a reimbursement or an advance recovery for this month only. These sit outside the rules and always apply.</p>
      </div>
      {items.length > 0 && (
        <ul className="divide-y divide-zinc-100 text-sm">
          {items.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 py-2">
              <span><span className="text-zinc-800">{a.label}</span>{a.note && <span className="block text-xs text-zinc-500">{a.note}</span>}</span>
              <span className="flex items-center gap-3">
                <span className={`tabular-nums ${a.kind === 'deduction' ? 'text-red-600' : 'text-green-700'}`}>{a.kind === 'deduction' ? '-' : '+'}{formatCurrencyINR(a.amount)}</span>
                {!locked && <button type="button" onClick={() => remove(a.id)} disabled={busy} className="text-xs text-zinc-500 hover:text-red-600 disabled:opacity-50">Remove</button>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {locked ? (
        <p className="text-sm text-zinc-500">This month is finalised. Reopen it to change adjustments.</p>
      ) : (
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-[1fr_9rem_9rem_auto] sm:items-end">
          <label className="flex flex-col gap-1 text-xs text-zinc-500">Name<input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Festival bonus" maxLength={120} className={`${field} text-zinc-900`} required /></label>
          <label className="flex flex-col gap-1 text-xs text-zinc-500">Type
            <select value={kind} onChange={(e) => setKind(e.target.value as 'addition' | 'deduction')} className={`${field} text-zinc-900`}>
              <option value="addition">Add to pay</option>
              <option value="deduction">Take off pay</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-zinc-500">Amount (rupees)<input type="number" min={0} step="any" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${field} text-zinc-900`} required /></label>
          <button type="submit" disabled={busy} className="h-9 rounded-lg bg-teal-600 px-4 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-50">Add</button>
          <label className="flex flex-col gap-1 text-xs text-zinc-500 sm:col-span-4">Note (optional, shown on the payslip)<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className={`${field} text-zinc-900`} /></label>
        </form>
      )}
    </section>
  );
}
