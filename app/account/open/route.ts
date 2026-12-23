import { type NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth/require-role';
import { getOwnNotification } from '@/lib/repositories/notifications';
import { getBillKeyById } from '@/lib/repositories/bill-keys';
import { notificationPath, shortcutPath } from '@/lib/services/push-message';

export const dynamic = 'force-dynamic';

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Where the installed app starts, its taskbar shortcuts and its notifications lead. It sends the person to the right
 * page in their own section, so the app needs no per-role addresses.
 */
export async function GET(request: NextRequest) {
  const { searchParams, pathname, search } = request.nextUrl;
  const go = (path: string) => NextResponse.redirect(new URL(path, request.url));
  const me = await getCurrentUser();
  if (!me) return go(`/login?redirect=${encodeURIComponent(pathname + search)}`);

  const id = searchParams.get('notification');
  if (id) {
    const n = ID.test(id) ? await getOwnNotification(me.id, id) : null;
    if (n?.related_entity_type === 'bill' && n.related_entity_id) {
      const bill = await getBillKeyById(n.related_entity_id);
      if (bill) return go(`/${me.role}/billing?bill=${encodeURIComponent(`${bill.ledgerGuid}~${bill.reference}`)}`);
    }
    // "Start timer" on a task: straight to the list with the task open, because the task's own address drops the rest.
    if (n?.related_entity_type === 'task' && n.related_entity_id && searchParams.get('timer') === '1') {
      return go(`/${me.role}/tasks?dock=task:${n.related_entity_id}&timer=${n.related_entity_id}`);
    }
    return go(notificationPath(me.role, n));
  }
  return go(shortcutPath(me.role, searchParams.get('to')));
}
