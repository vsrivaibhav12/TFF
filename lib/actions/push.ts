'use server';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/require-role';
import { ok, fail, type ActionResult } from '@/lib/actions/result';
import { rateLimitByUser } from '@/lib/rate-limit';
import { deleteOwnPushSubscription, savePushSubscription } from '@/lib/repositories/push-subscriptions';
import { insertNotifications } from '@/lib/services/notification-service';
import { isPushEndpoint } from '@/lib/services/push-message';

const subscriptionSchema = z.object({
  endpoint: z.string().max(1000).refine(isPushEndpoint, 'This browser is not supported'),
  p256dh: z.string().min(1).max(200),
  auth: z.string().min(1).max(100),
});

const client = () => createClient() as unknown as SupabaseClient;
const message = (e: unknown) => (e as { message?: string })?.message ?? 'unknown';

/** Everyone manages desktop notifications for their own computers, so there is no capability to check. */
export async function savePushSubscriptionAction(input: z.infer<typeof subscriptionSchema>): Promise<ActionResult<void>> {
  try {
    await requireRole(['admin', 'team']);
    const parsed = subscriptionSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');
    await savePushSubscription(client(), parsed.data);
    return ok(undefined);
  } catch (e: unknown) {
    console.error('[push] not saved', message(e));
    return fail('Desktop notifications could not be turned on. Please try again later.', 'DB');
  }
}

export async function removePushSubscriptionAction(endpoint: string): Promise<ActionResult<void>> {
  try {
    const me = await requireRole(['admin', 'team']);
    if (typeof endpoint !== 'string' || endpoint.length > 1000) return fail('Invalid input', 'VALIDATION');
    await deleteOwnPushSubscription(client(), me.id, endpoint);
    return ok(undefined);
  } catch (e: unknown) {
    return fail(message(e), 'DB');
  }
}

export async function sendTestNotificationAction(): Promise<ActionResult<void>> {
  try {
    const me = await requireRole(['admin', 'team']);
    const limit = await rateLimitByUser(me.id, 'push:test', { maxRequests: 5, windowMs: 60_000 });
    if (!limit.allowed) return fail('Please wait a minute before sending another test.', 'RATE_LIMITED');
    const { error } = await insertNotifications(client(), [{
      user_id: me.id,
      notification_type: 'system_alert',
      title: 'Test notification',
      message: 'Desktop notifications are working on this computer.',
      send_via_email: false,
      email_sent: true, // nothing to add to the email digest
    }]);
    return error ? fail(error.message, 'DB') : ok(undefined);
  } catch (e: unknown) {
    return fail(message(e), 'UNKNOWN');
  }
}
