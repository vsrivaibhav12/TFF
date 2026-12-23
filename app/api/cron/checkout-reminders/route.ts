import { isAuthorizedCron } from '@/lib/auth/cron-auth';
import { type NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/service-role';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { notify } from '@/lib/services/notification-service';
import { isReminderDay, peopleToRemind } from '@/lib/services/checkout-reminder';
import { todayIST } from '@/lib/utils';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * End-of-day reminder (about 18:00 IST, Monday to Saturday): anyone who checked in today and has not checked out gets one
 * notification, so a missed tap is fixed the same day rather than at month end. Not sent on holidays.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const sb = createServiceClient();
  const today = todayIST();
  try {
    const { data: settings } = await sb.from('payroll_settings').select('weekly_offs, holiday_list').eq('id', true).maybeSingle();
    const holidayDates = ((settings?.holiday_list as Array<{ date?: string }> | null) ?? []).map((h) => h.date ?? '');
    const offs = ((settings?.weekly_offs as number[] | null) ?? []).filter((d) => d !== 0);
    if (!isReminderDay(today, holidayDates, offs)) return NextResponse.json({ ok: true, skipped: 'not a working day' });

    const logs = await fetchAll<{ user_id: string; status: string | null; check_in_time: string | null; check_out_time: string | null }>(
      () => sb.from('attendance_logs').select('user_id, status, check_in_time, check_out_time').eq('attendance_date', today),
    );
    const ids = peopleToRemind(logs.map((l) => ({ userId: l.user_id, status: l.status, checkIn: l.check_in_time, checkOut: l.check_out_time })));
    for (const id of ids) {
      try {
        await notify({
          user_id: id,
          type: 'team_alert',
          title: 'Check out for today',
          message: 'You checked in today and have not checked out. Please check out so your hours are recorded correctly.',
          related_entity_type: 'attendance',
        }, sb);
      } catch (e) {
        console.error('[checkout-reminders] could not notify', id, e instanceof Error ? e.message : e);
      }
    }
    return NextResponse.json({ ok: true, reminded: ids.length });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Reminder run failed' }, { status: 500 });
  }
}
