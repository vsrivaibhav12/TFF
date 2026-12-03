'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { selectCls } from '@/components/payroll/styles';
import { fixAttendanceAction } from '@/lib/actions/payroll';

export interface FixRow {
  date: string;
  /** Short label for the day, e.g. "Mon". */
  weekday: string;
  /** Why this is not an ordinary working day: Sunday, a named holiday or approved leave. */
  tag: string;
  status: string;
  checkIn: string;
  checkOut: string;
  reason: string;
  manual: boolean;
  /** What needs attention, in words. Empty when nothing does. */
  flag: string;
}

const STATUSES = [{ v: '', l: 'No record' }, { v: 'present', l: 'Present' }, { v: 'work_from_home', l: 'Work from home' }, { v: 'half_day', l: 'Half day (half present, half leave)' }, { v: 'leave', l: 'Leave' }, { v: 'absent', l: 'Absent' }];

function plusHours(hhmm: string, hours: number): string {
  const [h, m] = hhmm.split(':').map(Number);
  const total = Math.min(23 * 60 + 59, Math.round(h * 60 + m + hours * 60));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function Row({ row, userId, hoursPerDay }: { row: FixRow; userId: string; hoursPerDay: number }) {
  const router = useRouter();
  const [status, setStatus] = React.useState(row.status);
  const [inT, setIn] = React.useState(row.checkIn);
  const [outT, setOut] = React.useState(row.checkOut);
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const dirty = status !== row.status || inT !== row.checkIn || outT !== row.checkOut;
  const times = status === 'present' || status === 'work_from_home' || status === 'half_day';

  function useExpected() {
    if (!inT) { toast.error('Enter the check-in time first'); return; }
    setOut(plusHours(inT, hoursPerDay));
    if (!reason) setReason('Missing check-out: expected hours used');
  }
  async function save() {
    if (!status) { toast.error('Choose a status'); return; }
    setBusy(true);
    const r = await fixAttendanceAction({ userId, date: row.date, status, checkIn: times && inT ? inT : null, checkOut: times && outT ? outT : null, reason });
    setBusy(false);
    if (!r.success) { toast.error(r.error); return; }
    toast.success('Attendance corrected');
    setReason('');
    router.refresh();
  }

  return (
    <tr className={row.flag ? 'bg-amber-50/60' : row.tag && !row.status ? 'bg-slate-50/60' : 'hover:bg-slate-50/50'}>
      <td className="px-3 py-2 align-top"><span className="font-medium tabular-nums text-slate-900">{row.date.slice(8)}</span> <span className="text-xs text-slate-500">{row.weekday}</span>
        {row.tag && <div className="text-xs text-slate-500">{row.tag}</div>}
        {row.flag && <div className="text-xs font-medium text-amber-700">{row.flag}</div>}
        {row.manual && <div className="text-xs text-slate-400">Corrected{row.reason ? `: ${row.reason}` : ''}</div>}
      </td>
      <td className="px-3 py-2"><select value={status} onChange={(e) => setStatus(e.target.value)} aria-label={`Status on ${row.date}`} className={selectCls}>{STATUSES.map((s) => <option key={s.v} value={s.v} disabled={s.v === '' && !row.status}>{s.l}</option>)}</select></td>
      <td className="px-3 py-2"><Input type="time" value={inT} onChange={(e) => setIn(e.target.value)} disabled={!times} aria-label={`Check-in on ${row.date}`} className="w-28" /></td>
      <td className="px-3 py-2">
        <div className="flex items-center gap-1">
          <Input type="time" value={outT} onChange={(e) => setOut(e.target.value)} disabled={!times} aria-label={`Check-out on ${row.date}`} className="w-28" />
          {times && inT && !outT && <Button type="button" variant="teal" size="sm" onClick={useExpected}>Use {hoursPerDay} h</Button>}
        </div>
      </td>
      <td className="px-3 py-2">{dirty && <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required)" maxLength={300} aria-label={`Reason for ${row.date}`} className="min-w-[14rem]" />}</td>
      <td className="px-3 py-2 text-right">{dirty && <Button type="button" size="sm" onClick={save} disabled={busy}>{busy ? 'Saving' : 'Save'}</Button>}</td>
    </tr>
  );
}

export function AttendanceFixer({ userId, hoursPerDay, rows }: { userId: string; hoursPerDay: number; rows: FixRow[] }) {
  return (
    <div className="tff-card overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="border-b border-slate-200 bg-slate-50/50 text-left">
          <th className="px-3 py-3 font-medium text-slate-700">Day</th><th className="px-3 py-3 font-medium text-slate-700">Status</th><th className="px-3 py-3 font-medium text-slate-700">In</th><th className="px-3 py-3 font-medium text-slate-700">Out</th><th className="px-3 py-3 font-medium text-slate-700">Reason</th><th className="px-3 py-3" />
        </tr></thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => <Row key={`${r.date}-${r.status}-${r.checkIn}-${r.checkOut}`} row={r} userId={userId} hoursPerDay={hoursPerDay} />)}
        </tbody>
      </table>
    </div>
  );
}
