import Link from 'next/link';
import { PanelShell } from '@/components/billing/PanelShell';
import { getFirmSettings } from '@/lib/repositories/firm-settings';
import { HistoryTimeline } from '@/components/billing/HistoryTimeline';
import { BulkBills, BillTick, BillTickAll } from '@/components/billing/BulkBills';
import { QuickBillActions } from '@/components/billing/QuickBillActions';
import { BillingActions, NoteForm, type ActionClaim } from '@/components/billing/BillingActions';
import { Badge } from '@/components/ui/badge';
import { listBillEvents, listClaims, listClientEvents, listEligibleAssignees } from '@/lib/repositories/billing';
import { billOwnColumns } from '@/lib/repositories/billing-sheet';
import { OwnColumnChanges, ownText } from '@/components/billing/OwnColumns';
import { claimableAmount } from '@/lib/services/billing-claims';
import { suggestNextFollowUp } from '@/lib/services/billing-followup';
import type { BillItem } from '@/lib/services/billing-view';
import { formatCurrencyINR, formatDateIST } from '@/lib/utils';

export const STAGE_LABEL: Record<BillItem['stage'], string> = {
  not_sent: 'Not sent', sent: 'Sent', following_up: 'Following up', promised: 'Promised', claimed: 'Payment claimed', closed: 'Cleared',
};
export const STAGE_VARIANT: Record<BillItem['stage'], 'default' | 'teal' | 'warning' | 'success'> = {
  not_sent: 'default', sent: 'teal', following_up: 'warning', promised: 'success', claimed: 'success', closed: 'success',
};

/** Marks what the syncs of the last day brought in (see isNew in billing-view). */
export function NewTag({ count }: { count?: number }) {
  return <span className="ml-2 inline-block whitespace-nowrap rounded-full bg-teal-600 px-1.5 py-px align-middle text-[11px] font-medium text-white" title="Came in with the latest Tally sync">{count ? `${count} new` : 'New'}</span>;
}

export const TAG_LABEL: Record<BillItem['tag'], string> = {
  none: '', payment_received: 'Payment received', claim_unposted: 'Not in Tally yet', claim_mismatch: 'Check with a super admin',
};

interface Props {
  items: BillItem[];
  mode: { clientId: string } | { ledgerGuid: string; reference: string };
  today: string;
  canManage: boolean;
  names: Map<string, string>;
  meId: string;
  /** Open the bill with the payment form ready. */
  openPayment?: boolean;
  closeHref: string;
  billHref: (ledgerGuid: string, reference: string) => string;
  clientHref: (clientId: string) => string;
}

