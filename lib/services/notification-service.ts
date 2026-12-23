import 'server-only';
import { randomUUID } from 'node:crypto';
import { after } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { Resend } from 'resend';
import { escapeHtml } from '@/lib/utils';
import { pushNotifications } from '@/lib/services/push-service';

export type NotificationType =
  | 'task_assigned' | 'task_due_soon' | 'task_completed' | 'task_overdue'
  | 'document_uploaded' | 'document_request' | 'query_received' | 'compliance_due' | 'payment_reminder'
  | 'team_alert' | 'system_alert' | 'other';

export interface NotifyInput {
  user_id: string;
  type: NotificationType;
  title: string;
  message: string;
  related_entity_type?: string;
  related_entity_id?: string;
  /** Force send the email immediately, ignoring digest preference. */
  immediate?: boolean;
}

export interface NewNotification {
  user_id: string;
  notification_type: string;
  title: string;
  message: string;
  related_entity_type?: string | null;
  related_entity_id?: string | null;
  send_via_email?: boolean;
  email_sent?: boolean;
}

/**
 * Save notifications and show them on the desktops of the people they are for.
 *
 * The ids are made here and never read back: people may only read their own notifications, so asking the database to
 * return a row written for somebody else makes it refuse the whole insert.
 */
export async function insertNotifications(sb: SupabaseClient, rows: NewNotification[]): Promise<{ error: { message: string } | null }> {
  if (rows.length === 0) return { error: null };
  const withIds = rows.map((r) => ({ id: randomUUID(), ...r }));
  const { error } = await sb.from('notifications').insert(withIds);
  if (error) return { error };
  const push = () => pushNotifications(sb, withIds);
  try {
    // After the response, so nobody waits for the browser's push service.
    after(push);
  } catch {
    // Not inside a request (a script or a test).
    await push();
  }
  return { error: null };
}

/**
 * Central notification entry-point. Writes the in-app row (if user prefs allow), shows it on the person's desktop,
 * and sends email immediately when the user prefers 'immediate' OR when the caller passes immediate=true.
 *
 * Uses the signed-in person's client. A scheduled job has nobody signed in, so it must pass its service client.
 *
 * Idempotency: callers should de-dupe at the source (we do not de-dupe here).
 */
export async function notify(input: NotifyInput, client?: SupabaseClient) {
  const sb = client ?? (createClient() as unknown as SupabaseClient);

  // Read user's prefs (creating defaults if absent)
  const { data: prefRow } = await sb
    .from('notification_preferences')
    .select('email_frequency, in_app_enabled')
    .eq('user_id', input.user_id)
    .maybeSingle();
  const prefs = prefRow ?? { email_frequency: 'daily', in_app_enabled: true };

  // Email first, so the row can record whether it went: it cannot be changed afterwards for somebody else.
  let emailSent = false;
  if ((input.immediate || prefs.email_frequency === 'immediate') && prefs.email_frequency !== 'off') {
    try {
      emailSent = await sendOneOffEmail(sb, input);
    } catch (e: unknown) {
      console.error('[notify] email not sent', e instanceof Error ? e.message : e);
    }
  }

  if (prefs.in_app_enabled !== false) {
    const { error } = await insertNotifications(sb, [{
      user_id: input.user_id,
      notification_type: input.type,
      title: input.title,
      message: input.message,
      related_entity_type: input.related_entity_type ?? null,
      related_entity_id: input.related_entity_id ?? null,
      send_via_email: prefs.email_frequency !== 'off',
      email_sent: emailSent,
    }]);
    // The action that caused it has already happened, so it must not look like it failed.
    if (error) console.error('[notify] not saved:', error.message);
  }
}

async function sendOneOffEmail(sb: SupabaseClient, input: NotifyInput): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL || 'noreply@thefiscalfulcrum.com';
  if (!apiKey) return false;

  const { data: profile } = await sb
    .from('users_profile')
    .select('email, full_name')
    .eq('id', input.user_id)
    .maybeSingle();
  if (!profile?.email) return false;

  const { error } = await new Resend(apiKey).emails.send({
    from,
    to: profile.email,
    subject: `[TFF] ${input.title}`,
    html: emailHtml(profile.full_name ?? '', input),
  });
  if (error) console.error('[notify] email not sent', error.message);
  return !error;
}

function emailHtml(name: string, n: NotifyInput) {
  const safeName = escapeHtml(name || 'there');
  const safeTitle = escapeHtml(n.title);
  const safeMessage = escapeHtml(n.message);
  return `<!doctype html><html><body style="font-family:Inter,Arial,sans-serif;color:#18181b;background:#fafafa;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e4e4e7;border-radius:12px;padding:24px">
    <h2 style="margin:0 0 8px;font-size:18px;color:#0f766e">The Fiscal Fulcrum</h2>
    <p style="margin:0 0 16px;color:#52525b;font-size:14px">Hi ${safeName},</p>
    <h3 style="margin:0 0 8px;font-size:16px">${safeTitle}</h3>
    <p style="margin:0 0 16px;color:#3f3f46;font-size:14px;line-height:1.5">${safeMessage}</p>
    <p style="margin:24px 0 0;font-size:12px;color:#71717a">This is an automated message. Manage your preferences inside the portal under Account → Notifications.</p>
  </div></body></html>`;
}
