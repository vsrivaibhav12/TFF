// How a service tracker behaves: what a stage or column needs, who may fill it, and when it does not apply. Pure.
// The database repeats the sign-off rules (guard_tracker_stage); this module explains them and covers the rest.
import { z } from 'zod';
import { formatPeriodColumns, fyStartYear, makeYearly, parsePeriodKey } from '@/lib/periods';
import { formatCurrencyINR, formatDateIST } from '@/lib/utils';

/** The host refuses a request over about 4.5 MB, so a bigger file could never arrive. */
export const MAX_TRACKER_FILE = 4 * 1024 * 1024;

export const COLUMN_KINDS = ['text', 'amount', 'date', 'choice', 'yesno', 'person', 'reference', 'file'] as const;
export type ColumnKind = (typeof COLUMN_KINDS)[number];
export const KIND_LABEL: Record<ColumnKind, string> = {
  text: 'Text', amount: 'Amount', date: 'Date', choice: 'Choice list', yesno: 'Yes or no', person: 'Person', reference: 'Reference number', file: 'File',
};
export const COLUMN_SCOPES = ['job', 'client_year', 'client'] as const;
export type ColumnScope = (typeof COLUMN_SCOPES)[number];
export const SCOPE_LABEL: Record<ColumnScope, string> = {
  job: 'For this job only', client_year: 'About the client, for each financial year', client: 'About the client, always the same',
};

export interface TrackerColumn { id: string; name: string; kind: ColumnKind; scope: ColumnScope; options: string[]; task_field: string | null; is_archived: boolean }

export const OPS = ['filled', 'is', 'above', 'below'] as const;
const conditionSchema = z.object({ columnId: z.guid(), op: z.enum(OPS), value: z.string().trim().max(200).default('') });
export type Condition = z.infer<typeof conditionSchema>;

const stageSchema = z.object({
  type: z.literal('stage'),
  id: z.guid(),
  name: z.string().trim().min(1, 'Every stage needs a name').max(60),
  hidden: z.boolean().default(false),
  templateStepId: z.guid().nullable().default(null),
  /** Who may sign. Empty: anyone who can complete the task. */
  people: z.array(z.guid()).max(50).default([]),
  notSameAs: z.guid().nullable().default(null),
  after: z.guid().nullable().default(null),
  onlyIf: conditionSchema.nullable().default(null),
  /** Columns that must be filled in before this stage can be signed. */
  requires: z.array(z.guid()).max(20).default([]),
  then: z.object({
    notify: z.array(z.guid()).max(20).default([]),
    notifyAssignee: z.boolean().default(false),
    askFee: z.boolean().default(false),
    complete: z.boolean().default(false),
  }).default({ notify: [], notifyAssignee: false, askFee: false, complete: false }),
});
const columnItemSchema = z.object({
  type: z.literal('column'),
  columnId: z.guid(),
  hidden: z.boolean().default(false),
  people: z.array(z.guid()).max(50).default([]),
  onlyIf: conditionSchema.nullable().default(null),
  /** Choosing this value marks the task as waiting on the client; any other value clears it. */
  waitingWhen: z.string().trim().max(200).nullable().default(null),
});
export const trackerItemsSchema = z.array(z.discriminatedUnion('type', [stageSchema, columnItemSchema])).min(1, 'Add at least one stage or column').max(60);
export type StageItem = z.infer<typeof stageSchema>;
export type ColumnItem = z.infer<typeof columnItemSchema>;
export type TrackerItem = StageItem | ColumnItem;

export const itemKey = (i: TrackerItem) => (i.type === 'stage' ? i.id : i.columnId);
export const stagesOf = (items: TrackerItem[]): StageItem[] => items.filter((i): i is StageItem => i.type === 'stage' && !i.hidden);
export const newStage = (id: string, name: string, templateStepId: string | null = null): StageItem =>
  ({ type: 'stage', id, name, hidden: false, templateStepId, people: [], notSameAs: null, after: null, onlyIf: null, requires: [], then: { notify: [], notifyAssignee: false, askFee: false, complete: false } });
