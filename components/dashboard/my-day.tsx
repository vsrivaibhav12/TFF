'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowRight, Check, IndianRupee, Play } from 'lucide-react';
import { ServiceTile } from '@/components/ui/service-tile';
import { Button } from '@/components/ui/button';
import { QuickBillActions } from '@/components/billing/QuickBillActions';
import { transitionTaskAction } from '@/lib/actions/tasks';
import type { MyDay as Day, MyDayBill, MyDayTask } from '@/lib/services/my-day';
import { displayTaskName, formatCurrencyINR } from '@/lib/utils';

/** One list of what this person should act on today, each with its next step as a button. */
export function MyDay({ day, base, canManageBills }: { day: Day; base: '/admin' | '/team'; canManageBills: boolean }) {
  const { bills, tasks, approvals, toCheck, unheld, stages } = day;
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
      {tasks.length > 0 && (
        <Group title="Tasks" shown={tasks.length} count={day.taskCount} href={`${base}/tasks?assigned=${day.userId}`}>
          {tasks.map((t) => <TaskRow key={t.id} t={t} base={base} />)}
        </Group>
      )}
      {bills.length > 0 && (
        <Group title="Bill follow-ups" shown={bills.length} count={day.billCount} href={`${base}/billing?tab=followups`}>
          {bills.map((b) => <BillRow key={`${b.ledgerGuid}~${b.reference}`} b={b} base={base} canManage={canManageBills} />)}
        </Group>
      )}
      {unheld > 0 && (
        <Link href={`${base}/billing?tab=followups&assignee=none`} className="mt-2 flex items-center justify-between gap-3 rounded-xl bg-[#F6F7F9] px-3.5 py-2.5 text-sm text-slate-700 hover:bg-slate-100">
          {unheld} bill {unheld === 1 ? 'follow-up' : 'follow-ups'} due with nobody assigned <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      )}
      </div>
    </section>
  );
}

function Group({ title, shown, count, href, children }: { title: string; shown: number; count: number; href: string; children: React.ReactNode }) {
  return (
    <div className="pt-2">
      <div className="flex items-baseline justify-between text-xs text-slate-500">
        <h4 className="font-medium">{title}</h4>
        <Link href={href} className="font-medium text-teal-700 hover:underline">{count > shown ? `See all ${count}` : 'Open list'}</Link>
      </div>
      <ul className="divide-y divide-slate-100">{children}</ul>
    </div>
  );
}

const ROW = 'flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2.5';

function TaskRow({ t, base }: { t: MyDayTask; base: string }) {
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
        <span className="block truncate text-xs text-slate-500">{t.client}{t.client && ' · '}<span className={t.late ? 'font-medium text-red-600' : ''}>{t.when}</span>{t.stuck && <span className="font-medium text-indigo-700"> · Stuck</span>}</span>
      </Link>
      {/* A stuck task needs its reason dealt with first, so it opens instead of moving on. */}
      {t.stuck ? <Button size="sm" variant="outline" className="h-8 text-xs md:h-7" asChild><Link href={`${base}/tasks/${t.id}`} aria-label={`Open ${displayTaskName(t)}`}>Open</Link></Button> : <Button size="sm" variant="outline" className="h-8 text-xs md:h-7" disabled={saving || refreshing} onClick={() => void move()} aria-label={`${next === 'completed' ? 'Complete' : 'Start'} ${displayTaskName(t)}`}>
        {next === 'completed' ? <><Check className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Complete</> : <><Play className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Start</>}
      </Button>}
    </li>
  );
}

function BillRow({ b, base, canManage }: { b: MyDayBill; base: string; canManage: boolean }) {
  const href = `${base}/billing?tab=followups&bill=${encodeURIComponent(`${b.ledgerGuid}~${b.reference}`)}`;
  return (
    <li className={ROW}>
      <span className="tff-icon tff-pill-warn"><IndianRupee aria-hidden="true" /></span>
      <Link href={href} className="min-w-0 flex-1 basis-48 hover:text-teal-700">
        <span className="block truncate text-sm font-medium">{b.clientName}</span>
        <span className="block truncate text-xs text-slate-500">{b.reference} · {formatCurrencyINR(b.openAmount)} · <span className={b.late ? 'font-medium text-red-600' : ''}>{b.when}</span></span>
      </Link>
      {canManage && <QuickBillActions ledgerGuid={b.ledgerGuid} reference={b.reference} sent={b.sent} paymentHref={`${href}&act=payment`} />}
    </li>
  );
}
