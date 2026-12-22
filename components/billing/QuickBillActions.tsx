'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { IndianRupee, PhoneCall, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { quickBillUpdateAction, undoQuickBillUpdateAction } from '@/lib/actions/billing';
import { cn, formatDateIST } from '@/lib/utils';

interface Props {
  ledgerGuid: string;
  reference: string;
  /** Already sent, followed up or promised: the next step is then a follow-up. */
  sent: boolean;
  /** Opens the bill with the payment form ready. */
  paymentHref: string;
  /** Name every button, for the bill panel where there is room. */
  labels?: boolean;
}

/** One-click updates for an open bill. Each can be undone from its message. */
export function QuickBillActions({ ledgerGuid, reference, sent, paymentHref, labels = false }: Props) {
  const router = useRouter();
  const [saving, setSaving] = React.useState(false);
  // Stay disabled until the refreshed bill is on screen, so a second click cannot act on the old state.
  const [refreshing, startRefresh] = React.useTransition();
  const pending = saving || refreshing;
  const refresh = () => startRefresh(() => router.refresh());
  const bill = { ledgerGuid, reference };

  async function undo() {
    const r = await undoQuickBillUpdateAction(bill).catch(() => null);
    if (r?.success) toast.success(`${reference} is back as it was`); else toast.error(r?.error ?? 'Could not undo. Try again');
    refresh();
  }

  async function log(kind: 'sent' | 'followed_up') {
    setSaving(true);
    try {
      const r = await quickBillUpdateAction({ ...bill, kind }).catch(() => null);
      if (!r?.success) { toast.error(r?.error ?? 'Could not save. Check your connection and try again'); return; }
      toast.success(`${reference} ${kind === 'sent' ? 'logged as sent' : 'followed up'}`, {
        description: `Next follow-up ${formatDateIST(r.data.nextFollowUpDate)}${r.data.assignedToMe ? '. Assigned to you' : ''}`,
        duration: 8000,
        action: { label: 'Undo', onClick: () => void undo() },
      });
    } finally {
      setSaving(false);
      refresh();
    }
  }

  const button = (kind: 'sent' | 'followed_up', main: boolean) => {
    const label = kind === 'sent' ? 'Bill sent' : 'Followed up';
    const Icon = kind === 'sent' ? Send : PhoneCall;
    const named = main || labels;
    return (
      <Button key={kind} type="button" size="sm" variant={main ? 'teal' : 'ghost'} disabled={pending} onClick={() => void log(kind)}
        className={cn('h-8 gap-1.5 text-xs md:h-7', named ? 'px-2.5' : 'w-8 px-0 text-slate-500 md:w-7')}
        aria-label={`${label}: ${reference}`} title={named ? undefined : label}>
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />{named && label}
      </Button>
    );
  };

  return (
    <div className="flex items-center gap-1" role="group" aria-label={`Quick actions for ${reference}`}>
      {sent ? [button('followed_up', true), button('sent', false)] : [button('sent', true), button('followed_up', false)]}
      <Button asChild size="sm" variant="ghost" className={cn('h-8 gap-1.5 text-xs md:h-7', labels ? 'px-2.5' : 'w-8 px-0 text-slate-500 md:w-7')}>
        <Link href={paymentHref} scroll={false} aria-label={`Payment received: ${reference}`} title={labels ? undefined : 'Payment received'}>
          <IndianRupee className="h-3.5 w-3.5" aria-hidden="true" />{labels && 'Payment received'}
        </Link>
      </Button>
    </div>
  );
}
