import Link from 'next/link';
import { PanelShell } from '@/components/billing/PanelShell';
import { HistoryTimeline } from '@/components/billing/HistoryTimeline';
import { BillingActions, NoteForm, type ActionClaim } from '@/components/billing/BillingActions';
import { Badge } from '@/components/ui/badge';
import { listBillEvents, listClaims, listClientEvents, listEligibleAssignees } from '@/lib/repositories/billing';
import { claimableAmount } from '@/lib/services/billing-claims';
import type { BillItem } from '@/lib/services/billing-view';
import { formatCurrencyINR, formatDateIST } from '@/lib/utils';

export const STAGE_LABEL: Record<BillItem['stage'], string> = {
  not_sent: 'Not sent', sent: 'Sent', following_up: 'Following up', promised: 'Promised', claimed: 'Payment claimed', closed: 'Cleared',
};
export const TAG_LABEL: Record<BillItem['tag'], string> = {
  none: '', payment_received: 'Payment received', claim_unposted: 'Not in Tally yet', claim_mismatch: 'Check with a super admin',
};

/** The next follow-up date to suggest: three days on, skipping Sunday. */
export function suggestNextDate(today: string): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 3);
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

interface Props {
  items: BillItem[];
  mode: { clientId: string } | { ledgerGuid: string; reference: string };
  today: string;
  canManage: boolean;
  names: Map<string, string>;
  meId: string;
  closeHref: string;
  billHref: (ledgerGuid: string, reference: string) => string;
  clientHref: (clientId: string) => string;
}

