'use client';

import { useMemo, useState } from 'react';
import { DataList, type ListRow } from '@/components/list/DataList';
import { DockLink } from '@/components/shell/dock-link';
import { useTaskPanel } from '@/components/tasks/use-task-panel';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { Pill } from '@/components/ui/pill';
import { ServiceTile } from '@/components/ui/service-tile';
import { STATUS_LABEL, type ClientRow, type StatusKey } from '@/lib/services/compliance-overview';
import type { ListColumn, ListStart } from '@/lib/services/list-layout';

const STATUS_PILL: Record<StatusKey, string> = {
  done: 'tff-pill-good',
  overdue: 'tff-pill-bad',
  waiting: 'tff-pill-warn',
  in_progress: 'tff-pill-accent',
  not_started: 'tff-pill-mute',
  missing: 'tff-pill-info',
};
const NOUN = { one: 'filing', many: 'filings' };
const START: ListStart = {};
const COLUMNS: ListColumn[] = [
  { id: 'client', label: 'Client', kind: 'text', width: 220, fixed: true, grow: true },
  { id: 'filing', label: 'Filing', kind: 'text', width: 200, grow: true },
  { id: 'due', label: 'Due', kind: 'date', width: 110 },
  { id: 'status', label: 'Status', kind: 'choice', width: 140, options: (['overdue', 'missing', 'waiting', 'in_progress', 'not_started', 'done'] as const).map((s) => ({ value: s, label: STATUS_LABEL[s] })) },
  { id: 'owner', label: 'Owner', kind: 'text', width: 170 },
  { id: 'completed', label: 'Completed', kind: 'date', width: 110 },
];
type Row = ListRow & { row: ClientRow };

/** Every client and filing of the period. A row opens its task beside the list. */
export function OverviewList({ rows: source, empty }: { rows: ClientRow[]; empty: string }) {
  const rows = useMemo(() => source.map((r): Row => ({
    id: r.key, row: r,
    values: { client: r.client_name, filing: r.filing_name, due: r.due_date, status: r.status, owner: r.assignee_name, completed: r.completed_date?.slice(0, 10) ?? null },
  })), [source]);
  const [order, setOrder] = useState<string[]>([]);
  const taskOf = useMemo(() => new Map(source.map((r) => [r.key, r.task_id])), [source]);
  const { openId, openRow } = useTaskPanel(useMemo(() => order.flatMap((k) => { const id = taskOf.get(k); return id ? [{ id }] : []; }), [order, taskOf]));
  return (
    <DataList<Row> id="compliance-overview" label="Compliance" noun={NOUN} columns={COLUMNS} rows={rows} start={START} search="Search client or filing" empty={empty} fileName="compliance"
      onOrder={setOrder} openId={openId ? source.find((r) => r.task_id === openId)?.key ?? null : null}
      onRow={(e, { row }) => { if (row.task_id) openRow(e, row.task_id); }}
      cell={({ row: r }, id) => (id === 'client' ? (r.task_id
        ? <DockLink item={{ type: 'task', id: r.task_id }} href={`/admin/tasks/${r.task_id}`} className="block truncate font-medium text-slate-900 hover:text-teal-700">{r.client_name}</DockLink>
        : <span className="block truncate font-medium text-slate-900">{r.client_name}</span>)
        : id === 'filing' ? <span className="flex min-w-0 items-center gap-2"><ServiceTile name={r.filing_name} size="sm" /><span className="truncate">{r.filing_name}</span></span>
        : id === 'status' ? <Pill className={STATUS_PILL[r.status]}>{STATUS_LABEL[r.status]}</Pill>
        : id === 'owner' ? (r.assignee_name ? <span className="flex min-w-0 items-center gap-2"><InitialsAvatar name={r.assignee_name} /><span className="truncate">{r.assignee_name}</span></span> : <span className="text-slate-400">Unassigned</span>)
        : undefined)} />
  );
}
