'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { previewRuleAction, ruleColumnsAction, saveRuleAction } from '@/lib/actions/rules';
import type { SavedRule } from '@/lib/repositories/rules';
import type { RulePreview } from '@/lib/services/rule-service';
import { opsOf, RULE_OP_LABEL, type RuleAction, type RuleColumn, type RuleDefinition, type RuleOp } from '@/lib/services/rules';
import type { Option } from '@/lib/services/sheet/library';
import { formatDateIST } from '@/lib/utils';

const SELECT = 'h-9 min-w-0 rounded-lg border border-slate-300 bg-white px-2 text-sm';
const LIMIT = 200;
const BLANK: RuleDefinition = { when: { kind: 'date', columnId: '', days: 0 }, if: [], then: [{ kind: 'notify', who: 'admins', people: [], columnId: '', message: '' }] };

/** Make or change a rule: when, if, then. It is shown at work on the past 30 days before it can be turned on. */
export function RuleDialog({ rule, sources, staff, children }: { rule?: SavedRule; sources: Option[]; staff: Option[]; children: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      {open && <Form rule={rule} sources={sources} staff={staff} close={(saved) => { setOpen(false); if (saved) router.refresh(); }} />}
    </Dialog>
  );
}

function Form({ rule, sources, staff, close }: { rule?: SavedRule; sources: Option[]; staff: Option[]; close: (saved: boolean) => void }) {
  const [name, setName] = React.useState(rule?.name ?? '');
  const [source, setSource] = React.useState(rule?.source ?? 'bills');
  const [def, setDef] = React.useState<RuleDefinition>(rule?.definition ?? BLANK);
  const [loaded, setLoaded] = React.useState<{ source: string; columns: RuleColumn[] } | null>(null);
  const [seen, setSeen] = React.useState<RulePreview | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, start] = React.useTransition();

  React.useEffect(() => {
    let gone = false;
    void ruleColumnsAction(source).catch(() => null).then((r) => { if (gone) return; if (r?.success) setLoaded({ source, columns: r.data }); else setError(r?.error ?? 'Could not read the columns. Try again'); });
    return () => { gone = true; };
  }, [source]);

  const columns = loaded?.source === source ? loaded.columns : null;
  const change = (d: Partial<RuleDefinition>) => { setDef({ ...def, ...d }); setSeen(null); setError(null); };
  const setAction = (at: number, a: RuleAction) => change({ then: def.then.map((x, i) => (i === at ? a : x)) });
  const check = () => start(async () => {
    const r = await previewRuleAction({ source, definition: def }).catch(() => null);
    if (r?.success) { setSeen(r.data); setError(null); } else setError(r?.error ?? 'Could not check the rule. Try again');
  });
  const save = (on: boolean) => start(async () => {
    const r = await saveRuleAction({ id: rule?.id ?? null, name, source, definition: def, on }).catch(() => null);
    if (!r?.success) { setError(r?.error ?? 'Could not save. Try again'); return; }
    toast.success(!on ? 'Saved. The rule is off' : byHand ? 'Saved. Press Run now when you want it' : 'The rule is on. It runs each morning, or when you press Run now');
    close(true);
  });
  const isRegister = source.startsWith('register:');
  const w = def.when;
  const byHand = w.kind === 'manual';

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{rule ? 'Change rule' : 'New rule'}</DialogTitle>
        <DialogDescription>Rules run each morning at about 7:50 am, and whenever you press Run now. They never change anything in Tally, record a payment, finish a task, sign a stage or message a client.</DialogDescription>
      </DialogHeader>
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="rule-name">Name</Label><Input id="rule-name" value={name} maxLength={80} placeholder="Chase large bills" onChange={(e) => setName(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="rule-source">About</Label>
            <select id="rule-source" className={`${SELECT} w-full`} value={source} disabled={!!rule} onChange={(e) => { setSource(e.target.value); setDef(BLANK); setSeen(null); setError(null); }}>{sources.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
          </div>
        </div>
        {!columns ? !error && <p className="text-sm text-slate-500">Reading the columns…</p> : (
          <>
            <Part title="When">
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label="When" className={SELECT} value={w.kind} onChange={(e) => change({ when: e.target.value === 'added' ? { kind: 'added' } : e.target.value === 'manual' ? { kind: 'manual' } : e.target.value === 'date' ? { kind: 'date', columnId: '', days: 0 } : { kind: 'change', columnId: '', to: '' } })}>
                  <option value="date">A date arrives</option><option value="change">A value changes</option><option value="added">{source === 'bills' ? 'A new bill arrives' : 'One is added'}</option><option value="manual">Only when I press Run now</option>
                </select>
                {w.kind === 'date' && <><Days value={w.days} label="Days from the date" on={(days) => change({ when: { ...w, days } })} /><Pick label="Date column" columns={columns.filter((c) => c.kind === 'date')} value={w.columnId} on={(columnId) => change({ when: { ...w, columnId } })} /></>}
                {w.kind === 'change' && <><Pick label="Column" columns={columns} value={w.columnId} on={(columnId) => change({ when: { ...w, columnId, to: '' } })} />{w.columnId && <><span className="text-sm text-slate-500">to</span><Value label="New value" column={columns.find((c) => c.id === w.columnId)} staff={staff} any value={w.to} on={(to) => change({ when: { ...w, to } })} /></>}</>}
              </div>
            </Part>
            <Part title="If (optional)">
              {def.if.map((c, i) => {
                const column = columns.find((x) => x.id === c.columnId);
                const set = (p: Partial<typeof c>) => change({ if: def.if.map((x, n) => (n === i ? { ...x, ...p } : x)) });
                return (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <Pick label={`Condition ${i + 1}`} columns={columns} value={c.columnId} on={(columnId) => set({ columnId, op: 'is', value: '' })} />
                    {column && <select aria-label="Comparison" className={SELECT} value={c.op} onChange={(e) => set({ op: e.target.value as RuleOp })}>{opsOf(column.kind).map((o) => <option key={o} value={o}>{RULE_OP_LABEL[o]}</option>)}</select>}
                    {column && c.op !== 'filled' && c.op !== 'blank' && <Value label="Compared with" column={column} staff={staff} today value={c.value} on={(value) => set({ value })} />}
                    <Remove label="Remove this condition" on={() => change({ if: def.if.filter((_, n) => n !== i) })} />
                  </div>
                );
              })}
              {def.if.length < 5 && <Add on={() => change({ if: [...def.if, { columnId: '', op: 'is', value: '' }] })}>Add a condition</Add>}
            </Part>
            <Part title="Then">
              {def.then.map((a, i) => (
                <div key={i} className="space-y-2 rounded-lg border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <select aria-label="What to do" className={SELECT} value={a.kind} onChange={(e) => setAction(i, e.target.value === 'notify' ? BLANK.then[0] : e.target.value === 'assign' ? { kind: 'assign', userId: '' } : { kind: 'set', columnId: '', value: '', from: '', days: 0 })}>
                      <option value="notify">Tell someone</option>{!isRegister && <option value="assign">Assign it</option>}<option value="set">Fill in a column</option>
                    </select>
                    {a.kind === 'notify' && <select aria-label="Who to tell" className={SELECT} value={a.who} onChange={(e) => setAction(i, { ...a, who: e.target.value as typeof a.who, people: [], columnId: '' })}><option value="admins">The admins</option><option value="people">People I choose</option><option value="column">The person in a column</option></select>}
                    {a.kind === 'notify' && a.who === 'column' && <Pick label="Person column" columns={columns.filter((c) => c.kind === 'person')} value={a.columnId} on={(columnId) => setAction(i, { ...a, columnId })} />}
                    {a.kind === 'assign' && <Person label="Assign to" staff={staff} value={a.userId} on={(userId) => setAction(i, { ...a, userId })} />}
                    {a.kind === 'set' && <SetColumn a={a} columns={columns} staff={staff} on={(x) => setAction(i, x)} />}
                    {def.then.length > 1 && <Remove label="Remove this step" on={() => change({ then: def.then.filter((_, n) => n !== i) })} />}
                  </div>
                  {a.kind === 'notify' && a.who === 'people' && <div className="grid max-h-36 gap-x-4 overflow-y-auto sm:grid-cols-2">{staff.map((s) => <label key={s.value} className="flex items-center gap-2 py-1 text-sm text-slate-700"><input type="checkbox" className="accent-teal-600" checked={a.people.includes(s.value)} onChange={(e) => setAction(i, { ...a, people: e.target.checked ? [...a.people, s.value] : a.people.filter((p) => p !== s.value) })} />{s.label}</label>)}</div>}
                  {a.kind === 'notify' && <><Input aria-label="Message" value={a.message} maxLength={300} placeholder="Call the client today" onChange={(e) => setAction(i, { ...a, message: e.target.value })} /><p className="text-xs text-slate-500">The name of the {isRegister ? 'row' : 'record'} is shown above the message. Only people who may see it are told, and anyone with more than three gets one summary.</p></>}
                </div>
              ))}
              {def.then.length < 3 && <Add on={() => change({ then: [...def.then, { kind: 'set', columnId: '', value: '', from: '', days: 0 }] })}>Add a step</Add>}
            </Part>
          </>
        )}
        {seen && (
          <section aria-live="polite" className="tff-note space-y-2 border border-slate-200 bg-slate-50 text-slate-900">
            <p className="font-medium">{seen.sentence}</p>
            {seen.count === null ? <p className="text-sm text-slate-600">No history is kept of this column, so the past 30 days cannot be shown.</p>
              : seen.count === 0 ? <p className="text-sm text-slate-600">{byHand ? 'Nothing fits it at the moment.' : 'In the past 30 days it would not have acted on anything.'}</p>
                : <>
                  <p className="text-sm text-slate-600">{byHand ? `Run now, it would act on ${seen.count}. Saving does not run it.` : `In the past 30 days it would have acted ${seen.count} ${seen.count === 1 ? 'time' : 'times'}, going by how things are now. Nothing from the past is acted on when you turn it on.`}</p>
                  <ul className="max-h-40 overflow-y-auto text-sm">{seen.sample.map((s, i) => <li key={i} className="flex justify-between gap-3 py-0.5"><span className="truncate">{s.label}</span><span className="shrink-0 text-slate-500">{formatDateIST(s.on)}</span></li>)}</ul>
                  {seen.count > seen.sample.length && <p className="text-xs text-slate-500">The latest {seen.sample.length} are shown.</p>}
                </>}
            {seen.busiest * def.then.length > LIMIT && <p className="text-sm text-amber-700">{byHand ? 'It' : 'On one day it'} would have done more than {LIMIT} things. A rule stops and turns itself off at that point. Add a condition.</p>}
          </section>
        )}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={() => close(false)}>Cancel</Button>
        <Button variant="outline" disabled={busy || !columns || !name.trim()} onClick={() => save(false)}>Save, turned off</Button>
        {seen ? <Button disabled={busy || !name.trim()} onClick={() => save(true)}>{busy ? 'Saving…' : byHand ? 'Save' : 'Turn on'}</Button> : <Button disabled={busy || !columns} onClick={check}>{busy ? 'Checking…' : 'See what it would do'}</Button>}
      </DialogFooter>
    </DialogContent>
  );
}

const Part = ({ title, children }: { title: string; children: React.ReactNode }) => <fieldset className="space-y-2"><legend className="mb-1.5 text-sm font-medium">{title}</legend>{children}</fieldset>;
const Add = ({ on, children }: { on: () => void; children: React.ReactNode }) => <Button type="button" size="sm" variant="ghost" onClick={on}><Plus className="mr-1 h-4 w-4" />{children}</Button>;
const Remove = ({ label, on }: { label: string; on: () => void }) => <button type="button" aria-label={label} onClick={on} className="ml-auto rounded p-1 text-slate-400 hover:text-slate-700"><X className="h-4 w-4" /></button>;
function Pick({ label, columns, value, on }: { label: string; columns: RuleColumn[]; value: string; on: (id: string) => void }) {
  return <select aria-label={label} className={`${SELECT} max-w-56`} value={value} onChange={(e) => on(e.target.value)}><option value="">Choose a column</option>{columns.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>;
}
function Person({ label, staff, value, on }: { label: string; staff: Option[]; value: string; on: (id: string) => void }) {
  return <select aria-label={label} className={SELECT} value={value} onChange={(e) => on(e.target.value)}><option value="">Choose a person</option>{staff.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>;
}
/** Days before or after a date. */
function Days({ value, label, on }: { value: number; label: string; on: (n: number) => void }) {
  const [after, setAfter] = React.useState(value >= 0);
  const put = (n: number, a: boolean) => on(n === 0 ? 0 : a ? n : -n);
  return (
    <>
      <input type="number" aria-label={label} min={0} max={365} className={`${SELECT} w-20`} value={Math.abs(value)} onChange={(e) => put(Math.min(365, Math.max(0, Math.round(Number(e.target.value) || 0))), after)} />
      <select aria-label="Before or after" className={SELECT} value={after ? 'after' : 'before'} onChange={(e) => { const a = e.target.value === 'after'; setAfter(a); put(Math.abs(value), a); }}><option value="before">days before</option><option value="after">days after</option></select>
    </>
  );
}
/** A value that fits the column. `any` allows no value; `today` allows the day the rule runs. */
function Value({ label, column, staff, value, on, any, today }: { label: string; column?: RuleColumn; staff: Option[]; value: string; on: (v: string) => void; any?: boolean; today?: boolean }) {
  if (!column) return null;
  const options = column.kind === 'person' ? staff : column.kind === 'yesno' ? ['Yes', 'No'].map((v) => ({ value: v, label: v })) : column.labels ? Object.entries(column.labels).filter(([, l]) => l).map(([v, l]) => ({ value: v, label: l })) : column.kind === 'choice' ? column.options ?? [] : null;
  if (options) return <select aria-label={label} className={SELECT} value={value} onChange={(e) => on(e.target.value)}><option value="">{any ? 'anything' : 'Choose'}</option>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
  if (column.kind === 'date' && today) return (
    <>
      <select aria-label={label} className={SELECT} value={value === 'today' ? 'today' : 'day'} onChange={(e) => on(e.target.value === 'today' ? 'today' : '')}><option value="today">today</option><option value="day">this date</option></select>
      {value !== 'today' && <input type="date" aria-label="Date" className={SELECT} value={value} onChange={(e) => on(e.target.value)} />}
    </>
  );
  return <input type={column.kind === 'date' ? 'date' : 'text'} inputMode={column.kind === 'amount' ? 'decimal' : undefined} aria-label={label} className={`${SELECT} w-44`} placeholder={any ? 'anything' : ''} value={value} maxLength={500} onChange={(e) => on(e.target.value)} />;
}
function SetColumn({ a, columns, staff, on }: { a: Extract<RuleAction, { kind: 'set' }>; columns: RuleColumn[]; staff: Option[]; on: (a: RuleAction) => void }) {
  const column = columns.find((c) => c.id === a.columnId);
  const can = columns.filter((c) => c.set);
  return (
    <>
      <Pick label="Column to fill in" columns={can} value={a.columnId} on={(columnId) => on({ kind: 'set', columnId, value: '', from: columns.find((c) => c.id === columnId)?.kind === 'date' ? 'today' : '', days: 0 })} />
      {can.length === 0 && <span className="text-xs text-slate-500">Add a column of your own first</span>}
      {column && <span className="text-sm text-slate-500">with</span>}
      {column && (column.kind === 'date'
        ? <><Days value={a.days} label="Days to add" on={(days) => on({ ...a, days })} /><select aria-label="Counted from" className={`${SELECT} max-w-52`} value={a.from} onChange={(e) => on({ ...a, from: e.target.value })}><option value="today">the day it runs</option>{columns.filter((c) => c.kind === 'date').map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></>
        : <Value label="Value" column={column} staff={staff} value={a.value} on={(value) => on({ ...a, value })} />)}
    </>
  );
}
