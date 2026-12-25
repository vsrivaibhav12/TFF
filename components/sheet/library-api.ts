import type { ColumnApi } from '@/components/sheet/ColumnDialog';
import { createTrackerColumnAction, updateTrackerColumnAction } from '@/lib/actions/trackers';
import type { TrackerColumn } from '@/lib/services/tracker-rules';

type New = Parameters<typeof createTrackerColumnAction>[0];
/** Making and changing the firm's own columns in the library that trackers, tasks and clients share. */
export const LIBRARY_API: ColumnApi<TrackerColumn> = {
  create: ({ name, kind, scope, options }) => createTrackerColumnAction({ name, options, kind: kind as New['kind'], scope: scope as New['scope'] }),
  update: ({ id, name, options, hidden }) => updateTrackerColumnAction({ id, name, options, hidden }),
};
/** Put a column that was just made or changed into the list. */
export const withColumn = (list: TrackerColumn[], c: TrackerColumn) => (list.some((x) => x.id === c.id) ? list.map((x) => (x.id === c.id ? c : x)) : [...list, c]);
