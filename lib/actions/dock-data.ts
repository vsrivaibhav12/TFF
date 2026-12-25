'use server';

import { canCheckTask } from '@/lib/services/task-modify-guard';
import { getClientGstFrequency } from '@/lib/repositories/periods';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapability } from '@/lib/auth/require-capability';
import { hasCapabilities } from '@/lib/auth/capabilities-cache';
import { getTask, listTaskActivity, listTaskNotes } from '@/lib/repositories/tasks';
import { listTeamUsers } from '@/lib/repositories/clients';
import { listClientSubServices, listSubServices } from '@/lib/repositories/services';
import { listTaskTemplates } from '@/lib/repositories/task-templates';
import { listTaskSteps } from '@/lib/repositories/task-steps';
import { listDefinitionsForSubService, listValuesForTask, listLabels, listLabelsForTask } from '@/lib/repositories/task-custom-fields';
import { listWorkDoneForTask } from '@/lib/repositories/work-done';
import { listEffectiveCapabilities, listGrantedCapabilities } from '@/lib/repositories/staff-capabilities';
import { listRoleTemplates } from '@/lib/repositories/role-templates';
import { requireClientAccess } from '@/lib/auth/client-access';
import { loadClientOverview } from '@/lib/services/client-overview-service';
import { createClient } from '@/lib/supabase/server';
import { formatPeriodColumns, parsePeriodKey } from '@/lib/periods';
import { listPreviousAssignees } from '@/lib/repositories/previous-assignees';
import { previousFor } from '@/lib/services/previous-assignee';
import { registrationChoices, rowKey } from '@/lib/services/gst-registrations';
import { listClientRegistrations } from '@/lib/repositories/gst-registrations';
import { getClientById } from '@/lib/repositories/clients';
import { ok, fail } from '@/lib/actions/result';

/**
 * Sub-services a task can be moved to. Every active sub-service is offered, not
 * just the ones already linked to the client; the link is created on save.
 * Shape matches client_sub_services rows so the existing picker keeps working.
 */
async function listSubServicesForTaskPicker(clientId: string) {
  const [all, linked] = await Promise.all([listSubServices(), listClientSubServices(clientId)]);
  const linkedIds = new Set((linked as any[]).map((l) => l.sub_service_id));
  return (all as any[]).map((s) => ({
    sub_service_id: s.id,
    linked: linkedIds.has(s.id),
    per_gst_registration: !!s.per_gst_registration,
    period_type: s.period_type ?? null,
    frequency: s.frequency ?? null,
    sub_services: { name: s.name, services: s.services ? { name: s.services.name } : null },
  }));
}

export async function getTaskDockData(id: string) {
  try {
    const me = await requireRole(['admin', 'team']);

    // Enforce task access capability (defense in depth beyond RLS).
    // Any meaningful task permission grants dock access; tasks.view is the read-all capability.
    const taskAccessCaps = await hasCapabilities(me, [
      'tasks.view', 'tasks.edit', 'tasks.assign', 'tasks.complete', 'tasks.delete', 'tasks.create',
    ]);
    const canAccess = taskAccessCaps.size > 0;
    if (!canAccess) {
      await requireCapability(me, 'tasks.view');
    }

    const task = await getTask(id);
    if (!task) return fail('Task not found');

    // Who did this service for the client in the latest earlier period. A hint only, so a failure never blocks the panel.
    const period = task.period_key ? parsePeriodKey(task.period_key) : null;
    const previousLookup = task.sub_service_id && task.client_id && period
      ? listPreviousAssignees(createClient(), { subServiceId: task.sub_service_id, periodType: period.type, periodKey: task.period_key!, clientIds: [task.client_id] })
          .then((found) => previousFor(Object.fromEntries(found), rowKey(task.client_id!, task.gst_registration_id))).catch(() => null)
      : null;

    const [activity, notes, team, steps, cfDefs, cfValues, allLabels, assignedLabels, workdone, subServices, taskTemplates, clientGstFrequency, previous, further, taskClient] = await Promise.all([
      listTaskActivity(id),
      listTaskNotes(id),
      listTeamUsers(),
      listTaskSteps(id),
      task.sub_service_id ? listDefinitionsForSubService(task.sub_service_id) : Promise.resolve([]),
      listValuesForTask(id),
      listLabels(),
      listLabelsForTask(id),
      listWorkDoneForTask(id),
      listSubServicesForTaskPicker(task.client_id!),
      listTaskTemplates(),
      getClientGstFrequency(task.client_id!),
      previousLookup,
      task.client_id ? listClientRegistrations(createClient(), task.client_id) : Promise.resolve([]),
      task.client_id ? getClientById(task.client_id) : Promise.resolve(null),
    ]);

    const previousName = previous ? team.find((u) => u.id === previous.userId)?.full_name : null;
    const previousPerson = previous && previousName ? { name: previousName, period: formatPeriodColumns({ period_key: previous.periodKey }) } : null;

    const taskCaps = await hasCapabilities(me, ['tasks.edit', 'tasks.complete', 'tasks.delete', 'tasks.assign', 'verify_tasks']);
    const canEdit = taskCaps.has('tasks.edit');
    const canEditSteps = taskCaps.has('tasks.complete');
    const canDelete = taskCaps.has('tasks.delete');
    const isAdmin = me.role === 'admin';
    const canAssign = isAdmin || taskCaps.has('tasks.assign');

    return ok({
      task,
      activity,
      previousPerson,
      notes,
      team,
      steps,
      cfDefs,
      cfValues,
      allLabels,
      assignedLabels,
      workdone,
      subServices,
      taskTemplates,
      currentUserId: me.id,
      canEdit,
      canEditSteps,
      canDelete,
      isAdmin,
      canAssign,
      canVerify: canCheckTask(task, { id: me.id, isAdmin, canVerify: taskCaps.has('verify_tasks') }).ok,
      clientGstFrequency,
      registrations: registrationChoices(taskClient, further, task.gst_registration_id),
    });
  } catch (e: any) {
    return fail(e.message);
  }
}

export async function getClientDockData(id: string) {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireClientAccess(me);
    return ok(await loadClientOverview(me, id));
  } catch (e: any) {
    return fail(e.message);
  }
}

export async function getTeamMemberDockData(id: string) {
  try {
    const me = await requireRole(['admin']);

    const sb = createClient();
    const { data: user } = await sb
      .from('users_profile')
      .select('id, full_name, email, role, is_active, phone_number, job_title, department, active_role_template_id, is_prime_admin, reports_to')
      .eq('id', id)
      .maybeSingle();
    if (!user) return fail('Team member not found');

    const [caps, templates, teamList] = await Promise.all([
      listEffectiveCapabilities(id),
      listRoleTemplates(),
      sb.from('users_profile').select('id, full_name, email').in('role', ['team', 'admin']).eq('is_active', true).order('full_name'),
    ]);

    const activeTemplate = templates.find((t) => t.id === user.active_role_template_id);
    // Divergence = any explicit deviation row exists (regardless of template)
    const overrideRows = await listGrantedCapabilities(id);
    const isDiverged = overrideRows.length > 0;

    return ok({
      user,
      caps,
      templates,
      teamList: teamList.data ?? [],
      activeTemplate,
      isDiverged,
      canPromote: me.is_prime_admin ?? false,
      canDemote: (me.is_prime_admin ?? false) && user.role === 'admin' && !user.is_prime_admin,
    });
  } catch (e: any) {
    return fail(e.message);
  }
}
