'use server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth/require-role';
import { hasCapability, requireCapability } from '@/lib/auth/require-capability';
import type { ActionResult } from '@/lib/actions/result';
import { guarded, parse } from '@/lib/actions/run';
import { sheetRowsSchema } from '@/lib/services/sheet/schema';
import type { RowSaved } from '@/lib/services/sheet/rows';
import { taskSheetFor } from '@/lib/services/task-sheet-wired';

/** Save cells of the tasks sheet. Each kind of change needs its own permission, and the finished-task rule is applied to every row. */
export async function saveTaskSheetAction(input: unknown): Promise<ActionResult<RowSaved[]>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, ['tasks.edit', 'tasks.assign', 'tasks.complete']);
  return guarded(async () => {
    const { rows } = parse(z.object({ rows: sheetRowsSchema }), input);
    const [edit, assign, complete] = await Promise.all([hasCapability(me, 'tasks.edit'), hasCapability(me, 'tasks.assign'), hasCapability(me, 'tasks.complete')]);
    return taskSheetFor(me).saveRows({ id: me.id, isAdmin: me.role === 'admin' }, { edit, assign, complete }, rows);
  });
}
