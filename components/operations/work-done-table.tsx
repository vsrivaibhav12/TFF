'use client';

import * as React from 'react';
import { DataList, type ListRow } from '@/components/list/DataList';
import type { ListColumn, ListStart } from '@/lib/services/list-layout';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatDateIST, formatTimeIST, displayTaskName } from '@/lib/utils';
import { WorkDoneRowActions } from '@/components/operations/work-done-actions';
import { formatMinutes } from '@/lib/services/workdone-report';

interface Props {
  logs: any[];
  clients: any[];
  tasks: any[];
  canViewAll: boolean;
  canManage: boolean;
  currentUserId: string;
  userRole: 'admin' | 'team';
}

type Row = ListRow & { log: any };
const NOUN = { one: 'entry', many: 'entries' };
const HEIGHTS = { compact: 44, comfortable: 56 };
const START: ListStart = { sort: { columnId: 'date', dir: 'desc' }, groupBy: 'date', density: 'compact' };

export default function WorkDoneTable({ logs, clients, tasks, canViewAll, canManage, currentUserId, userRole }: Props) {
  // The list stops at 200, which can cut the oldest day short; its total would then be wrong.
  const capped = logs.length >= 200;
  const [selected, setSelected] = React.useState<any>(null);

  const columns = React.useMemo((): ListColumn[] => [
    { id: 'note', label: 'Activity', kind: 'text', width: 190, fixed: true, grow: true, group: false },
    { id: 'client', label: 'Client', kind: 'text', width: 115, grow: true },
    { id: 'task', label: 'Task', kind: 'text', width: 90, grow: true },
    ...(canViewAll ? [{ id: 'staff', label: 'Staff', kind: 'text' as const, width: 88 }] : []),
    { id: 'time', label: 'Time', kind: 'text', width: 78, group: false },
    { id: 'minutes', label: 'Spent', kind: 'amount', width: 72, time: true, hint: 'minutes', total: true },
    { id: 'date', label: 'Date', kind: 'date', width: 105, group: true, off: true },
  ], [canViewAll]);
  const rows = React.useMemo(() => logs.map((l): Row => ({
    id: l.id, log: l,
    values: {
      note: l.note, client: l.client_id ? l.clients?.business_name ?? 'Archived client' : null, task: l.task_id ? (l.tasks ? displayTaskName(l.tasks) : 'Archived task') : null, staff: l.users_profile?.full_name ?? null,
      time: l.started_at ? `${formatTimeIST(l.started_at)}${l.ended_at ? ` – ${formatTimeIST(l.ended_at)}` : ''}` : null, minutes: l.duration_minutes, date: l.work_date,
    },
    sorts: { time: l.started_at },
    actions: <WorkDoneRowActions entry={l} canEdit={canManage && (userRole === 'admin' || l.user_id === currentUserId)} clients={clients} tasks={tasks} />,
  })), [logs, clients, tasks, canManage, userRole, currentUserId]);

  return (
    <>
      <DataList<Row> id="work-done" label="Work done" noun={NOUN} columns={columns} rows={rows} start={START} heights={HEIGHTS} actionsWidth={72} empty="No work logged for this selection."
        cell={({ log: l }, col) => {
          if (col === 'time') return l.started_at ? <span className="block whitespace-nowrap text-xs tabular-nums">{formatTimeIST(l.started_at)}{l.ended_at && <span className="block text-slate-500">{formatTimeIST(l.ended_at)}</span>}</span> : <span className="text-slate-500">No time</span>;
          if (col === 'note') return <button type="button" onClick={() => setSelected(l)} className="line-clamp-2 w-full break-words rounded text-left text-slate-900 hover:text-teal-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30" title="Open the full entry">{l.note || 'No note'}</button>;
          return undefined;
        }} />
      {capped && <p className="text-xs text-slate-500">Showing the latest 200 entries, so the oldest day may be cut short. Choose a shorter range to see the rest, or use Export for everything.</p>}

      {selected && (
        <Dialog open onOpenChange={(open) => !open && setSelected(null)}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Work log entry</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 text-sm">
              <div>
                <div className="tff-eyebrow">Activity note</div>
                <p className="mt-1 text-slate-800 whitespace-pre-wrap">{selected.note ?? '—'}</p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="tff-eyebrow">Date</div>
                  <div className="mt-1">{formatDateIST(selected.work_date)}</div>
                </div>
                <div>
                  <div className="tff-eyebrow">Time</div>
                  <div className="mt-1">
                    {selected.started_at ? formatTimeIST(selected.started_at) : '—'}
                    {' – '}
                    {selected.ended_at ? formatTimeIST(selected.ended_at) : '—'}
                  </div>
                </div>
                <div>
                  <div className="tff-eyebrow">Duration</div>
                  <div className="mt-1">{formatMinutes(selected.duration_minutes)}</div>
                </div>
                {canViewAll && (
                  <div>
                    <div className="tff-eyebrow">Staff</div>
                    <div className="mt-1">{selected.users_profile?.full_name ?? '—'}</div>
                  </div>
                )}
                <div>
                  <div className="tff-eyebrow">Client</div>
                  <div className="mt-1">{selected.clients?.business_name ?? (selected.client_id ? 'Archived client' : '—')}</div>
                </div>
                <div>
                  <div className="tff-eyebrow">Task</div>
                  <div className="mt-1">
                    {selected.tasks ? displayTaskName(selected.tasks) : (selected.task_id ? 'Archived task' : '—')}
                  </div>
                </div>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
