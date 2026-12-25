'use client';

import * as React from 'react';
import { toast } from 'sonner';
import type { ActionResult } from '@/lib/actions/result';
import { applyValues, mergeRows, type Apply, type Edit, type Recent, type RowSaved, type SheetRecord } from '@/lib/services/sheet/rows';
import type { CellValue } from '@/lib/services/sheet/cells';
import { cellKey, type CellEdit } from '@/components/sheet/sheet-grid';

/** Rows in one request, so a large paste never runs into the server's time limit. */
const BATCH = 50;
const COULD_NOT = 'Could not reach the server. Try again';

/** How one sheet saves. The answers come back one for each row; a row nobody sent may be among them when it shares a value. */
export interface SheetApi<R extends SheetRecord> {
  save: (rows: Array<{ row: R; edits: Edit[] }>) => Promise<ActionResult<RowSaved[]>>;
  undo: (steps: unknown[]) => Promise<ActionResult<RowSaved[]>>;
}
export interface Noun { one: string; many: string }

/** Saving by row id, where undo is the old values sent back the same way, with the same check for newer changes. */
export function cellApi<R extends SheetRecord>(action: (input: { rows: Array<{ id: string; edits: Edit[] }> }) => Promise<ActionResult<RowSaved[]>>): SheetApi<R> {
  return {
    async save(rows) {
      const r = await action({ rows: rows.map(({ row, edits }) => ({ id: row.id, edits })) });
      if (!r.success) return r;
      const sent = new Map(rows.map((x) => [x.row.id, x.edits]));
      return { ...r, data: r.data.map((x) => {
        const refused = new Set([...x.clashed, ...x.problems.map((p) => p.columnId)]);
        const back = (sent.get(x.id) ?? []).filter((e) => e.columnId in x.now && !refused.has(e.columnId)).map((e): Edit => ({ columnId: e.columnId, seen: x.now[e.columnId], value: e.seen }));
        return back.length ? { ...x, undo: { id: x.id, edits: back } } : x;
      }) };
    },
    undo: (steps) => action({ rows: steps as Array<{ id: string; edits: Edit[] }> }),
  };
}

export interface Clash<R> { row: R; by: string | null; mine: CellEdit[] }
/** Edits on their way, by cell: the latest value typed, and how many requests still carry the cell. */
type Waiting = Map<string, CellEdit & { count: number }>;
export interface Failed { text: string; message: string }

/**
 * What the sheet shows, and saving it. An edit shows at once and is saved behind it, one request after another, so that
 * a second edit to a row is always compared with how the first one left it.
 */
