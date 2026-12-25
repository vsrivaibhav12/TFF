'use server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth/require-role';
import { ServiceError, type ActionResult } from '@/lib/actions/result';
import { guarded, parse, uuid } from '@/lib/actions/run';
import * as repo from '@/lib/repositories/registers';
import { writeAudit } from '@/lib/services/audit-service';
import { registers } from '@/lib/services/register-wired';
import { REGISTER_COLUMN_KINDS, registerColumns, registerSchema, type RegisterColumn } from '@/lib/services/registers';
import { checkOwnColumn } from '@/lib/services/sheet/own-formula';
import { sheetRowsSchema } from '@/lib/services/sheet/schema';
import type { RowSaved } from '@/lib/services/sheet/rows';

// Setting a register up: admins only. What is inside one: whoever the register names, checked in the service and enforced by the database.

const PATHS = ['/admin/registers', '/team/registers'];
const codeOf = (e: unknown) => (e as { code?: string } | null)?.code;
async function told<T>(work: Promise<T>, taken: string): Promise<T> {
  try { return await work; } catch (e) {
    if (codeOf(e) === '23505') throw new ServiceError(taken, 'DUPLICATE');
    if (codeOf(e) === 'TFB01') throw new ServiceError((e as { message: string }).message, 'NOT_ALLOWED');
    throw e;
  }
}

export async function saveRegisterAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const me = await requireRole('admin');
  return guarded(async () => {
    const { id, people, ...fields } = parse(registerSchema, input);
    const saved = await told(repo.saveRegister(id, fields, people), 'There is already a register with this name');
    await writeAudit({ action: id ? 'register.update' : 'register.create', entity_type: 'register', entity_id: saved, performed_by: me.id, details: { ...fields, people } });
    return { id: saved };
  }, PATHS);
}

const name = z.string().trim().min(1, 'Name the column').max(60);
const options = z.array(z.string().trim().min(1).max(80)).max(40).transform((o) => [...new Set(o)]);
const formula = z.string().max(1000).nullable().default(null);
async function open(registerId: string) {
  const [register, columns] = await Promise.all([repo.getRegister(registerId), repo.listRegisterColumns(registerId)]);
  if (!register) throw new ServiceError('Register not found', 'NOT_FOUND');
  const but = (id: string | null) => registerColumns(register, columns.filter((c) => c.id !== id), [], true);
  return { columns, but };
}
const TAKEN = 'This register already has a column with this name';

export async function createRegisterColumnAction(input: unknown): Promise<ActionResult<RegisterColumn>> {
  const me = await requireRole('admin');
  const schema = z.object({ registerId: uuid, name, kind: z.enum([...REGISTER_COLUMN_KINDS, 'calculated']), options: options.default([]), formula });
  return guarded(async () => {
    const i = parse(schema as z.ZodType<z.output<typeof schema>>, input);
    if (i.kind === 'choice' && i.options.length < 2) throw new ServiceError('A choice list needs at least two choices', 'VALIDATION');
    if (i.kind === 'calculated' && !i.formula?.trim()) throw new ServiceError('Write the formula', 'VALIDATION');
    const { columns, but } = await open(i.registerId);
    if (columns.length >= 100) throw new ServiceError('A register can have up to 100 columns', 'VALIDATION');
    const stored = checkOwnColumn(null, i.name, i.kind === 'calculated' ? i.formula : null, columns, but(null));
    const c = await told(repo.insertRegisterColumn(i.registerId, { name: i.name, kind: i.kind === 'calculated' ? 'amount' : i.kind, options: i.kind === 'choice' ? i.options : [], formula: stored, created_by: me.id }), TAKEN);
    await writeAudit({ action: 'register.column_create', entity_type: 'register', entity_id: i.registerId, performed_by: me.id, details: { name: c.name, kind: i.kind } });
    return c;
  });
}

/** Rename a column, change its choices or formula, hide it or bring it back. Its type never changes, and it is never deleted. */
export async function updateRegisterColumnAction(input: unknown): Promise<ActionResult<RegisterColumn>> {
  const me = await requireRole('admin');
  const schema = z.object({ registerId: uuid, id: uuid, name, options: options.default([]), formula, hidden: z.boolean() });
  return guarded(async () => {
    const i = parse(schema as z.ZodType<z.output<typeof schema>>, input);
    const { columns, but } = await open(i.registerId);
    const now = columns.find((c) => c.id === i.id);
    if (!now) throw new ServiceError('Column not found', 'NOT_FOUND');
    if (now.kind === 'choice' && i.options.length < 2) throw new ServiceError('A choice list needs at least two choices', 'VALIDATION');
    if (now.formula && !i.formula?.trim()) throw new ServiceError('Write the formula', 'VALIDATION');
    const user = i.hidden ? columns.find((c) => c.id !== now.id && !c.is_archived && c.formula?.includes(`[#${now.id}]`)) : undefined;
    if (user) throw new ServiceError(`The formula of ${user.name} uses this column. Change that first`, 'IN_USE');
    const stored = i.hidden ? now.formula : checkOwnColumn(now.id, i.name, now.formula ? i.formula : null, columns, but(now.id));
    const c = await told(repo.updateRegisterColumn(i.registerId, now.id, { name: i.name, options: now.kind === 'choice' ? i.options : [], formula: stored, is_archived: i.hidden }), TAKEN);
    if (!c) throw new ServiceError('Column not found', 'NOT_FOUND');
    await writeAudit({ action: 'register.column_update', entity_type: 'register', entity_id: i.registerId, performed_by: me.id, details: { name: c.name, was: now.name, hidden: c.is_archived } });
    return c;
  });
}

export async function saveRegisterRowsAction(input: unknown): Promise<ActionResult<RowSaved[]>> {
  const me = await requireRole(['admin', 'team']);
  return guarded(async () => { const i = parse(z.object({ registerId: uuid, rows: sheetRowsSchema }), input); return registers.saveRows(me, i.registerId, i.rows); });
}
export async function addRegisterRowsAction(input: unknown): Promise<ActionResult<string[]>> {
  const me = await requireRole(['admin', 'team']);
  const schema = z.object({ registerId: uuid, rows: z.array(z.object({ title: z.string().max(300, 'Keep it to 300 characters'), clientId: uuid.nullable(), taskId: uuid.nullable() })).min(1).max(500) });
  return guarded(async () => { const i = parse(schema, input); return registers.addRows(me, i.registerId, i.rows); }, PATHS);
}
export async function setRegisterRowDeletedAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole(['admin', 'team']);
  return guarded(async () => { const i = parse(z.object({ registerId: uuid, rowId: uuid, deleted: z.boolean() }), input); await registers.setDeleted(me, i.registerId, i.rowId, i.deleted); }, PATHS);
}
/** Everything that happened to one row. Row level security shows it only to those who may see the row. */
export async function readRegisterHistoryAction(input: unknown): Promise<ActionResult<repo.RegisterChange[]>> {
  await requireRole(['admin', 'team']);
  return guarded(async () => repo.listRegisterHistory(parse(uuid, input)));
}
