import 'server-only';
import { getTask } from '@/lib/repositories/tasks';
import { listTrackerTasks } from '@/lib/repositories/trackers';
import { loadTaskTracker } from '@/lib/services/tracker-jobs';
import { setDetail, setValue } from '@/lib/services/tracker-service';
import { makeTrackerSheetService } from '@/lib/services/tracker-sheet-service';

export const trackerSheet = makeTrackerSheetService({
  async read(id) {
    const [task, [facts]] = await Promise.all([getTask(id), listTrackerTasks([id])]);
    const tracker = task && await loadTaskTracker(task as unknown as Parameters<typeof loadTaskTracker>[0]);
    if (!facts || !tracker) return null;
    const shown = new Set(tracker.items.flatMap((i) => (i.type === 'column' && !i.hidden ? [i.columnId] : [])));
    return { target: facts.target_date ?? null, note: facts.tracker_note ?? null, values: tracker.job.values, columns: tracker.columns.filter((c) => shown.has(c.id)) };
  },
  clientsOf: async (ids) => new Map((await listTrackerTasks(ids)).map((t) => [t.id, t.client_id])),
  setValue, setDetail,
});
