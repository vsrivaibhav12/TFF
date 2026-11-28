'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { assignCaseAction, closeCaseAction, logAttemptAction, openCaseAction } from '@/lib/actions/collections';
import type { ActionResult } from '@/lib/actions/result';
import { CHANNELS, CLOSED_REASONS, OUTCOMES, followUpState, promiseBroken, type CaseStatus } from '@/lib/services/collections-cases';
import { formatCurrencyINR, formatDateIST } from '@/lib/utils';

export interface PanelCase {
  id: string;
  status: CaseStatus;
  assignedTo: string | null;
  nextFollowUpDate: string | null;
  promiseDate: string | null;
  promiseAmount: number | null;
  amountAtOpen: number;
}

export interface PanelAttempt {
  id: string;
  performedByName: string | null;
  performedAt: string;
  channel: string;
  outcome: string;
  note: string | null;
  promiseDate: string | null;
  promiseAmount: number | null;
  nextFollowUpDate: string | null;
}

interface Props {
  clientId: string;
  owed: number;
  today: string;
  currentUserId: string;
  canManage: boolean;
  staff: Array<{ id: string; name: string }>;
  activeCase: PanelCase | null;
  attempts: PanelAttempt[];
}

const FIELD = 'h-9 w-full rounded-lg border border-zinc-200 bg-white px-2 text-sm';
const label = (list: Array<{ value: string; label: string }>, v: string) => list.find((x) => x.value === v)?.label ?? v;

const STATUS_LABEL: Record<CaseStatus, string> = { open: 'Open', promised: 'Promised', escalated: 'Escalated', closed: 'Closed' };

function useRun() {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  async function run(fn: () => Promise<ActionResult<unknown>>, done: string): Promise<boolean> {
    setPending(true);
    try {
      const r = await fn();
      if (r.success) toast.success(done); else toast.error(r.error);
      return r.success;
    } finally {
      setPending(false);
      router.refresh();
    }
  }
  return { run, pending };
}

