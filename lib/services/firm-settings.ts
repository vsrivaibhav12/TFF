// Lists and numbers an admin can change. The values here are what is used until one is changed, and whenever the settings
// cannot be read. Pure.
import type { AgeBucket } from '@/lib/services/collections-math';
import { CHANNELS, OUTCOMES } from '@/lib/services/collections-cases';
import { PAY_MODES } from '@/lib/services/billing-claims';

export type ListKey = 'outcomes' | 'channels' | 'modes';
export type NumberKey = 'follow_up_days' | 'remind_days' | 'soon_days';
/** `means` is the built-in value a bill keeps. For a built-in entry it is the entry itself. */
export interface ListEntry { code: string; label: string; means: string; hidden: boolean }
export type Bands = [number, number, number];
export interface FirmSettings extends Record<ListKey, ListEntry[]>, Record<NumberKey, number> { bands: Bands }

const builtIn = (l: Array<{ value: string; label: string }>): ListEntry[] => l.map((x) => ({ code: x.value, label: x.label, means: x.value, hidden: false }));
export const DEFAULT_SETTINGS: FirmSettings = {
  outcomes: builtIn(OUTCOMES), channels: builtIn(CHANNELS), modes: builtIn(PAY_MODES), bands: [30, 60, 90], follow_up_days: 7, remind_days: 3, soon_days: 7,
};
/** What a new entry may mean. A new way to send, chase or pay means 'other' to the checks; an outcome says what happens next. */
export const MEANINGS: Record<ListKey, Array<{ value: string; label: string }>> = {
  outcomes: [{ value: 'promised', label: 'The client promised a date' }, { value: 'paid', label: 'The client says it is paid' }, { value: 'disputed', label: 'The client disputes the bill' }, { value: 'other', label: 'Something else' }],
  channels: [{ value: 'other', label: 'Something else' }], modes: [{ value: 'other', label: 'Something else' }],
};
export const NUMBER_LIMITS: Record<NumberKey, [number, number]> = { follow_up_days: [1, 60], remind_days: [0, 30], soon_days: [1, 60] };
const OWN_CODE = /^own_[0-9a-f]{8}$/;

/** A list as it may be used: known entries only, nothing twice, and every built-in one still there. */
export function readList(key: ListKey, raw: unknown): ListEntry[] {
  const known = new Map(DEFAULT_SETTINGS[key].map((e) => [e.code, e]));
  const out: ListEntry[] = [];
  for (const x of Array.isArray(raw) ? raw.slice(0, 60) : []) {
    const code = typeof x?.code === 'string' ? x.code : '';
    const label = typeof x?.label === 'string' ? x.label.trim().slice(0, 40) : '';
    if (!label || out.some((e) => e.code === code)) continue;
    if (known.has(code)) out.push({ code, label, means: code, hidden: x.hidden === true });
    else if (OWN_CODE.test(code)) out.push({ code, label, means: MEANINGS[key].some((m) => m.value === x.means) ? x.means : 'other', hidden: x.hidden === true });
  }
  return [...out, ...DEFAULT_SETTINGS[key].filter((e) => !out.some((o) => o.code === e.code))];
}
export function readBands(raw: unknown): Bands {
  const ok = Array.isArray(raw) && raw.length === 3 && raw.every((n, i) => Number.isInteger(n) && n >= 1 && n <= 999 && (i === 0 || n > raw[i - 1]));
  return ok ? (raw as Bands) : DEFAULT_SETTINGS.bands;
}
export function readNumber(key: NumberKey, raw: unknown): number {
  const [min, max] = NUMBER_LIMITS[key];
  return Number.isInteger(raw) && (raw as number) >= min && (raw as number) <= max ? (raw as number) : DEFAULT_SETTINGS[key];
}
export function readSettings(rows: Array<{ key: string; value: unknown }>): FirmSettings {
  const at = new Map(rows.map((r) => [r.key, r.value]));
  return {
    outcomes: readList('outcomes', at.get('outcomes')), channels: readList('channels', at.get('channels')), modes: readList('modes', at.get('modes')), bands: readBands(at.get('bands')),
    follow_up_days: readNumber('follow_up_days', at.get('follow_up_days')), remind_days: readNumber('remind_days', at.get('remind_days')), soon_days: readNumber('soon_days', at.get('soon_days')),
  };
}

/** A changed list ready to store, or what is wrong with it. An entry left out is hidden, never lost: old bills still name it. */
export function planList(key: ListKey, now: ListEntry[], sent: Array<{ code: string | null; label: string; means?: string; hidden: boolean }>, newCode: () => string): { ok: true; list: ListEntry[] } | { ok: false; error: string } {
  const list: ListEntry[] = [];
  for (const s of sent) {
    const label = s.label.trim();
    if (!label) return { ok: false, error: 'Every entry needs a name' };
    if (label.length > 40) return { ok: false, error: 'Keep each name to 40 characters' };
    const was = s.code ? now.find((e) => e.code === s.code) : undefined;
    if (s.code && !was) return { ok: false, error: 'This list was changed by somebody else. Refresh the page' };
    if (!was && !MEANINGS[key].some((m) => m.value === (s.means ?? 'other'))) return { ok: false, error: `Choose what ${label} means` };
    // What an entry means never changes: bills already logged under it would change with it.
    list.push(was ? { ...was, label, hidden: s.hidden } : { code: newCode(), label, means: s.means ?? 'other', hidden: s.hidden });
  }
  if (new Set(list.map((e) => e.code)).size !== list.length) return { ok: false, error: 'The same entry is in the list twice' };
  const shown = list.filter((e) => !e.hidden);
  if (new Set(shown.map((e) => e.label.toLowerCase())).size !== shown.length) return { ok: false, error: 'Two entries have the same name' };
  if (shown.length === 0) return { ok: false, error: 'Keep at least one entry' };
  if (list.length > 40) return { ok: false, error: 'Keep the list to 40 entries' };
  return { ok: true, list: [...list, ...now.filter((e) => !list.some((x) => x.code === e.code)).map((e) => ({ ...e, hidden: true }))] };
}

/** The entry somebody chose, or null when it is not offered. */
export const offered = (list: ListEntry[], code: string): ListEntry | null => list.find((e) => e.code === code && !e.hidden) ?? null;
/** What to keep beside the built-in value, so the firm's own name shows later. Nothing for a built-in entry. */
export const ownCode = (e: ListEntry): string | undefined => (e.code === e.means ? undefined : e.code);
export const labelOf = (list: ListEntry[], own: unknown, stored: string | null): string => (list.find((e) => e.code === own) ?? list.find((e) => e.code === stored))?.label ?? '';

/** The age band of a bill for the Billing pages. The keys stay the same whatever the boundaries are. */
export function bandFor(daysOverdue: number, bands: Bands = DEFAULT_SETTINGS.bands): AgeBucket {
  if (daysOverdue <= 0) return 'not_due';
  return daysOverdue <= bands[0] ? 'd1_30' : daysOverdue <= bands[1] ? 'd31_60' : daysOverdue <= bands[2] ? 'd61_90' : 'd90_plus';
}
export function bandLabels([a, b, c]: Bands = DEFAULT_SETTINGS.bands): Record<AgeBucket, string> {
  return { not_due: 'Not due', d1_30: `1 to ${a} days`, d31_60: `${a + 1} to ${b} days`, d61_90: `${b + 1} to ${c} days`, d90_plus: `Over ${c} days` };
}
