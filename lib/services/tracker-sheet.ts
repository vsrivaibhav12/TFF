// A service's tracker as a sheet. Stages and files are cells to act on; the rest is typed in. Who may do what, and when,
// was decided in tracker-rules before the rows got here. Pure.
import type { CellValue, SheetColumn } from '@/lib/services/sheet/cells';
import type { ImportRules } from '@/lib/services/sheet/import';
import type { LayoutRules } from '@/lib/services/sheet/layout';
import { ownValue, type Option } from '@/lib/services/sheet/library';
import type { SheetRecord } from '@/lib/services/sheet/rows';
import type { StageItem, TrackerColumn, TrackerItem } from '@/lib/services/tracker-rules';
import type { TrackerRow } from '@/lib/services/tracker-view';
import { formatDateIST } from '@/lib/utils';

export const TRACKER_LAYOUT: LayoutRules = { hidden: ['pan', 'gstin'], groupBy: null };
export const TRACKER_IMPORT: ImportRules = {
  key: 'pan', also: 'registration', keyName: 'PAN', rowName: 'job', none: 'No job in this list is for this PAN', noneForAlso: 'No job in this list is for this PAN and registration',
  many: 'This client has more than one job here. Include the registration column, or choose one period', aliases: { 'pan number': 'pan', 'pan no': 'pan' },
};
export interface TrackerRecord extends SheetRecord { job: TrackerRow }
export const stageColumnId = (id: string) => `stage:${id}`;
export const valueColumnId = (id: string) => `col:${id}`;
export function readTrackerId(id: string): { type: 'stage' | 'column'; id: string } | null {
  const m = /^(stage|col):([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(id);
  return m ? { type: m[1] === 'stage' ? 'stage' : 'column', id: m[2] } : null;
}

export function trackerColumns(items: TrackerItem[], columns: Map<string, TrackerColumn>, people: Option[], can: { fill: boolean; sign: boolean }): SheetColumn[] {
  const no = can.fill ? undefined : 'You do not have permission to fill in trackers';
  const read = (id: string, label: string, kind: SheetColumn['kind'], width: number): SheetColumn => ({ id, label, kind, width, locked: true, why: 'Open the task to change this' });
  const list = [
    read('client', 'Client', 'text', 220), read('registration', 'Registration', 'text', 150), read('pan', 'PAN', 'reference', 115), read('gstin', 'GSTIN', 'reference', 160), read('person', 'Person', 'text', 130), read('state', 'Progress', 'text', 135),
    { id: 'target', label: 'Target', kind: 'date' as const, width: 110, locked: !can.fill, why: no }, read('due', 'Due', 'date', 110),
  ] as SheetColumn[];
  const used = new Set([...list.map((c) => c.label.toLowerCase()), 'notes']);
  const name = (n: string) => { let out = n; for (let i = 2; used.has(out.toLowerCase()); i += 1) out = `${n} (${i})`; used.add(out.toLowerCase()); return out; };
  for (const i of items) {
    if (i.hidden) continue;
    if (i.type === 'stage') { list.push({ id: stageColumnId(i.id), label: name(i.name), kind: 'action', width: 150, locked: false }); continue; }
    const c = columns.get(i.columnId);
    if (!c) continue;
    if (c.kind === 'file') { list.push({ id: valueColumnId(c.id), label: name(c.name), kind: 'action', width: 150, locked: false }); continue; }
    list.push({
      id: valueColumnId(c.id), label: name(c.name), kind: c.kind, width: c.kind === 'text' ? 180 : 130, locked: !can.fill, why: no, total: c.kind === 'amount',
      options: c.kind === 'choice' ? c.options.map((o) => ({ value: o, label: o })) : c.kind === 'person' ? people : undefined,
    });
  }
  return [...list, { id: 'note', label: 'Notes', kind: 'text', width: 220, locked: !can.fill, why: no }];
}

export function trackerRows(rows: TrackerRow[], items: TrackerItem[], columns: Map<string, TrackerColumn>, can: { fill: boolean; sign: boolean }, isAdmin: boolean): TrackerRecord[] {
  return rows.map((r) => {
    const values: Record<string, CellValue> = {
      client: r.client, registration: r.registration || null, pan: r.pan || null, gstin: r.gstin || null, person: r.owner || null, due: r.due, target: r.target, note: r.note || null,
      state: r.done ? 'Done' : r.late ? 'Late' : r.waiting ? 'Waiting on client' : 'Open',
    };
    const locks: Record<string, string> = {};
    const finished = 'This task is finished';
    if (r.done) { locks.target = finished; locks.note = finished; }
    for (const i of items) {
      if (i.hidden) continue;
      if (i.type === 'stage') {
        const id = stageColumnId(i.id);
        const s = r.stages[i.id];
        values[id] = !s ? null : s.state === 'done' ? `${(s.signed.byName ?? 'Someone who left').split(' ')[0]}, ${formatDateIST(s.signed.at)}` : s.state === 'not_needed' ? 'Not needed' : s.state === 'ready' ? (can.sign && !r.done ? 'Sign off' : 'Not signed') : s.why;
        if (!s) locks[id] = 'This stage is not on the task';
        else if (s.state === 'not_needed') locks[id] = 'This stage does not apply to this client';
        else if (s.state === 'waiting' || s.state === 'others') locks[id] = s.why;
        else if (r.done) locks[id] = finished;
        else if (!can.sign) locks[id] = 'You do not have permission to sign stages';
        continue;
      }
      const c = columns.get(i.columnId);
      const cell = r.cells[i.columnId];
      if (!c || !cell) continue;
      const id = valueColumnId(c.id);
      const shut = cell.state === 'not_needed' ? `${c.name} does not apply to this client` : cell.state === 'locked' ? cell.why : r.done && !isAdmin ? 'This task is finished. Only an admin can correct it' : null;
      if (c.kind === 'file') {
        // A file that is there can always be opened; only attaching one is refused.
        values[id] = cell.state === 'not_needed' ? 'Not needed' : cell.shown || (!shut && !r.done && can.fill ? 'Attach' : null);
        if (!cell.value && (shut || r.done || !can.fill)) locks[id] = shut ?? (r.done ? finished : 'You do not have permission to fill in trackers');
      } else {
        values[id] = ownValue(c.kind, cell.value);
        if (shut) locks[id] = shut;
      }
    }
    return { id: r.taskId, values, locks, job: r };
  });
}

/** What signing a stage has to ask first, or null when one click is enough. */
export function askBeforeSigning(stage: StageItem, row: TrackerRow): { missing: string[]; bill: boolean } | null {
  const s = row.stages[stage.id];
  if (s?.state !== 'ready') return null;
  const bill = stage.then.askFee && (row.billable || stage.then.complete);
  return s.missing.length > 0 || bill ? { missing: s.missing, bill } : null;
}
