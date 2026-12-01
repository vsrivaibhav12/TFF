'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RuleEditor } from '@/components/payroll/RuleEditor';
import { selectCls } from '@/components/payroll/styles';
import { savePayrollProfileAction, savePayrollCalendarAction, savePayrollRulesAction, finalisePayrollAction, reopenPayrollAction, finaliseAllPayrollAction } from '@/lib/actions/payroll';
import type { PayrollRule } from '@/lib/services/payroll-rules';
import type { Holiday, Settings, StoredProfile } from '@/lib/services/payroll-sheet';
import type { LeavePlan } from '@/lib/services/leave-plan';
import { formatDateIST } from '@/lib/utils';

const DAYS = [{ id: 1, label: 'Monday' }, { id: 2, label: 'Tuesday' }, { id: 3, label: 'Wednesday' }, { id: 4, label: 'Thursday' }, { id: 5, label: 'Friday' }, { id: 6, label: 'Saturday' }];

function Labeled({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="flex flex-col gap-1 text-sm"><span className="text-xs font-medium text-slate-600">{label}</span>{children}{hint && <span className="text-xs text-slate-500">{hint}</span>}</label>;
}

export function RulesForm({ initial }: { initial: PayrollRule[] }) {
  const router = useRouter();
  const [rules, setRules] = React.useState<PayrollRule[]>(initial);
  const [busy, setBusy] = React.useState(false);
  async function save() {
    setBusy(true);
    const r = await savePayrollRulesAction({ defaultRules: rules });
    setBusy(false);
    if (!r.success) { toast.error(r.error); return; }
    toast.success('Rules saved');
    router.refresh();
  }
  return (
    <div className="space-y-4">
      <RuleEditor rules={rules} onChange={setRules} />
      <Button type="button" onClick={save} disabled={busy}>{busy ? 'Saving' : 'Save rules'}</Button>
    </div>
  );
}

export function CalendarForm({ initial }: { initial: Pick<Settings, 'weeklyOffs' | 'holidays'> }) {
  const router = useRouter();
  const [offs, setOffs] = React.useState<number[]>(initial.weeklyOffs);
  const [holidays, setHolidays] = React.useState<Holiday[]>(initial.holidays);
  const [date, setDate] = React.useState('');
  const [name, setName] = React.useState('');
  const [kind, setKind] = React.useState<Holiday['kind']>('public');
  const [busy, setBusy] = React.useState(false);

  function add() {
    if (!date || !name.trim()) { toast.error('Enter a date and a name'); return; }
    if (holidays.some((h) => h.date === date)) { toast.error('That date is already a holiday'); return; }
    setHolidays([...holidays, { date, name: name.trim(), kind }].sort((a, b) => a.date.localeCompare(b.date)));
    setDate(''); setName('');
  }
  async function save() {
    setBusy(true);
    const r = await savePayrollCalendarAction({ weeklyOffs: offs, holidays });
    setBusy(false);
    if (!r.success) { toast.error(r.error); return; }
    toast.success('Holidays saved');
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <section className="tff-card tff-card-pad space-y-3">
        <div>
          <h2 className="tff-section-title">Weekly days off</h2>
          <p className="text-sm text-slate-500">Every Sunday is a paid holiday automatically. Tick any other day that is always off.</p>
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-1.5 text-sm text-slate-500"><input type="checkbox" checked disabled className="h-4 w-4" /> Sunday (always)</label>
          {DAYS.map((d) => (
            <label key={d.id} className="flex items-center gap-1.5 text-sm text-slate-800"><input type="checkbox" className="h-4 w-4" checked={offs.includes(d.id)} onChange={(e) => setOffs(e.target.checked ? [...offs, d.id].sort() : offs.filter((x) => x !== d.id))} /> {d.label}</label>
          ))}
        </div>
      </section>

      <section className="tff-card tff-card-pad space-y-4">
        <div>
          <h2 className="tff-section-title">Holidays</h2>
          <p className="text-sm text-slate-500">Public holidays and holidays the office gives. All are paid: nobody is marked absent or short of hours for them, and they never count against leave.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-[10rem_1fr_11rem_auto] sm:items-end">
          <Labeled label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Labeled>
          <Labeled label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Diwali" maxLength={80} /></Labeled>
          <Labeled label="Kind">
            <select value={kind} onChange={(e) => setKind(e.target.value as Holiday['kind'])} className={selectCls}>
              <option value="public">Public holiday</option>
              <option value="office">Office holiday</option>
            </select>
          </Labeled>
          <Button type="button" variant="outline" onClick={add}><Plus className="h-4 w-4" /> Add</Button>
        </div>
        {holidays.length === 0 ? (
          <p className="text-sm text-slate-500">No holidays listed. Only Sundays are off.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
            {holidays.map((h) => (
              <li key={h.date} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="flex flex-wrap items-center gap-2"><span className="tabular-nums text-slate-600">{formatDateIST(h.date)}</span><span className="font-medium text-slate-900">{h.name}</span><span className={`tff-pill ${h.kind === 'public' ? 'tff-pill-info' : 'tff-pill-accent'}`}>{h.kind === 'public' ? 'Public' : 'Office'}</span></span>
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${h.name}`} onClick={() => setHolidays(holidays.filter((x) => x.date !== h.date))} className="h-8 w-8 text-slate-400 hover:text-red-600"><Trash2 className="h-4 w-4" /></Button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Button type="button" onClick={save} disabled={busy}>{busy ? 'Saving' : 'Save holidays'}</Button>
    </div>
  );
}

export function ProfileForm({ initial, defaultRules, plans }: { initial: StoredProfile; defaultRules: PayrollRule[]; plans: LeavePlan[] }) {
  const router = useRouter();
  const [p, setP] = React.useState(initial);
  const [target, setTarget] = React.useState(initial.monthlyHoursTarget === null ? '' : String(initial.monthlyHoursTarget));
  const [busy, setBusy] = React.useState(false);
  const set = <K extends keyof StoredProfile>(k: K, v: StoredProfile[K]) => setP((x) => ({ ...x, [k]: v }));
  const n = (v: string) => (v.trim() === '' || Number.isNaN(Number(v)) ? 0 : Number(v));
  const plan = plans.find((x) => x.id === p.leavePlanId) ?? null;

  function switchRuleOwner(own: boolean) {
    setP((x) => ({ ...x, useDefaultRules: !own, rules: own && x.rules.length === 0 ? defaultRules.map((r) => ({ ...r, id: `${r.id}_${Math.random().toString(36).slice(2, 5)}` })) : x.rules }));
  }

  async function save() {
    setBusy(true);
    const r = await savePayrollProfileAction({ ...p, monthlyHoursTarget: target.trim() === '' ? null : n(target) });
    setBusy(false);
    if (!r.success) { toast.error(r.error); return; }
    toast.success('Pay setup saved');
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <section className="tff-card tff-card-pad space-y-4">
        <h2 className="tff-section-title">Pay and time</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Labeled label="Monthly pay (rupees)"><Input type="number" min={0} step="any" value={p.monthlyPay} onChange={(e) => set('monthlyPay', n(e.target.value))} /></Labeled>
          <Labeled label="A day of pay is" hint="Used to price a day of leave or absence.">
            <select value={p.dayBasis} onChange={(e) => set('dayBasis', e.target.value as StoredProfile['dayBasis'])} className={selectCls}>
              <option value="calendar">Pay over the days in the month</option>
              <option value="working">Pay over the working days</option>
              <option value="fixed30">Pay over a flat 30 days</option>
            </select>
          </Labeled>
          <Labeled label="Hours in a working day" hint="Prices an hour of pay."><Input type="number" min={0} max={24} step="0.25" value={p.hoursPerDay} onChange={(e) => set('hoursPerDay', n(e.target.value))} /></Labeled>
          <Labeled label="Hours expected in the month" hint="Leave blank to use working days times hours in a day. The target falls in proportion to leave taken."><Input type="number" min={0} step="any" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Automatic" /></Labeled>
        </div>
        <div className="flex items-start gap-2 text-sm">
          <input id="deductions-apply" type="checkbox" className="mt-1 h-4 w-4" checked={p.deductionsApply} onChange={(e) => set('deductionsApply', e.target.checked)} />
          <div><label htmlFor="deductions-apply" className="font-medium text-slate-900">Deduct salary for leave and shortfall</label><p className="text-slate-500">Switch off for people whose pay is never cut. Their payslip still shows what a rule would have deducted.</p></div>
        </div>
      </section>

      <section className="tff-card tff-card-pad space-y-4">
        <div>
          <h2 className="tff-section-title">Leave</h2>
          <p className="text-sm text-slate-500">Give this person one of your leave plans, or set a plain monthly allowance.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Labeled label="Leave plan">
            <select value={p.leavePlanId ?? ''} onChange={(e) => set('leavePlanId', e.target.value || null)} className={selectCls}>
              <option value="">No plan: use the allowance below</option>
              {plans.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </Labeled>
          {plan ? (
            <div className="text-sm text-slate-600 sm:col-span-2">
              <p className="font-medium text-slate-900">{plan.name}</p>
              <p>{plan.monthlyAllowance} day(s) each month{plan.carryForward ? `, unused days carry forward${plan.carryCap !== null ? ` up to ${plan.carryCap}` : ''}` : ', no carry forward'}.</p>
            </div>
          ) : (
            <Labeled label="Leave allowed each month (days)" hint="Comp-off does not count against this."><Input type="number" min={0} step="0.5" value={p.monthlyLeaveAllowance} onChange={(e) => set('monthlyLeaveAllowance', n(e.target.value))} /></Labeled>
          )}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="tff-section-title">Rules</h2>
            <p className="text-sm text-slate-500">{p.useDefaultRules ? `This person follows the firm default rules (${defaultRules.filter((r) => r.enabled).length} on).` : 'This person has their own rules.'}</p>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={!p.useDefaultRules} onChange={(e) => switchRuleOwner(e.target.checked)} /> Use rules of their own</label>
        </div>
        {!p.useDefaultRules && <RuleEditor rules={p.rules} onChange={(r) => set('rules', r)} />}
      </section>
      <Button type="button" onClick={save} disabled={busy}>{busy ? 'Saving' : 'Save pay setup'}</Button>
    </div>
  );
}

export function FinaliseButton({ userId, month, final, canFinalise }: { userId: string; month: string; final: boolean; canFinalise: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  async function run() {
    if (final && !window.confirm('Reopen this month? The saved payslip is discarded and the month is worked out again from current attendance.')) return;
    setBusy(true);
    const r = final ? await reopenPayrollAction({ userId, month }) : await finalisePayrollAction({ userId, month });
    setBusy(false);
    if (!r.success) { toast.error(r.error); return; }
    toast.success(final ? 'Month reopened' : 'Month finalised');
    router.refresh();
  }
  if (!final && !canFinalise) return <span className="text-sm text-slate-500">A month can be finalised once it has ended.</span>;
  return <Button type="button" variant={final ? 'outline' : 'default'} size="sm" onClick={run} disabled={busy}>{busy ? 'Working' : final ? 'Reopen month' : 'Finalise month'}</Button>;
}

export function FinaliseAllButton({ month, count }: { month: string; count: number }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  async function run() {
    if (!window.confirm(`Finalise ${count} payslip${count === 1 ? '' : 's'} for this month? Each is saved as it stands now and can be reopened later.`)) return;
    setBusy(true);
    const r = await finaliseAllPayrollAction({ month });
    setBusy(false);
    if (!r.success) { toast.error(r.error); return; }
    toast.success(`${r.data.count} finalised`);
    router.refresh();
  }
  return <Button type="button" variant="outline" size="sm" onClick={run} disabled={busy || count === 0}>{busy ? 'Working' : `Finalise all (${count})`}</Button>;
}