export function CasePanel({ clientId, owed, today, currentUserId, canManage, staff, activeCase, attempts }: Props) {
  const { run, pending } = useRun();
  const [assignee, setAssignee] = React.useState(currentUserId);
  const [nextDate, setNextDate] = React.useState('');
  const [channel, setChannel] = React.useState('call');
  const [outcome, setOutcome] = React.useState('no_answer');
  const [note, setNote] = React.useState('');
  const [promiseDate, setPromiseDate] = React.useState('');
  const [promiseAmount, setPromiseAmount] = React.useState('');
  const [reason, setReason] = React.useState('paid');

  const staffName = (id: string | null) => staff.find((s) => s.id === id)?.name ?? 'Unassigned';

  if (!activeCase) {
    return (
      <section className="space-y-3 rounded-xl border border-zinc-200 p-4">
        <h2 className="text-sm font-medium text-zinc-900">Follow-up</h2>
        {!canManage ? (
          <p className="text-sm text-zinc-500">No follow-up case is open for this client.</p>
        ) : owed <= 0 ? (
          <p className="text-sm text-zinc-500">Nothing is owed, so there is nothing to follow up.</p>
        ) : (
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-xs text-zinc-500">Assign to
              <select className={FIELD} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <div className="space-y-1 text-xs text-zinc-500">
              <label htmlFor="case-first-date">First follow-up on</label>
              <Input id="case-first-date" type="date" value={nextDate} min={today} onChange={(e) => setNextDate(e.target.value)} />
            </div>
            <Button disabled={pending || !nextDate} onClick={() => run(() => openCaseAction({ clientId, assignedTo: assignee, nextFollowUpDate: nextDate }), 'Follow-up started')}>
              Start follow-up
            </Button>
          </div>
        )}
      </section>
    );
  }

  const due = followUpState(activeCase.nextFollowUpDate, today);
  const broken = promiseBroken({ status: activeCase.status, promiseDate: activeCase.promiseDate }, today);

  return (
    <section className="space-y-4 rounded-xl border border-zinc-200 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-medium text-zinc-900">Follow-up</h2>
        <Badge variant={activeCase.status === 'escalated' ? 'danger' : activeCase.status === 'promised' ? 'teal' : 'default'}>{STATUS_LABEL[activeCase.status]}</Badge>
        {due === 'overdue' && <Badge variant="danger">Follow-up overdue</Badge>}
        {due === 'today' && <Badge variant="warning">Follow up today</Badge>}
        {broken && <Badge variant="danger">Promise missed</Badge>}
      </div>

      <dl className="grid gap-3 text-sm sm:grid-cols-4">
        <div><dt className="text-xs text-zinc-500">Assigned to</dt><dd className="text-zinc-900">{staffName(activeCase.assignedTo)}</dd></div>
        <div><dt className="text-xs text-zinc-500">Next follow-up</dt><dd className="text-zinc-900">{activeCase.nextFollowUpDate ? formatDateIST(activeCase.nextFollowUpDate) : 'Not set'}</dd></div>
        <div><dt className="text-xs text-zinc-500">Promise</dt><dd className="text-zinc-900">{activeCase.promiseDate ? `${formatDateIST(activeCase.promiseDate)}${activeCase.promiseAmount ? `, ${formatCurrencyINR(activeCase.promiseAmount)}` : ''}` : 'None'}</dd></div>
        <div><dt className="text-xs text-zinc-500">Owed when opened</dt><dd className="text-zinc-900">{formatCurrencyINR(activeCase.amountAtOpen)}</dd></div>
      </dl>

      {canManage && (
        <>
          <div className="space-y-3 rounded-lg bg-zinc-50 p-3">
            <div className="text-xs font-medium text-zinc-700">Log a follow-up</div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-xs text-zinc-500">How
                <select className={FIELD} value={channel} onChange={(e) => setChannel(e.target.value)}>
                  {CHANNELS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs text-zinc-500">What came of it
                <select className={FIELD} value={outcome} onChange={(e) => setOutcome(e.target.value)}>
                  {OUTCOMES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <div className="space-y-1 text-xs text-zinc-500">
                <label htmlFor="case-next-date">Next follow-up</label>
                <Input id="case-next-date" type="date" value={nextDate} min={today} onChange={(e) => setNextDate(e.target.value)} />
              </div>
            </div>
            {outcome === 'promised' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1 text-xs text-zinc-500">
                  <label htmlFor="case-promise-date">Promised date</label>
                  <Input id="case-promise-date" type="date" value={promiseDate} min={today} onChange={(e) => setPromiseDate(e.target.value)} />
                </div>
                <div className="space-y-1 text-xs text-zinc-500">
                  <label htmlFor="case-promise-amount">Promised amount</label>
                  <Input id="case-promise-amount" type="number" min="0" step="0.01" value={promiseAmount} onChange={(e) => setPromiseAmount(e.target.value)} />
                </div>
              </div>
            )}
            <Textarea placeholder="Note" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
            <Button
              disabled={pending}
              onClick={async () => {
                const ok = await run(() => logAttemptAction({
                  caseId: activeCase.id, clientId, channel, outcome, note,
                  promiseDate: outcome === 'promised' ? promiseDate || null : null,
                  promiseAmount: outcome === 'promised' && promiseAmount ? Number(promiseAmount) : null,
                  nextFollowUpDate: nextDate || null,
                }), 'Follow-up logged');
                if (ok) { setNote(''); setNextDate(''); setPromiseDate(''); setPromiseAmount(''); setOutcome('no_answer'); }
              }}
            >
              Save follow-up
            </Button>
          </div>

          <div className="flex flex-wrap items-end gap-4">
            <label className="space-y-1 text-xs text-zinc-500">Reassign
              <select className={FIELD} value={activeCase.assignedTo ?? ''} disabled={pending}
                onChange={(e) => run(() => assignCaseAction({ caseId: activeCase.id, clientId, assignedTo: e.target.value || null }), 'Reassigned')}>
                <option value="">Unassigned</option>
                {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-xs text-zinc-500">Close this case as
              <select className={FIELD} value={reason} onChange={(e) => setReason(e.target.value)}>
                {CLOSED_REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
            </label>
            <Button variant="outline" disabled={pending} onClick={() => run(() => closeCaseAction({ caseId: activeCase.id, clientId, reason }), 'Case closed')}>Close case</Button>
          </div>
        </>
      )}

      <div className="space-y-2">
        <div className="text-xs font-medium text-zinc-700">History</div>
        {attempts.length === 0 ? <p className="text-sm text-zinc-500">No follow-ups logged yet.</p> : (
          <ul className="divide-y divide-zinc-100 rounded-lg border border-zinc-200">
            {attempts.map((a) => (
              <li key={a.id} className="space-y-0.5 px-3 py-2 text-sm">
                <div className="text-zinc-900">
                  {label(CHANNELS, a.channel)}: {label(OUTCOMES, a.outcome)}
                  {a.promiseDate ? `, promised ${formatDateIST(a.promiseDate)}${a.promiseAmount ? ` for ${formatCurrencyINR(a.promiseAmount)}` : ''}` : ''}
                </div>
                {a.note && <div className="text-zinc-500">{a.note}</div>}
                <div className="text-xs text-zinc-400">{a.performedByName ?? 'Someone'} on {formatDateIST(a.performedAt)}{a.nextFollowUpDate ? `, next ${formatDateIST(a.nextFollowUpDate)}` : ''}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
