import { NextResponse, type NextRequest } from 'next/server';
import { revalidatePath } from 'next/cache';
import { gunzipSync } from 'node:zlib';
import { z } from 'zod';
import { ServiceError } from '@/lib/actions/result';
import { createServiceClient } from '@/lib/supabase/service-role';
import { runWithServiceClient } from '@/lib/supabase/service-scope';
import { claimAttempt, findKeyOwner, recordAttempt } from '@/lib/repositories/tally-sync-keys';
import { hashSyncKey, keyFromHeader } from '@/lib/services/tally-key';
import { tallySnapshotSchema } from '@/lib/services/tally-snapshot';
import { tallySync } from '@/lib/services/tally-sync-wired';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_UNPACKED = 40 * 1024 * 1024;
const bodySchema = z.union([
  z.object({ check: z.literal(true) }),
  z.object({ failure: z.string().min(1).max(500) }),
  z.object({ snapshot: tallySnapshotSchema }),
]);

const say = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status });

/**
 * The Tally PC's helper posts here: a snapshot, a reason it could not read Tally, or a check that its key works.
 * The key is checked before the body is read, and stands for the super admin who made it.
 */
export async function POST(request: NextRequest) {
  const key = keyFromHeader(request.headers.get('authorization'));
  if (!key) return say(401, { error: 'The sync key is missing or not valid' });
  const sb = createServiceClient();
  const owner = await findKeyOwner(sb, hashSyncKey(key));
  if (!owner) return say(401, { error: 'The sync key is not valid. Make a new one on the Tally sync page' });

  const unreadable = async () => {
    const error = 'The helper sent something the portal could not read';
    await recordAttempt(sb, owner.keyId, error);
    return say(400, { error });
  };
  let body: z.infer<typeof bodySchema>;
  try {
    const raw = Buffer.from(await request.arrayBuffer());
    const parsed = bodySchema.safeParse(JSON.parse(gunzipSync(raw, { maxOutputLength: MAX_UNPACKED }).toString('utf8')));
    if (!parsed.success) return unreadable();
    body = parsed.data;
  } catch {
    return unreadable();
  }

  if ('check' in body) return say(200, { ok: true });
  if ('failure' in body) {
    await recordAttempt(sb, owner.keyId, body.failure);
    return say(200, { ok: true });
  }

  const { snapshot } = body;
  if (!(await claimAttempt(sb, owner.keyId))) return say(429, { error: 'Another sync started less than a minute ago' });
  try {
    if (!snapshot.complete) throw new ServiceError('Tally did not send everything, so nothing was changed', 'INCOMPLETE');
    // No confirmed company is ever passed: a person chooses the company once, on the Tally sync page.
    const result = await runWithServiceClient(sb, () => tallySync.ingestSnapshot(owner.user, snapshot, 'scheduled'));
    await recordAttempt(sb, owner.keyId, null);
    revalidatePath('/admin/tally-sync');
    revalidatePath('/admin/clients');
    return say(200, { ok: true, ledgers: result.ledgers, bills: result.billsStored, invoices: result.invoicesStored });
  } catch (e) {
    const known = e instanceof ServiceError;
    if (!known) console.error('[tally auto sync]', e);
    const message = known ? e.message : 'The portal could not save the sync';
    await recordAttempt(sb, owner.keyId, message);
    return say(known ? 422 : 500, { error: message });
  }
}
