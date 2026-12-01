'use client';

import * as React from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { describeRule, METRICS, OPS, OP_LABEL, UNITS, UNIT_LABEL, type Condition, type Effect, type MetricId, type Op, type PayrollRule, type Unit } from '@/lib/services/payroll-rules';
import { selectCls } from '@/components/payroll/styles';

const newId = () => `r_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const num = (v: string) => (v.trim() === '' || Number.isNaN(Number(v)) ? 0 : Number(v));
const metricUnit = (id: MetricId) => METRICS.find((m) => m.id === id)?.unit ?? 'days';

const blankRule = (): PayrollRule => ({ id: newId(), label: 'New rule', enabled: true, stop: false, when: [], effect: { type: 'deduct', amount: 1, unit: 'days_of_pay' } });

interface Props { rules: PayrollRule[]; onChange: (rules: PayrollRule[]) => void }

/** Edits an ordered list of rules: "when these hold, do this". Order matters, so each rule can move up or down. */
export function RuleEditor({ rules, onChange }: Props) {
  const update = (i: number, patch: Partial<PayrollRule>) => onChange(rules.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= rules.length) return;
    const next = [...rules];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  return (
    <div className="space-y-3">
      {rules.length === 0 && (
        <div className="tff-card tff-card-pad text-sm text-slate-600">
          <p className="font-medium text-slate-900">No rules yet</p>
          <p className="mt-1">Pay is the monthly amount with nothing added or deducted. A rule reads &ldquo;when these are true, do this&rdquo;, and every number in it is yours to set: hours or days, the threshold, and how much it costs. You could, for example, count every 4 hours short as half a day of leave, then deduct a day of pay for each leave day beyond the allowance.</p>
        </div>
      )}
      {rules.map((rule, i) => (
        <div key={rule.id} className={`tff-card tff-card-pad space-y-4 ${rule.enabled ? '' : 'bg-slate-50 opacity-75'}`}>
          <div className="flex flex-wrap items-center gap-2">
            <input type="checkbox" checked={rule.enabled} onChange={(e) => update(i, { enabled: e.target.checked })} aria-label={`Rule ${i + 1} is on`} className="h-4 w-4" />
            <span className="text-xs text-slate-500">{i + 1}.</span>
            <Input value={rule.label} onChange={(e) => update(i, { label: e.target.value })} aria-label={`Name of rule ${i + 1}`} className="min-w-[16rem] flex-1" maxLength={160} />
            <Button type="button" variant="ghost" size="icon" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up"><ArrowUp className="h-4 w-4" /></Button>
            <Button type="button" variant="ghost" size="icon" onClick={() => move(i, 1)} disabled={i === rules.length - 1} aria-label="Move down"><ArrowDown className="h-4 w-4" /></Button>
            <Button type="button" variant="ghost" size="icon" onClick={() => onChange(rules.filter((_, k) => k !== i))} aria-label="Delete rule" className="text-red-600 hover:bg-red-50 hover:text-red-700"><Trash2 className="h-4 w-4" /></Button>
          </div>

          <div className="space-y-2">
            <p className="tff-eyebrow">When</p>
            {rule.when.length === 0 && <p className="text-sm text-slate-500">Always, every month.</p>}
            {rule.when.map((c, k) => (
              <div key={k} className="flex flex-wrap items-center gap-2">
                <span className="w-8 text-xs text-slate-500">{k === 0 ? 'if' : 'and'}</span>
                <select value={c.metric} onChange={(e) => update(i, { when: rule.when.map((x, n) => (n === k ? { ...x, metric: e.target.value as MetricId } : x)) })} aria-label="Measure" className={selectCls}>
                  {METRICS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
                <select value={c.op} onChange={(e) => update(i, { when: rule.when.map((x, n) => (n === k ? { ...x, op: e.target.value as Op } : x)) })} aria-label="Comparison" className={selectCls}>
                  {OPS.map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}
                </select>
                <Input type="number" step="any" value={c.value} onChange={(e) => update(i, { when: rule.when.map((x, n) => (n === k ? { ...x, value: num(e.target.value) } : x)) })} aria-label="Value" className="w-24" />
                <span className="text-xs text-slate-500">{metricUnit(c.metric)}</span>
                <Button type="button" variant="ghost" size="icon" onClick={() => update(i, { when: rule.when.filter((_, n) => n !== k) })} aria-label="Remove condition" className="h-8 w-8 text-slate-400 hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></Button>
              </div>
            ))}
            {rule.when.length < 8 && (
              <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => update(i, { when: [...rule.when, { metric: 'hours_shortfall', op: '>=', value: 1 } as Condition] })}><Plus className="h-3.5 w-3.5" /> Add a condition</Button>
            )}
          </div>

          <EffectEditor effect={rule.effect} onChange={(effect) => update(i, { effect })} />

          <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={rule.stop} onChange={(e) => update(i, { stop: e.target.checked })} className="h-4 w-4" /> If this rule applies, skip the rules below it</label>
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700"><span className="tff-eyebrow mr-2">In words</span>{describeRule(rule)}</p>
        </div>
      ))}

      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rules, blankRule()])}><Plus className="h-4 w-4" /> Add a rule</Button>
    </div>
  );
}

function EffectEditor({ effect, onChange }: { effect: Effect; onChange: (e: Effect) => void }) {
  const isLeave = effect.type === 'add_leave_days';
  const setKind = (t: Effect['type']) => {
    const scale = { per: effect.per, above: effect.above, every: effect.every };
    if (t === 'add_leave_days') onChange({ type: 'add_leave_days', days: 0.5, ...scale });
    else onChange({ type: t, amount: effect.type === 'add_leave_days' ? 1 : effect.amount, unit: effect.type === 'add_leave_days' ? 'days_of_pay' : effect.unit, ...scale });
  };
  const patch = (p: Partial<{ per: MetricId | undefined; above: number | undefined; every: number | undefined }>) => onChange({ ...effect, ...p } as Effect);
  const unitWord = effect.per ? (metricUnit(effect.per) === 'hours' ? 'hours' : 'days') : '';

  return (
    <div className="space-y-2">
      <p className="tff-eyebrow">Then</p>
      <div className="flex flex-wrap items-center gap-2">
        <select value={effect.type} onChange={(e) => setKind(e.target.value as Effect['type'])} aria-label="Action" className={selectCls}>
          <option value="deduct">Deduct from pay</option>
          <option value="add">Add to pay</option>
          <option value="add_leave_days">Count as leave</option>
        </select>
        {effect.type === 'add_leave_days' ? (
          <>
            <Input type="number" step="0.5" min={0} value={effect.days} onChange={(e) => onChange({ ...effect, days: num(e.target.value) })} aria-label="Days of leave" className="w-24" />
            <span className="text-sm text-slate-500">day(s) of leave, which then count against the allowance</span>
          </>
        ) : (
          <>
            <Input type="number" step="any" min={0} value={effect.amount} onChange={(e) => onChange({ ...effect, amount: num(e.target.value) })} aria-label="Amount" className="w-28" />
            <select value={effect.unit} onChange={(e) => onChange({ ...effect, unit: e.target.value as Unit })} aria-label="Unit" className={selectCls}>
              {UNITS.map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
            </select>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-slate-500">{isLeave ? 'Applied' : 'Charged'}</span>
        <select value={effect.per ?? ''} onChange={(e) => patch({ per: e.target.value ? (e.target.value as MetricId) : undefined, above: e.target.value ? effect.above : undefined, every: e.target.value ? effect.every : undefined })} aria-label="Repeat for" className={selectCls}>
          <option value="">once for the month</option>
          {METRICS.map((m) => <option key={m.id} value={m.id}>for each unit of: {m.label}</option>)}
        </select>
        {effect.per && (
          <>
            <span className="text-sm text-slate-500">after the first</span>
            <Input type="number" step="any" min={0} value={effect.above ?? 0} onChange={(e) => patch({ above: num(e.target.value) })} aria-label="Threshold" className="w-20" />
            <span className="text-sm text-slate-500">{unitWord}, in blocks of</span>
            <Input type="number" step="any" min={0} value={effect.every ?? ''} placeholder="1" onChange={(e) => patch({ every: e.target.value.trim() === '' || num(e.target.value) <= 0 ? undefined : num(e.target.value) })} aria-label="Block size" className="w-20" />
            <span className="text-sm text-slate-500">{unitWord}</span>
          </>
        )}
      </div>
      {effect.per && <p className="text-xs text-slate-500">With a block size, only whole blocks count. For example, 9 hours short in blocks of 4 counts as 2 blocks. Leave the block size empty to count every single unit.</p>}
    </div>
  );
}
