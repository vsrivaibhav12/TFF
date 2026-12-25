'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  acknowledgePaymentAction, addBillNoteAction, assignBillAction, logBillFollowUpAction, logBillSentAction,
  recordPaymentClaimAction, voidPaymentClaimAction,
} from '@/lib/actions/billing';
import type { ActionResult } from '@/lib/actions/result';
import type { FirmSettings, ListEntry } from '@/lib/services/firm-settings';
import { formatCurrencyINR, formatDateIST } from '@/lib/utils';

export interface ActionBill {
  ledgerGuid: string;
  reference: string;
  clientId: string;
  status: 'open' | 'cleared';
  openAmount: number;
  billDate: string;
  assignedTo: string | null;
  tag: 'none' | 'payment_received' | 'claim_unposted' | 'claim_mismatch';
  extraPaid: number;
}

export interface ActionClaim {
  id: string;
  amount: number;
  paidOn: string;
  status: string;
  claimedByName: string | null;
  mine: boolean;
}

interface Props {
  bill: ActionBill;
  claims: ActionClaim[];
  /** The firm's own lists. Hidden entries are not offered. */
  lists: Pick<FirmSettings, 'outcomes' | 'channels' | 'modes'>;
  /** What can still be claimed: the open amount minus claims Tally has not confirmed. */
  claimable: number;
  eligible: Array<{ userId: string; fullName: string }>;
  today: string;
  suggestedNextDate: string;
  canManage: boolean;
  /** Start with the payment form open. */
  openPayment?: boolean;
}

const FIELD = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm';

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

const shown = (l: ListEntry[]) => l.filter((e) => !e.hidden);
const startAt = (l: ListEntry[], usual: string) => (l.find((e) => e.code === usual) ?? l[0])?.code ?? '';
const CLAIM_LABEL: Record<string, string> = { claimed: 'Waiting for Tally', confirmed: 'Confirmed in Tally', unposted: 'Not in Tally yet', mismatch: 'Does not match Tally', void: 'Withdrawn' };

