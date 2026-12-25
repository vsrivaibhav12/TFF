// Registers: lists an admin makes. What one is, its columns and its rows as a sheet shows them. Pure.
import { z } from 'zod';
import type { CellKind, CellValue, SheetColumn } from '@/lib/services/sheet/cells';
import type { ImportRules } from '@/lib/services/sheet/import';
import type { LayoutRules } from '@/lib/services/sheet/layout';
import { ownValue, type Option } from '@/lib/services/sheet/library';
import type { SheetRecord } from '@/lib/services/sheet/rows';

export const ICONS = ['list', 'file', 'mail', 'key', 'box', 'building', 'calendar', 'wallet', 'users', 'scale'] as const;
export type RegisterIcon = (typeof ICONS)[number];
export const BELONGS = ['none', 'client', 'task'] as const;
export const ACCESS = ['admins', 'people', 'everyone'] as const;
export interface Register {
  id: string; name: string; note: string; icon: string; /** What the first column is called, for example "Notice number". */ row_label: string;
  belongs_to: (typeof BELONGS)[number]; access: (typeof ACCESS)[number]; everyone_edits: boolean; is_archived: boolean;
}
export interface RegisterPerson { user_id: string; can_edit: boolean }
export const registerSchema = z.object({
  id: z.guid().nullable(),
  name: z.string().trim().min(1, 'Name the register').max(60, 'Keep the name to 60 characters'),
  note: z.string().trim().max(300, 'Keep the note to 300 characters'),
  icon: z.enum(ICONS),
  row_label: z.string().trim().min(1, 'Name the first column').max(40, 'Keep the first column’s name to 40 characters'),
  belongs_to: z.enum(BELONGS), access: z.enum(ACCESS), everyone_edits: z.boolean(), is_archived: z.boolean(),
  people: z.array(z.object({ user_id: z.guid(), can_edit: z.boolean() })).max(200),
}).refine((r) => r.access !== 'people' || r.people.length > 0, 'Choose at least one person, or keep it to admins')
  .refine((r) => new Set(r.people.map((p) => p.user_id)).size === r.people.length, 'The same person is chosen twice');

/** Whether this person may change what is in a register. The database decides again. */
export function mayEdit(me: { id: string; role: string }, r: Register, people: RegisterPerson[]): boolean {
  if (r.is_archived) return false;
  if (me.role === 'admin') return true;
  return r.access === 'everyone' ? r.everyone_edits : r.access === 'people' && people.some((p) => p.user_id === me.id && p.can_edit);
}

export const REGISTER_COLUMN_KINDS = ['text', 'amount', 'date', 'choice', 'yesno', 'person', 'reference'] as const satisfies readonly CellKind[];
export interface RegisterColumn { id: string; name: string; kind: (typeof REGISTER_COLUMN_KINDS)[number]; options: string[]; formula: string | null; is_archived: boolean }
export interface RegisterRow { id: string; title: string; client: string | null; task: { title: string; client: string | null; due: string | null } | null; created_at: string; values: Array<{ column_id: string; value: string }> }

export const REGISTER_LAYOUT: LayoutRules = { hidden: ['added'], groupBy: null };
export function registerImport(r: Pick<Register, 'row_label' | 'belongs_to'>): ImportRules {
  const also = r.belongs_to === 'client';
  return {
    key: 'title', keyName: r.row_label.toLowerCase(), rowName: 'row', none: 'There is no such row yet', many: `More than one row has this ${r.row_label.toLowerCase()}`,
    ...(also ? { also: 'client', noneForAlso: 'There is no such row for this client yet', aliases: { 'client name': 'client', 'business name': 'client' } } : {}),
  };
}

