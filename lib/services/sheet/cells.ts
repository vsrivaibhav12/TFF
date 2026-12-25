// What a cell can hold: reading what a person types or pastes, and showing it. Pure; knows nothing about bills.
import { dayFirstDate } from '@/lib/services/day-first-date';
import { formatDateIST } from '@/lib/utils';

/** An action cell shows what can be done or was done, and is worked with a dialog, never by typing. */
export type CellKind = 'text' | 'amount' | 'date' | 'choice' | 'yesno' | 'person' | 'reference' | 'action';
/** Dates are YYYY-MM-DD, people are ids, amounts are numbers. A blank cell is null. */
export type CellValue = string | number | null;

export interface SheetColumn {
  id: string;
  label: string;
  kind: CellKind;
  width: number;
  /** Locked cells can be read and copied, never changed. */
  locked: boolean;
  /** Why it is locked, for the message when someone types on it. */
  why?: string;
  /** Stored value and what is shown, for choices and people. */
  options?: Array<{ value: string; label: string }>;
  /** Added up in the bottom row. */
  total?: boolean;
  /** Shown in place of the stored value, for example 'Not sent' for 'not_sent'. */
  labels?: Record<string, string>;
  /** Never blank. */
  required?: boolean;
  /** Changed only by typing in one cell at a time, never by pasting, filling down, clearing or a file. The text says so. */
  single?: string;
}

export const MAX_TEXT = 500;
export type Read = { ok: true; value: CellValue } | { ok: false; error: string };

/** ₹1,25,000.50, Rs. 500 or (500) as a number; null when it is not one. */
export function readAmount(text: string): number | null {
  let t = text.trim().replace(/^(₹|rs\.?|inr)\s*/i, '').replace(/[,\s\u00a0]/g, '').replace(/\/-$/, '');
  const negative = /^\(.*\)$/.test(t);
  if (negative) t = t.slice(1, -1);
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Math.round(Number(t) * 100) / 100;
  return Number.isFinite(n) && Math.abs(n) < 1e12 ? (negative ? -n : n) : null;
}

/** What someone typed or pasted, as a value for this column, or why it cannot be. */
export function readCell(column: Pick<SheetColumn, 'kind' | 'label' | 'options' | 'required'>, raw: string): Read {
  const text = raw.replace(/\u00a0/g, ' ').trim();
  if (text === '') return column.required ? { ok: false, error: `${column.label} cannot be blank` } : { ok: true, value: null };
  const pick = (options: Array<{ value: string; label: string }>, what: string): Read => {
    const t = text.toLowerCase();
    const exact = options.filter((o) => o.label.trim().toLowerCase() === t || o.value.toLowerCase() === t);
    // "Asha" finds Asha Sample, unless two people start that way.
    const found = exact.length ? exact : options.filter((o) => o.label.toLowerCase().startsWith(`${t} `));
    if (found.length === 1) return { ok: true, value: found[0].value };
    return { ok: false, error: found.length ? `More than one ${what} matches "${text}"` : `"${text}" is not a ${what} for ${column.label}` };
  };
  switch (column.kind) {
    case 'amount': {
      const n = readAmount(text);
      return n === null ? { ok: false, error: `"${text}" is not an amount` } : { ok: true, value: n };
    }
    case 'date': {
      const d = dayFirstDate(text);
      return d ? { ok: true, value: d } : { ok: false, error: `"${text}" is not a date. Use day, month, year, for example 05-01-2027` };
    }
    case 'yesno':
      if (/^(yes|y|true)$/i.test(text)) return { ok: true, value: 'Yes' };
      if (/^(no|n|false)$/i.test(text)) return { ok: true, value: 'No' };
      return { ok: false, error: 'Type Yes or No' };
    case 'choice': return pick(column.options ?? [], 'choice');
    case 'person': return pick(column.options ?? [], 'person');
    default: {
      // Excel's own mark for "this is text", which safeForExcel adds on the way out.
      const plain = /^'[=+\-@]/.test(text) ? text.slice(1) : text;
      return plain.length > MAX_TEXT ? { ok: false, error: `Keep it to ${MAX_TEXT} characters` } : { ok: true, value: plain };
    }
  }
}

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
export const showAmount = (n: number) => inr.format(n);

/** What the cell shows on screen. */
export function showCell(column: Pick<SheetColumn, 'kind' | 'options' | 'labels'>, value: CellValue): string {
  if (value === null || value === '') return '';
  if (column.kind === 'amount') return typeof value === 'number' ? inr.format(value) : String(value);
  if (column.kind === 'date') return formatDateIST(String(value));
  if (column.labels) return column.labels[String(value)] ?? String(value);
  if (column.kind === 'person' || column.kind === 'choice') return column.options?.find((o) => o.value === value)?.label ?? (column.kind === 'person' ? 'Someone who left' : String(value));
  return String(value);
}

/** What goes to the clipboard and to Excel: dates day first and numbers without commas, so both read them back. */
export function plainCell(column: Pick<SheetColumn, 'kind' | 'options' | 'labels'>, value: CellValue): string {
  if (value === null || value === '') return '';
  if (column.kind === 'amount') return String(value);
  if (column.kind === 'date') return String(value).replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3-$2-$1');
  return showCell(column, value);
}

/** Text that Excel would run as a formula is written as text. Plain numbers are left alone. */
export const safeForExcel = (text: string) => (/^[=+\-@\t\r]/.test(text) && readAmount(text) === null ? `'${text}` : text);
