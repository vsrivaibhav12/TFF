import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface PushTarget { notification_id: string; subscription_id: string; endpoint: string; p256dh: string; auth: string }

export async function savePushSubscription(sb: SupabaseClient, s: { endpoint: string; p256dh: string; auth: string }): Promise<void> {
  const { error } = await sb.rpc('save_push_subscription', { p_endpoint: s.endpoint, p_p256dh: s.p256dh, p_auth: s.auth });
  if (error) throw error;
}

export async function deleteOwnPushSubscription(sb: SupabaseClient, userId: string, endpoint: string): Promise<void> {
  const { error } = await sb.from('push_subscriptions').delete().eq('user_id', userId).eq('endpoint', endpoint);
  if (error) throw error;
}

/** Desktop addresses of the people these new notifications are for. */
export async function listPushTargets(sb: SupabaseClient, notificationIds: string[]): Promise<PushTarget[]> {
  const { data, error } = await sb.rpc('push_targets', { p_notification_ids: notificationIds });
  if (error) throw error;
  return (data ?? []) as PushTarget[];
}

/** Removes addresses that no longer exist. Only the scheduled jobs may do this for other people; for anyone else it changes nothing. */
export async function deletePushSubscriptions(sb: SupabaseClient, ids: string[]): Promise<void> {
  const { error } = await sb.from('push_subscriptions').delete().in('id', ids);
  if (error) throw error;
}
