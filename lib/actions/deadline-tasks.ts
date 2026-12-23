'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { withOlderTasks } from '@/lib/services/older-tasks';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapability } from '@/lib/auth/require-capability';
import { ok, fail, type ActionResult } from '@/lib/actions/result';
import { writeAudit } from '@/lib/services/audit-service';
import { notify } from '@/lib/services/notification-service';
import { noticeTasksAssigned, peopleToTell } from '@/lib/services/task-notices';
import { formatPeriod, parsePeriodKey } from '@/lib/periods';
import { todayIST } from '@/lib/utils';
import { buildDeadlinePlan, type PlanClientStatus } from '@/lib/services/deadline-plan';
import { createDeadlineTasks } from '@/lib/services/deadline-create';
import { resolveDeadlineDueDate } from '@/lib/services/deadline-due-date';
import { listPreviousAssignees } from '@/lib/repositories/previous-assignees';
import { previousFor, type PreviousAssignee } from '@/lib/services/previous-assignee';
import { rowKey } from '@/lib/services/gst-registrations';
import {
  createDeadlineRowsRpc,
  getDeadlineOverride,
  getRulesForSubService,
  getSubServiceForDeadline,
  listDeadlineClientsRpc,
  listOpenDeadlineTasks,
  setDefaultAssignee,
  setEventDueDates,
  setTasksDueDate,
  upsertDeadlineOverride,
  addTaskPeople,
} from '@/lib/repositories/deadlines';

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : typeof (e as { message?: unknown })?.message === 'string' ? (e as { message: string }).message : 'Something went wrong';
}
function errorCode(e: unknown): string {
  return (e as { code?: string })?.code ?? 'UNKNOWN';
}

export type DeadlinePlanDTO = {
  period_key: string;
  period_label: string;
  due_date: string | null;
  due_source: 'override' | 'rule' | 'sub_service' | 'none';
  original_due_date: string | null;
  extension_note: string | null;
  counts: { linked: number; applicable: number; exists: number; ready: number; notApplicable: number };
  clients: Array<{
    /** The client, or one further GST registration of it. */
    key: string;
    client_id: string;
    registration_id: string | null;
    gstin: string | null;
    business_name: string;
    group_name: string | null;
    default_assignee_id: string | null;
    /** Who had this client's task for the period before. */
    previous: PreviousAssignee | null;
    status: PlanClientStatus;
    reason?: string;
  }>;
};

const planSchema = z.object({
  sub_service_id: z.guid(),
  period_key: z.string().min(4).max(20),
});

/** The linked clients of a deadline, and what can be done for each. */
export async function getDeadlinePlanAction(input: z.infer<typeof planSchema>): Promise<ActionResult<DeadlinePlanDTO>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'compliance.generate_tasks');
    const parsed = planSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');

    const sb = createClient();
    const [subService, rules, override] = await Promise.all([
      getSubServiceForDeadline(sb, parsed.data.sub_service_id),
      getRulesForSubService(sb, parsed.data.sub_service_id),
      getDeadlineOverride(sb, parsed.data.sub_service_id, parsed.data.period_key),
    ]);
    if (!subService) return fail('Service not found', 'NOT_FOUND');

    const clients = await withOlderTasks(sb, parsed.data.sub_service_id, parsed.data.period_key, await listDeadlineClientsRpc(sb, parsed.data.sub_service_id, parsed.data.period_key));
    const planned = buildDeadlinePlan({
      subService,
      periodKey: parsed.data.period_key,
      rules,
      override: override?.due_date ?? null,
      clients,
    });
    if (!planned.ok) return fail(planned.reason, 'VALIDATION');
    const { plan } = planned;
    // A suggestion only: a failed lookup must not stop anyone creating tasks.
    const previous = await listPreviousAssignees(sb, {
      subServiceId: parsed.data.sub_service_id, periodType: plan.period.type, periodKey: parsed.data.period_key,
      clientIds: plan.clients.filter((c) => c.status === 'ready').map((c) => c.client_id),
    }).then((m) => Object.fromEntries(m)).catch((): Record<string, PreviousAssignee> => ({}));

    return ok({
      period_key: parsed.data.period_key,
      period_label: formatPeriod(plan.period),
      due_date: plan.due.dueDate,
      due_source: plan.due.source,
      original_due_date: override?.original_due_date ?? null,
      extension_note: override?.extension_note ?? null,
      counts: plan.counts,
      clients: plan.clients.map((c) => ({
        key: rowKey(c.client_id, c.registration_id),
        client_id: c.client_id,
        registration_id: c.registration_id ?? null,
        gstin: c.gstin ?? null,
        business_name: c.business_name,
        group_name: c.group_name,
        default_assignee_id: c.default_assignee_id,
        previous: previousFor(previous, rowKey(c.client_id, c.registration_id)),
        status: c.status,
        reason: c.reason,
      })),
    });
  } catch (e: unknown) {
    return fail(errorMessage(e), errorCode(e));
  }
}

