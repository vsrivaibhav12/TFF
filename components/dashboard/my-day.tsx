'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowRight, Check, ChevronRight, Clock, IndianRupee, PhoneCall, Play, Send } from 'lucide-react';
import { ServiceTile } from '@/components/ui/service-tile';
import { Button } from '@/components/ui/button';
import { QuickBillActions } from '@/components/billing/QuickBillActions';
import { transitionTaskAction } from '@/lib/actions/tasks';
import { useLogBills } from '@/components/billing/use-log-bills';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import type { MyDay as Day, MyDayBill, MyDayClient, MyDayTask } from '@/lib/services/my-day';
import { cn, displayTaskName, formatCurrencyINR } from '@/lib/utils';

/** One list of what this person should act on today, each with its next step as a button. */
export function MyDay({ day, base, canManageBills }: { day: Day; base: '/admin' | '/team'; canManageBills: boolean }) {
  const { clients, pickUp, approvals, toCheck, unheld, stages } = day;
  const total = day.billCount + day.taskCount + approvals + toCheck + unheld + stages.reduce((n, s) => n + s.count, 0);
  return (
    <section aria-label="My day" className="tff-card">
      <div className="tff-card-head">
        <h3 className="tff-section-title">My day</h3>
        <span className={`tff-pill ${total === 0 ? 'tff-pill-good' : 'tff-pill-warn'}`}>{total === 0 ? 'Nothing waiting for you' : `${total} to act on`}</span>
      </div>
      <div className="px-5 py-3">
      {total === 0 && <p className="py-6 text-center text-sm text-slate-500">You are up to date. Work due today, bill follow-ups and approvals will show here.</p>}
      {approvals > 0 && (
        <Link href={`${base}/approvals`} className="mb-1 flex items-center justify-between gap-3 rounded-xl tff-pill-warn px-3.5 py-2.5 text-sm font-medium">
          {approvals} {approvals === 1 ? 'approval' : 'approvals'} waiting for you <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      )}
      {toCheck > 0 && (
        <Link href={`${base}/tasks?status=completed&verification=pending`} className="mb-1 flex items-center justify-between gap-3 rounded-xl tff-pill-warn px-3.5 py-2.5 text-sm font-medium">
          {toCheck} finished {toCheck === 1 ? 'task' : 'tasks'} to check <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      )}
      {stages.map((s) => (
        <Link key={s.stageId} href={`${base}/trackers?service=${s.subServiceId}&period=all&view=mine&stage=${s.stageId}`} className="mb-1 flex items-center justify-between gap-3 rounded-xl tff-pill-accent px-3.5 py-2.5 text-sm font-medium">
          {s.service}: {s.count} ready for you at {s.stage} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      ))}
      {clients.length > 0 && (
        <Group title="With you, client by client" more={day.clientCount - clients.length} links={[
          ...(day.taskCount > 0 ? [{ label: `${day.taskCount} ${day.taskCount === 1 ? 'task' : 'tasks'}`, href: `${base}/tasks?assigned=${day.userId}` }] : []),
          ...(day.billCount > 0 ? [{ label: `${day.billCount} ${day.billCount === 1 ? 'follow-up' : 'follow-ups'}`, href: `${base}/billing?tab=followups` }] : []),
        ]}>
          {clients.map((c) => <Client key={c.clientId ?? 'none'} c={c} base={base} canManage={canManageBills} open />)}
        </Group>
      )}
      {pickUp.length > 0 && (
        <Group title="Clients to pick up, nobody assigned" more={day.pickUpCount - pickUp.length} links={[{ label: `${unheld} ${unheld === 1 ? 'follow-up' : 'follow-ups'}`, href: `${base}/billing?tab=followups&assignee=none` }]}>
          {pickUp.map((c) => <Client key={c.clientId ?? 'none'} c={c} base={base} canManage={canManageBills} />)}
        </Group>
      )}
      </div>
    </section>
  );
}

function Group({ title, more, links, children }: { title: string; more: number; links: Array<{ label: string; href: string }>; children: React.ReactNode }) {
  return (
    <div className="pt-2">
      <div className="flex items-baseline justify-between gap-3 text-xs text-slate-500">
        <h4 className="font-medium">{title}</h4>
        <span className="flex gap-3">{links.map((l) => <Link key={l.href} href={l.href} className="font-medium text-teal-700 hover:underline">{l.label}</Link>)}</span>
      </div>
      <ul className="divide-y divide-slate-100">{children}</ul>
      {more > 0 && <Link href={links[0].href} className="inline-block pt-1 text-xs font-medium text-teal-700 hover:underline">See {more} more {more === 1 ? 'client' : 'clients'}</Link>}
    </div>
  );
}