export async function BillingDetail({ items, mode, today, canManage, names, meId, openPayment = false, closeHref, billHref, clientHref }: Props) {
  if ('clientId' in mode) {
    const own = items.filter((i) => i.clientId === mode.clientId);
    const open = own.filter((i) => i.status === 'open');
    const first = own[0];
    const [events, lists] = await Promise.all([listClientEvents(mode.clientId), getFirmSettings()]);
    const total = open.reduce((s, i) => s + i.openAmount, 0);
    return (
      <PanelShell closeHref={closeHref} title={first?.clientName ?? 'Client'} subtitle={first?.groupName ?? 'No group'}>
        <div className="space-y-6">
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-200 p-3"><div className="text-xs text-slate-500">Open</div><div className="text-lg font-semibold tabular-nums">{formatCurrencyINR(total)}</div></div>
            <div className="rounded-xl border border-slate-200 p-3"><div className="text-xs text-slate-500">Open bills</div><div className="text-lg font-semibold tabular-nums">{open.length}</div></div>
            <div className="rounded-xl border border-slate-200 p-3"><div className="text-xs text-slate-500">Oldest overdue</div><div className="text-lg font-semibold tabular-nums">{Math.max(0, ...open.map((i) => i.daysOverdue)) || 'None'}{open.some((i) => i.daysOverdue > 0) ? ' days' : ''}</div></div>
          </div>

          <section className="space-y-2" aria-label="Open bills">
            {open.length === 0 ? <><h3 className="text-sm font-medium text-slate-900">Open bills</h3><p className="text-sm text-slate-500">No open bills.</p></> : (
              <BulkBills bills={canManage ? open.map(({ ledgerGuid, reference }) => ({ ledgerGuid, reference })) : []}>
              <div className="flex items-center justify-between"><h3 className="text-sm font-medium text-slate-900">Open bills</h3>{canManage && <BillTickAll label="Select all" />}</div>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {open.map((b) => (
                  <li key={`${b.ledgerGuid}-${b.reference}`} className="hover:bg-slate-50">
                    <Link href={billHref(b.ledgerGuid, b.reference)} className="flex flex-wrap items-center justify-between gap-2 px-3 pt-2 text-sm">
                      <span className="font-medium text-slate-900">{b.reference}{b.isNew && <NewTag />}</span>
                      <span className="text-slate-500">due {formatDateIST(b.dueDate)}{b.daysOverdue > 0 ? `, ${b.daysOverdue} days overdue` : ''}</span>
                      <span className="tabular-nums">{formatCurrencyINR(b.openAmount)}{b.partlyPaid ? ' left' : ''}</span>
                      <Badge variant={STAGE_VARIANT[b.stage]}>{STAGE_LABEL[b.stage]}</Badge>
                    </Link>
                    <div className="flex min-h-2 flex-wrap items-center justify-between gap-2 px-3 pb-2 pt-1">
                      {canManage && <span className="flex items-center gap-2.5"><BillTick bill={{ ledgerGuid: b.ledgerGuid, reference: b.reference }} /><QuickBillActions ledgerGuid={b.ledgerGuid} reference={b.reference} sent={b.stage !== 'not_sent'} paymentHref={`${billHref(b.ledgerGuid, b.reference)}&act=payment`} /></span>}
                      {b.nextFollowUpDate && <span className="text-xs text-slate-500">Next follow-up {formatDateIST(b.nextFollowUpDate)}</span>}
                    </div>
                  </li>
                ))}
              </ul>
              </BulkBills>
            )}
          </section>

          <NoteForm clientId={mode.clientId} ledgerGuid={null} reference={null} canManage={canManage} />

          <section className="space-y-2" aria-label="History">
            <h3 className="text-sm font-medium text-slate-900">History</h3>
            <HistoryTimeline events={events} lists={lists} showBill />
          </section>
        </div>
      </PanelShell>
    );
  }

  const item = items.find((i) => i.ledgerGuid === mode.ledgerGuid && i.reference === mode.reference);
  if (!item) {
    return (
      <PanelShell closeHref={closeHref} title="Bill not found">
        <p className="text-sm text-slate-500">This bill is not in your list. It may have been cleared long ago, or you may not have access to it.</p>
      </PanelShell>
    );
  }
  const [claimRows, events, eligible, own, lists] = await Promise.all([
    listClaims(item.ledgerGuid, item.reference),
    listBillEvents(item.ledgerGuid, item.reference),
    canManage && item.status === 'open' ? listEligibleAssignees(item.clientId) : Promise.resolve([] as Array<{ userId: string; fullName: string }>),
    billOwnColumns(item.ledgerGuid, item.reference),
    getFirmSettings(),
  ]);
  const claims: ActionClaim[] = claimRows.map((c) => ({ id: c.id, amount: c.amount, paidOn: c.paidOn, status: c.status, claimedByName: names.get(c.claimedBy) ?? null, mine: c.claimedBy === meId }));
  const claimable = claimableAmount({ status: item.status, originalAmount: item.originalAmount, openAmount: item.openAmount }, claimRows);

  return (
    <PanelShell closeHref={closeHref} title={`Bill ${item.reference}`} subtitle={item.clientName}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={STAGE_VARIANT[item.stage]}>{STAGE_LABEL[item.stage]}</Badge>
          {item.isNew && <NewTag />}
          {item.partlyPaid && <Badge variant="teal">Part paid</Badge>}
          {item.tag !== 'none' && <Badge variant={item.tag === 'payment_received' ? 'teal' : 'warning'}>{TAG_LABEL[item.tag]}</Badge>}
          {item.promiseMissed && <Badge variant="danger">Promise missed</Badge>}
          <Link href={clientHref(item.clientId)} className="ml-auto text-sm text-teal-700 hover:text-teal-800">All bills for this client</Link>
        </div>

        {canManage && item.status === 'open' && (
          <QuickBillActions ledgerGuid={item.ledgerGuid} reference={item.reference} sent={item.stage !== 'not_sent'} paymentHref={`${billHref(item.ledgerGuid, item.reference)}&act=payment`} labels />
        )}

        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div><dt className="text-xs text-slate-500">Bill date</dt><dd className="text-slate-900">{formatDateIST(item.billDate)}</dd></div>
          <div><dt className="text-xs text-slate-500">Due date</dt><dd className="text-slate-900">{formatDateIST(item.dueDate)}{item.daysOverdue > 0 ? `, ${item.daysOverdue} days overdue` : ''}</dd></div>
          <div><dt className="text-xs text-slate-500">Billed</dt><dd className="tabular-nums text-slate-900">{formatCurrencyINR(item.originalAmount)}</dd></div>
          <div><dt className="text-xs text-slate-500">Still open</dt><dd className="tabular-nums text-slate-900">{formatCurrencyINR(item.openAmount)}</dd></div>
          <div><dt className="text-xs text-slate-500">Paid in Tally</dt><dd className="tabular-nums text-slate-900">{formatCurrencyINR(item.paidInTally)}</dd></div>
          <div><dt className="text-xs text-slate-500">Sent</dt><dd className="text-slate-900">{item.sentOn ? formatDateIST(item.sentOn) : 'Not logged'}</dd></div>
          <div><dt className="text-xs text-slate-500">Next follow-up</dt><dd className="text-slate-900">{item.nextFollowUpDate ? formatDateIST(item.nextFollowUpDate) : 'Not set'}</dd></div>
          <div><dt className="text-xs text-slate-500">Promise</dt><dd className="text-slate-900">{item.promiseDate ? `${formatDateIST(item.promiseDate)}${item.promiseAmount ? `, ${formatCurrencyINR(item.promiseAmount)}` : ''}` : 'None'}</dd></div>
          <div className="col-span-2"><dt className="text-xs text-slate-500">Assigned to</dt><dd className="text-slate-900">{item.assigneeName ?? 'Not assigned'}</dd></div>
          {own.values.map((v) => <div key={v.column}><dt className="text-xs text-slate-500">{v.column}</dt><dd className="break-words text-slate-900">{ownText(v.kind, v.value, names)}</dd></div>)}
        </dl>

        <BillingActions
          key={openPayment ? 'payment' : 'default'}
          openPayment={openPayment}
          bill={{ ledgerGuid: item.ledgerGuid, reference: item.reference, clientId: item.clientId, status: item.status, openAmount: item.openAmount, billDate: item.billDate, assignedTo: item.assignedTo, tag: item.tag, extraPaid: item.extraPaid }}
          claims={claims}
          lists={lists}
          claimable={claimable}
          eligible={eligible}
          today={today}
          suggestedNextDate={suggestNextFollowUp({ today, dueDate: item.dueDate, followUpsSoFar: events.filter((e) => e.eventType === 'follow_up').length, typicalDelayDays: null })}
          canManage={canManage}
        />

        <NoteForm clientId={item.clientId} ledgerGuid={item.ledgerGuid} reference={item.reference} canManage={canManage} />

        <section className="space-y-2" aria-label="History">
          <h3 className="text-sm font-medium text-slate-900">History of this bill</h3>
          <HistoryTimeline events={events} lists={lists} showBill={false} />
          <OwnColumnChanges changes={own.changes} names={names} />
        </section>
      </div>
    </PanelShell>
  );
}
