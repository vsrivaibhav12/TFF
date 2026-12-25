"use client";

import { useMemo, useState, useTransition } from "react";
import { formatTimeIST } from '@/lib/utils';
import { useRouter } from "next/navigation";
import { DataList, type ListRow } from '@/components/list/DataList';
import type { ListColumn, ListStart } from '@/lib/services/list-layout';
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { Badge } from "@/components/ui/badge";
import { overrideAttendanceAction, upsertAttendanceAction } from "@/lib/actions/attendance";
import { toast } from "sonner";
import { CalendarDays } from "lucide-react";

interface Props {
  date: string;
  teamUsers: any[];
  logs: Map<string, any>;
  currentUserId: string;
  readOnly?: boolean;
  basePath?: string;
}

const selfStatusLabels: Record<string, string> = {
  present: "Present",
  absent: "Absent",
  leave: "Leave",
  work_from_home: "Work from home",
};

const overrideStatusLabels: Record<string, string> = {
  present: "Present",
  leave: "Leave",
};

const statusBadge: Record<string, 'success' | 'danger' | 'warning' | 'info'> = {
  present: 'success',
  absent: 'danger',
  leave: 'warning',
  work_from_home: 'info',
};

type RosterRow = ListRow & { user: any; log: any };
const statusText = (log: any): string => (log ? selfStatusLabels[log.status] ?? log.status : 'Not marked');
const START: ListStart = { density: 'comfortable' };
const COLUMNS: ListColumn[] = [
  { id: 'name', label: 'Staff member', kind: 'text', width: 220, fixed: true, grow: true, group: false },
  { id: 'status', label: 'Status', kind: 'text', width: 150 },
  { id: 'in', label: 'In', kind: 'text', width: 100 },
  { id: 'out', label: 'Out', kind: 'text', width: 100 },
  { id: 'action', label: 'Action', kind: 'action', width: 350, plain: true, fixed: true },
];

/** Self-marking uses upsert (no reason). Override for others requires reason. */
export default function AdminAttendanceRoster({ date, teamUsers, logs, currentUserId, readOnly = false, basePath = '/admin/attendance' }: Props) {
  const router = useRouter();
  const [selectedDate, setSelectedDate] = useState(date);
  const [pending, startTransition] = useTransition();
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [status, setStatus] = useState("present");
  const [reason, setReason] = useState("");

  function openEdit(userId: string, log: any) {
    setEditingUserId(userId);
    setStatus(log?.status ?? "present");
    setReason(log?.override_reason ?? "");
  }

  function save(userId: string) {
    const isSelf = userId === currentUserId;
    if (!isSelf && !reason.trim()) {
      toast.error("Override reason is required");
      return;
    }
    startTransition(async () => {
      let r;
      if (isSelf) {
        r = await upsertAttendanceAction({
          attendance_date: selectedDate,
          status: status as any,
        });
      } else {
        r = await overrideAttendanceAction({
          user_id: userId,
          attendance_date: selectedDate,
          status: status as any,
          override_reason: reason.trim(),
        });
      }
      if (!r.success) { toast.error(r.error); return; }
      toast.success(isSelf ? "Attendance recorded" : "Attendance marked");
      setEditingUserId(null);
      setReason("");
      router.refresh();
    });
  }

  const rows = useMemo(() => teamUsers.map((u): RosterRow => {
    const log = logs.get(u.id);
    return { id: u.id, user: u, log, values: { name: u.full_name ?? u.email, status: statusText(log), in: log?.check_in_time ? formatTimeIST(log.check_in_time) : null, out: log?.check_out_time ? formatTimeIST(log.check_out_time) : null }, sorts: { in: log?.check_in_time ?? null, out: log?.check_out_time ?? null } };
  }), [teamUsers, logs]);
  const isEditing = (userId: string) => editingUserId === userId;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <CalendarDays className="h-4 w-4 text-slate-500" />
        <Input
          type="date"
          value={selectedDate}
          onChange={(e) => {
            setSelectedDate(e.target.value);
            router.push(`${basePath}?date=${e.target.value}`);
          }}
          className="w-auto"
        />
        <span className="text-sm text-slate-500">
          {new Date(selectedDate).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        </span>
      </div>

      <DataList<RosterRow> id="attendance-roster" label="Attendance" noun={{ one: 'person', many: 'people' }} columns={COLUMNS} rows={rows} start={START} fileName={`attendance-${selectedDate}`}
        cell={({ user: u, log }, col) => {
          const isSelf = u.id === currentUserId;
          const editing = isEditing(u.id);
          if (col === 'name') return <span className="flex items-center gap-2"><InitialsAvatar name={u.full_name ?? u.email} /><span className="truncate font-medium text-slate-900">{u.full_name ?? u.email}</span>{isSelf && <Badge variant="outline" className="py-0 text-xs">You</Badge>}</span>;
          if (col === 'status') return editing ? (
            <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status" className="rounded-md border border-slate-200 bg-white px-2 py-1 text-sm">{Object.entries(isSelf ? selfStatusLabels : overrideStatusLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          ) : <Badge variant={log ? statusBadge[log.status] ?? 'default' : 'default'}>{statusText(log)}</Badge>;
          if (col !== 'action' || readOnly) return undefined;
          return editing ? (
            <span className="flex items-center gap-2">
              {!isSelf && <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required)" aria-label="Reason" className="h-8 w-44 text-xs" />}
              <Button size="sm" onClick={() => save(u.id)} disabled={pending}>Save</Button>
              <Button variant="ghost" size="sm" onClick={() => setEditingUserId(null)}>Cancel</Button>
            </span>
          ) : <Button variant="outline" size="sm" onClick={() => openEdit(u.id, log)}>{log ? 'Edit' : 'Mark'}</Button>;
        }} />
    </div>
  );
}
