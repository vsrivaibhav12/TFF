'use server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapability } from '@/lib/auth/require-capability';
import type { ActionResult } from '@/lib/actions/result';
import { guarded, parse } from '@/lib/actions/run';
import { sheetRowsSchema } from '@/lib/services/sheet/schema';
import type { RowSaved } from '@/lib/services/sheet/rows';
import { trackerSheet } from '@/lib/services/tracker-sheet-wired';

/** Save cells of a tracker's sheet. The tracker's own rules decide each one, and refuse changes to a finished task. */
export async function saveTrackerSheetAction(input: unknown): Promise<ActionResult<RowSaved[]>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, ['tasks.edit', 'tasks.complete']);
  return guarded(async () => trackerSheet.saveRows({ id: me.id, isAdmin: me.role === 'admin' }, parse(z.object({ rows: sheetRowsSchema }), input).rows));
}