export const newColumnItem = (columnId: string): ColumnItem => ({ type: 'column', columnId, hidden: false, people: [], onlyIf: null, waitingWhen: null });

/** What stops a tracker from being published, in words an admin can act on. Empty when it is fine. */
export function trackerProblems(items: TrackerItem[], columns: TrackerColumn[]): string[] {
  const out: string[] = [];
  if (items.some((x) => x.type === 'stage' && !x.hidden && !x.name.trim())) out.push('A stage has no name');
  const cols = new Map(columns.map((c) => [c.id, c]));
  const shownCols = new Set(items.flatMap((i) => (i.type === 'column' && !i.hidden ? [i.columnId] : [])));
  const stages = stagesOf(items);
  const byId = new Map(stages.map((s) => [s.id, s]));
  const keys = items.map(itemKey);
  if (new Set(keys).size !== keys.length) out.push('The same stage or column is in the tracker twice');
  if (stages.length === 0) out.push('Add at least one stage, such as Prepared or Filed');
  const names = stages.map((s) => s.name.toLowerCase());
  if (new Set(names).size !== names.length) out.push('Two stages have the same name');

  const checkCondition = (label: string, c: Condition | null, self?: string) => {
    if (!c) return;
    const col = cols.get(c.columnId);
    if (!col || !shownCols.has(c.columnId)) { out.push(`${label}: the column its condition reads is not in this tracker`); return; }
    if (c.columnId === self) out.push(`${label}: its condition reads itself`);
    if (c.op !== 'filled' && !c.value) out.push(`${label}: its condition needs a value`);
    if ((c.op === 'above' || c.op === 'below') && (col.kind !== 'amount' || toNumber(c.value) === null)) out.push(`${label}: above and below need an amount column and a number`);
    if (c.op === 'is' && col.kind === 'choice' && !col.options.includes(c.value)) out.push(`${label}: "${c.value}" is not one of the choices of ${col.name}`);
  };
  for (const i of items) {
    if (i.hidden) continue;
    if (i.type === 'column') {
      const col = cols.get(i.columnId);
      if (!col) { out.push('A column is no longer in the library'); continue; }
      checkCondition(col.name, i.onlyIf, i.columnId);
      if (i.waitingWhen && col.kind === 'choice' && !col.options.includes(i.waitingWhen)) out.push(`${col.name}: "${i.waitingWhen}" is not one of its choices`);
      continue;
    }
    checkCondition(i.name, i.onlyIf);
    if (i.after && !byId.has(i.after)) out.push(`${i.name}: the stage it comes after is not in this tracker`);
    if (i.notSameAs && !byId.has(i.notSameAs)) out.push(`${i.name}: the stage it must differ from is not in this tracker`);
    if (i.notSameAs === i.id) out.push(`${i.name}: it cannot be compared with itself`);
    if (i.requires.some((id) => !shownCols.has(id))) out.push(`${i.name}: a column it needs is not in this tracker`);
    // Follow "after" back; meeting the same stage again means nobody could ever start.
    const seen = new Set([i.id]);
    for (let at = i.after; at; at = byId.get(at)?.after ?? null) {
      if (at === i.id) { out.push(`${i.name}: the stages wait for each other in a circle`); break; }
      if (seen.has(at)) break;
      seen.add(at);
    }
  }
  if (stages.filter((s) => s.then.complete).length > 1) out.push('Only one stage can complete the task');
  // A column that opens on another that opens on the first.
  const opens = new Map(items.flatMap((i) => (i.type === 'column' && !i.hidden && i.onlyIf ? [[i.columnId, i.onlyIf.columnId] as const] : [])));
  for (const start of opens.keys()) {
    let at = opens.get(start);
    for (let n = 0; at && n < items.length; n += 1) { if (at === start) { out.push(`${cols.get(start)?.name ?? 'A column'}: the columns wait for each other in a circle`); break; } at = opens.get(at); }
  }
  return [...new Set(out)];
}

// ---------- Values ----------

