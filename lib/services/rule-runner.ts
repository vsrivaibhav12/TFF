import { addDaysIso } from '@/lib/services/home-metrics';
import { dayOf, findMatches, MOST_ACTIONS, ruleProblem, valueToSet, type Match, type RuleAction, type RuleColumn, type RuleDefinition, type RuleRecord } from '@/lib/services/rules';
import type { CellValue } from '@/lib/services/sheet/cells';

export interface Rule { id: string; name: string; source: string; definition: RuleDefinition; on_since: string; has_baseline: boolean; owner_id: string | null }
export interface Loaded { columns: RuleColumn[]; records: RuleRecord[] }
export type Outcome = 'done' | 'skipped' | 'failed';
export interface RunCount { looked: number; done: number; skipped: number; failed: number; note: string }
export interface RunnerDeps {
  today: () => string;
  /** True when the run should finish up. What is left waits for the next run. */
  late: () => boolean;
  listOn: () => Promise<Rule[]>;
  /** False when another run has this rule. */
  claim: (ruleId: string) => Promise<boolean>;
  release: (ruleId: string, problem: string | null) => Promise<void>;
  load: (source: string, sinceDay: string) => Promise<Loaded>;
  people: () => Promise<{ staff: Set<string>; admins: string[] }>;
  listSeen: (ruleId: string) => Promise<Map<string, string>>;
  saveSeen: (ruleId: string, changed: Map<string, string>, fresh: boolean, onSince: string) => Promise<void>;
  /** The happenings this rule has acted on already, as `key|mark`. */
  listHits: (ruleId: string, sinceDay: string) => Promise<Set<string>>;
  /** Null when this happening was acted on before. */
  startHit: (ruleId: string, m: Match) => Promise<string | null>;
  endHit: (hitId: string, outcome: Outcome, details: string) => Promise<void>;
  addRun: (ruleId: string, count: RunCount) => Promise<void>;
  turnOff: (ruleId: string, why: string) => Promise<void>;
  tellAdmins: (title: string, message: string) => Promise<void>;
  /** Sets aside a message for those of them who may see the record. Returns how many that was. */
  notify: (rule: Rule, record: RuleRecord, to: string[], message: string) => Promise<number>;
  /** Sends what was set aside for this rule, as one summary for anyone with more than a few. */
  send: (rule: Rule) => Promise<void>;
  /** Why it was not assigned, or null. */
  assign: (rule: Rule, record: RuleRecord, userId: string) => Promise<string | null>;
  /** Why it was not filled in, or null. */
  set: (rule: Rule, record: RuleRecord, column: RuleColumn, value: CellValue) => Promise<string | null>;
}
const str = (v: CellValue | undefined) => (v === null || v === undefined ? '' : String(v));

/**
 * One run of every rule that is on. All rules are worked out from the same picture before any of them acts, and what
 * rules change is noted as already seen, so a rule's own changes never set off another rule. One failing rule never
 * stops the others.
 */
