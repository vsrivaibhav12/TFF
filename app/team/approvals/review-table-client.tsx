'use client';

import { useMemo, useState } from 'react';
import { DataList, type ListRow } from '@/components/list/DataList';
import { FullText } from '@/components/list/FullText';
import type { ListColumn, ListStart } from '@/lib/services/list-layout';
import { Badge } from '@/components/ui/badge';
import ReviewLeave from '../leave/review-leave';
import ReviewPermission from '../attendance/review-permission';
import BulkActionsBar from '@/components/sophistication/bulk-actions-bar';
import { reviewLeaveAction } from '@/lib/actions/leave';
import { reviewPermissionAction } from '@/lib/actions/permission';
import { Check, X } from 'lucide-react';

interface ReviewTableProps {
  items: any[];
  type: 'leave' | 'permission';
}

type Row = ListRow & { item: any };
const NOUN = { one: 'request', many: 'requests' };
const START: ListStart = { density: 'comfortable' };
const MEMBER: ListColumn = { id: 'member', label: 'Member', kind: 'text', width: 170, fixed: true, grow: true };
const REASON: ListColumn = { id: 'reason', label: 'Reason', kind: 'text', width: 220, grow: true };
const COLUMNS: Record<ReviewTableProps['type'], ListColumn[]> = {
  leave: [MEMBER, { id: 'type', label: 'Type', kind: 'text', width: 110 }, { id: 'from', label: 'From', kind: 'date', width: 110 }, { id: 'to', label: 'To', kind: 'date', width: 110 }, { id: 'days', label: 'Days', kind: 'amount', width: 80 }, REASON],
  permission: [MEMBER, { id: 'from', label: 'Date', kind: 'date', width: 110 }, { id: 'time', label: 'Time', kind: 'text', width: 150 }, REASON],
};

export default function ReviewTableClient({ items, type }: ReviewTableProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const handleBulkApprove = async (ids: string[]) => {
    let success = 0;
    let failed = 0;
    for (const id of ids) {
      const fn = type === 'leave' ? reviewLeaveAction : reviewPermissionAction;
      const res = await fn({ id, approve: true } as any);
      if (res.success) success++;
      else failed++;
    }
    return { success, failed };
  };

  const handleBulkReject = async (ids: string[]) => {
    let success = 0;
    let failed = 0;
    for (const id of ids) {
      const fn = type === 'leave' ? reviewLeaveAction : reviewPermissionAction;
      const res = await fn({ id, approve: false } as any);
      if (res.success) success++;
      else failed++;
    }
    return { success, failed };
  };

  const rows = useMemo(() => items.map((r): Row => ({
    id: r.id, item: r,
    values: { member: r.users_profile?.full_name ?? null, type: r.leave_type ?? null, from: r.from_date ?? r.request_date, to: r.to_date ?? null, days: r.half_day ? 0.5 : r.number_of_days ?? null, time: r.from_time ?? null, reason: r.reason ?? null },
    actions: type === 'leave' ? <ReviewLeave id={r.id} /> : <ReviewPermission id={r.id} />,
  })), [items, type]);

  return (
    <div className="space-y-4">
      <BulkActionsBar
        ids={Array.from(selectedIds)}
        onClear={() => setSelectedIds(new Set())}
        actions={[
          {
            type: 'button',
            label: 'Approve',
            icon: Check,
            variant: 'default',
            onApply: handleBulkApprove,
          },
          {
            type: 'button',
            label: 'Reject',
            icon: X,
            variant: 'danger',
            onApply: handleBulkReject,
          }
        ]}
      />
      <DataList<Row> id={`approvals-${type}`} label={type === 'leave' ? 'Leave requests' : 'Permission requests'} noun={NOUN} columns={COLUMNS[type]} rows={rows} start={START} actionsWidth={210}
        selected={selectedIds} onSelect={setSelectedIds}
        cell={({ item: r }, col) => (col === 'type' ? <Badge variant="outline" className="capitalize">{r.leave_type}</Badge> : col === 'time' ? `${r.from_time ?? '—'} to ${r.to_time ?? '—'}` : col === 'reason' ? <FullText text={r.reason} /> : undefined)} />
    </div>
  );
}
