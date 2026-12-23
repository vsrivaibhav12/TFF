'use client';
import { useRef, useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Ban, Check, Lock, Paperclip, RotateCcw } from 'lucide-react';
import { DockLink } from '@/components/shell/dock-link';
import { NotNeededDialog } from '@/components/trackers/not-needed-dialog';
import { ValueInput } from '@/components/trackers/value-input';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { Label } from '@/components/ui/label';
import { Pill } from '@/components/ui/pill';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { attachTrackerFileAction, openTrackerFileAction, setTrackerDetailAction, setTrackerValueAction, signStageAction, undoStageAction } from '@/lib/actions/trackers';
import { useTaskPanel } from '@/components/tasks/use-task-panel';
import type { ActionResult } from '@/lib/actions/result';
import { MAX_TRACKER_FILE, type StageItem, type TrackerColumn, type TrackerItem } from '@/lib/services/tracker-rules';
import { nameWithRegistration } from '@/lib/services/gst-registrations';
import type { TrackerRow, ValueCell } from '@/lib/services/tracker-view';
import { cn, formatDateIST } from '@/lib/utils';

interface Shared { columns: Map<string, TrackerColumn>; people: Record<string, string>; canFill: boolean; canSign: boolean }
type Run = (work: () => Promise<ActionResult<unknown>>, after?: (data: unknown) => void) => void;

/** Save, say what went wrong if it did, and bring the table up to date. */
function useRun(): [boolean, Run] {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [refreshing, start] = useTransition();
  return [saving || refreshing, async (work, after) => {
    setSaving(true);
    const r = await work().catch(() => null);
    setSaving(false);
    if (r?.success) after?.(r.data); else toast.error(r && !r.success ? r.error : 'Could not save. Try again');
    start(() => router.refresh());
  }];
}

const CELL = 'flex min-h-8 w-full items-center rounded-lg px-2 py-1 text-left text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-teal-600';
const Quiet = ({ children, title }: { children: ReactNode; title?: string }) => <span title={title} className="flex min-h-8 items-center gap-1.5 px-2 text-xs text-slate-500">{children}</span>;

