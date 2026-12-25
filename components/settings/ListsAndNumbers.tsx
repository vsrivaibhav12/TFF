'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, Eye, EyeOff, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { saveListAction, saveNumbersAction } from '@/lib/actions/firm-settings';
import { MEANINGS, NUMBER_LIMITS, type FirmSettings, type ListEntry, type ListKey, type NumberKey } from '@/lib/services/firm-settings';

const LISTS: Array<{ key: ListKey; title: string; note: string; add: string }> = [
  { key: 'outcomes', title: 'What came of a follow-up', note: 'A new outcome needs a meaning, so that promises and disputes are still counted. The meaning cannot be changed later.', add: 'New outcome' },
  { key: 'channels', title: 'How bills are sent and followed up', note: 'Offered when a bill is logged as sent, and on every follow-up.', add: 'New way' },
  { key: 'modes', title: 'How a payment was received', note: 'Shown in the history. Payments are still confirmed only by Tally.', add: 'New payment mode' },
];
const NUMBERS: Array<{ key: NumberKey; label: string; note: string }> = [
  { key: 'follow_up_days', label: 'Days to the next follow-up', note: 'After Bill sent or Followed up. A Sunday moves to Monday, and a promised date still comes first.' },
  { key: 'remind_days', label: 'Days before a task is due to email about it', note: 'The morning email. 0 sends it only on the day itself.' },
  { key: 'soon_days', label: 'Days ahead shown in My day', note: 'Tasks due within this many days, on the home page.' },
];
type Row = Omit<ListEntry, 'code'> & { code: string | null; id: string };
const toRows = (l: ListEntry[]): Row[] => l.map((e) => ({ ...e, id: e.code }));

