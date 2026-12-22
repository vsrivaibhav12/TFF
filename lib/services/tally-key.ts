import { createHash, randomBytes } from 'node:crypto';

/** The key the Tally PC sends. Shown once; only its fingerprint is stored. */
export const newSyncKey = () => `tffsync_${randomBytes(32).toString('base64url')}`;
export const hashSyncKey = (key: string) => createHash('sha256').update(key).digest('hex');

/** The key from an Authorization header, or null when it is not one of ours. */
export function keyFromHeader(header: string | null): string | null {
  const m = /^Bearer (tffsync_[A-Za-z0-9_-]{43})$/.exec(header ?? '');
  return m ? m[1] : null;
}

export interface SyncKeyStatus { createdAt: string; lastAttemptAt: string | null; lastOkAt: string | null; lastError: string | null }
export type SyncHealth = { tone: 'good' | 'warn' | 'bad' | 'mute'; text: string; detail: string | null };

const DAY = 86_400_000;

/** What the Tally screen says about the automatic sync. Three quiet days (a weekend plus a holiday) is when it needs a look. */
export function syncHealth(s: SyncKeyStatus, now: number): SyncHealth {
  if (!s.lastAttemptAt) return { tone: 'mute', text: 'Waiting for the first sync', detail: 'Set up the helper on the Tally computer with this key.' };
  if (s.lastError) return { tone: 'bad', text: 'Last sync did not work', detail: s.lastError };
  if (now - Date.parse(s.lastOkAt ?? s.createdAt) > 3 * DAY) return { tone: 'warn', text: 'No sync for over 3 days', detail: 'Check that the Tally computer is on, with Tally and the connector open.' };
  return { tone: 'good', text: 'Working', detail: null };
}
