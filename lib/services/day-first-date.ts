// Reading dates the way they are written in India. Pure.

const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** 1 to 12 from "10", "Oct" or "October"; 0 if it is not a month. */
export function monthNumber(v: string): number {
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
 * A date as YYYY-MM-DD, or null when it cannot be read with certainty.
 * Numeric dates are day first (25-12-2026), as written in India and as Excel saves them
 * to CSV here. A two-digit year is accepted only beside a month name.
 */
export function dayFirstDate(v: string): string | null {
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) return isoDate(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(v) ?? /^(\d{1,2})[- ]([a-z]+)[- ](\d{4}|\d{2})$/i.exec(v);
  if (!m) return null;
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return isoDate(year, monthNumber(m[2]), Number(m[1]));
}
