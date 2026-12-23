import { isAuthorizedCron } from '@/lib/auth/cron-auth';
import { type NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/service-role';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { followUpsDueByAssignee } from '@/lib/services/billing-followup';
import { insertNotifications } from '@/lib/services/notification-service';
import { todayIST } from '@/lib/utils';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Morning alert for bill follow-ups: each assignee gets one notification with how many bills they should chase
 * today or are overdue to chase. Bills nobody owns are reported to the admins. One notification per person per day.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const sb = createServiceClient();
  const today = todayIST();
  try {
    const tracking = await fetchAll<{ ledger_guid: string; reference: string; assigned_to: string | null; next_follow_up_date: string | null }>(
      () => sb.from('bill_tracking').select('ledger_guid, reference, assigned_to, next_follow_up_date').not('next_follow_up_date', 'is', null).lte('next_follow_up_date', today),
    );
    const open = new Set<string>();
    const bills = await fetchAll<{ ledger_guid: string; reference: string }>(() => sb.from('tally_bills').select('ledger_guid, reference').eq('status', 'open'), 50000, 1000, 'id');
    for (const b of bills) open.add(`${b.ledger_guid}|${b.reference}`);

    const { byAssignee, unassigned } = followUpsDueByAssignee(
      tracking.map((t) => ({ assignedTo: t.assigned_to, nextFollowUpDate: t.next_follow_up_date, status: open.has(`${t.ledger_guid}|${t.reference}`) ? 'open' as const : 'cleared' as const })),
      today,
    );

    const title = 'Bill follow-ups due';
    const targets = new Map<string, string>();
    for (const [userId, n] of byAssignee) targets.set(userId, `${n} ${n === 1 ? 'bill is' : 'bills are'} due for a follow-up today or earlier.`);
    if (unassigned > 0) {
      const { data: admins } = await sb.from('users_profile').select('id').eq('role', 'admin').eq('is_active', true);
      for (const a of admins ?? []) {
        const extra = `${unassigned} ${unassigned === 1 ? 'bill has' : 'bills have'} no one assigned.`;
        targets.set(a.id, [targets.get(a.id), extra].filter(Boolean).join(' '));
      }
    }

    let sent = 0;
    for (const [userId, message] of targets) {
      const { data: already } = await sb.from('notifications').select('id').eq('user_id', userId).eq('title', title).gte('created_at', `${today}T00:00:00+05:30`).limit(1);
      if (already && already.length > 0) continue;
      const { error } = await insertNotifications(sb, [{
        user_id: userId, notification_type: 'payment_reminder', title, message,
        related_entity_type: 'billing', related_entity_id: null, send_via_email: true, email_sent: false,
      }]);
      if (error) throw error;
      sent += 1;
    }
    return NextResponse.json({ ok: true, today, people: targets.size, notified: sent });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Billing follow-up alert failed';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
