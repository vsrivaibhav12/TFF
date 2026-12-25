import { ServiceError } from '@/lib/actions/result';
import type { CellValue } from '@/lib/services/sheet/cells';
import { ownValue } from '@/lib/services/sheet/library';
import type { RowSaved } from '@/lib/services/sheet/rows';
import { saveEach, type RowEdits } from '@/lib/services/sheet/save';
import type { TrackerColumn, Viewer } from '@/lib/services/tracker-rules';
import { readTrackerId, valueColumnId } from '@/lib/services/tracker-sheet';

export interface TrackerSheetDeps {
  /** The task as its tracker sees it now, or null when the person cannot see it. */
  read: (taskId: string) => Promise<{ target: string | null; note: string | null; values: Record<string, string>; columns: TrackerColumn[] } | null>;
  clientsOf: (taskIds: string[]) => Promise<Map<string, string>>;
  setValue: (taskId: string, columnId: string, value: string, viewer: Viewer) => Promise<void>;
  setDetail: (taskId: string, field: 'target_date' | 'tracker_note', value: string | null, viewer: Viewer) => Promise<void>;
}

/** Saving a tracker's sheet. Every value goes through the tracker's own rules, one after another, since one may unlock the next. */
export function makeTrackerSheetService(deps: TrackerSheetDeps) {
  return {
    async saveRows(viewer: Viewer, rows: RowEdits[]): Promise<RowSaved[]> {
      // Jobs of one client may share a value, so they are saved in turn: the second then sees what the first left.
      const clients = rows.length > 1 ? await deps.clientsOf(rows.map((r) => r.id)) : new Map<string, string>();
      return saveEach(rows, async (id) => {
        const job = await deps.read(id);
        if (!job) throw new ServiceError('Task not found, or you can no longer see it', 'NOT_FOUND');
        const now: Record<string, CellValue> = { target: job.target, note: job.note || null };
        for (const c of job.columns) now[valueColumnId(c.id)] = ownValue(c.kind, job.values[c.id]);
        return { item: job, now };
      }, async (job, w) => {
        const id = w.id;
        for (const e of w.edits) {
          const text = e.value === null ? '' : String(e.value).trim();
          const at = readTrackerId(e.columnId);
          if (e.columnId === 'target') {
            if (text && !/^\d{4}-\d{2}-\d{2}$/.test(text)) w.refuse('target', 'Enter a date');
            else await w.attempt([e], () => deps.setDetail(id, 'target_date', text || null, viewer));
          } else if (e.columnId === 'note') {
            if (text.length > 1000) w.refuse('note', 'Keep the note to 1,000 characters');
            else await w.attempt([e], () => deps.setDetail(id, 'tracker_note', text || null, viewer));
          } else if (at?.type === 'column') {
            if (job.columns.find((c) => c.id === at.id)?.kind === 'file') w.refuse(e.columnId, 'Attach the file from its cell');
            else await w.attempt([e], () => deps.setValue(id, at.id, text, viewer));
          }
        }
      }, (id) => clients.get(id) ?? id);
    },
  };
}
