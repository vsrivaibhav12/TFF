'use client';
import { removePushSubscriptionAction, savePushSubscriptionAction } from '@/lib/actions/push';

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? '';

// Remembered per person and per browser, so signing out and in again brings notifications back for them and for nobody else.
const choiceKey = (userId: string) => `tff-desktop-notifications:${userId}`;

export type DesktopState = 'unsupported' | 'blocked' | 'off' | 'on';

const supported = () => !!PUBLIC_KEY && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export function desktopState(userId: string): DesktopState {
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && localStorage.getItem(choiceKey(userId)) === 'on' ? 'on' : 'off';
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const raw = atob(base64url.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function subscribe(): Promise<string | null> {
  await navigator.serviceWorker.register('/sw.js');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription())
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(PUBLIC_KEY) }));
  const { endpoint, keys } = sub.toJSON();
  const r = await savePushSubscriptionAction({ endpoint: endpoint ?? '', p256dh: keys?.p256dh ?? '', auth: keys?.auth ?? '' });
  return r.success ? null : r.error;
}

/** Ask the browser and switch notifications on. Returns what went wrong, or null. */
export async function turnOnDesktopNotifications(userId: string): Promise<string | null> {
  if (!supported()) return 'This browser does not support desktop notifications.';
  if ((await Notification.requestPermission()) !== 'granted') return 'The browser did not allow notifications.';
  try {
    const error = await subscribe();
    if (!error) localStorage.setItem(choiceKey(userId), 'on');
    return error;
  } catch {
    return 'The browser could not turn on notifications. Check that they are allowed for this site and in Windows settings.';
  }
}

/** Stop notifications on this browser. Never throws and never takes long, so signing out always works. */
export async function forgetThisDesktop(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const work = (async () => {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) await Promise.all([sub.unsubscribe(), removePushSubscriptionAction(sub.endpoint)]);
    if ('clearAppBadge' in navigator) await navigator.clearAppBadge();
  })().catch(() => {});
  await Promise.race([work, new Promise((r) => setTimeout(r, 3000))]);
}

export async function turnOffDesktopNotifications(userId: string): Promise<void> {
  localStorage.removeItem(choiceKey(userId));
  await forgetThisDesktop();
}

/** On opening the portal: keep this computer's address current for this person, or drop one somebody else left behind. */
export async function restoreDesktopNotifications(userId: string): Promise<void> {
  try {
    if (!('serviceWorker' in navigator)) return;
    if (desktopState(userId) === 'on') await subscribe();
    else await forgetSubscriptionOfSomebodyElse();
  } catch {
    // Tried again the next time the portal opens.
  }
}

async function forgetSubscriptionOfSomebodyElse(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration('/');
  await (await reg?.pushManager?.getSubscription())?.unsubscribe();
}
