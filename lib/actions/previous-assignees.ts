'use server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/require-role';
import type { ActionResult } from '@/lib/actions/result';
import { guarded, parse, uuid } from '@/lib/actions/run';
import { parsePeriodKey } from '@/lib/periods';
import { listPreviousAssignees } from '@/lib/repositories/previous-assignees';
import type { PreviousAssignee } from '@/lib/services/previous-assignee';

/** Who had these clients' tasks last period. The database function limits the answer to clients the caller may create tasks for. */
export async function getPreviousAssigneesAction(input: unknown): Promise<ActionResult<Record<string, PreviousAssignee>>> {
  await requireRole(['admin', 'team']);
  const schema = z.object({ sub_service_id: uuid, period_key: z.string().min(4).max(20), client_ids: z.array(uuid).max(2000) });
  return guarded(async () => {
    const i = parse(schema, input);
    const period = parsePeriodKey(i.period_key);
    if (!period) return {};
    return Object.fromEntries(await listPreviousAssignees(createClient(), {
      subServiceId: i.sub_service_id, periodType: period.type, periodKey: i.period_key, clientIds: i.client_ids,
    }));
  });
}