function EditList({ list, entries, ready }: { list: (typeof LISTS)[number]; entries: ListEntry[]; ready: boolean }) {
  const router = useRouter();
  const [rows, setRows] = React.useState(() => toRows(entries));
  const [changed, setChanged] = React.useState(false);
  const [busy, start] = React.useTransition();
  const count = React.useRef(0);
  const change = (next: Row[]) => { setRows(next); setChanged(true); };
  const patch = (id: string, p: Partial<Row>) => change(rows.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const move = (i: number, by: number) => { const next = [...rows]; [next[i], next[i + by]] = [next[i + by], next[i]]; change(next); };
  const meanings = MEANINGS[list.key];

  const save = () => start(async () => {
    const r = await saveListAction({ key: list.key, entries: rows.map(({ code, label, means, hidden }) => (code ? { code, label, hidden } : { code, label, means, hidden })) });
    if (!r.success) { toast.error(r.error); return; }
    setRows(toRows(r.data)); setChanged(false);
    toast.success('List saved');
    router.refresh();
  });

  return (
    <section className="tff-card tff-card-pad space-y-3" aria-label={list.title}>
      <div><h2 className="text-sm font-semibold text-slate-900">{list.title}</h2><p className="text-xs text-slate-500">{list.note}</p></div>
      <ul className="space-y-2">
        {rows.map((r, i) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2">
            <Input aria-label="Name" value={r.label} maxLength={40} disabled={!ready || busy} onChange={(e) => patch(r.id, { label: e.target.value })} className={`min-w-0 flex-1 ${r.hidden ? 'text-slate-400' : ''}`} />
            {meanings.length > 1 && !r.code && (
              <select aria-label="What it means" value={r.means} disabled={busy} onChange={(e) => patch(r.id, { means: e.target.value })} className="h-9 rounded-md border border-slate-200 bg-white px-2 text-sm">
                {meanings.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            )}
            {meanings.length > 1 && r.code && r.code !== r.means && <span className="text-xs text-slate-500">{meanings.find((m) => m.value === r.means)?.label}</span>}
            <span className="flex">
              <Button type="button" size="icon" variant="ghost" aria-label={`Move ${r.label} up`} disabled={!ready || busy || i === 0} onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></Button>
              <Button type="button" size="icon" variant="ghost" aria-label={`Move ${r.label} down`} disabled={!ready || busy || i === rows.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></Button>
              <Button type="button" size="icon" variant="ghost" aria-pressed={r.hidden} aria-label={r.hidden ? `Show ${r.label}` : `Hide ${r.label}`} title={r.hidden ? 'Hidden: old records keep it' : 'Hide'} disabled={!ready || busy}
                onClick={() => (r.code ? patch(r.id, { hidden: !r.hidden }) : change(rows.filter((x) => x.id !== r.id)))}>{r.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</Button>
            </span>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" disabled={!ready || busy} onClick={() => change([...rows, { id: `new${(count.current += 1)}`, code: null, label: '', means: 'other', hidden: false }])}><Plus className="mr-1 h-4 w-4" aria-hidden="true" />{list.add}</Button>
        {changed && <Button type="button" size="sm" variant="teal" disabled={busy} onClick={save}>{busy ? 'Saving' : 'Save list'}</Button>}
        {changed && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { setRows(toRows(entries)); setChanged(false); }}>Cancel</Button>}
      </div>
    </section>
  );
}

function EditNumbers({ settings, ready }: { settings: FirmSettings; ready: boolean }) {
  const router = useRouter();
  const [bands, setBands] = React.useState(() => settings.bands.map(String));
  const [days, setDays] = React.useState(() => Object.fromEntries(NUMBERS.map((n) => [n.key, String(settings[n.key])])) as Record<NumberKey, string>);
  const [busy, start] = React.useTransition();
  const save = () => start(async () => {
    const whole = (s: string) => (s.trim() === '' ? NaN : Number(s));
    const all = { bands: bands.map(whole), follow_up_days: whole(days.follow_up_days), remind_days: whole(days.remind_days), soon_days: whole(days.soon_days) };
    if ([...all.bands, all.follow_up_days, all.remind_days, all.soon_days].some((n) => !Number.isInteger(n))) { toast.error('Fill in every box with a whole number of days'); return; }
    const r = await saveNumbersAction(all);
    if (!r.success) { toast.error(r.error); return; }
    toast.success('Numbers saved');
    router.refresh();
  });
  return (
    <section className="tff-card tff-card-pad space-y-4" aria-label="Numbers">
      <h2 className="text-sm font-semibold text-slate-900">Numbers</h2>
      <fieldset className="space-y-1" disabled={!ready || busy}>
        <legend className="text-sm text-slate-900">Age bands end at</legend>
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
          {bands.map((b, i) => <Input key={i} type="number" min={1} max={999} aria-label={`Band ${i + 1} ends at, in days`} value={b} onChange={(e) => setBands(bands.map((x, j) => (j === i ? e.target.value : x)))} className="w-24" />)}
          days overdue
        </div>
        <p className="text-xs text-slate-500">Used on the Billing pages, for the client class too. The analytics history keeps 30, 60 and 90 so that months stay comparable.</p>
      </fieldset>
      {NUMBERS.map((n) => (
        <div key={n.key} className="space-y-1">
          <label htmlFor={n.key} className="block text-sm text-slate-900">{n.label}</label>
          <Input id={n.key} type="number" min={NUMBER_LIMITS[n.key][0]} max={NUMBER_LIMITS[n.key][1]} disabled={!ready || busy} value={days[n.key]} onChange={(e) => setDays({ ...days, [n.key]: e.target.value })} className="w-24" />
          <p className="text-xs text-slate-500">{n.note}</p>
        </div>
      ))}
      <Button type="button" size="sm" variant="teal" disabled={!ready || busy} onClick={save}>{busy ? 'Saving' : 'Save numbers'}</Button>
    </section>
  );
}

export function ListsAndNumbers({ settings, ready }: { settings: FirmSettings; ready: boolean }) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {LISTS.map((l) => <EditList key={l.key} list={l} entries={settings[l.key]} ready={ready} />)}
      <EditNumbers settings={settings} ready={ready} />
    </div>
  );
}