const createSchema = z.object({
  sub_service_id: z.guid(),
  period_key: z.string().min(4).max(20),
  due_date: z.string().date().nullable(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  rows: z.array(z.object({ client_id: z.guid(), registration_id: z.guid().nullable().optional(), assigned_to: z.guid().nullable(), also: z.array(z.guid()).max(20).optional() })).min(1).max(2000),
  remember_defaults: z.boolean().optional(),
});

export type DeadlineCreateDTO = {
  created: Array<{ key: string; client_id: string; client_name: string; task_number: string }>;
  skipped: Array<{ key: string; client_id: string; client_name: string; reason: string }>;
  failed: Array<{ key: string; client_id: string; client_name: string | null; reason: string }>;
  defaults_saved: number;
  /** Set when the tasks were created but the further people could not be added. */
  warning?: string;
};

/** Create the tasks for the chosen clients of a deadline, each with its own assignee. */
export async function createDeadlineTasksAction(input: z.infer<typeof createSchema>): Promise<ActionResult<DeadlineCreateDTO>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'compliance.generate_tasks');
    const parsed = createSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');

    // The database lets only those who may assign tasks put several people on one.
    if (parsed.data.rows.some((x) => x.assigned_to && x.also?.length)) await requireCapability(me, 'tasks.assign');

    const sb = createClient();
    const [subService, rules, override] = await Promise.all([
      getSubServiceForDeadline(sb, parsed.data.sub_service_id),
      getRulesForSubService(sb, parsed.data.sub_service_id),
      getDeadlineOverride(sb, parsed.data.sub_service_id, parsed.data.period_key),
    ]);
    if (!subService) return fail('Service not found', 'NOT_FOUND');

    const r = await createDeadlineTasks(
      {
        subService,
        rules,
        override: override?.due_date ?? null,
        todayIso: todayIST(),
        listClients: async () => withOlderTasks(sb, parsed.data.sub_service_id, parsed.data.period_key, await listDeadlineClientsRpc(sb, parsed.data.sub_service_id, parsed.data.period_key)),
        createRows: (args) => createDeadlineRowsRpc(sb, args),
      },
      {
        sub_service_id: parsed.data.sub_service_id,
        period_key: parsed.data.period_key,
        due_date: parsed.data.due_date,
        priority: parsed.data.priority,
        rows: parsed.data.rows,
      },
    );
    if (!r.ok) return fail(r.reason, 'VALIDATION');

    // Optionally remember the chosen people as each client's default for next time.
    let defaultsSaved = 0;
    if (parsed.data.remember_defaults && r.result.created.length > 0) {
      // A default is kept for the client, so with several registrations the first one decides.
      const chosen = new Map([...parsed.data.rows].reverse().map((x) => [x.client_id, x.assigned_to]));
      for (const c of new Map(r.result.created.map((x) => [x.client_id, x])).values()) {
        try {
          defaultsSaved += await setDefaultAssignee(sb, c.client_id, parsed.data.sub_service_id, chosen.get(c.client_id) ?? null);
        } catch {
          // Saving a default is a convenience; the tasks are already created.
        }
      }
    }

    const people = new Map(parsed.data.rows.map((x) => [rowKey(x.client_id, x.registration_id), [...new Set([x.assigned_to, ...(x.also ?? [])].filter((id): id is string => !!id))]]));
    let warning: string | undefined;
    const shared = r.result.created.map((c) => ({ task_id: c.task_id, people: people.get(c.key) ?? [] })).filter((t) => t.people.length > 1);
    if (shared.length > 0) {
      try {
        await addTaskPeople(sb, shared, me.id);
      } catch (e: unknown) {
        console.error('[createDeadlineTasksAction] could not add the other assignees', e);
        warning = 'The tasks were created, but some have only their first assignee. Open those tasks to add the others';
      }
    }
    const counts = new Map<string, number>();
    for (const c of r.result.created) {
      for (const id of peopleToTell((people.get(c.key) ?? []).slice(0, warning ? 1 : undefined), me.id)) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    const period = parsePeriodKey(parsed.data.period_key);
    await noticeTasksAssigned({ counts, by: me, label: period ? `${subService.name}, ${formatPeriod(period)}` : subService.name });

    revalidatePath('/admin/tasks');
    revalidatePath('/team/tasks');
    revalidatePath('/admin/compliance');
    return ok({ created: r.result.created, skipped: r.result.skipped, failed: r.result.failed, defaults_saved: defaultsSaved, warning });
  } catch (e: unknown) {
    return fail(errorMessage(e), errorCode(e));
  }
}

