import { Pill } from '@/components/ui/pill';
import Link from 'next/link';
import { DateTile } from '@/components/ui/date-tile';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import type { ClientRollup } from '@/lib/services/billing-view';
import { cn, formatCurrencyINR, formatTimeIST } from '@/lib/utils';

/** Filings falling due soon: a date block, what is due, how many are done, and one status chip. */
export function DeadlineProgress({
  rows,
  href,
}: {
  rows: Array<{ key: string; name: string; period: string; due_date: string; filed: number; total: number; overdue: number }>;
  href: string;
}) {
  return (
    <section className="tff-card" data-testid="deadline-progress">
      <div className="flex items-center justify-between px-5 py-4 border-b border-[#E8EAEE]">
        <h3 className="tff-section-title">Next deadlines</h3>
        <span className="text-xs text-slate-500">Next 14 days</span>
      </div>
      {rows.length === 0 ? (
        <p className="px-5 py-6 text-sm text-slate-500">No compliance tasks fall due in the next 14 days.</p>
      ) : (
        <ul>
          {rows.map((r) => {
            const open = r.total - r.filed;
            return (
              <li key={r.key} className="flex items-center gap-3 tff-row px-5 py-3">
                <DateTile iso={r.due_date} soon={open > 0} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-slate-900">{r.name}{r.period ? ` · ${r.period}` : ''}</div>
                  <div className="text-xs text-slate-500 tabular-nums">{r.filed} of {r.total} done</div>
                </div>
                {open === 0 ? (
                  <Pill tone="good">Complete</Pill>
                ) : r.overdue > 0 ? (
                  <Pill tone="bad">{r.overdue} stuck</Pill>
                ) : (
                  <Pill tone="warn">{open} open</Pill>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="px-5 py-3 border-t border-[#E8EAEE]">
        <Link href={href} className="text-xs font-medium text-teal-700 hover:underline">Open compliance</Link>
      </div>
    </section>
  );
}

/** The clients who owe the most, with how long the oldest bill is overdue. */
export function LargestDues({ rows, total, base }: { rows: ClientRollup[]; total: number; base: string }) {
  return (
    <section className="tff-card">
      <div className="tff-card-head">
        <h3 className="tff-section-title">Largest dues</h3>
        <span className="text-xs tabular-nums text-slate-500">{formatCurrencyINR(total)} in all</span>
      </div>
      {rows.length === 0 ? <p className="px-5 py-6 text-sm text-slate-500">No client owes anything.</p> : (
        <ul>
          {rows.map((r) => (
            <li key={r.clientId}>
              <Link href={`${base}/billing?client=${r.clientId}`} className="tff-row flex items-center gap-3 px-5 py-2.5 hover:text-teal-700">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{r.clientName}</span>
                  <span className="block text-xs text-slate-500">{r.bills} {r.bills === 1 ? 'bill' : 'bills'}{r.oldestOverdueDays > 0 && `, oldest ${r.oldestOverdueDays} days overdue`}</span>
                </span>
                <span className="text-sm font-medium tabular-nums text-slate-900">{formatCurrencyINR(r.open)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="border-t border-[#E8EAEE] px-5 py-3"><Link href={`${base}/billing`} className="text-xs font-medium text-teal-700 hover:underline">Open billing</Link></div>
    </section>
  );
}

const STATUS_WORD: Record<string, string> = { present: 'Present', leave: 'On leave', absent: 'Absent', work_from_home: 'From home' };

/** Who is in today and since when. */
export function TeamToday({ people, href }: { people: Array<{ id: string; name: string; status: string | null; in: string | null; out: string | null }>; href: string }) {
  const rank = (p: { status: string | null; in: string | null }) => (p.in ? 0 : p.status ? 1 : 2);
  return (
    <section className="tff-card">
      <div className="tff-card-head">
        <h3 className="tff-section-title">Team today</h3>
        <Link href={href} className="text-xs font-medium text-teal-700 hover:underline">Open attendance</Link>
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-x-4 px-5 py-2.5">
        {[...people].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)).map((p) => (
          <li key={p.id} className="flex items-center gap-2.5 py-1.5">
            <InitialsAvatar name={p.name} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-slate-900">{p.name}</span>
              <span className={cn('block text-xs', p.status ? 'text-slate-500' : 'text-amber-700')}>{p.out ? `Left ${formatTimeIST(p.out)}` : p.in ? `In since ${formatTimeIST(p.in)}` : p.status ? STATUS_WORD[p.status] ?? p.status.replace(/_/g, ' ') : 'Not marked'}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export type WorkloadRowView = { user_id: string; name: string; open: number; overdue: number; dueSoon: number; onTrack: number; aboveAverage: boolean };

/** Open tasks per person as a small table: open, overdue and due this week, with no bars. */
export function WorkloadBars({ rows, title = 'Team workload', tasksHref }: { rows: WorkloadRowView[]; title?: string; tasksHref: string }) {
  return (
    <section className="tff-card" data-testid="workload-bars">
      <div className="flex items-center justify-between px-5 py-4 border-b border-[#E8EAEE]">
        <h3 className="tff-section-title">{title}</h3>
        <span className="text-xs text-slate-500">Open · due this week · overdue</span>
      </div>
      {rows.length === 0 ? (
        <p className="px-5 py-6 text-sm text-slate-500">No open tasks are assigned.</p>
      ) : (
        <ul>
          {rows.slice(0, 8).map((r) => (
            <li key={r.user_id} className="flex items-center gap-3 tff-row px-5 py-2.5">
              <InitialsAvatar name={r.name} />
              <Link href={`${tasksHref}?assigned=${r.user_id}`} className="min-w-0 flex-1 truncate text-sm font-medium text-slate-900 hover:text-teal-700">
                {r.name}
                {r.aboveAverage && <span className="ml-2 text-xs font-normal text-slate-500">above average</span>}
              </Link>
              <span className="w-8 text-right text-sm tabular-nums text-slate-900">{r.open}</span>
              <span className={cn('tff-pill w-10 justify-center', r.dueSoon > 0 ? 'tff-pill-warn' : 'tff-pill-mute')}>{r.dueSoon}</span>
              <span className={cn('tff-pill w-10 justify-center', r.overdue > 0 ? 'tff-pill-bad' : 'tff-pill-good')}>{r.overdue}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Tasks falling due on each of the next few days. */
export function WeekStrip({ days, href }: { days: Array<{ date: string; weekday: string; count: number }>; href: string }) {
  // The base link may already carry a query (for example the person's own tasks).
  const joiner = href.includes('?') ? '&' : '?';
  const dayHref = (date: string) => href + joiner + 'due_from=' + date + '&due_to=' + date;
  return (
    <section className="tff-card p-4 space-y-3" data-testid="week-strip">
      <div className="flex items-center justify-between">
        <h3 className="tff-section-title">My week</h3>
        <span className="text-xs text-slate-500">Tasks by due date</span>
      </div>
      <div className="flex gap-2">
        {days.map((d, i) => (
          <Link
            key={d.date}
            href={dayHref(d.date)}
            className={cn('flex-1 rounded-lg bg-slate-50 px-1 py-2 text-center text-xs text-slate-500 hover:bg-slate-100', i === 0 && 'ring-1 ring-teal-600')}
          >
            <div className="text-lg font-medium text-slate-900 tabular-nums leading-tight">{d.count}</div>
            {d.weekday}
          </Link>
        ))}
      </div>
    </section>
  );
}

function daysSince(iso: string | null, todayIso: string): number | null {
  if (!iso) return null;
  return Math.max(0, Math.round((Date.parse(`${todayIso}T00:00:00Z`) - Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)) / 86_400_000));
}

/** This person's tasks waiting on a client, with how long they have waited. */
export function WaitingList({ tasks, todayIso, href }: { tasks: Array<{ id: string; title: string; updated_at: string | null; client_name: string | null }>; todayIso: string; href: string }) {
  return (
    <section className="tff-card p-4 space-y-2" data-testid="waiting-list">
      <div className="flex items-center justify-between">
        <h3 className="tff-section-title">Waiting on client</h3>
        <span className="text-xs text-slate-500">Days since last update</span>
      </div>
      {tasks.length === 0 ? (
        <p className="text-sm text-slate-500">Nothing is waiting on a client.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {tasks.map((t) => {
            const d = daysSince(t.updated_at, todayIso);
            return (
              <li key={t.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0">
                  <span className="block truncate text-slate-900">{t.title}</span>
                  {t.client_name && <span className="block truncate text-xs text-slate-500">{t.client_name}</span>}
                </span>
                <span className={cn('tff-pill', d !== null && d >= 8 ? 'tff-pill-bad' : d !== null && d >= 4 ? 'tff-pill-warn' : 'tff-pill-mute')}>
                  {d === null ? 'No date' : `${d} day${d === 1 ? '' : 's'}`}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <Link href={href} className="text-xs text-teal-700 hover:underline font-medium">See all</Link>
    </section>
  );
}
