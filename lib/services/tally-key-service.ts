import 'server-only';
import { ServiceError } from '@/lib/actions/result';
import * as repo from '@/lib/repositories/tally-sync-keys';
import { writeAudit } from '@/lib/services/audit-service';
import { hashSyncKey, newSyncKey } from '@/lib/services/tally-key';
import type { Actor } from '@/lib/services/tally-sync-service';

function assertSuperAdmin(actor: Actor) {
  if (actor.is_prime_admin !== true) throw new ServiceError('Only a super admin can do this', 'FORBIDDEN');
}

export async function createSyncKey(actor: Actor): Promise<string> {
  assertSuperAdmin(actor);
  const key = newSyncKey();
  const replaced = await repo.revokeSyncKeys();
  await repo.insertSyncKey(hashSyncKey(key), actor.id);
  await writeAudit({ action: 'tally.sync_key_create', entity_type: 'tally_sync', performed_by: actor.id, details: { replaced: replaced > 0 } });
  return key;
}

export async function revokeSyncKey(actor: Actor): Promise<void> {
  assertSuperAdmin(actor);
  if ((await repo.revokeSyncKeys()) === 0) throw new ServiceError('The automatic sync is already off', 'NOT_FOUND');
  await writeAudit({ action: 'tally.sync_key_revoke', entity_type: 'tally_sync', performed_by: actor.id });
}