export function toNumber(v: string | null | undefined): number | null {
  const s = (v ?? '').replace(/[,\s₹]/g, '');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

/** A typed value made ready to store, or what is wrong with it. An empty value clears the cell. */
export function cleanValue(col: Pick<TrackerColumn, 'name' | 'kind' | 'options'>, raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const v = raw.trim();
  const no = (error: string) => ({ ok: false as const, error });
  if (!v) return { ok: true, value: '' };
  switch (col.kind) {
    case 'amount': { const n = toNumber(v); return n === null || n < 0 || n > 1e13 ? no(`${col.name} must be a number`) : { ok: true, value: String(n) }; }
    case 'date': return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v) ? { ok: true, value: v } : no(`${col.name} must be a date`);
    case 'choice': return col.options.includes(v) ? { ok: true, value: v } : no(`Choose one of the values of ${col.name}`);
    case 'yesno': return v === 'Yes' || v === 'No' ? { ok: true, value: v } : no(`${col.name} must be Yes or No`);
    case 'person': return z.guid().safeParse(v).success ? { ok: true, value: v } : no(`Choose a person for ${col.name}`);
    default: return v.length > 500 ? no(`${col.name} is too long`) : { ok: true, value: v };
  }
}

/** A value as people read it. */
export function showValue(col: Pick<TrackerColumn, 'kind'>, value: string | undefined, people: Record<string, string>): string {
  if (!value) return '';
  switch (col.kind) {
    case 'amount': return formatCurrencyINR(Number(value));
    case 'date': return formatDateIST(value);
    case 'person': return people[value] ?? 'Someone who left';
    case 'file': return value.split('/').pop() ?? '';
    default: return value;
  }
}

/** The financial year a job belongs to, for yearly facts: its period's, else its due date's. */
export function jobYear(task: { period_key?: string | null; due_date?: string | null }): string {
  const p = task.period_key ? parsePeriodKey(task.period_key) : null;
  if (p?.type === 'monthly') return makeYearly(fyStartYear(p.year as number, p.month as number)).key as string;
  if (p && p.type !== 'none') return makeYearly(p.year as number).key as string;
  if (!task.due_date) return '';
  const [y, m] = task.due_date.split('-').map(Number);
  return makeYearly(fyStartYear(y, m)).key as string;
}
export const jobPeriodLabel = formatPeriodColumns;

// ---------- State of one job ----------

export interface Signed { by: string; byName: string | null; at: string }
export interface Job {
  /** Signed stages by stage id. */
  signed: Record<string, Signed>;
  /** Column values by column id, whatever their scope. */
  values: Record<string, string>;
}

type Applies = 'yes' | 'no' | 'unknown';
/** Whether a condition holds. "unknown" when the column it reads is still blank. */
export function conditionHolds(c: Condition | null, values: Record<string, string>): Applies {
  if (!c) return 'yes';
  const v = values[c.columnId] ?? '';
  if (c.op === 'filled') return v ? 'yes' : 'no';
  if (!v) return 'unknown';
  if (c.op === 'is') return v.toLowerCase() === c.value.toLowerCase() ? 'yes' : 'no';
  const [a, b] = [toNumber(v), toNumber(c.value)];
  if (a === null || b === null) return 'unknown';
  return (c.op === 'above' ? a > b : a < b) ? 'yes' : 'no';
}

export type StageState =
  | { state: 'done'; signed: Signed }
  | { state: 'not_needed' }
  /** Cannot be signed yet, by anyone. */
  | { state: 'waiting'; why: string }
  /** Ready, but for somebody else. */
  | { state: 'others'; why: string; people: string[] }
  | { state: 'ready'; missing: string[] };

export interface Viewer { id: string; isAdmin: boolean }
type Names = { columns: Map<string, TrackerColumn>; people: Record<string, string> };

