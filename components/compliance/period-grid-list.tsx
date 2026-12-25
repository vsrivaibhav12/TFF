'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { Check, CircleAlert, Hourglass, Minus, Pause, Play, Plus, type LucideIcon } from 'lucide-react';
import { DataList, type ListRow } from '@/components/list/DataList';
import { DockLink } from '@/components/shell/dock-link';
import { clientOfKey } from '@/lib/services/gst-registrations';
import type { ListColumn, ListStart } from '@/lib/services/list-layout';
import { GRID_LABEL, type GridCell, type GridColumn, type GridRow, type GridStatus } from '@/lib/services/period-grid';
import { cn, formatDateIST } from '@/lib/utils';

const LOOK: Partial<Record<GridStatus, { icon: LucideIcon; cls: string }>> = {
  done: { icon: Check, cls: 'tff-pill-good' },
  overdue: { icon: CircleAlert, cls: 'tff-pill-bad' },
  stuck: { icon: Pause, cls: 'tff-pill-info' },
  waiting: { icon: Hourglass, cls: 'tff-pill-warn' },
  in_progress: { icon: Play, cls: 'tff-pill-accent' },
  not_started: { icon: Minus, cls: 'tff-pill-mute' },
  missing: { icon: Plus, cls: 'border border-dashed border-slate-300 text-slate-500' },
};
const LEGEND: GridStatus[] = ['done', 'in_progress', 'not_started', 'waiting', 'stuck', 'overdue', 'missing'];
/** What needs doing sorts first. */
const OPTIONS = (['overdue', 'stuck', 'missing', 'waiting', 'in_progress', 'not_started', 'later', 'done', 'none'] as const).map((s) => ({ value: s, label: GRID_LABEL[s] }));
const CELL = 'inline-flex h-[34px] w-[34px] items-center justify-center rounded-[9px]';
const START: ListStart = { density: 'comfortable' };

function Cell({ cell, client, period, createHref }: { cell: GridCell; client: string; period: string; createHref: string }) {
  const look = LOOK[cell.status];
  if (!look) return <span className={cn(CELL, 'text-slate-300')} aria-label={GRID_LABEL[cell.status]}><span aria-hidden="true">·</span></span>;
  const Icon = look.icon;
  const words = [`${client}, ${period}: ${GRID_LABEL[cell.status]}`, cell.due && `due ${formatDateIST(cell.due)}`, cell.owner].filter(Boolean).join(', ');
  const cls = cn(CELL, look.cls, 'transition-shadow hover:shadow-card');
  if (cell.taskId) return <DockLink item={{ type: 'task', id: cell.taskId }} href={`/admin/tasks/${cell.taskId}`} className={cls} title={words}><Icon className="h-4 w-4" aria-hidden="true" /><span className="sr-only">{words}</span></DockLink>;
  return <Link href={createHref} prefetch={false} className={cls} title={`Create the task for ${client}`}><Icon className="h-4 w-4" aria-hidden="true" /><span className="sr-only">{words}. Create it</span></Link>;
}

type Row = ListRow & { row: GridRow };

/** Clients down, periods across. Each period is a column, so it can be sorted and filtered by how it stands. */
export function PeriodGridList({ rows: source, columns: periods, progress, subServiceId, empty }: { rows: GridRow[]; columns: GridColumn[]; progress: Array<{ done: number; of: number } | null>; subServiceId: string; empty: string }) {
  const columns = useMemo((): ListColumn[] => [
    { id: 'client', label: 'Client', kind: 'text', width: 200, fixed: true, grow: true },
    { id: 'group', label: 'Group', kind: 'text', width: 150, off: true },
    ...periods.map((p, i): ListColumn => ({ id: p.key, label: p.label, kind: 'choice', width: periods.length > 6 ? 63 : 120, options: OPTIONS, mark: p.current, note: progress[i] ? `${Math.round((progress[i].done / progress[i].of) * 100)}%` : undefined })),
  ], [periods, progress]);
  const rows = useMemo(() => source.map((r): Row => ({
    id: r.clientId, row: r, values: { client: r.name, group: r.group, ...Object.fromEntries(r.cells.map((c, i) => [periods[i].key, c.status])) },
  })), [source, periods]);
  const square = (r: GridRow, i: number) => <Cell cell={r.cells[i]} client={r.name} period={periods[i].label} createHref={`/admin/compliance/create-tasks?sub=${subServiceId}&period=${periods[i].key}&client=${r.clientId}`} />;
  const name = (r: GridRow) => (
    <>
      <DockLink item={{ type: 'client', id: clientOfKey(r.clientId) }} href={`/admin/clients/${clientOfKey(r.clientId)}`} className="block truncate text-[13px] font-medium text-slate-900 hover:text-teal-700">{r.name}</DockLink>
      {r.group && <span className="block truncate text-xs text-slate-500">{r.group}</span>}
    </>
  );
  const noun = source.some((r) => r.clientId.includes(':')) ? { one: 'row', many: 'rows' } : { one: 'client', many: 'clients' };
  return (
    <div className="space-y-3">
      <DataList<Row> id={`period-grid-${periods.length}`} label="Period grid" noun={noun} columns={columns} rows={rows} start={START} search="Search client or group" fileName="period-grid" empty={empty}
        cell={({ row }, id) => { if (id === 'client') return name(row); const i = periods.findIndex((p) => p.key === id); return i < 0 ? undefined : square(row, i); }}
        card={({ row }) => (
          <div className="space-y-2">
            <div>{name(row)}</div>
            <div className="flex flex-wrap gap-2">{periods.map((p, i) => <span key={p.key} className="flex w-[38px] flex-col items-center gap-0.5"><span className="whitespace-nowrap text-[10px] text-slate-500">{p.label}</span>{square(row, i)}</span>)}</div>
          </div>
        )} />
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500" aria-label="What the squares mean">
        {LEGEND.map((s) => {
          const look = LOOK[s]!;
          const Icon = look.icon;
          return <li key={s} className="inline-flex items-center gap-1.5"><span className={cn('inline-flex h-5 w-5 items-center justify-center rounded-md', look.cls)}><Icon className="h-3 w-3" aria-hidden="true" /></span>{GRID_LABEL[s]}</li>;
        })}
      </ul>
    </div>
  );
}
