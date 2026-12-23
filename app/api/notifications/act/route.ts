import { type NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth/require-role';
import { checkOutAction } from '@/lib/actions/attendance';
import { quickBillUpdateAction, undoQuickBillUpdateAction } from '@/lib/actions/billing';
import { markNotificationReadAction } from '@/lib/actions/notifications';
import type { ActionResult } from '@/lib/actions/result';
import { getBillKeyById } from '@/lib/repositories/bill-keys';
import { countUnreadNotifications, getOwnNotification } from '@/lib/repositories/notifications';
import { canAct, UNDO_FOLLOW_UP, type NotificationButton } from '@/lib/services/push-message';
import { formatDateIST, todayIST } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
interface Done { message: string | null; actions?: NotificationButton[] }

/**
 * A button on a desktop notification, pressed without the portal being open. It runs the same actions as the screens,
 * with the same checks, for the person signed in on that computer, and only what that kind of notification offers.
 */
export async function POST(request: NextRequest) {
  const no = (message: string, status: number) => NextResponse.json({ ok: false, message }, { status });
  // Only the portal's own service worker may call this.
  if (request.headers.get('sec-fetch-site') !== 'same-origin') return no('Not allowed', 403);
  const me = await getCurrentUser();
  if (!me) return no('You are signed out. Click to sign in.', 401);

  const body = (await request.json().catch(() => null)) as { id?: unknown; action?: unknown } | null;
  const id = typeof body?.id === 'string' && ID.test(body.id) ? body.id : null;
  const action = typeof body?.action === 'string' ? body.action : '';
  const n = id ? await getOwnNotification(me.id, id) : null;
  if (!id || !n || !canAct(n.related_entity_type, action)) return no('This cannot be done from here. Click to open the portal.', 400);

  try {
    const r = await run(action, n);
    if (!r.success) return no(r.error, 409);
    await markNotificationReadAction(id);
    return NextResponse.json({ ok: true, ...r.data, unread: await countUnreadNotifications(me.id) });
  } catch (e: unknown) {
    console.error('[notifications/act]', action, (e as { message?: string })?.message ?? e);
    return no('Something went wrong. Click to open the portal.', 500);
  }
}

async function run(action: string, n: { related_entity_id: string | null; created_at: string }): Promise<ActionResult<Done>> {
  const done = (r: ActionResult<unknown>, d: Done): ActionResult<Done> => (r.success ? { success: true, data: d } : r);
  if (action === 'read') return { success: true, data: { message: null } };
  if (action === 'check-out') {
    // Yesterday's reminder must not check somebody out this morning. created_at is stored in UTC without a zone.
    const sentOn = new Date(`${n.created_at}Z`).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    if (sentOn !== todayIST()) return { success: false, error: 'This reminder is from an earlier day. Click to open the portal.' };
    return done(await checkOutAction(), { message: 'You are checked out for today.' });
  }
  const bill = n.related_entity_id ? await getBillKeyById(n.related_entity_id) : null;
  if (!bill) return { success: false, error: 'This bill is no longer in your list.' };
  if (action === 'followed-up') {
    const r = await quickBillUpdateAction({ ...bill, kind: 'followed_up' });
    return done(r, { message: r.success ? `Follow-up logged. The next one is on ${formatDateIST(r.data.nextFollowUpDate)}.` : null, actions: [UNDO_FOLLOW_UP] });
  }
  return done(await undoQuickBillUpdateAction(bill), { message: 'The follow-up was taken back.' });
}
