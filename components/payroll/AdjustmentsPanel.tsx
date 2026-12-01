'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { addPayrollAdjustmentAction, removePayrollAdjustmentAction } from '@/lib/actions/payroll';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { selectCls } from '@/components/payroll/styles';
import { Labeled } from '@/components/payroll/Labeled';
import { formatCurrencyINR } from '@/lib/utils';
import type { Adjustment } from '@/lib/services/payroll-adjustments';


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
    <section className="tff-card tff-card-pad space-y-3">
      <div>
        <h2 className="tff-section-title">One-off adjustments</h2>
        <p className="text-sm text-slate-500">A bonus, a reimbursement or an advance recovery for this month only. These sit outside the rules and always apply.</p>
      </div>
      {items.length > 0 && (
        <ul className="divide-y divide-slate-100 text-sm">
          {items.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 py-2">
              <span><span className="text-slate-800">{a.label}</span>{a.note && <span className="block text-xs text-slate-500">{a.note}</span>}</span>
              <span className="flex items-center gap-3">
                <span className={`tabular-nums ${a.kind === 'deduction' ? 'text-red-600' : 'text-green-700'}`}>{a.kind === 'deduction' ? '-' : '+'}{formatCurrencyINR(a.amount)}</span>
                {!locked && <Button type="button" variant="ghost" size="sm" onClick={() => remove(a.id)} disabled={busy} className="text-red-600 hover:bg-red-50 hover:text-red-700">Remove</Button>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {locked ? (
        <p className="text-sm text-slate-500">This month is finalised. Reopen it to change adjustments.</p>
      ) : (
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-[1fr_9rem_9rem_auto] sm:items-end">
          <Labeled label="Name"><Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Festival bonus" maxLength={120} required /></Labeled>
          <Labeled label="Type">
            <select value={kind} onChange={(e) => setKind(e.target.value as 'addition' | 'deduction')} className={selectCls}>
              <option value="addition">Add to pay</option>
              <option value="deduction">Take off pay</option>
            </select>
          </Labeled>
          <Labeled label="Amount (rupees)"><Input type="number" min={0} step="any" value={amount} onChange={(e) => setAmount(e.target.value)} required /></Labeled>
          <Button type="submit" disabled={busy}>Add</Button>
          <Labeled label="Note (optional, shown on the payslip)" className="sm:col-span-4"><Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></Labeled>
        </form>
      )}
    </section>
  );
}