export function TrackerGrid({ rows, items, columns, people, counts, base, canFill, canSign, isAdmin, subServiceId }: {
  rows: TrackerRow[]; items: TrackerItem[]; columns: TrackerColumn[]; people: Record<string, string>; counts: Record<string, { signed: number; needed: number }>;
  base: string; canFill: boolean; canSign: boolean; isAdmin: boolean; subServiceId: string;
}) {
  const { openId } = useTaskPanel(rows.map((r) => ({ id: r.taskId })));
  const [dropping, setDropping] = useState<TrackerRow | null>(null);
  const shared: Shared = { columns: new Map(columns.map((c) => [c.id, c])), people, canFill, canSign };
  if (rows.length === 0) return <div className="tff-card px-5 py-12 text-center text-sm text-slate-500">No work in this view. Try another view or period.</div>;
  const th = 'whitespace-nowrap px-3 py-2.5 text-left text-xs font-medium text-slate-500';
  return (
    <div className="tff-card relative overflow-x-auto" data-testid="tracker-grid">
      <table className="w-full text-[13px]">
        <thead><tr className="border-b border-[#E8EAEE]">
          <th scope="col" className={cn(th, 'sticky left-0 z-10 bg-white pl-4')}>Client</th>
          <th scope="col" className={th}>Person</th><th scope="col" className={th}>Target</th><th scope="col" className={th}>Due</th>
          {items.map((i) => (i.type === 'stage'
            ? <th scope="col" key={i.id} className={cn(th, 'text-slate-700')}>{i.name}<span className="ml-1.5 font-normal tabular-nums text-slate-500">{counts[i.id]?.signed ?? 0}/{counts[i.id]?.needed ?? 0}</span></th>
            : <th scope="col" key={i.columnId} className={cn(th, shared.columns.get(i.columnId)?.kind === 'amount' && 'text-right')}>{shared.columns.get(i.columnId)?.name}</th>))}
          <th scope="col" className={th}>Notes</th>
          {isAdmin && <th scope="col" className={th}><span className="sr-only">More</span></th>}
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.taskId} className="tff-row group align-middle" aria-current={openId === r.taskId ? 'true' : undefined}>
              <th scope="row" className="sticky left-0 z-10 min-w-[200px] max-w-[260px] bg-white px-4 py-2 text-left font-normal group-hover:bg-[#F8FBFB]">
                <DockLink item={{ type: 'task', id: r.taskId }} href={`${base}/tasks/${r.taskId}`} label={r.client} className="block truncate font-medium text-slate-900 hover:text-teal-700" title={r.client}>{r.client}</DockLink>
                {r.registration && <span className="block truncate text-xs text-slate-500" title={r.gstin}>{r.registration} · <span className="tabular-nums">{r.gstin}</span></span>}
                <span className="mt-0.5 flex flex-wrap gap-1">{r.done && <Pill tone="good">Done</Pill>}{r.late && <Pill tone="bad">Late</Pill>}{r.waiting && <Pill tone="warn">Waiting on client</Pill>}</span>
              </th>
              <td className="whitespace-nowrap px-3 py-2">{r.owner ? <span className="flex items-center gap-2" title={r.owner}><InitialsAvatar name={r.owner} />{r.owner.split(' ')[0]}</span> : <span className="text-slate-500">Nobody</span>}</td>
              <td className="px-1 py-1"><TargetCell row={r} canFill={canFill} /></td>
              <td className="whitespace-nowrap px-3 py-2 text-slate-600">{r.due ? formatDateIST(r.due) : '—'}</td>
              {items.map((i) => (i.type === 'stage'
                ? <td key={i.id} className="px-1 py-1"><StageCell stage={i} row={r} {...shared} /></td>
                : <td key={i.columnId} className="px-1 py-1">{r.cells[i.columnId] && shared.columns.get(i.columnId) && <ColumnCell column={shared.columns.get(i.columnId)!} cell={r.cells[i.columnId]} row={r} {...shared} />}</td>))}
              <td className="px-1 py-1"><NoteCell row={r} canFill={canFill} /></td>
              {isAdmin && <td className="px-2 py-1">{!r.done && <Button size="icon" variant="ghost" className="h-8 w-8 text-slate-400 hover:text-slate-700" title="Not needed for this client" aria-label={`${r.client} does not need this`} onClick={() => setDropping(r)}><Ban className="h-4 w-4" /></Button>}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {dropping && <NotNeededDialog client={{ id: dropping.clientId, registrationId: dropping.registrationId, name: nameWithRegistration(dropping.client, dropping.registration ? dropping.gstin : null, dropping.registration) }} subServiceId={subServiceId} taskId={dropping.taskId} onClose={() => setDropping(null)} />}
    </div>
  );
}

