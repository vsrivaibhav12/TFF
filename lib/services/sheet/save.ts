// Saving a sheet cell by cell, for lists whose rows are written by services that already exist. Each row is read again
// first, so a value somebody else changed is never written over, and one refused cell never holds back the others.
import { ServiceError } from '@/lib/actions/result';
import type { CellValue } from '@/lib/services/sheet/cells';
import { clashes, type Edit, type RowSaved } from '@/lib/services/sheet/rows';

export interface RowEdits { id: string; edits: Edit[] }
const AT_ONCE = 5;
export const reason = (e: unknown): string => (e instanceof ServiceError ? e.message : 'Could not save. Try again');

/** What one row's saving is given: its edits that may go ahead, and where to note how each one ended. */
export interface RowWork {
  id: string;
  edits: Edit[];
  get: (columnId: string) => Edit | undefined;
  saved: (columnId: string, value: CellValue) => void;
  refuse: (columnId: string, error: string) => void;
  /** Do one piece of saving. If it fails, the cells it was for say why. */
  attempt: (edits: Edit[], work: () => Promise<unknown>) => Promise<boolean>;
}

export async function saveEach<T>(rows: RowEdits[], open: (id: string, edits: Edit[]) => Promise<{ item: T; now: Record<string, CellValue> }>, work: (item: T, w: RowWork) => Promise<void>, together: (id: string) => string = (id) => id): Promise<RowSaved[]> {
  if (new Set(rows.map((r) => r.id)).size !== rows.length) throw new ServiceError('The same row was sent twice', 'VALIDATION');
  const one = async ({ id, edits }: RowEdits): Promise<RowSaved> => {
    const out: RowSaved = { id, now: {}, problems: [], clashed: [], by: null, at: 0 };
    const refuse = (columnId: string, error: string) => { out.problems.push({ columnId, error }); };
    /** Every cell sent gets an answer, so nothing typed is lost without a word. */
    const left = (why: string) => {
      const done = new Set([...Object.keys(out.now), ...out.problems.map((p) => p.columnId)]);
      for (const x of edits) if (!done.has(x.columnId)) refuse(x.columnId, why);
    };
    try {
      const { item, now } = await open(id, edits);
      const { go, clashed } = clashes(edits, now);
      for (const e of clashed) { out.clashed.push(e.columnId); out.now[e.columnId] = now[e.columnId] ?? null; }
      const saved = (columnId: string, value: CellValue) => { out.now[columnId] = value; };
      if (go.length) await work(item, {
        id, edits: go, get: (c) => go.find((e) => e.columnId === c), saved, refuse,
        attempt: async (list, job) => {
          try { await job(); list.forEach((e) => saved(e.columnId, e.value)); return true; } catch (e: unknown) {
            if (!(e instanceof ServiceError)) console.error('[sheet] not saved', e instanceof Error ? e.message : e);
            list.forEach((x) => refuse(x.columnId, reason(e)));
            return false;
          }
        },
      });
      left('This cell cannot be changed here');
    } catch (e: unknown) { left(reason(e)); }
    out.at = Date.now();
    return out;
  };
  // Rows that may share a value go one after another; the rest a few at a time.
  const groups = new Map<string, RowEdits[]>();
  for (const r of rows) groups.set(together(r.id), [...(groups.get(together(r.id)) ?? []), r]);
  const queue = [...groups.values()];
  const done = new Map<string, RowSaved>();
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let g = queue.shift(); g; g = queue.shift()) for (const r of g) done.set(r.id, await one(r));
  }));
  return rows.map((r) => done.get(r.id)!);
}