export async function BillingDetail({ items, mode, today, canManage, names, meId, closeHref, billHref, clientHref }: Props) {
  if ('clientId' in mode) {
    const own = items.filter((i) => i.clientId === mode.clientId);
    const open = own.filter((i) => i.status === 'open');
    const first = own[0];
    const events = await listClientEvents(mode.clientId);
    const total = open.reduce((s, i) => s + i.openAmount, 0);
    return (
      <PanelShell closeHref={closeHref} title={first?.clientName ?? 'Client'} subtitle={first?.groupName ?? 'No group'}>
        <div className="space-y-6">
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-zinc-200 p-3"><div className="text-xs text-zinc-500">Open</div><div className="text-lg font-semibold tabular-nums">{formatCurrencyINR(total)}</div></div>
            <div className="rounded-xl border border-zinc-200 p-3"><div className="text-xs text-zinc-500">Open bills</div><div className="text-lg font-semibold tabular-nums">{open.length}</div></div>
            <div className="rounded-xl border border-zinc-200 p-3"><div className="text-xs text-zinc-500">Oldest overdue</div><div className="text-lg font-semibold tabular-nums">{Math.max(0, ...open.map((i) => i.daysOverdue)) || 'None'}{open.some((i) => i.daysOverdue > 0) ? ' days' : ''}</div></div>
          </div>

          <section className="space-y-2" aria-label="Open bills">
            <h3 className="text-sm font-medium text-zinc-900">Open bills</h3>
            {open.length === 0 ? <p className="text-sm text-zinc-500">No open bills.</p> : (
              <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
                {open.map((b) => (
                  <li key={`${b.ledgerGuid}-${b.reference}`}>
                    <Link href={billHref(b.ledgerGuid, b.reference)} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm hover:bg-zinc-50">
                      <span className="font-medium text-zinc-900">{b.reference}</span>
                      <span className="text-zinc-500">due {formatDateIST(b.dueDate)}{b.daysOverdue > 0 ? `, ${b.daysOverdue} days overdue` : ''}</span>
                      <span className="tabular-nums">{formatCurrencyINR(b.openAmount)}{b.partlyPaid ? ' left' : ''}</span>
                      <Badge variant="default">{STAGE_LABEL[b.stage]}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <NoteForm clientId={mode.clientId} ledgerGuid={null} reference={null} canManage={canManage} />

          <section className="space-y-2" aria-label="History">
            <h3 className="text-sm font-medium text-zinc-900">History</h3>
            <HistoryTimeline events={events} showBill />
          </section>
        </div>
      </PanelShell>
    );
  }

  const item = items.find((i) => i.ledgerGuid === mode.ledgerGuid && i.reference === mode.reference);
  if (!item) {
    return (
      <PanelShell closeHref={closeHref} title="Bill not found">
        <p className="text-sm text-zinc-500">This bill is not in your list. It may have been cleared long ago, or you may not have access to it.</p>
      </PanelShell>
    );
  }
  const [claimRows, events, eligible] = await Promise.all([
    listClaims(item.ledgerGuid, item.reference),
    listBillEvents(item.ledgerGuid, item.reference),
    canManage && item.status === 'open' ? listEligibleAssignees(item.clientId) : Promise.resolve([] as Array<{ userId: string; fullName: string }>),
  ]);
  const claims: ActionClaim[] = claimRows.map((c) => ({ id: c.id, amount: c.amount, paidOn: c.paidOn, status: c.status, claimedByName: names.get(c.claimedBy) ?? null, mine: c.claimedBy === meId }));
  const claimable = claimableAmount({ status: item.status, originalAmount: item.originalAmount, openAmount: item.openAmount }, claimRows);

  return (
    <PanelShell closeHref={closeHref} title={`Bill ${item.reference}`} subtitle={item.clientName}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={item.status === 'cleared' ? 'success' : 'default'}>{STAGE_LABEL[item.stage]}</Badge>
          {item.partlyPaid && <Badge variant="teal">Part paid</Badge>}
          {item.tag !== 'none' && <Badge variant={item.tag === 'payment_received' ? 'teal' : 'warning'}>{TAG_LABEL[item.tag]}</Badge>}
          {item.promiseMissed && <Badge variant="danger">Promise missed</Badge>}
          <Link href={clientHref(item.clientId)} className="ml-auto text-sm text-teal-700 hover:text-teal-800">All bills for this client</Link>
        </div>

        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div><dt className="text-xs text-zinc-500">Bill date</dt><dd className="text-zinc-900">{formatDateIST(item.billDate)}</dd></div>
          <div><dt className="text-xs text-zinc-500">Due date</dt><dd className="text-zinc-900">{formatDateIST(item.dueDate)}{item.daysOverdue > 0 ? `, ${item.daysOverdue} days overdue` : ''}</dd></div>
          <div><dt className="text-xs text-zinc-500">Billed</dt><dd className="tabular-nums text-zinc-900">{formatCurrencyINR(item.originalAmount)}</dd></div>
          <div><dt className="text-xs text-zinc-500">Still open</dt><dd className="tabular-nums text-zinc-900">{formatCurrencyINR(item.openAmount)}</dd></div>
          <div><dt className="text-xs text-zinc-500">Paid in Tally</dt><dd className="tabular-nums text-zinc-900">{formatCurrencyINR(item.paidInTally)}</dd></div>
          <div><dt className="text-xs text-zinc-500">Sent</dt><dd className="text-zinc-900">{item.sentOn ? formatDateIST(item.sentOn) : 'Not logged'}</dd></div>
          <div><dt className="text-xs text-zinc-500">Next follow-up</dt><dd className="text-zinc-900">{item.nextFollowUpDate ? formatDateIST(item.nextFollowUpDate) : 'Not set'}</dd></div>
          <div><dt className="text-xs text-zinc-500">Promise</dt><dd className="text-zinc-900">{item.promiseDate ? `${formatDateIST(item.promiseDate)}${item.promiseAmount ? `, ${formatCurrencyINR(item.promiseAmount)}` : ''}` : 'None'}</dd></div>
          <div className="col-span-2"><dt className="text-xs text-zinc-500">Assigned to</dt><dd className="text-zinc-900">{item.assigneeName ?? 'Not assigned'}</dd></div>
        </dl>

        <BillingActions
          bill={{ ledgerGuid: item.ledgerGuid, reference: item.reference, clientId: item.clientId, status: item.status, openAmount: item.openAmount, billDate: item.billDate, assignedTo: item.assignedTo, tag: item.tag, extraPaid: item.extraPaid }}
          claims={claims}
          claimable={claimable}
          eligible={eligible}
          today={today}
          suggestedNextDate={suggestNextDate(today)}
          canManage={canManage}
        />

        <NoteForm clientId={item.clientId} ledgerGuid={item.ledgerGuid} reference={item.reference} canManage={canManage} />

        <section className="space-y-2" aria-label="History">
          <h3 className="text-sm font-medium text-zinc-900">History of this bill</h3>
          <HistoryTimeline events={events} showBill={false} />
        </section>
      </div>
    </PanelShell>
  );
}