function StageCell({ stage, row, columns, people, canSign }: Shared & { stage: StageItem; row: TrackerRow }) {
  const st = row.stages[stage.id];
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [bill, setBill] = useState({ reference: row.billReference, amount: row.billAmount ? String(row.billAmount) : '' });
  const [busy, run] = useRun();
  if (!st) return null;
  if (st.state === 'not_needed') return <Quiet>Not needed</Quiet>;
  if (st.state === 'waiting') return <Quiet title={st.why}><Lock className="h-3 w-3 shrink-0" aria-hidden="true" />{st.why}</Quiet>;
  if (st.state === 'others') return <Quiet title={st.why}>{st.why}</Quiet>;

  if (st.state === 'done') {
    const who = st.signed.byName ?? 'Someone who left';
    const face = <><Check className="mr-1.5 h-3.5 w-3.5 shrink-0 text-green-700" aria-hidden="true" /><span className="whitespace-nowrap">{who.split(' ')[0]}<span className="ml-1 text-slate-500">{formatDateIST(st.signed.at)}</span></span></>;
    if (!canSign || row.done) return <span className={CELL} title={who}>{face}</span>;
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild><button type="button" className={cn(CELL, 'hover:bg-slate-100')} aria-label={`${stage.name} signed by ${who}`}>{face}</button></PopoverTrigger>
        <PopoverContent className="w-64 space-y-3 text-sm" align="start">
          <p>{stage.name} signed by {who} on {formatDateIST(st.signed.at)}.</p>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => undoStageAction({ task_id: row.taskId, stage_id: stage.id }), () => setOpen(false))}><RotateCcw className="h-3.5 w-3.5" /> Undo sign-off</Button>
        </PopoverContent>
      </Popover>
    );
  }

  if (!canSign || row.done) return <Quiet>Not signed</Quiet>;
  const askBill = stage.then.askFee && (row.billable || stage.then.complete);
  const files = st.missing.filter((id) => columns.get(id)?.kind === 'file');
  const typed = st.missing.filter((id) => columns.get(id)?.kind !== 'file');
  const sign = () => run(
    () => signStageAction({ task_id: row.taskId, stage_id: stage.id, values, ...(askBill && bill.amount.trim() && { bill: { reference: bill.reference, amount: Number(bill.amount.replace(/[,\s]/g, '')) } }) }),
    (d) => {
      const r = d as { note: string | null; completed: boolean };
      setOpen(false);
      if (r.note) toast.warning(r.note); else toast.success(r.completed ? `${stage.name} signed and the task is completed` : `${stage.name} signed`);
    },
  );
  const button = { size: 'sm', variant: 'outline', className: 'h-8 whitespace-nowrap text-xs', disabled: busy, 'aria-label': `Sign ${stage.name} for ${row.client}`, children: busy ? 'Saving…' : 'Sign off' } as const;
  // Nothing to ask: one click.
  if (st.missing.length === 0 && !askBill) return <Button {...button} onClick={sign} />;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button {...button} /></PopoverTrigger>
      <PopoverContent className="w-72" align="start">
        <form className="space-y-3 text-sm" onSubmit={(e) => { e.preventDefault(); sign(); }}>
          <p className="font-medium text-slate-900">{stage.name}: {row.client}</p>
          {files.map((id) => <p key={id} className="text-slate-600">Attach {columns.get(id)?.name} in its column first.</p>)}
          {typed.map((id, n) => <div key={id} className="space-y-1"><Label className="text-xs">{columns.get(id)?.name}</Label><ValueInput column={columns.get(id)!} people={people} value={values[id] ?? ''} onChange={(v) => setValues((x) => ({ ...x, [id]: v }))} /></div>)}
          {askBill && (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1"><Label className="text-xs">Bill number</Label><Input className="h-9" value={bill.reference} onChange={(e) => setBill({ ...bill, reference: e.target.value })} aria-label="Bill number" /></div>
              <div className="space-y-1"><Label className="text-xs">Fee</Label><Input className="h-9" inputMode="decimal" value={bill.amount} onChange={(e) => setBill({ ...bill, amount: e.target.value })} aria-label="Fee" /></div>
              {!row.billable && <p className="col-span-2 text-xs text-slate-500">This task is marked as not billable, so these can stay blank.</p>}
            </div>
          )}
          <Button type="submit" size="sm" disabled={busy || files.length > 0 || typed.some((id) => !values[id]?.trim())}><Check className="h-3.5 w-3.5" /> {busy ? 'Saving…' : 'Sign off'}</Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