export function stageState(stage: StageItem, items: TrackerItem[], job: Job, viewer: Viewer, names: Names): StageState {
  const signed = job.signed[stage.id];
  if (signed) return { state: 'done', signed };
  const applies = conditionHolds(stage.onlyIf, job.values);
  if (applies === 'no') return { state: 'not_needed' };
  if (applies === 'unknown') return { state: 'waiting', why: `Fill in ${names.columns.get(stage.onlyIf!.columnId)?.name ?? 'the column it depends on'} first` };
  const stages = stagesOf(items);
  const before = previousNeeded(stage, stages, job);
  if (before) return { state: 'waiting', why: `After ${before.name}` };
  if (stage.notSameAs && job.signed[stage.notSameAs]?.by === viewer.id) {
    return { state: 'others', people: stage.people.filter((p) => p !== viewer.id), why: `Someone other than who did ${stages.find((s) => s.id === stage.notSameAs)?.name ?? 'the earlier stage'}` };
  }
  if (stage.people.length > 0 && !stage.people.includes(viewer.id) && !viewer.isAdmin) {
    return { state: 'others', people: stage.people, why: `For ${stage.people.map((p) => names.people[p]).filter(Boolean).join(', ') || 'chosen people'}` };
  }
  return { state: 'ready', missing: missingFor(stage, items, job) };
}

/** The unsigned stage this one waits for. A stage that does not apply is passed over, back to the one before it. */
function previousNeeded(stage: StageItem, stages: StageItem[], job: Job): StageItem | null {
  let at = stages.find((s) => s.id === stage.after);
  for (let n = 0; at && n <= stages.length; n += 1) {
    if (job.signed[at.id]) return null;
    if (conditionHolds(at.onlyIf, job.values) !== 'no') return at;
    const next: string | null = at.after;
    at = stages.find((s) => s.id === next);
  }
  return null;
}

/** Columns a stage needs that are blank. One that does not apply to this client is not asked for. */
export function missingFor(stage: StageItem, items: TrackerItem[], job: Job): string[] {
  return stage.requires.filter((id) => {
    const item = items.find((i): i is ColumnItem => i.type === 'column' && i.columnId === id);
    return !job.values[id] && conditionHolds(item?.onlyIf ?? null, job.values) !== 'no';
  });
}

/** Why the task cannot be finished yet, or null. Stages that do not apply never hold it up. */
export function unfinishedReason(items: TrackerItem[], job: Job, names: Pick<Names, 'columns'>): string | null {
  const open: string[] = [];
  for (const s of stagesOf(items)) {
    if (job.signed[s.id]) continue;
    const applies = conditionHolds(s.onlyIf, job.values);
    if (applies === 'unknown') return `Fill in ${names.columns.get(s.onlyIf!.columnId)?.name ?? 'the missing column'} first: it decides whether ${s.name} is needed`;
    if (applies === 'yes') open.push(s.name);
  }
  return open.length > 0 ? `Not signed off yet: ${open.join(', ')}` : null;
}

/** The signed stage that depends on this one, so this one cannot be undone first. */
export function dependentSigned(stageId: string, items: TrackerItem[], job: Job): StageItem | null {
  return stagesOf(items).find((s) => (s.after === stageId || s.notSameAs === stageId) && !!job.signed[s.id]) ?? null;
}

/** Whether this person may fill a column of this job, and why not. */
export function columnState(item: ColumnItem, job: Job, viewer: Viewer, names: Names): { state: 'open' } | { state: 'not_needed' } | { state: 'locked'; why: string } {
  if (!job.values[item.columnId]) {
    const applies = conditionHolds(item.onlyIf, job.values);
    if (applies === 'no') return { state: 'not_needed' };
    if (applies === 'unknown') return { state: 'locked', why: `Fill in ${names.columns.get(item.onlyIf!.columnId)?.name ?? 'the column it depends on'} first` };
  }
  if (item.people.length > 0 && !item.people.includes(viewer.id) && !viewer.isAdmin) return { state: 'locked', why: `For ${item.people.map((p) => names.people[p]).filter(Boolean).join(', ') || 'chosen people'}` };
  return { state: 'open' };
}

/** Whether a stage is waiting for this very person: ready, and they are one of the people named for it (or are on the task). */
export function waitsFor(stage: StageItem, items: TrackerItem[], job: Job, viewer: Viewer, onTask: Array<string | null>, names: Names): boolean {
  if (stageState(stage, items, job, viewer, names).state !== 'ready') return false;
  return stage.people.length > 0 ? stage.people.includes(viewer.id) : onTask.includes(viewer.id);
}
