'use client';

import * as React from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { describeRule, METRICS, OPS, OP_LABEL, STARTER_RULES, UNITS, UNIT_LABEL, type Condition, type Effect, type MetricId, type Op, type PayrollRule, type Unit } from '@/lib/services/payroll-rules';

const newId = () => `r_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const field = 'h-9 rounded-lg border border-zinc-200 bg-white px-2 text-sm';
const num = (v: string) => (v.trim() === '' || Number.isNaN(Number(v)) ? 0 : Number(v));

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
  const unused = STARTER_RULES.filter((s) => !rules.some((r) => r.id === s.id));

  return (
    <div className="space-y-3">
      {rules.length === 0 && <p className="rounded-lg border border-dashed border-zinc-300 p-4 text-sm text-zinc-500">No rules yet. Pay is the monthly amount with nothing added or deducted. Add a rule below.</p>}
      {rules.map((rule, i) => (
        <div key={rule.id} className={`space-y-3 rounded-xl border p-4 ${rule.enabled ? 'border-zinc-200' : 'border-zinc-200 bg-zinc-50 opacity-70'}`}>
          <div className="flex flex-wrap items-center gap-2">
            <input type="checkbox" checked={rule.enabled} onChange={(e) => update(i, { enabled: e.target.checked })} aria-label={`Rule ${i + 1} is on`} />
            <span className="text-xs text-zinc-500">{i + 1}.</span>
            <input value={rule.label} onChange={(e) => update(i, { label: e.target.value })} aria-label={`Name of rule ${i + 1}`} className={`${field} min-w-[16rem] flex-1`} maxLength={160} />
            <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" className="rounded p-1.5 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
            <button type="button" onClick={() => move(i, 1)} disabled={i === rules.length - 1} aria-label="Move down" className="rounded p-1.5 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
            <button type="button" onClick={() => onChange(rules.filter((_, k) => k !== i))} aria-label="Delete rule" className="rounded p-1.5 text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">When</p>
            {rule.when.length === 0 && <p className="text-sm text-zinc-500">Always, every month.</p>}
            {rule.when.map((c, k) => (
              <div key={k} className="flex flex-wrap items-center gap-2">
                <span className="w-8 text-xs text-zinc-500">{k === 0 ? 'if' : 'and'}</span>
                <select value={c.metric} onChange={(e) => update(i, { when: rule.when.map((x, n) => (n === k ? { ...x, metric: e.target.value as MetricId } : x)) })} aria-label="Measure" className={field}>
                  {METRICS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
                <select value={c.op} onChange={(e) => update(i, { when: rule.when.map((x, n) => (n === k ? { ...x, op: e.target.value as Op } : x)) })} aria-label="Comparison" className={field}>
                  {OPS.map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}
                </select>
                <input type="number" step="any" value={c.value} onChange={(e) => update(i, { when: rule.when.map((x, n) => (n === k ? { ...x, value: num(e.target.value) } : x)) })} aria-label="Value" className={`${field} w-24`} />
                <span className="text-xs text-zinc-500">{METRICS.find((m) => m.id === c.metric)?.unit}</span>
                <button type="button" onClick={() => update(i, { when: rule.when.filter((_, n) => n !== k) })} aria-label="Remove condition" className="rounded p-1 text-zinc-400 hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            ))}
            {rule.when.length < 8 && (
              <button type="button" onClick={() => update(i, { when: [...rule.when, { metric: 'hours_shortfall', op: '>=', value: 1 } as Condition] })} className="inline-flex items-center gap-1 text-sm text-teal-700 hover:text-teal-800"><Plus className="h-3.5 w-3.5" /> Add a condition</button>
            )}
          </div>

          <EffectEditor effect={rule.effect} onChange={(effect) => update(i, { effect })} />

          <label className="flex items-center gap-2 text-sm text-zinc-600"><input type="checkbox" checked={rule.stop} onChange={(e) => update(i, { stop: e.target.checked })} /> If this rule applies, skip the rules below it</label>
          <p className="rounded-lg bg-zinc-50 px-3 py-2 text-sm text-zinc-700"><span className="text-xs font-medium uppercase tracking-wide text-zinc-500">In words </span>{describeRule(rule)}</p>
        </div>
      ))}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => onChange([...rules, blankRule()])} className="inline-flex h-9 items-center gap-1 rounded-lg border border-zinc-200 px-3 text-sm hover:border-zinc-300"><Plus className="h-4 w-4" /> Add a rule</button>
        {unused.length > 0 && (
          <select value="" onChange={(e) => { const s = STARTER_RULES.find((r) => r.id === e.target.value); if (s) onChange([...rules, { ...s, enabled: true }]); }} aria-label="Add a ready-made rule" className={field}>
            <option value="">Add a ready-made rule</option>
            {unused.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        )}
      </div>
    </div>
  );
}

function EffectEditor({ effect, onChange }: { effect: Effect; onChange: (e: Effect) => void }) {
  const kind = effect.type;
  const setKind = (t: Effect['type']) => {
    if (t === 'add_leave_days') onChange({ type: 'add_leave_days', days: 0.5 });
    else onChange({ type: t, amount: kind === 'add_leave_days' ? 1 : effect.amount, unit: kind === 'add_leave_days' ? 'days_of_pay' : effect.unit, per: kind === 'add_leave_days' ? undefined : effect.per, above: kind === 'add_leave_days' ? undefined : effect.above });
  };
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">Then</p>
      <div className="flex flex-wrap items-center gap-2">
        <select value={kind} onChange={(e) => setKind(e.target.value as Effect['type'])} aria-label="Action" className={field}>
          <option value="deduct">Deduct from pay</option>
          <option value="add">Add to pay</option>
          <option value="add_leave_days">Count as leave</option>
        </select>
        {effect.type === 'add_leave_days' ? (
          <>
            <input type="number" step="0.5" min={0} value={effect.days} onChange={(e) => onChange({ type: 'add_leave_days', days: num(e.target.value) })} aria-label="Days" className={`${field} w-24`} />
            <span className="text-sm text-zinc-500">day(s) of leave, which then count against the allowance</span>
          </>
        ) : (
          <>
            <input type="number" step="any" min={0} value={effect.amount} onChange={(e) => onChange({ ...effect, amount: num(e.target.value) })} aria-label="Amount" className={`${field} w-28`} />
            <select value={effect.unit} onChange={(e) => onChange({ ...effect, unit: e.target.value as Unit })} aria-label="Unit" className={field}>
              {UNITS.map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
            </select>
            <span className="text-sm text-zinc-500">for</span>
            <select value={effect.per ?? ''} onChange={(e) => onChange({ ...effect, per: e.target.value ? (e.target.value as MetricId) : undefined, above: e.target.value ? effect.above : undefined })} aria-label="Repeat for" className={field}>
              <option value="">the month, once</option>
              {METRICS.map((m) => <option key={m.id} value={m.id}>each unit of: {m.label}</option>)}
            </select>
            {effect.per && (
              <>
                <span className="text-sm text-zinc-500">after the first</span>
                <input type="number" step="any" min={0} value={effect.above ?? 0} onChange={(e) => onChange({ ...effect, above: num(e.target.value) })} aria-label="Threshold" className={`${field} w-20`} />
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