export function registerColumns(r: Pick<Register, 'row_label' | 'belongs_to'>, custom: RegisterColumn[], people: Option[], canEdit: boolean): SheetColumn[] {
  const why = canEdit ? undefined : 'You can look at this register but not change it';
  const fixed = (id: string, label: string, kind: CellKind, width: number, reason: string): SheetColumn => ({ id, label, kind, width, locked: true, why: reason });
  const about = 'This cannot be changed. Move the row to the bin and add it again';
  return [
    { id: 'title', label: r.row_label, kind: 'text', width: 220, locked: !canEdit, why },
    ...(r.belongs_to === 'client' ? [fixed('client', 'Client', 'text', 220, about)] : []),
    ...(r.belongs_to === 'task' ? [fixed('task', 'Task', 'text', 220, about), fixed('client', 'Client', 'text', 200, 'This follows the task'), fixed('due', 'Task due', 'date', 115, 'This follows the task')] : []),
    ...custom.filter((c) => !c.is_archived).map((c): SheetColumn => (c.formula
      ? { id: c.id, label: c.name, kind: 'amount', width: 130, total: true, locked: true, why: 'This is worked out from other columns' }
      : {
        id: c.id, label: c.name, kind: c.kind, width: c.kind === 'text' ? 200 : 130, locked: !canEdit, why, total: c.kind === 'amount',
        options: c.kind === 'choice' ? c.options.map((o) => ({ value: o, label: o })) : c.kind === 'person' ? people : undefined,
      })),
    fixed('added', 'Added on', 'date', 115, 'The day the row was added'),
  ];
}

export function registerCells(row: RegisterRow, kinds: Map<string, string>): Record<string, CellValue> {
  return {
    title: row.title || null, client: row.task ? row.task.client : row.client, task: row.task?.title ?? null, due: row.task?.due ?? null, added: istDay(row.created_at),
    ...Object.fromEntries(row.values.filter((v) => kinds.has(v.column_id)).map((v) => [v.column_id, ownValue(kinds.get(v.column_id)!, v.value)])),
  };
}
const istDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(iso));
export function buildRegisterRows(rows: RegisterRow[], custom: RegisterColumn[]): SheetRecord[] {
  const kinds = new Map(custom.filter((c) => !c.formula).map((c) => [c.id, c.kind as string]));
  return rows.map((r) => ({ id: r.id, values: registerCells(r, kinds) }));
}

const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
/** Lines of a file with no row yet, so they can be added first. A client is matched by its exact name, and only when one client has it. */
export function linesToAdd(input: { lines: string[][]; mapping: string[]; rows: SheetRecord[]; belongsTo: Register['belongs_to']; clients: Option[] }): { add: Array<{ title: string; clientId: string | null }>; unknown: string[] } {
  const { lines, mapping, rows, belongsTo, clients } = input;
  const titleAt = mapping.indexOf('title');
  const clientAt = belongsTo === 'client' ? mapping.indexOf('client') : -1;
  if (titleAt < 0 || belongsTo === 'task' || (belongsTo === 'client' && clientAt < 0)) return { add: [], unknown: [] };
  const key = (t: unknown, c: unknown) => `${norm(t)}|${belongsTo === 'client' ? norm(c) : ''}`;
  const have = new Set(rows.map((r) => key(r.values.title, r.values.client)));
  const byName = new Map<string, string[]>();
  for (const c of clients) byName.set(norm(c.label), [...(byName.get(norm(c.label)) ?? []), c.value]);
  const add: Array<{ title: string; clientId: string | null }> = [];
  const unknown = new Set<string>();
  for (const l of lines) {
    const title = String(l[titleAt] ?? '').trim();
    const client = clientAt >= 0 ? String(l[clientAt] ?? '').trim() : '';
    const k = key(title, client);
    if (!title || title.length > 300 || have.has(k)) continue;
    const found = byName.get(norm(client));
    if (belongsTo === 'client' && found?.length !== 1) { unknown.add(client || 'Blank'); continue; }
    have.add(k);
    add.push({ title, clientId: belongsTo === 'client' ? found![0] : null });
  }
  return { add, unknown: [...unknown] };
}
