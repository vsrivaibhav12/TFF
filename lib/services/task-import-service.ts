import 'server-only';
import { readSheetRows } from '@/lib/services/spreadsheet-rows';

export interface ParsedTaskRow {
  row_index: number;
  client_name: string;
  client_pan?: string;
  sub_service?: string;
  assignee?: string;
  priority?: string;
  period_year?: string;
  period?: string;
  due_date?: string;
  errors: string[];
}

const HEADER_ALIASES: Record<string, keyof ParsedTaskRow> = {
  'client name': 'client_name',
  'client': 'client_name',
  'business name': 'client_name',
  'name': 'client_name',
  'client pan': 'client_pan',
  'pan': 'client_pan',
  'sub service': 'sub_service',
  'sub service code': 'sub_service',
  'sub service name': 'sub_service',
  'service': 'sub_service',
  'assignee': 'assignee',
  'assignee name': 'assignee',
  'assigned to': 'assignee',
  'priority': 'priority',
  'year': 'period_year',
  'period year': 'period_year',
  'period': 'period',
  'month': 'period',
  'quarter': 'period',
  'due date': 'due_date',
  'due': 'due_date',
  'deadline': 'due_date'
};

function normHeader(h: string): keyof ParsedTaskRow | null {
  const k = (h ?? '').toString().trim().toLowerCase();
  return (HEADER_ALIASES[k] as any) ?? null;
}

function s(v: any): string {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

function normalizePan(v: string): string {
  return v.replace(/\s+/g, '').toUpperCase();
}

const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** 1 to 12 from "10", "Oct" or "October"; 0 if it is not a month. */
function monthNumber(v: string): number {
  if (/^\d+$/.test(v)) return Number(v);
  if (v.length < 3) return 0;
  return MONTH_NAMES.findIndex((m) => m.startsWith(v.toLowerCase())) + 1;
}

/** YYYY-MM-DD, or null when there is no such day. */
function isoDate(year: number, month: number, day: number): string | null {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d.toISOString().slice(0, 10);
}

/**
 * A due date as YYYY-MM-DD, or null when it cannot be read with certainty.
 * Numeric dates are day first (25-12-2026), as written in India and as Excel saves them
 * to CSV here. A two-digit year is accepted only beside a month name.
 */
function normalizeDueDate(v: string): string | null {
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) return isoDate(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(v) ?? /^(\d{1,2})[- ]([a-z]+)[- ](\d{4}|\d{2})$/i.exec(v);
  if (!m) return null;
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return isoDate(year, monthNumber(m[2]), Number(m[1]));
}

/**
 * Excel turns a typed 2026-10 into a date: the 1st of the month in a workbook, "Oct-26"
 * in a CSV. Turn both back into the period key. Null when it is some other full date.
 */
function normalizePeriod(v: string): string | null {
  const date = /^(\d{4}-\d{2})-(\d{2})$/.exec(v);
  if (date) return date[2] === '01' ? date[1] : null;
  const named = /^([a-z]+)[- ](\d{4}|\d{2})$/i.exec(v);
  const month = named ? monthNumber(named[1]) : 0;
  if (!named || !month) return v;
  const year = named[2].length === 2 ? `20${named[2]}` : named[2];
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function parseTasksBuffer(buffer: Buffer | Uint8Array, fileName?: string): ParsedTaskRow[] {
  const aoa: any[][] = readSheetRows(buffer, fileName);
  if (aoa.length === 0) return [];

  const headerRow = aoa[0];
  const headerMap: Array<keyof ParsedTaskRow | null> = headerRow.map((h: any) => normHeader(h));

  const rows: ParsedTaskRow[] = [];
  for (let i = 1; i < aoa.length; i++) {
    const r = aoa[i];
    if (!r || r.every((c: any) => s(c) === '')) continue;
    const out: ParsedTaskRow = {
      row_index: i + 1,
      client_name: '',
      errors: [],
    };
    headerMap.forEach((key, idx) => {
      if (!key) return;
      const v = s(r[idx]);
      if (key === 'errors' || key === 'row_index') return;
      (out as any)[key] = v || undefined;
    });

    out.client_name = out.client_name ? out.client_name.trim() : '';
    if (out.client_pan) out.client_pan = normalizePan(out.client_pan);
    if (out.sub_service) out.sub_service = out.sub_service.trim();
    if (out.assignee) out.assignee = out.assignee.trim();
    if (out.priority) out.priority = out.priority.trim().toLowerCase();
    if (out.period_year) out.period_year = out.period_year.trim();

    if (!out.client_name) out.errors.push('Client Name is required');
    if (!out.sub_service) out.errors.push('Sub Service is required');
    if (out.priority && !['low', 'medium', 'high', 'urgent'].includes(out.priority)) {
      out.errors.push(`Invalid priority: ${out.priority}`);
    }

    // Validation for Year and Period
    if (out.period_year && !/^\d{4}$/.test(out.period_year)) {
        out.errors.push(`Invalid year format: ${out.period_year}`);
    }

    if (out.period) {
      const period = normalizePeriod(out.period);
      if (period) out.period = period;
      else out.errors.push(`Invalid period: ${out.period} (use a month such as 2026-10, not a full date)`);
    }
    if (out.due_date) {
      const due = normalizeDueDate(out.due_date);
      if (due) out.due_date = due;
      else out.errors.push(`Invalid due date: ${out.due_date} (use YYYY-MM-DD or DD-MM-YYYY)`);
    }

    rows.push(out);
  }

  return rows;
}