function ColumnCell({ column, cell, row, people, canFill }: Shared & { column: TrackerColumn; cell: ValueCell; row: TrackerRow }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(cell.value);
  const [busy, run] = useRun();
  const picker = useRef<HTMLInputElement>(null);
  if (cell.state === 'not_needed') return <Quiet>Not needed</Quiet>;
  const right = column.kind === 'amount' && 'justify-end tabular-nums';
  const locked = !canFill || cell.state === 'locked';
  const face = cell.shown ? <span className="max-w-[180px] truncate" title={cell.shown}>{cell.shown}</span> : null;

  if (column.kind === 'file') {
    const show = () => run(() => openTrackerFileAction(cell.value), (d) => { window.location.assign((d as { url: string }).url); });
    return (
      <span className="flex items-center gap-1">
        {cell.value && <button type="button" className={cn(CELL, 'w-auto text-teal-700 hover:underline')} onClick={show} disabled={busy}>{face}</button>}
        {!locked && !row.done && <>
          <Button size="sm" variant="ghost" className="h-8 text-xs text-slate-500" disabled={busy} onClick={() => picker.current?.click()} aria-label={`${cell.value ? 'Replace' : 'Attach'} ${column.name} for ${row.client}`}><Paperclip className="h-3.5 w-3.5" />{busy ? 'Saving…' : cell.value ? '' : 'Attach'}</Button>
          <input ref={picker} type="file" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            if (f.size > MAX_TRACKER_FILE) { toast.error('The file must be 4 MB or less'); return; }
            const form = new FormData();
            form.set('task_id', row.taskId); form.set('column_id', column.id); form.set('file', f);
            run(() => attachTrackerFileAction(form));
          }} />
        </>}
      </span>
    );
  }
  if (locked) return cell.shown ? <span className={cn(CELL, right)} title={cell.why || undefined}>{face}</span> : <Quiet title={cell.why || undefined}>{cell.why || '—'}</Quiet>;
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) setValue(cell.value); }}>
      <PopoverTrigger asChild><button type="button" className={cn(CELL, 'hover:bg-slate-100', right, !face && 'text-slate-400')} aria-label={`${column.name} for ${row.client}: ${cell.shown || 'blank'}`}>{face ?? 'Add'}</button></PopoverTrigger>
      <PopoverContent className="w-64" align="start">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => setTrackerValueAction({ task_id: row.taskId, column_id: column.id, value }), () => setOpen(false)); }}>
          <Label className="text-xs">{column.name}</Label>
          <ValueInput column={column} people={people} value={value} onChange={setValue} />
          {column.scope !== 'job' && <p className="text-xs text-slate-500">{column.scope === 'client' ? 'Saved for the client, on every tracker.' : 'Saved for the client and this financial year, on every tracker.'}</p>}
          <Button type="submit" size="sm" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

function TargetCell({ row, canFill }: { row: TrackerRow; canFill: boolean }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(row.target ?? '');
  const [busy, run] = useRun();
  const face = row.target ? formatDateIST(row.target) : null;
  if (!canFill || row.done) return <span className={cn(CELL, 'whitespace-nowrap')}>{face ?? '—'}</span>;
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) setValue(row.target ?? ''); }}>
      <PopoverTrigger asChild><button type="button" className={cn(CELL, 'whitespace-nowrap hover:bg-slate-100', !face && 'text-slate-400')} aria-label={`Target date for ${row.client}: ${face ?? 'blank'}`}>{face ?? 'Add'}</button></PopoverTrigger>
      <PopoverContent className="w-60" align="start">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => setTrackerDetailAction({ task_id: row.taskId, field: 'target_date', value: value || null }), () => setOpen(false)); }}>
          <Label className="text-xs">Target date</Label>
          <Input type="date" className="h-9" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Target date" />
          <Button type="submit" size="sm" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

function NoteCell({ row, canFill }: { row: TrackerRow; canFill: boolean }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(row.note);
  const [busy, run] = useRun();
  const face = <span className="max-w-[220px] truncate" title={row.note || undefined}>{row.note || (canFill && !row.done ? 'Add' : '—')}</span>;
  if (!canFill || row.done) return <span className={CELL}>{face}</span>;
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) setValue(row.note); }}>
      <PopoverTrigger asChild><button type="button" className={cn(CELL, 'hover:bg-slate-100', !row.note && 'text-slate-400')} aria-label={`Note for ${row.client}`}>{face}</button></PopoverTrigger>
      <PopoverContent className="w-80" align="end">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => setTrackerDetailAction({ task_id: row.taskId, field: 'tracker_note', value: value.trim() || null }), () => setOpen(false)); }}>
          <Textarea rows={4} maxLength={1000} value={value} onChange={(e) => setValue(e.target.value)} aria-label="Note" />
          <Button type="submit" size="sm" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
