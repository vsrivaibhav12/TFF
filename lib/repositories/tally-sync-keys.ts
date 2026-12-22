import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import type { SyncKeyStatus } from '@/lib/services/tally-key';

// The key used by the automatic Tally sync. The first group runs as the signed-in super admin; the second with the
// service client given by the webhook, before anyone is known.

const missingTable = (e: { code?: string }) => e.code === '42P01' || e.code === 'PGRST205';

/** The working key's status, null when there is none, or 'unavailable' while its database update is not applied. */
export async function getActiveSyncKey(): Promise<SyncKeyStatus | null | 'unavailable'> {
  const { data, error } = await createClient().from('tally_sync_keys').select('created_at, last_attempt_at, last_ok_at, last_error').is('revoked_at', null).maybeSingle();
  if (error) { if (missingTable(error)) return 'unavailable'; throw error; }
  return data ? { createdAt: data.created_at, lastAttemptAt: data.last_attempt_at, lastOkAt: data.last_ok_at, lastError: data.last_error } : null;
}

/** Switch off the working key. Returns how many were switched off (0 or 1). */
export async function revokeSyncKeys(): Promise<number> {
  const { data, error } = await createClient().from('tally_sync_keys').update({ revoked_at: new Date().toISOString() }).is('revoked_at', null).select('id');
  if (error) throw error;
  return data?.length ?? 0;
}

export async function insertSyncKey(keyHash: string, createdBy: string): Promise<void> {
  const { data, error } = await createClient().from('tally_sync_keys').insert({ key_hash: keyHash, created_by: createdBy }).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('The sync key was not saved');
}

export interface KeyOwner { keyId: string; user: { id: string; is_prime_admin: true } }

/** The super admin behind a key, or null when the key is unknown, switched off, or its owner is no longer an active super admin. */
export async function findKeyOwner(sb: SupabaseClient, keyHash: string): Promise<KeyOwner | null> {
  const { data, error } = await sb.from('tally_sync_keys').select('id, users_profile!tally_sync_keys_created_by_fkey(id, role, is_active, is_prime_admin)').eq('key_hash', keyHash).is('revoked_at', null).maybeSingle();
  if (error) { if (missingTable(error)) return null; throw error; }
  const u = data?.users_profile as unknown as { id: string; role: string; is_active: boolean; is_prime_admin: boolean } | undefined;
  if (!data || !u || u.role !== 'admin' || !u.is_active || !u.is_prime_admin) return null;
  return { keyId: data.id, user: { id: u.id, is_prime_admin: true } };
}

/** Stands until the sync ends, so one that is cut off is not shown as working. */
const UNFINISHED = 'The sync started but did not finish';

/** Take this turn to sync. False when another one started less than a minute ago. */
export async function claimAttempt(sb: SupabaseClient, keyId: string, now = Date.now()): Promise<boolean> {
  const { data, error } = await sb.from('tally_sync_keys').update({ last_attempt_at: new Date(now).toISOString(), last_error: UNFINISHED })
    .eq('id', keyId).or(`last_attempt_at.is.null,last_attempt_at.lt.${new Date(now - 60_000).toISOString()}`).select('id');
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

/** Record how the attempt went: null means it worked. */
export async function recordAttempt(sb: SupabaseClient, keyId: string, failure: string | null): Promise<void> {
  const now = new Date().toISOString();
  const { data, error } = await sb.from('tally_sync_keys').update({ last_attempt_at: now, last_error: failure, ...(failure ? {} : { last_ok_at: now }) }).eq('id', keyId).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('The sync result was not saved');
}
