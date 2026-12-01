'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { RuleEditor } from '@/components/payroll/RuleEditor';
import { savePayrollProfileAction, savePayrollSettingsAction, finalisePayrollAction, reopenPayrollAction, finaliseAllPayrollAction } from '@/lib/actions/payroll';
import type { PayrollRule } from '@/lib/services/payroll-rules';
import type { Settings, StoredProfile } from '@/lib/services/payroll-sheet';

const field = 'h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm';
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const primary = 'h-9 rounded-lg bg-teal-600 px-4 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-50';
const secondary = 'h-9 rounded-lg border border-zinc-200 px-3 text-sm hover:border-zinc-300 disabled:opacity-50';

function Labeled({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="flex flex-col gap-1 text-sm"><span className="text-xs text-zinc-500">{label}</span>{children}{hint && <span className="text-xs text-zinc-400">{hint}</span>}</label>;
}

export function SettingsForm({ initial }: { initial: Settings }) {
  const router = useRouter();
  const [offs, setOffs] = React.useState<number[]>(initial.weeklyOffs);
  const [holidays, setHolidays] = React.useState(initial.holidays.join('\n'));
  const [rules, setRules] = React.useState<PayrollRule[]>(initial.defaultRules);
  const [busy, setBusy] = React.useState(false);

  async function save() {
    setBusy(true);
    const dates = holidays.split(/[\s,]+/).map((d) => d.trim()).filter(Boolean);
    const r = await savePayrollSettingsAction({ weeklyOffs: offs, holidays: dates, defaultRules: rules });
    setBusy(false);
    if (!r.success) { toast.error(r.error); return; }
    toast.success('Payroll settings saved');
    router.refresh();
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3 rounded-xl border border-zinc-200 p-4">
        <h2 className="text-sm font-medium text-zinc-900">Working calendar</h2>
        <fieldset className="space-y-2"><legend className="text-xs text-zinc-500">Weekly days off</legend>
          <div className="flex flex-wrap gap-3">
            {DAYS.map((d, i) => (
              <label key={d} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={offs.includes(i)} onChange={(e) => setOffs(e.target.checked ? [...offs, i].sort() : offs.filter((x) => x !== i))} /> {d}</label>
            ))}
          </div>
        </fieldset>
        <Labeled label="Holidays" hint="One date per line, as year-month-day, for example 2026-10-02. These are not working days for anyone.">
          <textarea value={holidays} onChange={(e) => setHolidays(e.target.value)} rows={4} className="rounded-lg border border-zinc-200 p-2 font-mono text-sm" />
        </Labeled>
      </section>
      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-medium text-zinc-900">Default rules</h2>
          <p className="text-sm text-zinc-500">Applied to everyone who does not have rules of their own. Rules run from the top, so put a rule that turns shortfall into leave above the rule that deducts for leave.</p>
        </div>
        <RuleEditor rules={rules} onChange={setRules} />
      </section>
      <button type="button" onClick={save} disabled={busy} className={primary}>{busy ? 'Saving' : 'Save settings'}</button>
    </div>
  );
}

export function ProfileForm({ initial, defaultRules }: { initial: StoredProfile; defaultRules: PayrollRule[] }) {
  const router = useRouter();
  const [p, setP] = React.useState(initial);
  const [target, setTarget] = React.useState(initial.monthlyHoursTarget === null ? '' : String(initial.monthlyHoursTarget));
  const [busy, setBusy] = React.useState(false);
  const set = <K extends keyof StoredProfile>(k: K, v: StoredProfile[K]) => setP((x) => ({ ...x, [k]: v }));
  const n = (v: string) => (v.trim() === '' || Number.isNaN(Number(v)) ? 0 : Number(v));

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
    <div className="space-y-8">
      <section className="space-y-4 rounded-xl border border-zinc-200 p-4">
        <h2 className="text-sm font-medium text-zinc-900">Pay and time</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Labeled label="Monthly pay (rupees)"><input type="number" min={0} step="any" value={p.monthlyPay} onChange={(e) => set('monthlyPay', n(e.target.value))} className={field} /></Labeled>
          <Labeled label="A day of pay is" hint="Used to price a day of leave or absence.">
            <select value={p.dayBasis} onChange={(e) => set('dayBasis', e.target.value as StoredProfile['dayBasis'])} className={field}>
              <option value="calendar">Pay over the days in the month</option>
              <option value="working">Pay over the working days</option>
              <option value="fixed30">Pay over a flat 30 days</option>
            </select>
          </Labeled>
          <Labeled label="Hours in a working day" hint="Prices an hour of pay."><input type="number" min={0} max={24} step="0.25" value={p.hoursPerDay} onChange={(e) => set('hoursPerDay', n(e.target.value))} className={field} /></Labeled>
          <Labeled label="Hours expected in the month" hint="Leave blank to use working days times hours in a day. The target falls in proportion to leave taken."><input type="number" min={0} step="any" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Automatic" className={field} /></Labeled>
          <Labeled label="Leave allowed each month (days)" hint="Comp-off does not count against this."><input type="number" min={0} step="0.5" value={p.monthlyLeaveAllowance} onChange={(e) => set('monthlyLeaveAllowance', n(e.target.value))} className={field} /></Labeled>
        </div>
        <div className="flex items-start gap-2 text-sm">
          <input id="deductions-apply" type="checkbox" className="mt-1" checked={p.deductionsApply} onChange={(e) => set('deductionsApply', e.target.checked)} />
          <div><label htmlFor="deductions-apply" className="font-medium text-zinc-900">Deduct salary for leave and shortfall</label><p className="text-zinc-500">Switch off for people whose pay is never cut. Their payslip still shows what a rule would have deducted.</p></div>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-medium text-zinc-900">Rules</h2>
            <p className="text-sm text-zinc-500">{p.useDefaultRules ? `This person follows the firm default rules (${defaultRules.filter((r) => r.enabled).length} on).` : 'This person has their own rules.'}</p>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!p.useDefaultRules} onChange={(e) => switchRuleOwner(e.target.checked)} /> Use rules of their own</label>
        </div>
        {!p.useDefaultRules && <RuleEditor rules={p.rules} onChange={(r) => set('rules', r)} />}
      </section>
      <button type="button" onClick={save} disabled={busy} className={primary}>{busy ? 'Saving' : 'Save pay setup'}</button>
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
  if (!final && !canFinalise) return <p className="text-sm text-zinc-500">A month can be finalised once it has ended.</p>;
  return <button type="button" onClick={run} disabled={busy} className={final ? secondary : primary}>{busy ? 'Working' : final ? 'Reopen month' : 'Finalise month'}</button>;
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
  return <button type="button" onClick={run} disabled={busy || count === 0} className={secondary}>{busy ? 'Working' : `Finalise all (${count})`}</button>;
}
