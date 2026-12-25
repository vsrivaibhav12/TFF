'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Ban, ExternalLink } from 'lucide-react';
import { Sheet } from '@/components/sheet/Sheet';
import { cellApi } from '@/components/sheet/use-saving';
import { FileDialog, sign, StageDialog } from '@/components/trackers/cell-dialogs';
import { NotNeededDialog } from '@/components/trackers/not-needed-dialog';
import { Button } from '@/components/ui/button';
import { saveTrackerSheetAction } from '@/lib/actions/tracker-sheet';
import { nameWithRegistration } from '@/lib/services/gst-registrations';
import type { CellValue, SheetColumn } from '@/lib/services/sheet/cells';
import type { SheetView } from '@/lib/services/sheet/layout';
import type { StageItem, TrackerColumn, TrackerItem } from '@/lib/services/tracker-rules';
import { askBeforeSigning, readTrackerId, TRACKER_IMPORT, TRACKER_LAYOUT, trackerColumns, trackerRows, type TrackerRecord } from '@/lib/services/tracker-sheet';
import type { TrackerRow } from '@/lib/services/tracker-view';
import { useDockActions } from '@/lib/state/dock-state';
import { useRegisterDockList } from '@/lib/state/dock-list';

export interface TrackerSheetProps {
  rows: TrackerRow[]; readAt: number; items: TrackerItem[]; columns: TrackerColumn[]; people: Record<string, string>; views: SheetView[];
  canFill: boolean; canSign: boolean; isAdmin: boolean; meId: string; today: string; subServiceId: string; service: string;
}
const API = cellApi<TrackerRecord>(saveTrackerSheetAction);
const NOUN = { one: 'job', many: 'jobs' };
const SEARCH_IN = ['client', 'pan', 'gstin', 'registration', 'person'];
const nameOf = (r: TrackerRecord) => nameWithRegistration(r.job.client, r.job.registration ? r.job.gstin : null, r.job.registration);
/** An Excel file gets who signed and the file's name, never 'Sign off' or 'After Prepared'. */
const exportOf = (r: TrackerRecord, columnId: string, value: CellValue): CellValue => {
  const at = readTrackerId(columnId);
  if (at?.type === 'stage') return ['done', 'not_needed'].includes(r.job.stages[at.id]?.state) ? value : null;
  return value === 'Attach' && at && !r.job.cells[at.id]?.value ? null : value;
};
type Acting = { stage: StageItem; bill: boolean } | { column: TrackerColumn };

export default function TrackerSheet({ rows: jobs, items, columns: library, people: names, canFill, canSign, isAdmin, subServiceId, service, ...rest }: TrackerSheetProps) {
  const router = useRouter();
  const { push } = useDockActions();
  const [acting, setActing] = React.useState<{ id: string; what: Acting; toGrid: () => void } | null>(null);
  const [dropping, setDropping] = React.useState<TrackerRow | null>(null);
  const signing = React.useRef(new Set<string>());
  const byId = React.useMemo(() => new Map(library.map((c) => [c.id, c])), [library]);
  const people = React.useMemo(() => Object.entries(names).map(([value, label]) => ({ value, label })), [names]);
  const columns = React.useMemo(() => trackerColumns(items, byId, people, { fill: canFill, sign: canSign }), [items, byId, people, canFill, canSign]);
  const rows = React.useMemo(() => trackerRows(jobs, items, byId, { fill: canFill, sign: canSign }, isAdmin), [jobs, items, byId, canFill, canSign, isAdmin]);
  useRegisterDockList(React.useMemo(() => jobs.map((r) => r.taskId), [jobs]));
  const open = (r: TrackerRecord) => push({ type: 'task', id: r.id });
  const refresh = () => router.refresh();

  const act = async (r: TrackerRecord, c: SheetColumn, { toGrid }: { toGrid: () => void }) => {
    const at = readTrackerId(c.id);
    if (at?.type === 'column') { const column = byId.get(at.id); if (column) setActing({ id: r.id, what: { column }, toGrid }); return; }
    const stage = items.find((i): i is StageItem => i.type === 'stage' && i.id === at?.id);
    const state = stage && r.job.stages[stage.id];
    if (!stage || !state) return;
    const ask = askBeforeSigning(stage, r.job);
    if (state.state === 'done' || ask) { setActing({ id: r.id, what: { stage, bill: !!ask?.bill }, toGrid }); return; }
    // Nothing to ask: one click. A second click while the first is on its way does nothing.
    const key = `${r.id}|${stage.id}`;
    if (signing.current.has(key)) return;
    signing.current.add(key);
    try { await sign(stage, r.job, refresh); } finally { signing.current.delete(key); }
  };
  const job = acting && jobs.find((x) => x.taskId === acting.id);

  return (
    <>
      <Sheet {...rest} isAdmin={isAdmin} rows={rows} people={people} columns={columns} api={API} canChange={canFill} onSaved={refresh}
        label={service} noun={NOUN} scope={`tracker:${subServiceId}`} layoutRules={TRACKER_LAYOUT} viewHint="Papers still to come" viewNote="Each person still sees only the tasks they may see."
        memory={`tff-tracker-sheet:${subServiceId}:${rest.meId}`} searchIn={SEARCH_IN} searchHint="Client, PAN or person" nameOf={nameOf} titleOf={(r) => [nameOf(r), r.job.pan]}
        importing={{ rules: TRACKER_IMPORT, about: 'Lines are matched to the jobs in this list by PAN. Stages are never signed from a file.' }}
        onOpen={open} onAct={act} exportOf={exportOf}
        actions={(current) => (
          <>
            {isAdmin && <Button size="sm" variant="ghost" disabled={!current || current.job.done} onClick={() => { if (current) setDropping(current.job); }}><Ban className="mr-1 h-4 w-4" />Not needed</Button>}
            <Button size="sm" variant="outline" disabled={!current} onClick={() => { if (current) open(current); }}><ExternalLink className="mr-1 h-4 w-4" />Open task</Button>
          </>
        )}
        help="Press Enter on a stage to sign it. A value about the client shows on all of that client's jobs." fileName="tracker" />
      {acting && job && ('stage' in acting.what
        ? <StageDialog stage={acting.what.stage} bill={acting.what.bill} row={job} columns={byId} people={names} onDone={refresh} onClose={() => setActing(null)} onClosed={acting.toGrid} />
        : <FileDialog column={acting.what.column} row={job} canAttach={canFill && !job.done && job.cells[acting.what.column.id]?.state === 'open'} onDone={refresh} onClose={() => setActing(null)} onClosed={acting.toGrid} />)}
      {dropping && <NotNeededDialog client={{ id: dropping.clientId, registrationId: dropping.registrationId, name: nameWithRegistration(dropping.client, dropping.registration ? dropping.gstin : null, dropping.registration) }} subServiceId={subServiceId} taskId={dropping.taskId} onClose={() => setDropping(null)} />}
    </>
  );
}
