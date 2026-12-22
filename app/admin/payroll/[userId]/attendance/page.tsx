import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import * as repo from '@/lib/repositories/payroll';
import { expand, monthDates } from '@/lib/services/payroll-inputs';
import { lastFullMonth, monthLabel, shiftMonth } from '@/lib/services/payroll-sheet';
import { monthSchema } from '@/lib/validation/payroll';
import { todayIST } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { PayrollNav } from '@/components/payroll/PayrollNav';
import { AttendanceFixer, type FixRow } from '@/components/payroll/AttendanceFixer';

export const dynamic = 'force-dynamic';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const hhmm = (ts: string | null) => (ts ? new Date(ts).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }) : '');

export default async function PayrollAttendancePage({ params: paramsPromise, searchParams: searchParamsPromise }: { params: Promise<{ userId: string }>; searchParams: Promise<{ month?: string }> }) {
  const params = await paramsPromise;
  const searchParams = await searchParamsPromise;
  const me = await requireRole('admin');
  if (me.is_prime_admin !== true) notFound();

  const today = todayIST();
  const parsed = monthSchema.safeParse(searchParams.month);
  const month = parsed.success ? parsed.data : lastFullMonth(today);

  const [people, profile, settings, records, data, run] = await Promise.all([
    repo.listPeople(), repo.loadProfile(params.userId), repo.loadSettings(), repo.loadPersonAttendance(params.userId, month), repo.loadMonthData(month), repo.loadRun(params.userId, month),
  ]);
  const person = people.find((p) => p.id === params.userId);
  if (!person) notFound();

  const hoursPerDay = profile?.hoursPerDay ?? 8;
  const holidayByDate = new Map(settings.holidays.map((h) => [h.date, h.name]));
  const offDays = new Set([0, ...settings.weeklyOffs]);
  const leaveDates = new Set((data.leaves.get(person.id) ?? []).flatMap((l) => expand(l.from, l.to)));
  const byDate = new Map(records.map((r) => [r.date, r]));

  const rows: FixRow[] = monthDates(month).filter((d) => d < today).map((date) => {
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    const rec = byDate.get(date);
    const onLeave = leaveDates.has(date);
    const tag = dow === 0 ? 'Sunday: paid holiday' : holidayByDate.has(date) ? `${holidayByDate.get(date)}: paid holiday` : offDays.has(dow) ? 'Weekly off' : onLeave ? 'Approved leave' : '';
    let flag = '';
    if (rec && (rec.status === 'present' || rec.status === 'work_from_home' || rec.status === 'half_day') && rec.checkIn && !rec.checkOut) flag = 'No check-out: counts as a full day';
    else if (!rec && !tag) flag = 'No record: counts as absent';
    return { date, weekday: WEEKDAYS[dow], tag, status: rec?.status ?? '', checkIn: hhmm(rec?.checkIn ?? null), checkOut: hhmm(rec?.checkOut ?? null), reason: rec?.reason ?? '', manual: !!rec?.manual, flag };
  });
  const flagged = rows.filter((r) => r.flag).length;
  const href = (m: string) => `/admin/payroll/${person.id}/attendance?month=${m}`;

  return (
    <div className="space-y-4">
      <PayrollNav current="person" month={month} back={{ href: `/admin/payroll/${person.id}?month=${month}`, label: 'Back to payslip' }} />
      <PageHeader
        title={`Attendance: ${person.name}`}
        subtitle="Fix a missing check-out or a wrong mark. Every change needs a reason and is recorded."
        actions={
          <div className="flex items-center gap-2">
            <Link href={href(shiftMonth(month, -1))} aria-label="Previous month" className="rounded-[10px] border border-[#DCDFE5] bg-white p-1.5 hover:bg-slate-50"><ChevronLeft className="h-4 w-4" /></Link>
            <span className="min-w-[8.5rem] text-center text-sm font-medium text-slate-900">{monthLabel(month)}</span>
            <Link href={href(shiftMonth(month, 1))} aria-label="Next month" className="rounded-[10px] border border-[#DCDFE5] bg-white p-1.5 hover:bg-slate-50"><ChevronRight className="h-4 w-4" /></Link>
          </div>
        }
      />
      {run && <p className="tff-note tff-pill-warn">This month is finalised. Changes here do not alter the saved payslip. Reopen the month to work it out again.</p>}
      <p className="text-sm text-slate-600">{flagged === 0 ? 'Nothing needs attention this month.' : `${flagged} day${flagged === 1 ? '' : 's'} need${flagged === 1 ? 's' : ''} attention.`} Only days before today can be corrected.</p>
      <AttendanceFixer userId={person.id} hoursPerDay={hoursPerDay} rows={rows} />
    </div>
  );
}
