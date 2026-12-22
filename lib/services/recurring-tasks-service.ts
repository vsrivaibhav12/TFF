import type { SupabaseClient } from '@supabase/supabase-js';
import { currentPeriodKey, defaultPeriodKey, resolveTaskPeriodType, subServicePeriodType, type PeriodType } from '@/lib/periods';
import { getDeadlineOverride, getRulesForSubService, listDeadlineClientsDirect, type SchedulableSubService } from '@/lib/repositories/deadlines';
import { listPastTasks } from '@/lib/repositories/recurring-tasks';
import { buildDeadlinePlan } from '@/lib/services/deadline-plan';
import { planRecurring, type RecurringPlan } from '@/lib/services/recurring-tasks';

/**
 * What a filing would create: for the period that has just ended (`now`, what tonight's run does) and the one still
 * running (`next`). A GST filing has a monthly and a quarterly set. Reads only.
 */
export async function planFiling(sb: SupabaseClient, sub: SchedulableSubService, todayIso: string, activeIds: ReadonlySet<string>, which: 'now' | 'next'): Promise<RecurringPlan[]> {
  const [year, month] = todayIso.split('-').map(Number);
  const declared = subServicePeriodType(sub);
  const types: PeriodType[] = declared === 'gst_frequency' ? ['monthly', 'quarterly'] : [resolveTaskPeriodType(declared)];
  const keys = types.map((t) => (which === 'now' ? defaultPeriodKey : currentPeriodKey)(t, { year, month })).filter((k): k is string => !!k);
  if (keys.length === 0) return [];
  // The clients are the same for every period; tasks already there are worked out from the full list below.
  const [clients, rules, past, overrides] = await Promise.all([
    listDeadlineClientsDirect(sb, sub.id, keys[0]), getRulesForSubService(sb, sub.id), listPastTasks(sb, sub.id), Promise.all(keys.map((k) => getDeadlineOverride(sb, sub.id, k))),
  ]);
  return keys.flatMap((periodKey, i) => {
    const planned = buildDeadlinePlan({ subService: sub, periodKey, rules, override: overrides[i]?.due_date ?? null, clients: clients.map((c) => ({ ...c, existing_task_id: null })) });
    return planned.ok ? [planRecurring({ plan: planned.plan, subServiceName: sub.name, past, activeIds, todayIso })] : [];
  });
}
