'use server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth/require-role';
import { ServiceError, type ActionResult } from '@/lib/actions/result';
import { guarded, parse, uuid } from '@/lib/actions/run';
import { deleteSavedView } from '@/lib/repositories/saved-views';
import { setDefaultView, upsertSheetView } from '@/lib/repositories/sheet-views';
import { ANY_LAYOUT, normalizeLayout, VIEW_SCOPE } from '@/lib/services/sheet/layout';
import { readSheetRows } from '@/lib/services/spreadsheet-rows';

// What every sheet shares. Views hold columns, filters and sorting, never rows, so every staff member may keep their own.

const scope = z.string().regex(VIEW_SCOPE, 'Unknown sheet');

/** The first sheet of an Excel or CSV file as plain cells. Nothing is saved: the browser matches it to the rows and shows a preview. */
export async function readSheetFileAction(form: FormData): Promise<ActionResult<{ headings: string[]; lines: string[][] }>> {
  await requireRole(['admin', 'team']);
  return guarded(async () => {
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) throw new ServiceError('Choose a file', 'VALIDATION');
    if (file.size > 4 * 1024 * 1024) throw new ServiceError('The file must be 4 MB or less', 'VALIDATION');
    let rows: unknown[][];
    try { rows = readSheetRows(new Uint8Array(await file.arrayBuffer()), file.name); } catch { throw new ServiceError('This file could not be read. Save it as Excel or CSV and try again', 'VALIDATION'); }
    const [head, ...lines] = rows.map((r) => r.slice(0, 100).map((c) => String(c ?? '').slice(0, 600)));
    if (!head || lines.length === 0) throw new ServiceError('The file has no rows below its headings', 'VALIDATION');
    if (lines.length > 500) throw new ServiceError('Bring in up to 500 rows at a time', 'VALIDATION');
    return { headings: head, lines };
  });
}

export async function saveSheetViewAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const me = await requireRole(['admin', 'team']);
  const schema = z.object({ scope, name: z.string().trim().min(1, 'Give the view a name').max(60, 'Keep the name to 60 characters'), layout: z.unknown(), is_shared: z.boolean() });
  return guarded(async () => {
    const i = parse(schema, input);
    return { id: await upsertSheetView(me.id, { scope: i.scope, name: i.name, layout: normalizeLayout(i.layout, ANY_LAYOUT), is_shared: i.is_shared }) };
  });
}

export async function deleteSheetViewAction(input: unknown): Promise<ActionResult<void>> {
  await requireRole(['admin', 'team']);
  return guarded(async () => {
    if (!(await deleteSavedView(parse(uuid, input)))) throw new ServiceError('You can only delete your own views', 'NOT_ALLOWED');
  });
}

/** The view everyone starts with, until they choose another. Null for none. */
export async function setStartingViewAction(input: unknown): Promise<ActionResult<void>> {
  await requireRole('admin');
  return guarded(async () => { const i = parse(z.object({ scope, id: uuid.nullable() }), input); await setDefaultView(i.scope, i.id); });
}
