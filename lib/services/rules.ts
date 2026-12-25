// Rules: when something happens, if it fits, then do something. What a rule may say, when it applies, and how it reads.
// Pure: the scheduled job (rule-runner.ts) does the reading and writing.
import { z } from 'zod';
import { addDaysIso } from '@/lib/services/home-metrics';
import { readCell, showCell, type CellValue, type SheetColumn } from '@/lib/services/sheet/cells';
import { squash } from '@/lib/services/sheet/import';

/** The most a rule may do in one run before it is turned off and the admins are told. */
export const MOST_ACTIONS = 200;
/** How far back a run looks for dates it missed, for example over a weekend without a run. */
const CATCH_UP_DAYS = 3;
export const PAST_DAYS = 30;

export const RULE_OPS = ['is', 'not', 'filled', 'blank', 'above', 'below'] as const;
export type RuleOp = (typeof RULE_OPS)[number];
export const RULE_OP_LABEL: Record<RuleOp, string> = { is: 'is', not: 'is not', filled: 'is filled in', blank: 'is blank', above: 'is above', below: 'is below' };
export const opsOf = (kind: string): RuleOp[] => (kind === 'amount' || kind === 'date' ? ['is', 'above', 'below', 'filled', 'blank'] : ['is', 'not', 'filled', 'blank']);