export function useSaving<R extends SheetRecord>({ incoming, readAt, textOf, api, noun, apply = applyValues, onSaved }: {
  incoming: R[]; readAt: number; textOf: (columnId: string, value: CellValue) => string; api: SheetApi<R>; noun: Noun;
  /** Puts new values on a row, for a sheet that works something out from them. */
  apply?: Apply<R>;
  /** Called when a round of saving is over, for a sheet whose rows have to be read again. */
  onSaved?: () => void;
}) {
  const [from, setFrom] = React.useState(incoming);
  const [base, setBase] = React.useState(incoming);
  const [kept, setRows] = React.useState(incoming);
  let rows = kept;
  const [errors, setErrors] = React.useState<Map<string, Failed>>(new Map());
  const [saving, setSaving] = React.useState<Waiting>(new Map());
  const [recent, setRecent] = React.useState<Map<string, Recent>>(new Map());
  const [clashes, setClashes] = React.useState<Clash<R>[]>([]);
  // Fresh rows from the server replace what is shown, except what this person has saved or typed since they were read.
  if (incoming !== from) {
    const typed = new Map<string, Record<string, CellValue>>();
    for (const w of saving.values()) typed.set(w.rowId, { ...typed.get(w.rowId), [w.columnId]: w.value });
    const fresh = mergeRows(incoming, readAt, recent, typed, apply);
    setFrom(incoming);
    setBase(fresh.base);
    setRows(fresh.shown);
    rows = fresh.shown; // the sheet arranges the rows in this same render
  }

  /** The rows as the server last gave them: what an edit is compared with. */
  const server = React.useRef(new Map<string, R>());
  React.useEffect(() => { server.current = new Map(base.map((r) => [r.id, r])); }, [base]);
  const queue = React.useRef<Promise<void>>(Promise.resolve());
  const undos = React.useRef<unknown[][]>([]);
  const waiting = React.useRef<Waiting>(new Map());

  const start = (cells: CellEdit[]) => {
    for (const c of cells) { const k = cellKey(c.rowId, c.columnId); waiting.current.set(k, { ...c, count: (waiting.current.get(k)?.count ?? 0) + 1 }); }
    setSaving(new Map(waiting.current));
  };
  const finish = (cells: CellEdit[]) => {
    for (const c of cells) {
      const k = cellKey(c.rowId, c.columnId);
      const w = waiting.current.get(k);
      if (w && w.count > 1) waiting.current.set(k, { ...w, count: w.count - 1 }); else waiting.current.delete(k);
    }
    setSaving(new Map(waiting.current));
  };
  const show = (changes: Map<string, Record<string, CellValue>>) => setRows((now) => now.map((r) => { const c = changes.get(r.id); return c ? apply(r, c) : r; }));

  /** Take in what the server says is there now. A cell with a newer edit still waiting keeps showing that edit. */
  const settle = (results: RowSaved[]) => {
    const changes = new Map<string, Record<string, CellValue>>();
    for (const r of results) {
      const row = server.current.get(r.id);
      if (row) server.current.set(r.id, apply(row, r.now));
      const seen = Object.entries(r.now).filter(([c]) => !waiting.current.has(cellKey(r.id, c)));
      if (seen.length) changes.set(r.id, Object.fromEntries(seen));
    }
    show(changes);
    setRecent((now) => { const next = new Map(now); for (const r of results) if (Object.keys(r.now).length) next.set(r.id, { savedAt: r.at, now: { ...next.get(r.id)?.now, ...r.now } }); return next; });
  };
  /** Put refused cells back to what the server has. */
  const putBack = (cells: Array<{ rowId: string; columnId: string }>) => {
    const changes = new Map<string, Record<string, CellValue>>();
    for (const { rowId, columnId } of cells) {
      if (waiting.current.has(cellKey(rowId, columnId))) continue;
      changes.set(rowId, { ...changes.get(rowId), [columnId]: server.current.get(rowId)?.values[columnId] ?? null });
    }
    show(changes);
  };
  const fail = (cells: Array<{ rowId: string; columnId: string; text: string; message: string }>) => setErrors((now) => {
    const next = new Map(now);
    for (const c of cells) next.set(cellKey(c.rowId, c.columnId), { text: c.text, message: c.message });
    return next;
  });
  const clearErrors = (keys: string[]) => setErrors((now) => { if (!keys.some((k) => now.has(k))) return now; const next = new Map(now); keys.forEach((k) => next.delete(k)); return next; });

  function edit(cells: CellEdit[]) {
    if (cells.length === 0) return;
    const byRow = new Map<string, CellEdit[]>();
    for (const c of cells) byRow.set(c.rowId, [...(byRow.get(c.rowId) ?? []), c]);
    const keys = cells.map((c) => cellKey(c.rowId, c.columnId));
    clearErrors(keys);
    start(cells);
    const unanswered = new Set(cells);
    const unsettled = new Set(cells);
    show(new Map([...byRow].map(([id, l]) => [id, Object.fromEntries(l.map((c) => [c.columnId, c.value]))])));

    queue.current = queue.current.then(async () => {
      const ids = [...byRow.keys()];
      const back: unknown[] = [];
      let refused = 0;
      let done = 0;
      for (let i = 0; i < ids.length; i += BATCH) {
        const batch = ids.slice(i, i + BATCH);
        const part = batch.filter((id) => server.current.has(id));
        const gone = batch.filter((id) => !server.current.has(id)).flatMap((id) => byRow.get(id)!);
        if (gone.length) {
          gone.forEach((c) => { unanswered.delete(c); unsettled.delete(c); });
          finish(gone);
          refused += batch.length - part.length;
          toast.error('Not saved', { description: `The ${noun.one} left the list before the change could be saved` });
        }
        if (part.length === 0) continue;
        const before = new Map(part.map((id) => [id, server.current.get(id)!]));
        const r = await api.save(part.map((id) => ({
          row: before.get(id)!, edits: byRow.get(id)!.map((c) => ({ columnId: c.columnId, seen: before.get(id)!.values[c.columnId] ?? null, value: c.value })),
        }))).catch(() => null);
        const sent = part.flatMap((id) => byRow.get(id)!);
        sent.forEach((c) => unanswered.delete(c));
        finish(sent);
        if (!r?.success) {
          putBack(sent);
          fail(sent.map((c) => ({ ...c, text: textOf(c.columnId, c.value), message: r?.error ?? COULD_NOT })));
          sent.forEach((c) => unsettled.delete(c));
          refused += part.length;
          continue;
        }
        settle(r.data);
        for (const x of r.data) {
          const mine = byRow.get(x.id) ?? [];
          const bad = x.problems.map((p) => ({ rowId: x.id, columnId: p.columnId, text: textOf(p.columnId, mine.find((c) => c.columnId === p.columnId)?.value ?? null), message: p.error }));
          if (bad.length) { putBack(bad); fail(bad); refused += 1; }
          const taken = mine.filter((c) => x.clashed.includes(c.columnId));
          if (taken.length) {
            putBack(taken);
            setClashes((now) => [...now.filter((c) => c.row.id !== x.id), { row: before.get(x.id)!, by: x.by, mine: taken }]);
          }
          if (x.undo === undefined) continue;
          done += 1;
          back.push(x.undo);
        }
        sent.forEach((c) => unsettled.delete(c));
      }
      if (back.length) { undos.current.push(back); onSaved?.(); }
      if (ids.length > 1) {
        const text = `${done} ${done === 1 ? noun.one : noun.many} saved`;
        if (refused) toast.error(`${text}, ${refused} with cells that could not be saved`, { description: 'Those cells are red. Select one to see why.' });
        else toast.success(text, { description: 'Ctrl+Z puts them back' });
      }
    }).catch(() => {
      // Never leave cells waiting for ever, or the edits queued behind them.
      finish([...unanswered]);
      const left = [...unsettled];
      putBack(left);
      fail(left.map((c) => ({ ...c, text: textOf(c.columnId, c.value), message: COULD_NOT })));
    });
  }

  function undo() {
    queue.current = queue.current.then(async () => {
      const last = undos.current.pop();
      if (!last) { toast('Nothing to undo'); return; }
      let done = 0;
      const left: string[] = [];
      for (let i = 0; i < last.length; i += BATCH) {
        const part = last.slice(i, i + BATCH);
        const r = await api.undo(part).catch(() => null);
        if (!r?.success) { left.push(r?.error ?? COULD_NOT); continue; }
        settle(r.data);
        for (const x of r.data) {
          if (x.clashed.length) left.push('Somebody has changed it since, so it was left as it is');
          else if (x.problems.length) left.push(x.problems[0].error);
          else done += 1;
        }
      }
      if (done) onSaved?.();
      if (left.length) toast.error(done ? `${done} undone, ${left.length} not` : 'Not undone', { description: left[0] });
      else toast.success(done === 1 ? 'Undone' : `${done} ${noun.many} are back as they were`);
    }).catch(() => { toast.error('Not undone', { description: COULD_NOT }); });
  }

  // Closing the page while something is still being saved asks first.
  const busy = saving.size > 0;
  React.useEffect(() => {
    if (!busy) return;
    const stay = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', stay);
    return () => window.removeEventListener('beforeunload', stay);
  }, [busy]);

  const savingKeys = React.useMemo(() => new Set(saving.keys()), [saving]);
  return {
    rows, errors, saving: savingKeys, clashes, edit, undo, fail,
    dismiss: (rowId: string, columnId: string) => clearErrors([cellKey(rowId, columnId)]),
    keepTheirs: (id: string) => setClashes((now) => now.filter((c) => c.row.id !== id)),
    useMine: (c: Clash<R>) => { setClashes((now) => now.filter((x) => x.row.id !== c.row.id)); edit(c.mine); },
  };
}
