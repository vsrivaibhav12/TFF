'use server';
import { requireRole } from '@/lib/auth/require-role';
import { hasCapability } from '@/lib/auth/require-capability';
import { ok, fail, type ActionResult } from '@/lib/actions/result';
import { importTargets, type ImportTarget } from '@/lib/services/open-file';

/** What the signed-in person may turn a spreadsheet into. */
export async function importTargetsAction(): Promise<ActionResult<{ role: 'admin' | 'team'; targets: ImportTarget[] }>> {
  try {
    const me = await requireRole(['admin', 'team']);
    const [tasks, credentials, dsc] = await Promise.all([hasCapability(me, 'tasks.create'), hasCapability(me, 'credentials.manage'), hasCapability(me, 'dsc.manage')]);
    return ok({ role: me.role, targets: importTargets(me.role, { tasks, credentials, dsc }) });
  } catch (e: unknown) {
    return fail(e instanceof Error ? e.message : 'unknown', 'UNKNOWN');
  }
}
