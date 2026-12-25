'use server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapability } from '@/lib/auth/require-capability';
import { ServiceError, type ActionResult } from '@/lib/actions/result';
import { guarded, parse, uuid } from '@/lib/actions/run';
import * as repo from '@/lib/repositories/billing-sheet';
import { writeAudit } from '@/lib/services/audit-service';
import { BILL_COLUMN_KINDS, sheetColumns, type BillColumn } from '@/lib/services/billing-sheet';
import { billingSheet } from '@/lib/services/billing-sheet-wired';
import type { RowResult } from '@/lib/services/billing-sheet-service';
import { checkOwnColumn } from '@/lib/services/sheet/own-formula';

// Cells: role, then collections.manage; the database limits each person to the clients they were granted.
// Columns: admins only, as for trackers.

const cell = z.union([z.string().max(500), z.number(), z.null()]);
const edit = z.object({ columnId: z.string().min(1).max(60), seen: cell, value: cell });
const bill = { ledgerGuid: z.string().min(1).max(100), reference: z.string().min(1).max(200) };

export async function saveSheetRowsAction(input: unknown): Promise<ActionResult<RowResult[]>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'collections.manage');
  const schema = z.object({ rows: z.array(z.object({ ...bill, edits: z.array(edit).min(1).max(100) })).min(1).max(50) });
  return guarded(async () => billingSheet.saveRows(parse(schema, input).rows));
}

export async function undoSheetRowsAction(input: unknown): Promise<ActionResult<RowResult[]>> {
  const me = await requireRole(['admin', 'team']);
  await requireCapability(me, 'collections.manage');
  const schema = z.object({ rows: z.array(z.object({ ...bill, editId: uuid, tracking: z.boolean(), values: z.array(edit).max(100) })).min(1).max(50) });
  return guarded(async () => billingSheet.undoRows(me, parse(schema, input).rows));
}

const options = z.array(z.string().trim().min(1).max(80)).max(40).transform((o) => [...new Set(o)]);
const name = z.string().trim().min(1, 'Name the column').max(60);
const taken = (e: unknown) => (e as { code?: string } | null)?.code === '23505';
async function unique<T>(work: Promise<T>): Promise<T> {
  try { return await work; } catch (e) { throw taken(e) ? new ServiceError('The sheet already has a column with this name', 'DUPLICATE') : e; }
}

async function columnsOrThrow(): Promise<BillColumn[]> {
  const columns = await repo.listBillColumns();
  if (!columns) throw new ServiceError('The billing sheet needs a database update first. Ask a super admin', 'NOT_APPLIED');
  return columns;
}

/** The names of Tally's own columns are taken too, so a formula is never unclear. */
const checked = (id: string | null, columnName: string, typed: string | null, columns: BillColumn[]) =>
  checkOwnColumn(id, columnName, typed, columns, sheetColumns(columns.filter((c) => c.id !== id), [], [], true));

export async function createBillColumnAction(input: unknown): Promise<ActionResult<BillColumn>> {
  const me = await requireRole('admin');
  const schema = z.object({ name, kind: z.enum([...BILL_COLUMN_KINDS, 'calculated']), options: options.default([]), formula: z.string().max(1000).nullable().default(null) });
  return guarded(async () => {
    const i = parse(schema as z.ZodType<z.output<typeof schema>>, input);
    if (i.kind === 'choice' && i.options.length < 2) throw new ServiceError('A choice list needs at least two choices', 'VALIDATION');
    if (i.kind === 'calculated' && !i.formula?.trim()) throw new ServiceError('Write the formula', 'VALIDATION');
    const formula = checked(null, i.name, i.kind === 'calculated' ? i.formula : null, await columnsOrThrow());
    const c = await unique(repo.insertBillColumn({ name: i.name, kind: i.kind === 'calculated' ? 'amount' : i.kind, options: i.kind === 'choice' ? i.options : [], formula, created_by: me.id }));
    await writeAudit({ action: 'billing_sheet.column_create', entity_type: 'tracker_column', entity_id: c.id, performed_by: me.id, details: { name: c.name, kind: i.kind } });
    return c;
  });
}

/** Rename a column, change its choices or formula, hide it or bring it back. Its type never changes, and it is never deleted. */
export async function updateBillColumnAction(input: unknown): Promise<ActionResult<BillColumn>> {
  const me = await requireRole('admin');
  const schema = z.object({ id: uuid, name, options: options.default([]), formula: z.string().max(1000).nullable().default(null), hidden: z.boolean() });
  return guarded(async () => {
    const i = parse(schema as z.ZodType<z.output<typeof schema>>, input);
    const columns = await columnsOrThrow();
    const now = columns.find((c) => c.id === i.id);
    if (!now) throw new ServiceError('Column not found', 'NOT_FOUND');
    if (now.kind === 'choice' && i.options.length < 2) throw new ServiceError('A choice list needs at least two choices', 'VALIDATION');
    if (now.formula && !i.formula?.trim()) throw new ServiceError('Write the formula', 'VALIDATION');
    const user = i.hidden ? columns.find((c) => c.id !== now.id && !c.is_archived && c.formula?.includes(`[#${now.id}]`)) : undefined;
    if (user) throw new ServiceError(`The formula of ${user.name} uses this column. Change that first`, 'IN_USE');
    const formula = i.hidden ? now.formula : checked(now.id, i.name, now.formula ? i.formula : null, columns);
    const c = await unique(repo.updateBillColumn(now.id, { name: i.name, options: now.kind === 'choice' ? i.options : [], formula, is_archived: i.hidden }));
    if (!c) throw new ServiceError('Column not found', 'NOT_FOUND');
    await writeAudit({ action: 'billing_sheet.column_update', entity_type: 'tracker_column', entity_id: c.id, performed_by: me.id, details: { name: c.name, was: now.name, hidden: c.is_archived } });
    return c;
  });
}
