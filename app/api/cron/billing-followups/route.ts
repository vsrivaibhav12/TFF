import { isAuthorizedCron } from '@/lib/auth/cron-auth';
import { type NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/service-role';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { followUpNotices } from '@/lib/services/billing-followup';
import { insertNotifications } from '@/lib/services/notification-service';
import { todayIST } from '@/lib/utils';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Morning alert for bill follow-ups: each assignee hears about the bills they should chase today or are overdue to
 * chase, one by one when there are only a few. Bills nobody owns are reported to the admins. Nothing is sent twice in a day.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const sb = createServiceClient();
  const today = todayIST();
  try {
    const [tracking, bills, admins] = await Promise.all([
      fetchAll<{ ledger_guid: string; reference: string; assigned_to: string | null; next_follow_up_date: string | null; clients: { business_name: string } | { business_name: string }[] | null }>(
        () => sb.from('bill_tracking').select('ledger_guid, reference, assigned_to, next_follow_up_date, clients(business_name)').not('next_follow_up_date', 'is', null).lte('next_follow_up_date', today),
      ),
      fetchAll<{ id: string; ledger_guid: string; reference: string; amount: number }>(() => sb.from('tally_bills').select('id, ledger_guid, reference, amount').eq('status', 'open'), 50000, 1000, 'id'),
      sb.from('users_profile').select('id').eq('role', 'admin').eq('is_active', true),
    ]);
    if (admins.error) throw admins.error;
    const open = new Map(bills.map((b) => [`${b.ledger_guid}|${b.reference}`, b]));
    const rows = tracking.flatMap((t) => {
      const b = open.get(`${t.ledger_guid}|${t.reference}`);
      const client = Array.isArray(t.clients) ? t.clients[0] : t.clients;
      return b ? [{ assignedTo: t.assigned_to, nextFollowUpDate: t.next_follow_up_date, status: 'open' as const, billId: b.id, clientName: client?.business_name ?? 'Client', reference: t.reference, amount: Number(b.amount) }] : [];
    });

    // A second run on the same day must not repeat anything. Only this job sends payment reminders.
    const { data: already, error: readError } = await sb.from('notifications').select('user_id, title, related_entity_id').eq('notification_type', 'payment_reminder').gte('created_at', new Date(`${today}T00:00:00+05:30`).toISOString()).limit(1000);
    if (readError) throw readError;
    const sentKey = (userId: string, title: string, billId: string | null) => `${userId}|${title}|${billId ?? ''}`;
    const done = new Set((already ?? []).map((n) => sentKey(n.user_id, n.title, n.related_entity_id)));
    const notices = followUpNotices(rows, (admins.data ?? []).map((a) => a.id), today).filter((n) => !done.has(sentKey(n.userId, n.title, n.billId)));

    const { error } = await insertNotifications(sb, notices.map((n) => ({
      user_id: n.userId, notification_type: 'payment_reminder', title: n.title, message: n.message,
      related_entity_type: n.entityType, related_entity_id: n.billId, send_via_email: true, email_sent: false,
    })));
    if (error) throw new Error(error.message);
    const sent = notices.length;
    const people = new Set(notices.map((n) => n.userId)).size;
    return NextResponse.json({ ok: true, today, people, notified: sent });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Billing follow-up alert failed';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
