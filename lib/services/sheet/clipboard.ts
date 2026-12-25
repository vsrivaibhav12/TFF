// Copying to and pasting from Excel. Pure.
import { readCell, type CellValue, type SheetColumn } from '@/lib/services/sheet/cells';
import { refusalOf, type SheetRecord } from '@/lib/services/sheet/rows';

export const MAX_PASTE_ROWS = 500;

/** Excel puts tab-separated text on the clipboard, and quotes a cell that holds a tab, a quote or a line break. */
export function parseClipboard(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let started = false; // a quote opens a quoted cell only as its first character
  const src = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false; else cell += c;
      continue;
    }
    if (c === '"' && !started && closes(src, i)) { quoted = true; started = true; continue; }
    if (c === '\t') { row.push(cell); cell = ''; started = false; continue; }
    if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; started = false; continue; }
    cell += c;
    started = true;
  }
  if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}

/** Whether the quote at i is closed just before a tab, a line break or the end. Otherwise it is an ordinary character. */
function closes(src: string, i: number): boolean {
  for (let j = i + 1; j < src.length; j += 1) {
    if (src[j] !== '"') continue;
    if (src[j + 1] === '"') { j += 1; continue; }
    return j + 1 === src.length || src[j + 1] === '\t' || src[j + 1] === '\n';
  }
  return false;
}

export const toClipboard = (rows: string[][]): string =>
  rows.map((r) => r.map((c) => (/[\t\n"]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join('\t')).join('\n');

export interface Box { top: number; left: number; bottom: number; right: number }
export interface PlannedCell { rowId: string; columnId: string; value: CellValue; error?: string; text: string; /** The cell can never take a value here, whatever was pasted. */ locked?: boolean }

/**
 * Which cells a paste changes. `rows` are the rows on screen in order, headings left out, so a paste can never reach
 * a hidden row. One copied cell fills the whole selection, and a block repeats when the selection is a multiple of it.
 */
export function planPaste<R extends SheetRecord>(input: {
  block: string[][]; box: Box; rows: R[]; columns: SheetColumn[]; valueOf: (row: R, columnId: string) => CellValue;
}): { cells: PlannedCell[]; same: number; outside: number; error?: string } {
  const { block, box, rows, columns, valueOf } = input;
  const height = block.length;
  const width = Math.max(0, ...block.map((r) => r.length));
  if (!height || !width) return { cells: [], same: 0, outside: 0 };
  const selHeight = box.bottom - box.top + 1;
  const selWidth = box.right - box.left + 1;
  const down = selHeight % height === 0 ? Math.max(selHeight, height) : height;
  const across = selWidth % width === 0 ? Math.max(selWidth, width) : width;
  if (down > MAX_PASTE_ROWS) return { cells: [], same: 0, outside: 0, error: `Paste up to ${MAX_PASTE_ROWS} rows at a time` };

  const cells: PlannedCell[] = [];
  let same = 0;
  let outside = 0;
  for (let r = 0; r < down; r += 1) {
    for (let c = 0; c < across; c += 1) {
      const row = rows[box.top + r];
      const column = columns[box.left + c];
      const text = block[r % height][c % width] ?? '';
      if (!row || !column) { if (text.trim()) outside += 1; continue; }
      const read = readCell(column, text);
      if (read.ok && read.value === valueOf(row, column.id)) { same += 1; continue; }
      const lock = refusalOf(row, column);
      if (lock) { cells.push({ rowId: row.id, columnId: column.id, value: null, text, error: lock, locked: true }); continue; }
      cells.push(read.ok ? { rowId: row.id, columnId: column.id, value: read.value, text } : { rowId: row.id, columnId: column.id, value: null, text, error: read.error });
    }
  }
  return { cells, same, outside };
}
