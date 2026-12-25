// A row of a sheet, and what saving one answers. Shared by every sheet; knows nothing about bills, tasks or clients. Pure.
import type { CellValue, SheetColumn } from '@/lib/services/sheet/cells';

export interface SheetRecord {
  id: string;
  values: Record<string, CellValue>;
  /** Cells of this row that cannot be changed, by column id, and why. '*' stands for the whole row. */
  locks?: Record<string, string>;
}

/** Why this cell cannot be changed, or null when it can. */
export function lockOf(row: SheetRecord, column: SheetColumn): string | null {
  if (column.locked) return column.why ?? `${column.label} cannot be changed here`;
  return row.locks?.[column.id] ?? row.locks?.['*'] ?? null;
}

/** Why this cell is passed over when many are changed at once, by a paste, a file, Delete or fill down. */
export const refusalOf = (row: SheetRecord, column: SheetColumn): string | null =>
  lockOf(row, column) ?? column.single ?? (column.kind === 'action' ? `${column.label} is not typed in` : null);

export interface Edit { columnId: string; /** What the person last saw. */ seen: CellValue; value: CellValue }
export interface CellProblem { columnId: string; error: string }

/** What the server answers for one row. Some cells may be saved while others are refused or were changed by somebody else. */
export interface RowSaved {
  id: string;
  /** The cells as they are now: after a save, or as somebody else left them. */
  now: Record<string, CellValue>;
  problems: CellProblem[];
  /** Cells somebody else changed first, so this person's value was not saved. */
  clashed: string[];
  by: string | null;
  /** The server's clock once this was answered. */
  at: number;
  /** Handed back to undo what was saved. Absent when nothing was. */
  undo?: unknown;
}

/** What the server answered for a row, and when by the server's clock. */
export interface Recent { savedAt: number; now: Record<string, CellValue> }
export type Apply<R> = (row: R, changed: Record<string, CellValue>) => R;
export const applyValues = <R extends SheetRecord>(row: R, changed: Record<string, CellValue>): R => ({ ...row, values: { ...row.values, ...changed } });

/**
 * Fresh rows from the server, with what this person has done since put back over them: saves that finished after those
 * rows were read (`base`, what the server has), and edits still on their way (`shown`, what the person sees).
 */
export function mergeRows<R extends SheetRecord>(incoming: R[], readAt: number, recent: Map<string, Recent>, waiting: Map<string, Record<string, CellValue>>, apply: Apply<R>): { base: R[]; shown: R[] } {
  const SLACK = 2000; // two servers' clocks are never quite the same
  const base = incoming.map((r) => { const s = recent.get(r.id); return s && s.savedAt + SLACK >= readAt ? apply(r, s.now) : r; });
  return { base, shown: base.map((r) => { const w = waiting.get(r.id); return w ? apply(r, w) : r; }) };
}

/** Split one row's edits into those that may go ahead and those somebody else got to first. */
export function clashes(edits: Edit[], now: Record<string, CellValue>): { go: Edit[]; clashed: Edit[] } {
  const same = (a: CellValue | undefined, b: CellValue | undefined) => (a ?? null) === (b ?? null) || String(a ?? '') === String(b ?? '');
  const go: Edit[] = [];
  const clashed: Edit[] = [];
  // Somebody else having made the very same change is no clash.
  for (const e of edits) (same(now[e.columnId], e.seen) || same(now[e.columnId], e.value) ? go : clashed).push(e);
  return { go, clashed };
}
