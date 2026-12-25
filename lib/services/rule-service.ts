import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from '@/lib/actions/result';
import * as repo from '@/lib/repositories/rules';
import { addDaysIso } from '@/lib/services/home-metrics';
import { nounOf } from '@/lib/services/rule-sources';
import { loadSource, ruleRunnerFor } from '@/lib/services/rule-wired';
import { PAST_DAYS, ruleProblem, ruleSentence, wouldHave, type RuleDefinition } from '@/lib/services/rules';
import { createClient } from '@/lib/supabase/server';
import { todayIST } from '@/lib/utils';

export interface RulePreview { sentence: string; /** Null when no history of this column is kept. */ count: number | null; sample: Array<{ label: string; on: string }>; /** Most in one day. */ busiest: number }

/** Checks a rule and says what it would have done over the past 30 days. Changes nothing. Reads as the admin who asks. */
export async function previewRule(source: string, definition: RuleDefinition): Promise<RulePreview> {
  const sb = createClient() as unknown as SupabaseClient;
  const today = todayIST();
  const since = addDaysIso(today, -PAST_DAYS - 1);
  const [data, staff] = await Promise.all([loadSource(sb, source, since), repo.loadStaff(sb)]);
  const problem = ruleProblem(definition, data.columns, source, new Set(staff.map((s) => s.id)));
  if (problem) throw new ServiceError(problem, 'VALIDATION');
  const past = definition.when.kind === 'change' ? await repo.loadPast(sb, source, definition.when.columnId, since, data.bills) : null;
  const { matches, unknown } = wouldHave(definition, data.columns, data.records, today, past);
  const perDay = new Map<string, number>();
  for (const m of matches) perDay.set(m.on, (perDay.get(m.on) ?? 0) + 1);
  return {
    sentence: ruleSentence(definition, data.columns, new Map(staff.map((s) => [s.id, s.name])), nounOf(source).one),
    count: unknown ? null : matches.length, sample: matches.slice(0, 20).map((m) => ({ label: m.record.label, on: m.on })), busiest: Math.max(0, ...perDay.values()),
  };
}
/** Checks a rule without reading any records. */
export async function checkRule(source: string, definition: RuleDefinition): Promise<void> {
  const sb = createClient() as unknown as SupabaseClient;
  const [data, staff] = await Promise.all([loadSource(sb, source, todayIST(), false), repo.loadStaff(sb)]);
  const problem = ruleProblem(definition, data.columns, source, new Set(staff.map((s) => s.id)));
  if (problem) throw new ServiceError(problem, 'VALIDATION');
}
/** Notes the values as they are when a rule is turned on, so that a change made the same day counts. If this fails, the first run does it. */
export async function noteStart(id: string, source: string, definition: RuleDefinition, onSince: string): Promise<void> {
  if (definition.when.kind !== 'change') return;
  const sb = createClient() as unknown as SupabaseClient;
  const { columnId } = definition.when;
  try {
    const { records } = await loadSource(sb, source, addDaysIso(todayIST(), -35));
    await repo.ruleBook(sb).saveSeen(id, new Map(records.map((r) => [r.key, String(r.values[columnId] ?? '')])), true, onSince);
  } catch (e: unknown) { console.error('[rules] start not noted', id, e instanceof Error ? e.message : e); }
}
/** Runs one rule now, as the admin who asks and with that admin's own access. */
export const runRule = (id: string, by: string) => ruleRunnerFor(createClient() as unknown as SupabaseClient, by)(id);
/** The columns of a source, for the form. */
export const ruleColumns = async (source: string) => (await loadSource(createClient() as unknown as SupabaseClient, source, todayIST(), false)).columns;