const columnId = z.string().min(1, 'Choose a column').max(60);
const value = z.string().trim().max(500);
const days = z.number().int('Use whole days').min(-365, 'Use up to 365 days').max(365, 'Use up to 365 days');
export const ruleSchema = z.object({
  when: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('date'), columnId, /** Days after the date; before it when negative. */ days }),
    z.object({ kind: z.literal('change'), columnId, /** The value it has to become. Blank for any. */ to: value }),
    z.object({ kind: z.literal('added') }),
    /** Only when an admin presses Run now: every record that fits the conditions at that moment. */
    z.object({ kind: z.literal('manual') }),
  ]),
  if: z.array(z.object({ columnId, op: z.enum(RULE_OPS), value })).max(5, 'Use up to five conditions'),
  then: z.array(z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('notify'), who: z.enum(['admins', 'people', 'column']), people: z.array(z.guid()).max(50), columnId: z.string().max(60), message: z.string().trim().min(1, 'Write the message').max(300, 'Keep the message to 300 characters') }),
    z.object({ kind: z.literal('assign'), userId: z.guid('Choose who to assign it to') }),
    z.object({ kind: z.literal('set'), columnId, value, /** For a date: count from 'today' or from another date column. Blank for a fixed value. */ from: z.string().max(60), days }),
  ])).min(1, 'Say what should happen').max(3, 'A rule can do up to three things'),
});
export type RuleDefinition = z.infer<typeof ruleSchema>;
export type RuleAction = RuleDefinition['then'][number];
export const RULE_SOURCE = /^(bills|tasks|clients|register:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

/** A column a rule can read. `set`: a rule may also fill it in. */
export type RuleColumn = SheetColumn & { set?: boolean };
export interface RuleRecord { key: string; label: string; /** When it was added. */ createdAt: string; values: Record<string, CellValue> }
/** A change that happened before, where the history of the column is kept. */
export interface PastChange { key: string; from: string; to: string; at: string }

const text = (v: CellValue | undefined): string => (v === null || v === undefined ? '' : String(v));
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** What a typed value means for a column, or null when it does not fit. 'today' is kept as it is for dates. */
function meant(c: SheetColumn, raw: string): CellValue {
  if (c.kind === 'date' && squash(raw) === 'today') return 'today';
  // Every value a choice may have, not only those a person can pick in the sheet (a task can be cancelled, a bill cleared).
  if (c.labels && raw in c.labels) return raw;
  if (c.kind === 'text' || c.kind === 'reference' || c.kind === 'person') return raw;
  const r = readCell({ ...c, required: false }, raw);
  return r.ok ? r.value : null;
}

/** What is wrong with a rule, for the person writing it, or null. Also checked before every run, since columns can be hidden later. */
export function ruleProblem(def: RuleDefinition, columns: RuleColumn[], source: string, staff: Set<string> | null = null): string | null {
  const byId = new Map(columns.map((c) => [c.id, c]));
  const gone = 'A column this rule uses is no longer there';
  if (def.when.kind === 'date' || def.when.kind === 'change') {
    const c = byId.get(def.when.columnId);
    if (!c) return gone;
    if (def.when.kind === 'date' && c.kind !== 'date') return `${c.label} is not a date`;
    if (def.when.kind === 'change' && def.when.to && meant(c, def.when.to) === null) return `${c.label} cannot become "${def.when.to}"`;
  }
  for (const x of def.if) {
    const c = byId.get(x.columnId);
    if (!c) return gone;
    if (!opsOf(c.kind).includes(x.op)) return `${c.label} ${RULE_OP_LABEL[x.op]} is not a condition for this kind of column`;
    if (x.op === 'filled' || x.op === 'blank') continue;
    if (!x.value) return `Say what ${c.label} should be compared with`;
    if (meant(c, x.value) === null) return `"${x.value}" does not fit ${c.label}`;
  }
  const targets = new Set<string>();
  for (const a of def.then) {
    if (a.kind === 'notify') {
      if (a.who === 'column') { const c = byId.get(a.columnId); if (!c) return gone; if (c.kind !== 'person') return `${c.label} does not hold a person`; }
      if (a.who === 'people' && a.people.length === 0) return 'Choose who to tell';
      if (a.who === 'people' && staff && !a.people.some((p) => staff.has(p))) return 'Nobody this rule tells works here any more';
    } else if (a.kind === 'assign') {
      if (source.startsWith('register:')) return 'A row of a register has no assignee. Fill in a person column instead';
      if (staff && !staff.has(a.userId)) return 'The person this rule assigns to has left';
      if (targets.has('assign')) return 'A rule can assign only once';
      targets.add('assign');
    } else {
      const c = byId.get(a.columnId);
      if (!c) return gone;
      if (!c.set) return `A rule cannot fill in ${c.label}`;
      if (targets.has(c.id)) return `The rule fills in ${c.label} twice`;
      targets.add(c.id);
      if (a.from) {
        if (c.kind !== 'date') return `${c.label} is not a date`;
        if (a.from !== 'today' && byId.get(a.from)?.kind !== 'date') return gone;
      } else if (!a.value) return `Say what to put in ${c.label}`;
      else if (c.kind === 'person' ? staff !== null && !staff.has(a.value) : meant(c, a.value) === null || (c.kind === 'date' && !isDay(meant(c, a.value)))) return `"${c.kind === 'person' ? 'This person' : a.value}" does not fit ${c.label}`;
    }
  }
  return null;
}

function holds(cond: RuleDefinition['if'][number], c: RuleColumn, record: RuleRecord, today: string): boolean {
  const have = record.values[c.id] ?? null;
  if (cond.op === 'filled') return have !== null && have !== '';
  if (cond.op === 'blank') return have === null || have === '';
  const m = meant(c, cond.value);
  const want = m === 'today' ? today : m;
  if (cond.op === 'not') return squash(have) !== squash(want);
  if (have === null || have === '' || want === null) return false;
  if (cond.op === 'is') return squash(have) === squash(want);
  const less = typeof have === 'number' && typeof want === 'number' ? have - want : text(have).localeCompare(text(want));
  return cond.op === 'above' ? less > 0 : less < 0;
}
export const fits = (def: RuleDefinition, byId: Map<string, RuleColumn>, record: RuleRecord, today: string) => def.if.every((x) => { const c = byId.get(x.columnId); return !!c && holds(x, c, record, today); });

const becomes = (def: RuleDefinition, c: RuleColumn, to: string) => def.when.kind === 'change' && (def.when.to === '' || squash(meant(c, def.when.to)) === squash(to));
const cut = (s: string) => s.slice(0, 200);
export interface Match { record: RuleRecord; /** Names the happening, so it is acted on once only. It holds what the rule waits for, so a changed rule starts afresh. */ mark: string; on: string }

/**
 * Which records a rule acts on now. `seen` is what each record held at the last run, for a rule about a change; a record
 * it does not know yet is only noted, unless it is newer than the rule and already holds the value the rule waits for. `since` is when the rule was turned on.
 */
export function findMatches(def: RuleDefinition, columns: RuleColumn[], records: RuleRecord[], ctx: { today: string; /** Names this run, for a rule run by hand. */ run: string; since: string; sinceDay: string; seen: Map<string, string> }): Match[] {
  const byId = new Map(columns.map((c) => [c.id, c]));
  const out: Match[] = [];
  const w = def.when;
  const from = [addDaysIso(ctx.sinceDay, -1), addDaysIso(ctx.today, -1 - CATCH_UP_DAYS)].sort().pop()!;
  for (const record of records) {
    let mark: string | null = null;
    if (w.kind === 'manual') mark = `run ${ctx.run}`;
    else if (w.kind === 'added') { if (Date.parse(record.createdAt) >= Date.parse(ctx.since)) mark = 'added'; }
    else if (w.kind === 'date') {
      const v = record.values[w.columnId];
      if (isDay(v)) { const at = addDaysIso(v, w.days); if (at > from && at <= ctx.today) mark = `date ${w.columnId} ${w.days} ${v}`; }
    } else {
      const c = byId.get(w.columnId);
      const now = text(record.values[w.columnId]);
      const was = ctx.seen.get(record.key) ?? (w.to && Date.parse(record.createdAt) >= Date.parse(ctx.since) ? '' : undefined);
      if (c && was !== undefined && was !== now && becomes(def, c, now)) mark = `${ctx.today} ${w.columnId} ${cut(was)} > ${cut(now)}`;
    }
    if (mark && fits(def, byId, record, ctx.today)) out.push({ record, mark, on: ctx.today });
  }
  return out;
}

/** What a rule would have done over the past 30 days, using each record as it is now (for one run by hand, what it would do now). `past` is null where no history is kept. */
export function wouldHave(def: RuleDefinition, columns: RuleColumn[], records: RuleRecord[], today: string, past: PastChange[] | null): { matches: Match[]; unknown: boolean } {
  const byId = new Map(columns.map((c) => [c.id, c]));
  const start = addDaysIso(today, -PAST_DAYS);
  const w = def.when;
  const matches: Match[] = [];
  const add = (record: RuleRecord, mark: string, on: string) => { if (fits(def, byId, record, today)) matches.push({ record, mark, on }); };
  if (w.kind === 'change') {
    if (!past) return { matches: [], unknown: true };
    const c = byId.get(w.columnId);
    const at = new Map(records.map((r) => [r.key, r]));
    for (const p of past) { const r = at.get(p.key); const on = dayOf(p.at); if (c && r && p.from !== p.to && on >= start && becomes(def, c, p.to)) add(r, p.at, on); }
  } else {
    for (const r of records) {
      if (w.kind === 'manual') { add(r, 'run', today); continue; }
      if (w.kind === 'added') { const on = dayOf(r.createdAt); if (on >= start) add(r, 'added', on); continue; }
      const v = r.values[w.columnId];
      if (isDay(v)) { const on = addDaysIso(v, w.days); if (on >= start && on <= today) add(r, `date ${v}`, on); }
    }
  }
  return { matches: matches.sort((a, b) => b.on.localeCompare(a.on) || a.record.label.localeCompare(b.record.label)), unknown: false };
}
export const dayOf = (iso: string) => (isDay(iso) ? iso : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(iso)));

