'use client';

import * as React from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatDateIST, formatTimeIST, displayTaskName } from '@/lib/utils';
import { WorkDoneRowActions } from '@/components/operations/work-done-actions';
import { groupByDay } from '@/lib/services/work-done-days';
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

export default function WorkDoneTable({ logs, clients, tasks, canViewAll, canManage, currentUserId, userRole }: Props) {
  const days = groupByDay<any>(logs);
  const cols = canViewAll ? 5 : 4;
  // The list stops at 200, which can cut the oldest day short; its total would then be wrong.
  const capped = logs.length >= 200;
  const [selected, setSelected] = React.useState<any>(null);

  return (
    <>
      <div className="tff-card overflow-hidden">
        <Table className="max-md:block">
          <TableHeader className="max-md:hidden">
            <TableRow>
              <TableHead className="w-44">Time</TableHead>
              {canViewAll && <TableHead className="w-36">Staff</TableHead>}
              <TableHead>Activity</TableHead>
              <TableHead className="w-20 text-right">Duration</TableHead>
              <TableHead className="w-20"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="max-md:block">
            {days.map((d, i) => (
              <React.Fragment key={d.date}>
                <TableRow className="bg-slate-50 hover:bg-slate-50 max-md:block max-md:[&>td]:block">
                  <TableCell colSpan={cols} className="py-1.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-[13px] font-semibold text-slate-900">{formatDateIST(d.date)}</span>
                      <span className="text-xs tabular-nums text-slate-500">{capped && i === days.length - 1 ? 'Part of the day' : `${d.entries.length} ${d.entries.length === 1 ? 'entry' : 'entries'}, ${formatMinutes(d.minutes)}`}</span>
                    </div>
                  </TableCell>
                </TableRow>
                {d.entries.map((l) => (
                  <TableRow key={l.id} className="max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:gap-y-1 max-md:p-3 max-md:[&>td]:p-0">
                    <TableCell className="whitespace-nowrap align-top text-[13px] tabular-nums text-slate-600">
                      {l.started_at ? `${formatTimeIST(l.started_at)}${l.ended_at ? ` – ${formatTimeIST(l.ended_at)}` : ''}` : 'No time'}
                    </TableCell>
                    {canViewAll && <TableCell className="align-top text-[13px] text-slate-700">{l.users_profile?.full_name ?? '—'}</TableCell>}
                    <TableCell className="align-top max-md:order-1 max-md:w-full">
                      <button
                        type="button"
                        onClick={() => setSelected(l)}
                        className="line-clamp-2 w-full break-words rounded text-left text-slate-900 hover:text-teal-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30"
                        title="Open the full entry"
                      >
                        {l.note || 'No note'}
                      </button>
                      {(l.client_id || l.task_id) && (
                        <span className="mt-0.5 block text-xs text-slate-500">
                          {[l.client_id && (l.clients?.business_name ?? 'Archived client'), l.task_id && (l.tasks ? displayTaskName(l.tasks) : 'Archived task')].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right align-top tabular-nums max-md:ml-auto">{formatMinutes(l.duration_minutes)}</TableCell>
                    <TableCell className="align-top">
                      <WorkDoneRowActions
                        entry={l}
                        canEdit={canManage && (userRole === 'admin' || l.user_id === currentUserId)}
                        clients={clients}
                        tasks={tasks}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </React.Fragment>
            ))}
            {logs.length === 0 && (
              <TableRow>
                <TableCell colSpan={cols} className="py-12 text-center text-slate-500">No work logged for this selection.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        {capped && <p className="border-t border-[#E8EAEE] p-3 text-xs text-slate-500">Showing the latest 200 entries. Choose a shorter range to see the rest, or use Export for everything.</p>}
      </div>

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
