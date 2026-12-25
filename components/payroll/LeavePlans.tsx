'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useConfirm } from '@/components/ui/use-confirm';
import { selectCls } from '@/components/payroll/styles';
import { Labeled } from '@/components/payroll/Labeled';
import { saveLeavePlanAction, removeLeavePlanAction } from '@/lib/actions/payroll';
import type { LeavePlan } from '@/lib/services/leave-plan';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const blank = (): LeavePlan => ({ id: '', name: '', monthlyAllowance: 1, carryForward: false, carryCap: null, yearStartMonth: 4 });
const num = (v: string) => (v.trim() === '' || Number.isNaN(Number(v)) ? 0 : Number(v));

export function LeavePlans({ plans, usage }: { plans: LeavePlan[]; usage: Record<string, number> }) {
  const router = useRouter();
  const [draft, setDraft] = React.useState<LeavePlan | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [ConfirmDialog, confirm] = useConfirm();

  async function save() {
    if (!draft) return;
    setBusy(true);
    const r = await saveLeavePlanAction({ id: draft.id || undefined, name: draft.name, monthlyAllowance: draft.monthlyAllowance, carryForward: draft.carryForward, carryCap: draft.carryForward ? draft.carryCap : null, yearStartMonth: draft.yearStartMonth });
    setBusy(false);
    if (!r.success) { toast.error(r.error); return; }
    toast.success('Leave plan saved');
    setDraft(null);
    router.refresh();
  }
  async function remove(p: LeavePlan) {
    const n = usage[p.id] ?? 0;
    if (!(await confirm({ title: `Remove ${p.name}?`, description: n > 0 ? `${n} ${n === 1 ? 'person follows' : 'people follow'} this plan. They go back to their own monthly allowance.` : 'Nobody follows this plan.', confirmText: 'Remove', isDestructive: true }))) return;
    setBusy(true);
    const r = await removeLeavePlanAction({ id: p.id });
    setBusy(false);
    if (!r.success) { toast.error(r.error); return; }
    toast.success('Leave plan removed');
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <ConfirmDialog />
      {plans.length === 0 && !draft && (
        <div className="tff-card tff-card-pad text-sm text-slate-600">
          <p className="font-medium text-slate-900">No leave plans yet</p>
          <p className="mt-1">A leave plan is a policy you write once and give to people: how many days they get each month, and whether unused days carry forward. Give each person a plan on their pay setup.</p>
        </div>
      )}
      {plans.length > 0 && (
        <div className="tff-card overflow-hidden">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-[#E8EAEE] text-left"><th className="px-4 py-3 font-medium text-slate-700">Plan</th><th className="px-4 py-3 font-medium text-slate-700">Each month</th><th className="px-4 py-3 font-medium text-slate-700">Carry forward</th><th className="px-4 py-3 font-medium text-slate-700">Leave year starts</th><th className="px-4 py-3 text-right font-medium text-slate-700">People</th><th className="px-4 py-3" /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {plans.map((p) => (
                <tr key={p.id} className="hover:bg-[#F8FBFB]">
                  <td className="px-4 py-3 font-medium text-slate-900">{p.name}</td>
                  <td className="px-4 py-3 tabular-nums">{p.monthlyAllowance} day(s)</td>
                  <td className="px-4 py-3 text-slate-600">{p.carryForward ? (p.carryCap === null ? 'All unused days' : `Up to ${p.carryCap} day(s)`) : 'No'}</td>
                  <td className="px-4 py-3 text-slate-600">{p.carryForward ? MONTHS[p.yearStartMonth - 1] : ''}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{usage[p.id] ?? 0}</td>
                  <td className="px-4 py-3 text-right">
                    <Button type="button" variant="ghost" size="icon" aria-label={`Edit ${p.name}`} onClick={() => setDraft(p)}><Pencil className="h-4 w-4" /></Button>
                    <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${p.name}`} onClick={() => remove(p)} disabled={busy} className="text-red-600 hover:bg-red-50 hover:text-red-700"><Trash2 className="h-4 w-4" /></Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {draft ? (
        <section className="tff-card tff-card-pad space-y-4">
          <h2 className="tff-section-title">{draft.id ? 'Edit leave plan' : 'New leave plan'}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Labeled label="Name"><Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Standard" maxLength={80} /></Labeled>
            <Labeled label="Days of leave each month"><Input type="number" min={0} step="0.5" value={draft.monthlyAllowance} onChange={(e) => setDraft({ ...draft, monthlyAllowance: num(e.target.value) })} /></Labeled>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={draft.carryForward} onChange={(e) => setDraft({ ...draft, carryForward: e.target.checked })} /> Unused days carry into the next month</label>
          {draft.carryForward && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Labeled label="Most days that can be carried in"><Input type="number" min={0} step="0.5" value={draft.carryCap ?? ''} placeholder="No limit" onChange={(e) => setDraft({ ...draft, carryCap: e.target.value.trim() === '' ? null : num(e.target.value) })} /></Labeled>
              <Labeled label="Leave year starts in" hint="Carried leave resets to nothing in this month.">
                <select value={draft.yearStartMonth} onChange={(e) => setDraft({ ...draft, yearStartMonth: Number(e.target.value) })} className={selectCls}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
              </Labeled>
              <p className="text-xs text-slate-500 sm:col-span-2">Carry forward is counted from the finalised payslip of the month before. Finalise months in order so each one carries the right balance in.</p>
            </div>
          )}
          <div className="flex gap-2">
            <Button type="button" onClick={save} disabled={busy}>{busy ? 'Saving' : 'Save plan'}</Button>
            <Button type="button" variant="outline" onClick={() => setDraft(null)} disabled={busy}>Cancel</Button>
          </div>
        </section>
      ) : (
        <Button type="button" variant="outline" size="sm" onClick={() => setDraft(blank())}><Plus className="h-4 w-4" /> New leave plan</Button>
      )}
    </div>
  );
}
