'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ExternalLink } from 'lucide-react';
import { ColumnDialog } from '@/components/sheet/ColumnDialog';
import { LIBRARY_API, withColumn } from '@/components/sheet/library-api';
import { Sheet } from '@/components/sheet/Sheet';
import { cellApi } from '@/components/sheet/use-saving';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { saveTaskSheetAction } from '@/lib/actions/task-sheet';
import type { SheetView } from '@/lib/services/sheet/layout';
import { readOwnId, type Option } from '@/lib/services/sheet/library';
import type { PlannedCell } from '@/lib/services/sheet/clipboard';
import type { SheetRecord } from '@/lib/services/sheet/rows';
import { TASK_FIELD, TASK_IMPORT, TASK_LAYOUT, taskColumns, taskFieldProblem, type TaskCan } from '@/lib/services/task-sheet';
import type { TrackerColumn } from '@/lib/services/tracker-rules';
import { useDockActions } from '@/lib/state/dock-state';
import { useRegisterDockList } from '@/lib/state/dock-list';

export type Showing = 'open' | 'mine' | 'finished';
export interface TaskSheetProps { rows: SheetRecord[]; readAt: number; custom: TrackerColumn[]; people: Option[]; views: SheetView[]; can: TaskCan; meId: string; isAdmin: boolean; today: string; base: string; showing: Showing; canSeeAll: boolean }

const API = cellApi<SheetRecord>(saveTaskSheetAction);
const NOUN = { one: 'task', many: 'tasks' };
const SEARCH_IN = ['client', 'number', 'title', 'service'];
const idOf = (id: string) => readOwnId(id)?.columnId ?? id;
const nameOf = (r: SheetRecord) => String(r.values.title ?? 'this task');
const check = (cells: PlannedCell[]) => cells.map((c) => (c.error || !TASK_FIELD[c.columnId] ? c : { ...c, error: taskFieldProblem(c.columnId, c.value) ?? undefined }));

export default function TaskSheet({ rows, custom: given, people, can, base, showing, canSeeAll, isAdmin, ...rest }: TaskSheetProps) {
  const router = useRouter();
  const { push } = useDockActions();
  const [custom, setCustom] = React.useState(given);
  const columns = React.useMemo(() => taskColumns(custom, people, can), [custom, people, can]);
  useRegisterDockList(React.useMemo(() => rows.map((r) => r.id), [rows]));
  const open = (r: SheetRecord) => push({ type: 'task', id: r.id });

  return (
    <Sheet {...rest} isAdmin={isAdmin} rows={rows} people={people} columns={columns} api={API} canChange={can.edit || can.assign || can.complete} onSaved={() => router.refresh()}
      label="Tasks" noun={NOUN} which={showing === 'finished' ? 'finished' : 'open'} scope="task_sheet" layoutRules={TASK_LAYOUT} viewHint="Due this week" viewNote="Each person still sees only the tasks they may see."
      memory={`tff-task-sheet:${rest.meId}`} searchIn={SEARCH_IN} searchHint="Client, task or number" nameOf={nameOf} titleOf={(r) => [nameOf(r), String(r.values.client ?? '')]}
      check={check} importing={{ rules: TASK_IMPORT, about: 'Lines are matched to the tasks in this list by task number. No task is ever created.' }}
      own={{
        columns: custom, idOf,
        dialog: (edit, _all, close, closed) => (
          <ColumnDialog column={edit === 'new' ? null : custom.find((c) => c.id === idOf(edit.id)) ?? null} usable={null} scopes={[['job', 'For each task']]} api={LIBRARY_API}
            about="It joins the library that trackers use too. Everyone who can see a task sees it." onClose={close} onClosed={closed} onSaved={(c) => setCustom((l) => withColumn(l, c))} />
        ),
      }}
      onOpen={open} actions={(current) => <Button size="sm" variant="outline" disabled={!current} onClick={() => { if (current) open(current); }}><ExternalLink className="mr-1 h-4 w-4" />Open task</Button>}
      leading={(
        <Select value={showing} onValueChange={(v) => router.push(v === 'open' ? base : `${base}?show=${v}`)}>
          <SelectTrigger className="h-9 w-52" aria-label="Which tasks"><SelectValue /></SelectTrigger>
          <SelectContent>{canSeeAll && <SelectItem value="open">Open tasks</SelectItem>}<SelectItem value="mine">My open tasks</SelectItem><SelectItem value="finished">Finished in the past year</SelectItem></SelectContent>
        </Select>
      )}
      help="Grey cells are changed on the task itself." fileName="tasks" />
  );
}
