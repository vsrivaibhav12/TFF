import { type NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth/require-role';
import { getOwnNotification } from '@/lib/repositories/notifications';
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
  if (id) return go(notificationPath(me.role, ID.test(id) ? await getOwnNotification(me.id, id) : null));
  return go(shortcutPath(me.role, searchParams.get('to')));
}
