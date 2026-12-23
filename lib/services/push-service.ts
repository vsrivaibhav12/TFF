import 'server-only';
import { sendNotification } from 'web-push';
import type { SupabaseClient } from '@supabase/supabase-js';
import { deletePushSubscriptions, listPushTargets } from '@/lib/repositories/push-subscriptions';
import { isPushEndpoint, pushPayload } from '@/lib/services/push-message';
import { chunkArray } from '@/lib/supabase/fetch-all';

/** The public half of the key pair, which the browser needs to subscribe. Null when desktop notifications are not set up. */
export const pushPublicKey = (): string | null => (process.env.VAPID_PRIVATE_KEY && process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) || null;

/**
 * Show these notifications on the desktops of the people they are for. Never throws: the notification is already saved
 * and in the bell, so a push that fails only loses the pop-up.
 */
export async function pushNotifications(sb: SupabaseClient, items: Array<{ id: string; title: string; message: string; related_entity_type?: string | null }>): Promise<void> {
  const publicKey = pushPublicKey();
  if (!publicKey || items.length === 0) return;
  try {
    const byId = new Map(items.map((n) => [n.id, n]));
    const vapidDetails = { subject: 'https://www.fiscalfulcrum.in', publicKey, privateKey: process.env.VAPID_PRIVATE_KEY! };
    const gone: string[] = [];
    for (const ids of chunkArray([...byId.keys()], 100)) {
      const targets = (await listPushTargets(sb, ids)).filter((t) => isPushEndpoint(t.endpoint));
      await Promise.all(targets.map(async (t) => {
        try {
          await sendNotification(
            { endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } },
            pushPayload(byId.get(t.notification_id)!),
            { vapidDetails, TTL: 12 * 3600, timeout: 5000 },
          );
        } catch (e: unknown) {
          const status = (e as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) gone.push(t.subscription_id);
          else console.error('[push] not delivered', status ?? (e instanceof Error ? e.message : e));
        }
      }));
    }
    if (gone.length > 0) await deletePushSubscriptions(sb, gone);
  } catch (e: unknown) {
    console.error('[push] skipped', (e as { message?: string })?.message ?? e);
  }
}