const extensionSchema = z.object({
  sub_service_id: z.guid(),
  period_key: z.string().min(4).max(20),
  due_date: z.string().date(),
  note: z.string().max(300).optional().nullable(),
  move_open_tasks: z.boolean().default(true),
});

/** Change the due date of a deadline (for example a government extension) for every client at once. */
export async function changeDeadlineDueDateAction(
  input: z.infer<typeof extensionSchema>,
): Promise<ActionResult<{ events_updated: number; tasks_moved: number; tasks_open: number }>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'compliance.generate_tasks');
    const parsed = extensionSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');
    const period = parsePeriodKey(parsed.data.period_key);
    if (!period) return fail('That period is not valid', 'VALIDATION');

    if (parsed.data.due_date < todayIST()) return fail('Choose today or a later date', 'VALIDATION');

    const sb = createClient();
    const [subService, rules] = await Promise.all([
      getSubServiceForDeadline(sb, parsed.data.sub_service_id),
      getRulesForSubService(sb, parsed.data.sub_service_id),
    ]);
    if (!subService) return fail('Service not found', 'NOT_FOUND');

    const original = resolveDeadlineDueDate({ period, rules, subService });
    await upsertDeadlineOverride(sb, {
      sub_service_id: parsed.data.sub_service_id,
      period_key: parsed.data.period_key,
      due_date: parsed.data.due_date,
      original_due_date: original.dueDate,
      note: parsed.data.note ?? null,
      user_id: me.id,
    });
    const eventsUpdated = await setEventDueDates(sb, parsed.data.sub_service_id, parsed.data.period_key, parsed.data.due_date);

    let tasksMoved = 0;
    let tasksOpen = 0;
    if (parsed.data.move_open_tasks) {
      const open = await listOpenDeadlineTasks(sb, parsed.data.sub_service_id, parsed.data.period_key);
      tasksOpen = open.length;
      if (open.length > 0) {
        tasksMoved = await setTasksDueDate(sb, open.map((t) => t.id), parsed.data.due_date);
        const assignees = Array.from(new Set(open.flatMap((t) => [t.assigned_to, ...t.task_assignees.filter((p) => p.role === 'assignee').map((p) => p.user_id)]).filter((x): x is string => !!x)));
        for (const userId of assignees) {
          try {
            await notify({
              user_id: userId,
              type: 'compliance_due',
              title: 'Due date changed',
              message: `${subService.name}, ${formatPeriod(period)}: the due date is now ${parsed.data.due_date}.`,
              related_entity_type: 'sub_service',
              related_entity_id: parsed.data.sub_service_id,
            });
          } catch {
            // A failed notification must not undo the date change.
          }
        }
      }
    }

    await writeAudit({
      action: 'compliance.deadline_changed',
      entity_type: 'sub_service',
      entity_id: parsed.data.sub_service_id,
      performed_by: me.id,
      details: {
        period_key: parsed.data.period_key,
        from: original.dueDate,
        to: parsed.data.due_date,
        note: parsed.data.note ?? null,
        tasks_moved: tasksMoved,
      },
    });
    revalidatePath('/admin/tasks');
    revalidatePath('/team/tasks');
    revalidatePath('/admin/compliance');
    return ok({ events_updated: eventsUpdated, tasks_moved: tasksMoved, tasks_open: tasksOpen });
  } catch (e: unknown) {
    return fail(errorMessage(e), errorCode(e));
  }
}

const defaultAssigneeSchema = z.object({
  client_id: z.guid(),
  sub_service_id: z.guid(),
  user_id: z.guid().nullable(),
});

/** Set who gets this client's tasks for a service by default. */
export async function setDefaultAssigneeAction(input: z.infer<typeof defaultAssigneeSchema>): Promise<ActionResult<void>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'services.assign');
    const parsed = defaultAssigneeSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');
    const sb = createClient();
    const changed = await setDefaultAssignee(sb, parsed.data.client_id, parsed.data.sub_service_id, parsed.data.user_id);
    if (changed === 0) return fail('That service is not linked to this client, or you do not have access', 'NOT_FOUND');
    revalidatePath(`/admin/clients/${parsed.data.client_id}`);
    return ok(undefined);
  } catch (e: unknown) {
    return fail(errorMessage(e), errorCode(e));
  }
}
