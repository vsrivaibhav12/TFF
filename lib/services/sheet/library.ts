// The firm's own columns, from the library the trackers use, as columns of a sheet. Pure.
import type { CellKind, CellValue, SheetColumn } from '@/lib/services/sheet/cells';
import { cleanValue, type TrackerColumn } from '@/lib/services/tracker-rules';

/** Own columns are found by this at the start of their id, and stay hidden until someone asks for them. */
export const OWN = 'own:';
export const ownId = (c: { id: string }, year = '') => `${OWN}${c.id}${year ? `:${year}` : ''}`;
export function readOwnId(id: string): { columnId: string; year: string } | null {
  const m = /^own:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?::(FY\d{4}-\d{2}))?$/.exec(id);
  return m ? { columnId: m[1], year: m[2] ?? '' } : null;
}

export type Option = { value: string; label: string };
export function ownColumn(c: TrackerColumn, opt: { people: Option[]; locked?: string; year?: string; taken?: Set<string>; also?: string }): SheetColumn {
  const name = opt.year ? `${c.name} ${opt.year}` : c.name;
  return {
    id: ownId(c, opt.year), label: opt.taken?.has(name.toLowerCase()) ? `${name} (own)` : name, kind: c.kind as CellKind,
    width: c.kind === 'text' ? 190 : 130, locked: !!opt.locked, why: opt.locked, total: c.kind === 'amount',
    options: c.kind === 'choice' ? c.options.map((o) => ({ value: o, label: o })) : c.kind === 'person' ? opt.people : undefined,
  };
}

/** A stored value as the cell holds it. */
export function ownValue(kind: string, stored: string | undefined | null): CellValue {
  if (stored === undefined || stored === null || stored === '') return null;
  if (kind !== 'amount') return stored;
  const n = Number(stored);
  return Number.isFinite(n) ? n : null;
}

/** A cell's value as it is stored, checked against the column. Blank is ''. */
export function toOwn(c: TrackerColumn | undefined, value: CellValue, people: Set<string>): { ok: true; value: string } | { ok: false; error: string } {
  if (!c || c.is_archived) return { ok: false, error: 'This column is no longer in the sheet. Refresh the page' };
  if (value !== null && c.kind === 'person' && !people.has(String(value))) return { ok: false, error: 'Choose someone who works here' };
  return cleanValue(c, value === null ? '' : String(value));
}
