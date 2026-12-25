'use server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapability } from '@/lib/auth/require-capability';
import type { ActionResult } from '@/lib/actions/result';
import { guarded, parse } from '@/lib/actions/run';
import { clientSheet } from '@/lib/services/client-sheet-wired';
import { sheetRowsSchema } from '@/lib/services/sheet/schema';
import type { RowSaved } from '@/lib/services/sheet/rows';

/** Save cells of the clients sheet: contact details and the firm's own columns. Names, groups, PANs and GSTINs are never taken. */
export async function saveClientSheetAction(input: unknown): Promise<ActionResult<RowSaved[]>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'clients.edit');
  return guarded(async () => clientSheet.saveRows(me, parse(z.object({ rows: sheetRowsSchema }), input).rows));
}