/** One client: a single item shows by itself, several sit under the client's name with the bill updates for all of them. */
function Client({ c, base, canManage, open: startOpen = false }: { c: MyDayClient; base: string; canManage: boolean; open?: boolean }) {
  const [open, setOpen] = React.useState(startOpen);
  const { log, progress, busy } = useLogBills();
  const items = c.tasks.length + c.bills.length;
  if (items === 1) return c.tasks[0] ? <TaskRow t={c.tasks[0]} base={base} /> : <BillRow b={c.bills[0]} base={base} canManage={canManage} />;
  const list = <ul className="mb-2 ml-4 divide-y divide-slate-100 border-l border-[#E8EAEE] pl-4">{c.tasks.map((t) => <TaskRow key={t.id} t={t} base={base} inside />)}{c.bills.map((b) => <BillRow key={`${b.ledgerGuid}~${b.reference}`} b={b} base={base} canManage={canManage} inside />)}</ul>;
  const what = [c.tasks.length && `${c.tasks.length} ${c.tasks.length === 1 ? 'task' : 'tasks'}`, c.bills.length && `${c.bills.length} ${c.bills.length === 1 ? 'bill' : 'bills'}, ${formatCurrencyINR(c.open)}`].filter(Boolean).join(' and ');
  // Every bill already sent: the next step is a follow-up.
  const kinds = c.bills.every((b) => b.sent) ? (['followed_up', 'sent'] as const) : (['sent', 'followed_up'] as const);
  return (
    <li>
      <div className={ROW}>
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex min-w-0 flex-1 basis-48 items-center gap-3 rounded text-left hover:text-teal-700">
          <InitialsAvatar name={c.name} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-sm font-medium"><span className="truncate">{c.name}</span><ChevronRight className={cn('h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform', open && 'rotate-90')} aria-hidden="true" /></span>
            <span className="block truncate text-xs text-slate-500" aria-live="polite">{progress ?? what}{!progress && c.late && <span className="font-medium text-red-600"> · Late</span>}</span>
          </span>
        </button>
        {canManage && c.bills.length > 1 && kinds.map((k, i) => {
          const Icon = k === 'sent' ? Send : PhoneCall;
          const label = k === 'sent' ? 'Bills sent' : 'Followed up';
          return (
            <Button key={k} size="sm" variant={i === 0 ? 'teal' : 'ghost'} disabled={busy} onClick={() => void log(c.bills, k, c.name)} title={`${label}, all ${c.bills.length} bills`} aria-label={`${label}: all ${c.bills.length} bills of ${c.name}`} className={cn('h-8 gap-1.5 text-xs md:h-7', i > 0 && 'w-8 px-0 text-slate-500 md:w-7')}>
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />{i === 0 && label}
            </Button>
          );
        })}
        {c.clientId && <Button size="sm" variant="ghost" className="h-8 w-8 px-0 text-slate-500 md:h-7 md:w-7" asChild><Link href={`${base}/work-done?log=1&client=${c.clientId}`} aria-label={`Log time for ${c.name}`} title="Log time"><Clock className="h-3.5 w-3.5" aria-hidden="true" /></Link></Button>}
      </div>
      {open && list}
    </li>
  );
}

const ROW = 'flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2.5';

function TaskRow({ t, base, inside = false }: { t: MyDayTask; base: string; /** Under the client's name already. */ inside?: boolean }) {
  const router = useRouter();
  const [saving, setSaving] = React.useState(false);
  const [refreshing, startRefresh] = React.useTransition();
  const next = t.status === 'pending' ? 'in_progress' : 'completed';

  async function move() {
    setSaving(true);
    const r = await transitionTaskAction({ task_id: t.id, to_status: next }).catch(() => null);
    if (r?.success) toast.success(next === 'completed' ? 'Task completed' : 'Task started');
    else toast.error(r?.error ?? 'Could not save. Try again');
    setSaving(false);
    startRefresh(() => router.refresh());
  }

  return (
    <li className={ROW}>
      <ServiceTile name={t.sub_services?.name ?? t.title} />
      <Link href={`${base}/tasks/${t.id}`} className="min-w-0 flex-1 basis-48 hover:text-teal-700">
        <span className="block truncate text-sm font-medium">{displayTaskName(t)}</span>
        <span className="block truncate text-xs text-slate-500">{!inside && t.client && `${t.client} · `}<span className={t.late ? 'font-medium text-red-600' : ''}>{t.when}</span>{t.stuck && <span className="font-medium text-indigo-700"> · Stuck</span>}</span>
      </Link>
      {/* A stuck task needs its reason dealt with first, so it opens instead of moving on. */}
      {t.stuck ? <Button size="sm" variant="outline" className="h-8 text-xs md:h-7" asChild><Link href={`${base}/tasks/${t.id}`} aria-label={`Open ${displayTaskName(t)}`}>Open</Link></Button> : <Button size="sm" variant="outline" className="h-8 text-xs md:h-7" disabled={saving || refreshing} onClick={() => void move()} aria-label={`${next === 'completed' ? 'Complete' : 'Start'} ${displayTaskName(t)}`}>
        {next === 'completed' ? <><Check className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Complete</> : <><Play className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Start</>}
      </Button>}
    </li>
  );
}

function BillRow({ b, base, canManage, inside = false }: { b: MyDayBill; base: string; canManage: boolean; inside?: boolean }) {
  const href = `${base}/billing?tab=followups&bill=${encodeURIComponent(`${b.ledgerGuid}~${b.reference}`)}`;
  return (
    <li className={ROW}>
      <span className="tff-icon tff-pill-warn"><IndianRupee aria-hidden="true" /></span>
      <Link href={href} className="min-w-0 flex-1 basis-48 hover:text-teal-700">
        <span className="block truncate text-sm font-medium">{inside ? b.reference : b.clientName}</span>
        <span className="block truncate text-xs text-slate-500">{!inside && `${b.reference} · `}{formatCurrencyINR(b.openAmount)} · <span className={b.late ? 'font-medium text-red-600' : ''}>{b.when}</span></span>
      </Link>
      {canManage && <QuickBillActions ledgerGuid={b.ledgerGuid} reference={b.reference} sent={b.sent} paymentHref={`${href}&act=payment`} />}
    </li>
  );
}