export function makeRuleRunner(deps: RunnerDeps) {
  async function act(rule: Rule, a: RuleAction, m: Match, loaded: Loaded, who: { staff: Set<string>; admins: string[] }, wrote: Map<string, string>): Promise<{ outcome: Outcome; text: string }> {
    const { record } = m;
    if (a.kind === 'notify') {
      const to = a.who === 'admins' ? who.admins : a.who === 'people' ? a.people : [str(record.values[a.columnId])].filter(Boolean);
      const here = [...new Set(to)].filter((id) => who.staff.has(id));
      if (here.length === 0) return { outcome: 'skipped', text: 'Nobody to tell' };
      const n = await deps.notify(rule, record, here, a.message);
      return n === 0 ? { outcome: 'skipped', text: 'Nobody told: they may not see it' } : { outcome: 'done', text: `Told ${n} ${n === 1 ? 'person' : 'people'}${n < here.length ? `, not ${here.length - n} who may not see it` : ''}` };
    }
    if (a.kind === 'assign') {
      const column = rule.source === 'clients' ? 'owner' : 'person';
      if (record.values[column] === a.userId) return { outcome: 'skipped', text: 'Already assigned' };
      const why = await deps.assign(rule, record, a.userId);
      if (why) return { outcome: 'skipped', text: why };
      wrote.set(`${rule.source}|${column}|${record.key}`, a.userId);
      return { outcome: 'done', text: 'Assigned' };
    }
    const column = loaded.columns.find((c) => c.id === a.columnId)!;
    const value = valueToSet(a, column, record, deps.today());
    if (value === null) return { outcome: 'skipped', text: `${column.label}: no date to count from` };
    if (str(record.values[column.id]) === str(value)) return { outcome: 'skipped', text: `${column.label} already holds this` };
    const why = await deps.set(rule, record, column, value);
    if (why) return { outcome: 'skipped', text: why };
    wrote.set(`${rule.source}|${column.id}|${record.key}`, str(value));
    return { outcome: 'done', text: `Filled in ${column.label}` };
  }

  /** Without an id, every rule that is on except those run by hand. With one, that rule only. */
  return async function run(onlyId: string | null = null): Promise<{ rules: number; done: number; skipped: number; failed: number; note: string }> {
    const today = deps.today();
    const runId = new Date().toISOString();
    const all = await deps.listOn();
    const mine: Rule[] = [];
    for (const r of all) if ((onlyId ? r.id === onlyId : r.definition.when.kind !== 'manual') && await deps.claim(r.id)) mine.push(r);
    const who = await deps.people();
    const sinceDay = addDaysIso(today, -35);
    const sources = new Map<string, Promise<Loaded>>();
    for (const r of mine) if (!sources.has(r.source)) sources.set(r.source, deps.load(r.source, sinceDay));
    await Promise.allSettled(sources.values());

    type Plan = { rule: Rule; loaded: Loaded; matches: Match[]; seen: Map<string, string>; error?: unknown; problem?: string };
    const none: Loaded = { columns: [], records: [] };
    // Everything is worked out before anything is done.
    const plans = await Promise.all(mine.map(async (rule): Promise<Plan> => {
      try {
        const loaded = await sources.get(rule.source)!;
        const problem = ruleProblem(rule.definition, loaded.columns, rule.source, who.staff);
        if (problem) return { rule, loaded, matches: [], seen: new Map(), problem };
        const watches = rule.definition.when.kind === 'change';
        const [seen, hits] = await Promise.all([watches && rule.has_baseline ? deps.listSeen(rule.id) : new Map<string, string>(), deps.listHits(rule.id, dayOf(rule.on_since) < sinceDay ? sinceDay : dayOf(rule.on_since))]);
        const matches = findMatches(rule.definition, loaded.columns, loaded.records, { today, run: runId, since: rule.on_since, sinceDay: dayOf(rule.on_since), seen }).filter((m) => !hits.has(`${m.record.key}|${m.mark}`));
        return { rule, loaded, matches, seen };
      } catch (error) { return { rule, loaded: none, matches: [], seen: new Map(), error }; }
    }));

    const wrote = new Map<string, string>();
    const total = { rules: mine.length, done: 0, skipped: 0, failed: 0, note: '' };
    const counts = new Map<string, RunCount>();
    const waiting = new Set<string>();
    for (const p of plans) {
      const count: RunCount = { looked: p.loaded.records.length, done: 0, skipped: 0, failed: 0, note: p.problem ?? (p.error ? 'Could not run' : '') };
      counts.set(p.rule.id, count);
      if (p.error) { console.error('[rules] not run', p.rule.id, p.error instanceof Error ? p.error.message : p.error); count.failed += 1; }
      let left = MOST_ACTIONS;
      for (const m of p.matches) {
        if (deps.late()) { waiting.add(`${p.rule.id}|${m.record.key}`); continue; }
        if (left < p.rule.definition.then.length) {
          count.note = `Stopped after ${MOST_ACTIONS - left} actions, with ${p.matches.length} ${p.matches.length === 1 ? 'record' : 'records'} found. The rule is turned off`;
          break;
        }
        try {
          const hit = await deps.startHit(p.rule.id, m);
          if (!hit) continue;
          const results: Array<{ outcome: Outcome; text: string }> = [];
          for (const a of p.rule.definition.then) {
            left -= 1;
            try { results.push(await act(p.rule, a, m, p.loaded, who, wrote)); } catch (e: unknown) {
              console.error('[rules] action failed', p.rule.id, e instanceof Error ? e.message : e);
              results.push({ outcome: 'failed', text: 'Could not do this' });
            }
          }
          const outcome: Outcome = results.some((r) => r.outcome === 'failed') ? 'failed' : results.some((r) => r.outcome === 'done') ? 'done' : 'skipped';
          count[outcome] += 1;
          await deps.endHit(hit, outcome, results.map((r) => r.text).join('. '));
        } catch (e: unknown) { count.failed += 1; console.error('[rules] not logged', p.rule.id, e instanceof Error ? e.message : e); }
      }
      await deps.send(p.rule).catch((e: unknown) => { count.failed += 1; count.note ||= 'Some messages were not sent'; console.error('[rules] not sent', p.rule.id, e instanceof Error ? e.message : e); });
    }

    for (const p of plans) {
      const count = counts.get(p.rule.id)!;
      let problem = p.problem ?? (p.error ? 'The last run could not be done. It will be tried again' : null);
      try {
        const w = p.rule.definition.when;
        if (w.kind === 'change' && !p.error && !p.problem) {
          const changed = new Map<string, string>();
          for (const r of p.loaded.records) {
            if (waiting.has(`${p.rule.id}|${r.key}`)) continue; // still to be acted on, so its change is not noted yet
            const now = wrote.get(`${p.rule.source}|${w.columnId}|${r.key}`) ?? str(r.values[w.columnId]);
            if (p.seen.get(r.key) !== now) changed.set(r.key, now);
          }
          await deps.saveSeen(p.rule.id, changed, !p.rule.has_baseline, p.rule.on_since);
        }
        await deps.addRun(p.rule.id, count);
        if (count.note.startsWith('Stopped')) {
          problem = count.note;
          await deps.turnOff(p.rule.id, count.note);
          await deps.tellAdmins(`Rule stopped: ${p.rule.name}`, `${count.note}. Look at it under Rules before turning it on again.`);
        }
      } catch (e: unknown) { problem = 'The last run could not be written down'; count.failed += 1; console.error('[rules] not finished', p.rule.id, e instanceof Error ? e.message : e); }
      await deps.release(p.rule.id, problem).catch((e: unknown) => console.error('[rules] not released', p.rule.id, e instanceof Error ? e.message : e));
      total.done += count.done;
      total.skipped += count.skipped;
      total.note ||= problem ?? count.note;
      total.failed += count.failed;
    }
    // Rules that did not run now must not take these changes for a person's.
    for (const other of all) {
      const w = other.definition.when;
      if (w.kind !== 'change' || !other.has_baseline || mine.includes(other)) continue;
      const start = `${other.source}|${w.columnId}|`;
      const theirs = new Map([...wrote].filter(([k]) => k.startsWith(start)).map(([k, v]) => [k.slice(start.length), v]));
      if (theirs.size > 0) await deps.saveSeen(other.id, theirs, false, other.on_since).catch((e: unknown) => console.error('[rules] not noted', other.id, e instanceof Error ? e.message : e));
    }
    return total;
  };
}