export function BillingActions({ bill, claims, claimable, lists, eligible, today, suggestedNextDate, canManage, openPayment = false }: Props) {
  const { run, pending } = useRun();
  const id = `${bill.ledgerGuid}-${bill.reference}`.replace(/[^a-zA-Z0-9_-]/g, '_');

  const channels = shown(lists.channels);
  const outcomes = shown(lists.outcomes);
  const modes = shown(lists.modes);

  // sent
  const [sentOn, setSentOn] = React.useState(today);
  const [sentChannel, setSentChannel] = React.useState(startAt(channels, 'whatsapp'));
  const [sentNote, setSentNote] = React.useState('');
  // follow-up
  const [channel, setChannel] = React.useState(startAt(channels, 'call'));
  const [outcome, setOutcome] = React.useState(startAt(outcomes, 'no_answer'));
  const promised = outcomes.find((o) => o.code === outcome)?.means === 'promised';
  const [next, setNext] = React.useState(suggestedNextDate);
  const [promiseDate, setPromiseDate] = React.useState('');
  const [promiseAmount, setPromiseAmount] = React.useState('');
  const [note, setNote] = React.useState('');
  // payment
  const [amount, setAmount] = React.useState('');
  const [paidOn, setPaidOn] = React.useState(today);
  const [mode, setMode] = React.useState(startAt(modes, 'bank'));
  const [refNo, setRefNo] = React.useState('');
  const [payNote, setPayNote] = React.useState('');

  const pendingClaims = claims.filter((c) => c.status === 'claimed' || c.status === 'unposted');

  return (
    <div className="space-y-4">
      {bill.tag === 'payment_received' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm">
          <span className="text-teal-900">Tally shows {formatCurrencyINR(bill.extraPaid)} received on this bill.</span>
          {canManage && (
            <Button size="sm" disabled={pending} onClick={() => run(() => acknowledgePaymentAction({ ledgerGuid: bill.ledgerGuid, reference: bill.reference }), 'Payment acknowledged')}>Acknowledge</Button>
          )}
        </div>
      )}
      {bill.tag === 'claim_unposted' && <p className="tff-note tff-pill-warn">A payment recorded here is not in Tally yet. Ask whoever keeps the books to enter it, or withdraw the claim if it was a mistake.</p>}
      {bill.tag === 'claim_mismatch' && <p className="tff-note tff-pill-bad">Tally shows less paid than a confirmed claim. A super admin should look at this bill.</p>}

      {claims.length > 0 && (
        <section className="space-y-2" aria-label="Payments recorded">
          <h3 className="text-xs font-medium text-slate-700">Payments recorded</h3>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {claims.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <span className="text-slate-900">{formatCurrencyINR(c.amount)} on {formatDateIST(c.paidOn)}</span>
                <span className="text-xs text-slate-500">{CLAIM_LABEL[c.status] ?? c.status}{c.claimedByName ? `, ${c.claimedByName}` : ''}</span>
                {canManage && (c.status === 'claimed' || c.status === 'unposted') && c.mine && (
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => voidPaymentClaimAction({ ledgerGuid: bill.ledgerGuid, reference: bill.reference, claimId: c.id, note: '' }), 'Payment withdrawn')}>Withdraw</Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {canManage && bill.status === 'open' && (
        <div className="space-y-3">
          <details className="rounded-lg border border-slate-200 p-3">
            <summary className="cursor-pointer text-sm font-medium text-slate-900">Log bill sent on another date, or another way</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="space-y-1 text-xs text-slate-500">
                <label htmlFor={`sent-on-${id}`}>Sent on</label>
                <Input id={`sent-on-${id}`} type="date" value={sentOn} min={bill.billDate} max={today} onChange={(e) => setSentOn(e.target.value)} />
              </div>
              <label className="space-y-1 text-xs text-slate-500">How
                <select className={FIELD} value={sentChannel} onChange={(e) => setSentChannel(e.target.value)}>
                  {channels.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
                </select>
              </label>
              <div className="sm:col-span-2"><Textarea placeholder="Note" value={sentNote} maxLength={1000} onChange={(e) => setSentNote(e.target.value)} /></div>
              <Button disabled={pending || !sentOn} onClick={async () => { if (await run(() => logBillSentAction({ ledgerGuid: bill.ledgerGuid, reference: bill.reference, sentOn, channel: sentChannel, note: sentNote }), 'Bill sent logged')) setSentNote(''); }}>Save</Button>
            </div>
          </details>

          <details className="rounded-lg border border-slate-200 p-3">
            <summary className="cursor-pointer text-sm font-medium text-slate-900">Log a follow-up or promise</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-xs text-slate-500">How
                <select className={FIELD} value={channel} onChange={(e) => setChannel(e.target.value)}>
                  {channels.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs text-slate-500">What came of it
                <select className={FIELD} value={outcome} onChange={(e) => setOutcome(e.target.value)}>
                  {outcomes.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
                </select>
              </label>
              <div className="space-y-1 text-xs text-slate-500">
                <label htmlFor={`next-${id}`}>Next follow-up</label>
                <Input id={`next-${id}`} type="date" value={next} min={today} onChange={(e) => setNext(e.target.value)} />
              </div>
              {promised && (
                <>
                  <div className="space-y-1 text-xs text-slate-500">
                    <label htmlFor={`pd-${id}`}>Promised date</label>
                    <Input id={`pd-${id}`} type="date" value={promiseDate} min={today} onChange={(e) => setPromiseDate(e.target.value)} />
                  </div>
                  <div className="space-y-1 text-xs text-slate-500">
                    <label htmlFor={`pa-${id}`}>Promised amount (part payments allowed)</label>
                    <Input id={`pa-${id}`} type="number" min="0" step="0.01" max={bill.openAmount} value={promiseAmount} onChange={(e) => setPromiseAmount(e.target.value)} />
                  </div>
                </>
              )}
              <div className="sm:col-span-3"><Textarea placeholder="Note" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} /></div>
              <Button
                disabled={pending}
                onClick={async () => {
                  const ok = await run(() => logBillFollowUpAction({
                    ledgerGuid: bill.ledgerGuid, reference: bill.reference, channel, outcome, note,
                    nextFollowUpDate: next || null,
                    promiseDate: promised ? promiseDate || null : null,
                    promiseAmount: promised && promiseAmount ? Number(promiseAmount) : null,
                  }), 'Follow-up logged');
                  if (ok) { setNote(''); setPromiseDate(''); setPromiseAmount(''); setOutcome(startAt(outcomes, 'no_answer')); }
                }}
              >Save</Button>
            </div>
          </details>

          <details className="rounded-lg border border-slate-200 p-3" open={openPayment || undefined}>
            <summary className="cursor-pointer text-sm font-medium text-slate-900">Record a payment received</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <p className="text-xs text-slate-500 sm:col-span-2">Up to {formatCurrencyINR(claimable)} can still be recorded on this bill. For a part payment, enter only the amount received; the bill stays open until Tally shows it.</p>
              <div className="space-y-1 text-xs text-slate-500">
                <label htmlFor={`amt-${id}`}>Amount received</label>
                <Input id={`amt-${id}`} type="number" min="0" step="0.01" max={claimable} value={amount} onChange={(e) => setAmount(e.target.value)} />
              </div>
              <div className="space-y-1 text-xs text-slate-500">
                <label htmlFor={`pon-${id}`}>Received on</label>
                <Input id={`pon-${id}`} type="date" value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} />
              </div>
              <label className="space-y-1 text-xs text-slate-500">How
                <select className={FIELD} value={mode} onChange={(e) => setMode(e.target.value)}>
                  {modes.map((m) => <option key={m.code} value={m.code}>{m.label}</option>)}
                </select>
              </label>
              <div className="space-y-1 text-xs text-slate-500">
                <label htmlFor={`ref-${id}`}>Reference (optional)</label>
                <Input id={`ref-${id}`} value={refNo} maxLength={100} onChange={(e) => setRefNo(e.target.value)} />
              </div>
              <div className="sm:col-span-2"><Textarea placeholder="Note" value={payNote} maxLength={1000} onChange={(e) => setPayNote(e.target.value)} /></div>
              <Button
                disabled={pending || !amount || Number(amount) <= 0 || Number(amount) > claimable}
                onClick={async () => {
                  if (await run(() => recordPaymentClaimAction({ ledgerGuid: bill.ledgerGuid, reference: bill.reference, amount: Number(amount), paidOn, mode, referenceNo: refNo || null, note: payNote }), 'Payment recorded')) { setAmount(''); setRefNo(''); setPayNote(''); }
                }}
              >Record payment</Button>
            </div>
          </details>

          {eligible.length > 0 && (
            <label className="block space-y-1 text-xs text-slate-500">Assigned to
              <select className={FIELD} value={bill.assignedTo ?? ''} disabled={pending} onChange={(e) => e.target.value && run(() => assignBillAction({ ledgerGuid: bill.ledgerGuid, reference: bill.reference, assignedTo: e.target.value }), 'Assigned')}>
                <option value="">Not assigned</option>
                {eligible.map((p) => <option key={p.userId} value={p.userId}>{p.fullName}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
      {pendingClaims.length === 0 && claims.length === 0 && !canManage && <p className="text-sm text-slate-500">You can view this bill but not change it.</p>}
    </div>
  );
}

/** A note on the client as a whole, or on one bill. */
export function NoteForm({ clientId, ledgerGuid, reference, canManage }: { clientId: string; ledgerGuid: string | null; reference: string | null; canManage: boolean }) {
  const { run, pending } = useRun();
  const [text, setText] = React.useState('');
  if (!canManage) return null;
  return (
    <div className="space-y-2">
      <Textarea placeholder={reference ? 'Add a note to this bill' : 'Add a note about this client'} value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} aria-label="Note" />
      <Button size="sm" variant="outline" disabled={pending || !text.trim()} onClick={async () => { if (await run(() => addBillNoteAction({ clientId, ledgerGuid, reference, note: text }), 'Note added')) setText(''); }}>Add note</Button>
    </div>
  );
}
