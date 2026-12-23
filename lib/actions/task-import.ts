'use server';
import { parsePeriodKey } from '@/lib/periods';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapability } from '@/lib/auth/require-capability';
import { ok, fail, type ActionResult } from '@/lib/actions/result';
import { parseTasksBuffer, type ParsedTaskRow } from '@/lib/services/task-import-service';
import { createTaskAction } from '@/lib/actions/tasks';
import { noticeTasksAssigned, peopleToTell } from '@/lib/services/task-notices';
import { buildTaskTitle, todayIST } from '@/lib/utils';
import { addDaysIso } from '@/lib/services/home-metrics';
import { matchPeople } from '@/lib/services/task-people-text';
import { clientFinder } from '@/lib/services/vault-import';
import { listOpenRegistrations } from '@/lib/repositories/gst-registrations';
import { validateImportFile } from '@/lib/validation/file-import';

export interface TaskImportPreview {
  rows: ParsedTaskRow[];
  summary: { total: number; ready: number; error: number };
  fileName: string;
}

export interface TaskImportErrorEntry {
  row_index: number;
  task_info: string;
  error: string;
}

export async function previewTaskImportAction(formData: FormData): Promise<ActionResult<TaskImportPreview>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'tasks.create');
    const file = formData.get('file');
    if (!(file instanceof File)) return fail('No file provided', 'VALIDATION');

    const ab = await file.arrayBuffer();
    const validation = validateImportFile(file, ab);
    if (!validation.ok) return fail(validation.error, 'VALIDATION');

    const buf = Buffer.from(ab);
    const rows = parseTasksBuffer(buf, file.name);
    if (rows.length === 0) return fail('No data rows found in the file', 'EMPTY');

    const summary = {
      total: rows.length,
      error: rows.filter((r) => r.errors.length > 0).length,
      ready: rows.length - rows.filter((r) => r.errors.length > 0).length,
    };
    return ok({ rows, summary, fileName: file.name });
  } catch (e: any) {
    return fail(e?.message ?? 'unknown', e?.code ?? 'UNKNOWN');
  }
}

