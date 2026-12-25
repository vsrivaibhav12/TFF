import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { isNotApplied } from '@/lib/repositories/trackers';
import type { Register, RegisterColumn, RegisterPerson, RegisterRow } from '@/lib/services/registers';

const REGISTER = 'id, name, note, icon, row_label, belongs_to, access, everyone_edits, is_archived';
const COLUMN = 'id, name, kind, options, formula, is_archived';
const ROW = 'id, register_id, title, is_deleted, created_at, clients(business_name), tasks(title, due_date, clients(business_name)), register_values(column_id, value)';
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);
const toRow = (r: any): RegisterRow => {
  const task = one<any>(r.tasks);
  return {
    id: r.id, title: r.title, created_at: r.created_at, client: one<any>(r.clients)?.business_name ?? null, values: r.register_values ?? [],
    task: task ? { title: task.title, due: task.due_date, client: one<any>(task.clients)?.business_name ?? null } : null,
  };
};

/** The registers this person may open. Null while the database update waits. */
export async function listRegisters(): Promise<Register[] | null> {
  const { data, error } = await createClient().from('registers').select(REGISTER).order('name').limit(500);
  if (error) { if (isNotApplied(error)) return null; throw error; }
  return (data ?? []) as Register[];
}
export async function getRegister(id: string): Promise<Register | null> {
  const { data, error } = await createClient().from('registers').select(REGISTER).eq('id', id).maybeSingle();
  if (error) { if (isNotApplied(error)) return null; throw error; }
  return (data as Register | null) ?? null;
}
/** Admins see everybody chosen; others only themselves. */
export async function listRegisterPeople(registerId: string): Promise<RegisterPerson[]> {
  const { data, error } = await createClient().from('register_people').select('user_id, can_edit').eq('register_id', registerId).limit(500);
  if (error) throw error;
  return data ?? [];
}
export async function saveRegister(id: string | null, fields: Omit<Register, 'id'>, people: RegisterPerson[]): Promise<string> {
  const { data, error } = await createClient().rpc('save_register', { p_id: id, p: fields, p_people: people });
  if (error) throw error;
  return data as string;
}

export async function listRegisterColumns(registerId: string): Promise<RegisterColumn[]> {
  const { data, error } = await createClient().from('tracker_columns').select(COLUMN).eq('scope', 'register').eq('register_id', registerId).order('created_at').order('id').limit(200);
  if (error) throw error;
  return (data ?? []) as RegisterColumn[];
}
export async function insertRegisterColumn(registerId: string, c: { name: string; kind: string; options: string[]; formula: string | null; created_by: string }): Promise<RegisterColumn> {
  const { data, error } = await createClient().from('tracker_columns').insert({ ...c, scope: 'register', register_id: registerId }).select(COLUMN).single();
  if (error) throw error;
  return data as RegisterColumn;
}
export async function updateRegisterColumn(registerId: string, id: string, fields: Partial<Pick<RegisterColumn, 'name' | 'options' | 'formula' | 'is_archived'>>): Promise<RegisterColumn | null> {
  const { data, error } = await createClient().from('tracker_columns').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', id).eq('register_id', registerId).select(COLUMN).maybeSingle();
  if (error) throw error;
  return (data as RegisterColumn | null) ?? null;
}

export async function listRegisterRows(registerId: string, inBin = false): Promise<RegisterRow[]> {
  return (await fetchAll<any>(() => createClient().from('register_rows').select(ROW).eq('register_id', registerId).eq('is_deleted', inBin).order('created_at'))).map(toRow);
}
export async function getRegisterRow(id: string): Promise<(RegisterRow & { register_id: string }) | null> {
  const { data, error } = await createClient().from('register_rows').select(ROW).eq('id', id).eq('is_deleted', false).maybeSingle();
  if (error) throw error;
  return data ? { ...toRow(data), register_id: (data as any).register_id } : null;
}
export async function insertRegisterRows(registerId: string, rows: Array<{ title: string; clientId: string | null; taskId: string | null }>): Promise<string[]> {
  const { data, error } = await createClient().from('register_rows').insert(rows.map((r) => ({ register_id: registerId, title: r.title, client_id: r.clientId, task_id: r.taskId }))).select('id');
  if (error) throw error;
  return (data ?? []).map((r) => r.id as string);
}
/** False when no row this person may change was found. */
export async function updateRegisterRow(id: string, fields: { title: string } | { is_deleted: boolean }): Promise<boolean> {
  const { data, error } = await createClient().from('register_rows').update(fields).eq('id', id).select('id');
  if (error) throw error;
  return (data ?? []).length > 0;
}
/** Blank clears. Checks that something was really written, since a refused write gives no error. */
export async function saveRegisterValue(rowId: string, columnId: string, value: string): Promise<boolean> {
  const sb = createClient();
  if (value) {
    const { data, error } = await sb.from('register_values').upsert({ row_id: rowId, column_id: columnId, value }, { onConflict: 'row_id,column_id' }).select('row_id');
    if (error) throw error;
    return (data ?? []).length > 0;
  }
  const { data, error } = await sb.from('register_values').delete().eq('row_id', rowId).eq('column_id', columnId).select('row_id');
  if (error) throw error;
  if ((data ?? []).length > 0) return true;
  const left = await sb.from('register_values').select('row_id').eq('row_id', rowId).eq('column_id', columnId).limit(1);
  if (left.error) throw left.error;
  return (left.data ?? []).length === 0;
}

export interface RegisterChange { id: string; what: 'added' | 'title' | 'value' | 'deleted' | 'restored'; column_id: string | null; old_value: string | null; new_value: string | null; changed_by: string | null; changed_at: string }
export async function listRegisterHistory(rowId: string): Promise<RegisterChange[]> {
  const { data, error } = await createClient().from('register_history').select('id, what, column_id, old_value, new_value, changed_by, changed_at').eq('row_id', rowId).order('changed_at', { ascending: false }).order('id').limit(200);
  if (error) throw error;
  return (data ?? []) as RegisterChange[];
}
