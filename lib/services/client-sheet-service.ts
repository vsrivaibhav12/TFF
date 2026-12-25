import { ServiceError } from '@/lib/actions/result';
import { CLIENT_FIELD, clientCells, clientFieldProblem } from '@/lib/services/client-sheet';
import { ownId, ownValue, readOwnId, toOwn } from '@/lib/services/sheet/library';
import type { Edit, RowSaved } from '@/lib/services/sheet/rows';
import { saveEach, type RowEdits } from '@/lib/services/sheet/save';
import type { TrackerColumn } from '@/lib/services/tracker-rules';

export interface ClientSheetDeps {
  getClient: (id: string) => Promise<Record<string, any> | null>;
  listColumns: () => Promise<TrackerColumn[]>;
  listValues: (clientId: string) => Promise<Array<{ column_id: string; fy: string; value: string }>>;
  listPeopleIds: () => Promise<string[]>;
  update: (id: string, fields: Record<string, unknown>) => Promise<unknown>;
  saveValue: (clientId: string, columnId: string, fy: string, value: string, by: string) => Promise<void>;
  audit: (clientId: string, by: string, details: Record<string, unknown>) => Promise<unknown>;
}

/** Saving the clients sheet: contact details and the firm's own columns about a client, never who the client is. */
export function makeClientSheetService(deps: ClientSheetDeps) {
  return {
    async saveRows(me: { id: string }, rows: RowEdits[]): Promise<RowSaved[]> {
      const own = rows.some((r) => r.edits.some((e) => readOwnId(e.columnId)));
      const [columns, people] = await Promise.all([own ? deps.listColumns() : [], own || rows.some((r) => r.edits.some((e) => e.columnId === 'owner')) ? deps.listPeopleIds().then((l) => new Set(l)) : new Set<string>()]);
      const byId = new Map(columns.map((c) => [c.id, c]));
      return saveEach<Record<string, any>>(rows, async (id, edits) => {
        const [client, values] = await Promise.all([deps.getClient(id), edits.some((e) => readOwnId(e.columnId)) ? deps.listValues(id) : []]);
        if (!client) throw new ServiceError('Client not found, or you can no longer see it', 'NOT_FOUND');
        const now = clientCells(client);
        for (const v of values) now[ownId({ id: v.column_id }, v.fy)] = ownValue(byId.get(v.column_id)?.kind ?? 'text', v.value);
        return { item: client, now };
      }, async (client, w) => {
        const changed: Record<string, { from: unknown; to: unknown }> = {};
        const fields: Edit[] = [];
        for (const e of w.edits) {
          if (readOwnId(e.columnId)) continue;
          const value = typeof e.value === 'string' ? e.value.trim() || null : e.value;
          const problem = clientFieldProblem(e.columnId, value) ?? (e.columnId === 'owner' && value !== null && !people.has(String(value)) ? 'Choose someone who works here' : null);
          if (problem) w.refuse(e.columnId, problem); else fields.push({ ...e, value });
        }
        if (fields.length && await w.attempt(fields, () => deps.update(client.id, Object.fromEntries(fields.map((e) => [CLIENT_FIELD[e.columnId], e.value]))))) {
          for (const e of fields) changed[CLIENT_FIELD[e.columnId]] = { from: e.seen, to: e.value };
        }
        for (const e of w.edits) {
          const id = readOwnId(e.columnId);
          if (!id) continue;
          const c = byId.get(id.columnId);
          const fits = !!c && (c.scope === 'client' ? id.year === '' : c.scope === 'client_year' && id.year !== '');
          const value = fits ? toOwn(c, e.value, people) : { ok: false as const, error: 'This cell cannot be changed here' };
          if (!value.ok) { w.refuse(e.columnId, value.error); continue; }
          if (await w.attempt([e], () => deps.saveValue(client.id, id.columnId, id.year, value.value, me.id))) changed[`${c!.name}${id.year ? ` ${id.year}` : ''}`] = { from: e.seen, to: e.value };
        }
        if (Object.keys(changed).length) await deps.audit(client.id, me.id, { fields: Object.keys(changed), changed, from: 'sheet' });
      });
    },
  };
}