export async function commitTaskImportAction(input: {
  file_name: string;
  rows: ParsedTaskRow[];
}): Promise<ActionResult<{
  inserted: number;
  skipped: number;
  failed: number;
  errors: TaskImportErrorEntry[];
}>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'tasks.create');
    if (!Array.isArray(input.rows) || input.rows.length === 0) {
      return fail('No rows to import', 'VALIDATION');
    }
    const sb = createClient();

    // Pre-load data for matching using fetchAll to bypass 1000 row limit
    const clients = await fetchAll<any>(() => sb.from('clients').select('id, pan, business_name, gstin').eq('is_deleted', false));
    const subServices = await fetchAll<any>(() => sb.from('sub_services').select('id, code, name').eq('is_deleted', false).eq('is_active', true));
    const teamMembers = await fetchAll<any>(() => sb.from('users_profile').select('id, full_name').eq('role', 'team').eq('is_active', true));
    
    // Pre-load active task templates to automatically assign the first one
    const templates = await fetchAll<any>(() => sb.from('task_templates').select('id, sub_service_id').eq('is_deleted', false).eq('is_active', true));

    // Clients may share a PAN, so a PAN that fits several is settled by the name, and never guessed.
    const findClient = clientFinder(clients);
    const pans = new Set(clients.flatMap((c: any) => (c.pan ? [c.pan.toUpperCase()] : [])));
    const registrations = [...(await listOpenRegistrations(sb)).values()].flat();

    const subServiceMap = new Map<string, string>();
    subServices?.forEach((ss: any) => {
      if (ss.code) subServiceMap.set(ss.code.toLowerCase().trim(), ss.id);
      if (ss.name) subServiceMap.set(ss.name.toLowerCase().trim(), ss.id);
    });

    const assigneeMap = new Map<string, string>();
    teamMembers?.forEach((tm: any) => {
      if (tm.full_name) assigneeMap.set(tm.full_name.toLowerCase().trim(), tm.id);
    });

    const templateMap = new Map<string, string>();
    // Pick the first template for each sub_service
    templates?.forEach((t: any) => {
      if (!templateMap.has(t.sub_service_id)) {
        templateMap.set(t.sub_service_id, t.id);
      }
    });

    let inserted = 0;
    const told = new Map<string, number>();
    let skipped = 0;
    let failed = 0;
    const errors: TaskImportErrorEntry[] = [];

    for (const r of input.rows) {
      const taskInfo = `${r.client_name} - ${r.sub_service}`;
      if (r.errors.length > 0) {
        failed++;
        errors.push({ row_index: r.row_index, task_info: taskInfo, error: r.errors.join('; ') });
        continue;
      }

      // Match Client
      const found = findClient(r.client_name ?? '', r.client_pan && pans.has(r.client_pan.toUpperCase()) ? r.client_pan : '');
      if ('problem' in found) {
        failed++;
        errors.push({ row_index: r.row_index, task_info: taskInfo, error: `${found.problem}: ${r.client_name} (PAN: ${r.client_pan || 'none'})` });
        continue;
      }
      const clientId = found.client.id;
      const registration = r.gstin ? registrations.find((g) => g.client_id === clientId && g.gstin === r.gstin) : undefined;
      if (r.gstin && !registration && clients.find((c: any) => c.id === clientId)?.gstin !== r.gstin) {
        failed++;
        errors.push({ row_index: r.row_index, task_info: taskInfo, error: `${r.client_name} has no open GST registration ${r.gstin}` });
        continue;
      }

      // Match Sub Service
      const subServiceId = subServiceMap.get(r.sub_service?.toLowerCase().trim() || '');
      if (!subServiceId) {
        failed++;
        errors.push({ row_index: r.row_index, task_info: taskInfo, error: `Sub Service not found: ${r.sub_service}` });
        continue;
      }

      // Match Assignee
      const people = matchPeople(r.assignee, assigneeMap);
      if ('unknown' in people) {
        failed++;
        errors.push({ row_index: r.row_index, task_info: taskInfo, error: `Assignee not found: ${people.unknown}` });
        continue;
      }

      // Automatically assign the first active task template
      const taskTemplateId = templateMap.get(subServiceId);

      // A canonical period key (for example FY2026-27-Q2) is used as given.
      const periodKeyGiven = r.period ? parsePeriodKey(r.period.trim().toUpperCase()) : null;

      // Uniform title generation across all creation paths
      let periodMonth: number | null = null;
      let periodQuarter: number | null = null;
      if (r.period && !periodKeyGiven) {
        const pNum = parseInt(r.period.replace(/\D/g, ''), 10);
        if (!isNaN(pNum)) {
          if (r.period.toLowerCase().includes('q')) {
            periodQuarter = pNum;
          } else {
            periodMonth = pNum;
          }
        }
      }
      const newTitle = buildTaskTitle({
        subServiceName: r.sub_service || 'Task',
        clientName: r.client_name,
        periodYear: r.period_year ? parseInt(r.period_year, 10) : null,
        periodMonth,
        periodQuarter,
      });

      // Create Task
      const payload: any = {
        client_id: clientId,
        sub_service_id: subServiceId,
        gst_registration_id: registration?.id,
        task_template_id: taskTemplateId || undefined,
        title: newTitle,
        priority: (r.priority || 'medium') as any,
        assigned_to: people.ids[0],
        assignee_ids: people.ids.length > 1 ? people.ids : undefined,
        period_year: periodKeyGiven ? undefined : r.period_year ? parseInt(r.period_year, 10) : undefined,
      };

      // Period already parsed for title generation above. createTaskAction checks it against the service.
      if (periodKeyGiven) payload.period_key = periodKeyGiven.key;
      if (periodMonth !== null) payload.period_month = periodMonth;
      if (periodQuarter !== null) payload.period_quarter = periodQuarter;

      // If due_date is provided
      if (r.due_date) {
        payload.due_date = r.due_date;
      } else {
        // createTaskSchema requires a due_date. If not provided, we can maybe default it to today + 7 days, or end of month?
        // Let's set it to today + 7 days if not provided, just so it creates.
        payload.due_date = addDaysIso(todayIST(), 7);
      }

      const rAction = await createTaskAction(payload, { quiet: true });
      if (rAction.success) {
        inserted++;
        if (rAction.data.warning) errors.push({ row_index: r.row_index, task_info: taskInfo, error: rAction.data.warning });
        for (const id of peopleToTell(rAction.data.warning ? people.ids.slice(0, 1) : people.ids, me.id)) told.set(id, (told.get(id) ?? 0) + 1);
      } else {
        failed++;
        errors.push({ row_index: r.row_index, task_info: taskInfo, error: rAction.error || 'Task creation failed' });
      }
    }

    await noticeTasksAssigned({ counts: told, by: me, label: null });
    revalidatePath('/admin/tasks');
    revalidatePath('/team/tasks');
    return ok({ inserted, skipped, failed, errors });
  } catch (e: any) {
    return fail(e?.message ?? 'unknown', e?.code ?? 'UNKNOWN');
  }
}
