import 'server-only';
import { getTrackerItems, listClientValues, listOpenTrackerTasks, listStageSteps, listTaskValues, listTrackerColumns, listTrackers, type StageStep, type TrackerTask } from '@/lib/repositories/trackers';
import { getTask } from '@/lib/repositories/tasks';
import { jobYear, stagesOf, unfinishedReason, waitsFor, type Job, type TrackerColumn, type TrackerItem } from '@/lib/services/tracker-rules';

type Facts = Pick<TrackerTask, 'id' | 'client_id' | 'period_key' | 'due_date' | 'arn_reference' | 'bill_reference' | 'bill_amount'>;

/** What a task field column shows. */
const taskField = (t: Facts, field: string): string => {
  const v = field === 'arn_reference' ? t.arn_reference : field === 'bill_reference' ? t.bill_reference : t.bill_amount;
  return v === null || v === undefined ? '' : String(v);
};

/** Sign-offs and values of many tasks, each value from where it is kept: the job, the client, or the client's year. */
export async function loadJobs(tasks: Facts[], columns: TrackerColumn[], people: Record<string, string>): Promise<{ jobs: Map<string, Job>; steps: StageStep[] }> {
  const ids = tasks.map((t) => t.id);
  const facts = columns.some((c) => c.scope !== 'job');
  const [steps, own, client] = await Promise.all([
    listStageSteps(ids), listTaskValues(ids), facts ? listClientValues([...new Set(tasks.map((t) => t.client_id))]) : Promise.resolve([]),
  ]);
  const jobs = new Map<string, Job>(ids.map((id) => [id, { signed: {}, values: {} }]));
  for (const s of steps) if (s.completed_at) jobs.get(s.task_id)!.signed[s.tracker_stage_id] = { by: s.completed_by ?? '', byName: people[s.completed_by ?? ''] ?? null, at: s.completed_at };
  const scope = new Map(columns.map((c) => [c.id, c.scope]));
  for (const v of own) if (scope.get(v.column_id) === 'job') jobs.get(v.task_id)!.values[v.column_id] = v.value;
  const byClient = new Map(client.map((v) => [`${v.client_id}|${v.column_id}|${v.fy}`, v.value]));
  for (const t of tasks) {
    const values = jobs.get(t.id)!.values;
    for (const c of columns) {
      const v = c.task_field ? taskField(t, c.task_field) : c.scope === 'job' ? undefined : byClient.get(`${t.client_id}|${c.id}|${c.scope === 'client_year' ? jobYear(t) : ''}`);
      if (v) values[c.id] = v;
    }
  }
  return { jobs, steps };
}

export interface TaskTracker { items: TrackerItem[]; columns: TrackerColumn[]; job: Job; steps: StageStep[] }

/** The tracker of one task, or null when its service has none. */
export async function loadTaskTracker(task: Facts & { sub_service_id?: string | null }, people: Record<string, string> = {}): Promise<TaskTracker | null> {
  if (!task.sub_service_id) return null;
  const items = await getTrackerItems(task.sub_service_id);
  if (!items) return null;
  const columns = (await listTrackerColumns()) ?? [];
  const { jobs, steps } = await loadJobs([task], columns, people);
  return { items, columns, job: jobs.get(task.id)!, steps };
}

/** Why a task cannot be finished because of its tracker, or null. */
export async function trackerHoldsBack(task: NonNullable<Awaited<ReturnType<typeof getTask>>>): Promise<string | null> {
  const t = await loadTaskTracker(task as unknown as Facts & { sub_service_id: string | null });
  return t ? unfinishedReason(t.items, t.job, { columns: new Map(t.columns.map((c) => [c.id, c])) }) : null;
}

export interface StagesForMe { subServiceId: string; service: string; stageId: string; stage: string; count: number }

/** Stages that name this person and are ready for them now, for My day. Nothing while no tracker is published. */
export async function stagesWaitingFor(userId: string): Promise<StagesForMe[]> {
  const named = ((await listTrackers()) ?? []).filter((t) => stagesOf(t.items).some((s) => s.people.includes(userId)));
  if (named.length === 0) return [];
  const [tasks, columns] = await Promise.all([listOpenTrackerTasks(named.map((t) => t.sub_service_id)), listTrackerColumns()]);
  const { jobs } = await loadJobs(tasks, columns ?? [], {});
  const names = { columns: new Map((columns ?? []).map((c) => [c.id, c])), people: {} };
  return named.flatMap((t) => stagesOf(t.items).filter((s) => s.people.includes(userId)).map((s) => ({
    subServiceId: t.sub_service_id, service: t.name, stageId: s.id, stage: s.name,
    count: tasks.filter((x) => x.sub_service_id === t.sub_service_id && waitsFor(s, t.items, jobs.get(x.id)!, { id: userId, isAdmin: false }, [x.assigned_to, ...x.also], names)).length,
  }))).filter((s) => s.count > 0);
}
