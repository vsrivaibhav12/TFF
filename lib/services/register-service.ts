import { ServiceError } from '@/lib/actions/result';
import { mayEdit, registerCells, type Register, type RegisterColumn, type RegisterPerson, type RegisterRow } from '@/lib/services/registers';
import { toOwn } from '@/lib/services/sheet/library';
import type { RowSaved } from '@/lib/services/sheet/rows';
import { saveEach, type RowEdits } from '@/lib/services/sheet/save';

export interface RegisterDeps {
  getRegister: (id: string) => Promise<Register | null>;
  listPeople: (registerId: string) => Promise<RegisterPerson[]>;
  listColumns: (registerId: string) => Promise<RegisterColumn[]>;
  listStaffIds: () => Promise<string[]>;
  getRow: (id: string) => Promise<(RegisterRow & { register_id: string }) | null>;
  insertRows: (registerId: string, rows: Array<{ title: string; clientId: string | null; taskId: string | null }>) => Promise<string[]>;
  updateRow: (id: string, fields: { title: string } | { is_deleted: boolean }) => Promise<boolean>;
  saveValue: (rowId: string, columnId: string, value: string) => Promise<boolean>;
}
interface Me { id: string; role: string }
const GONE = 'This row is not there any more, or you may not change it';

/** What people do inside a register. Who may do it is checked here and enforced by the database. */
export function makeRegisterService(deps: RegisterDeps) {
  async function editable(me: Me, id: string): Promise<Register> {
    const [register, people] = await Promise.all([deps.getRegister(id), deps.listPeople(id)]);
    if (!register) throw new ServiceError('Register not found', 'NOT_FOUND');
    if (!mayEdit(me, register, people)) throw new ServiceError('You can look at this register but not change it', 'NOT_ALLOWED');
    return register;
  }
  return {
    async saveRows(me: Me, registerId: string, rows: RowEdits[]): Promise<RowSaved[]> {
      await editable(me, registerId);
      const [columns, staff] = await Promise.all([deps.listColumns(registerId), deps.listStaffIds()]);
      const byId = new Map(columns.filter((c) => !c.formula).map((c) => [c.id, c]));
      const kinds = new Map([...byId].map(([id, c]) => [id, c.kind as string]));
      const people = new Set(staff);
      const must = async (work: Promise<boolean>) => { if (!(await work)) throw new ServiceError(GONE, 'NOT_FOUND'); };
      return saveEach<RegisterRow>(rows, async (id) => {
        const row = await deps.getRow(id);
        if (!row || row.register_id !== registerId) throw new ServiceError(GONE, 'NOT_FOUND');
        return { item: row, now: registerCells(row, kinds) };
      }, async (row, w) => {
        for (const e of w.edits) {
          if (e.columnId === 'title') {
            const title = String(e.value ?? '').trim();
            if (title.length > 300) w.refuse('title', 'Keep it to 300 characters');
            else await w.attempt([e], () => must(deps.updateRow(row.id, { title })));
            continue;
          }
          const c = byId.get(e.columnId);
          if (!c) continue;
          const value = toOwn({ ...c, scope: 'job', task_field: null }, e.value, people);
          if (!value.ok) w.refuse(e.columnId, value.error); else await w.attempt([e], () => must(deps.saveValue(row.id, c.id, value.value)));
        }
      });
    },
    async addRows(me: Me, registerId: string, rows: Array<{ title: string; clientId: string | null; taskId: string | null }>): Promise<string[]> {
      const register = await editable(me, registerId);
      for (const r of rows) {
        if (register.belongs_to === 'client' ? !r.clientId || r.taskId : register.belongs_to === 'task' ? !r.taskId || r.clientId : r.clientId || r.taskId) {
          throw new ServiceError(register.belongs_to === 'none' ? 'Rows of this register are not about a client or task' : `Choose the ${register.belongs_to} this row is about`, 'VALIDATION');
        }
        if (register.belongs_to === 'none' && !r.title.trim()) throw new ServiceError(`Fill in ${register.row_label.toLowerCase()}`, 'VALIDATION');
      }
      return deps.insertRows(registerId, rows.map((r) => ({ ...r, title: r.title.trim() })));
    },
    async setDeleted(me: Me, registerId: string, rowId: string, deleted: boolean): Promise<void> {
      await editable(me, registerId);
      if (!(await deps.updateRow(rowId, { is_deleted: deleted }))) throw new ServiceError(GONE, 'NOT_FOUND');
    },
  };
}