/** What a rule puts in a column for this record, or null when it has nothing to count from. */
export function valueToSet(a: Extract<RuleAction, { kind: 'set' }>, c: RuleColumn, record: RuleRecord, today: string): CellValue {
  if (!a.from) return meant(c, a.value);
  const base = a.from === 'today' ? today : record.values[a.from];
  return isDay(base) ? addDaysIso(base, a.days) : null;
}

const dayWords = (n: number, what: string) => (n === 0 ? `on ${what}` : `${Math.abs(n)} ${Math.abs(n) === 1 ? 'day' : 'days'} ${n < 0 ? 'before' : 'after'} ${what}`);
/** The rule as one sentence. */
export function ruleSentence(def: RuleDefinition, columns: RuleColumn[], people: Map<string, string>, one: string): string {
  const byId = new Map(columns.map((c) => [c.id, c]));
  const name = (id: string) => byId.get(id)?.label ?? 'a column that is gone';
  const show = (id: string, v: string) => { const c = byId.get(id); if (!c) return v; if (c.kind === 'person') return people.get(v) ?? 'someone who left'; const m = meant(c, v); return m === 'today' ? 'today' : (m === null ? '' : showCell(c, m)) || v; };
  const person = (id: string) => people.get(id) ?? 'someone who left';
  const w = def.when;
  const when = w.kind === 'manual' ? 'When you run it' : w.kind === 'added' ? `When a ${one} is added` : w.kind === 'date' ? `${dayWords(w.days, name(w.columnId)).replace(/^./, (x) => x.toUpperCase())}` : `When ${name(w.columnId)} ${w.to ? `becomes ${show(w.columnId, w.to)}` : 'changes'}`;
  const conds = def.if.map((x) => `${name(x.columnId)} ${RULE_OP_LABEL[x.op]}${x.op === 'filled' || x.op === 'blank' ? '' : ` ${show(x.columnId, x.value)}`}`);
  const acts = def.then.map((a) => (a.kind === 'notify' ? `tell ${a.who === 'admins' ? 'the admins' : a.who === 'column' ? `the person in ${name(a.columnId)}` : a.people.map(person).join(', ')}`
    : a.kind === 'assign' ? `assign it to ${person(a.userId)}`
      : `set ${name(a.columnId)} to ${a.from ? (a.from === 'today' ? (a.days === 0 ? 'that day' : dayWords(a.days, 'that day')) : dayWords(a.days, name(a.from)).replace(/^on /, '')) : show(a.columnId, a.value)}`));
  return `${when}${conds.length ? `, if ${conds.join(' and ')}` : ''}, ${acts.join(' and ')}.`;
}
