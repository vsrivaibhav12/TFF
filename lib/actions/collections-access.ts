'use server';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth/require-role';
import type { ActionResult } from '@/lib/actions/result';
import { guarded, parse, uuid } from '@/lib/actions/run';
import { collectionsAccess } from '@/lib/services/collections-access-wired';

// Admin role first; the service then requires a super admin. The database is the real lock.

const schema = z.object({
  userId: uuid,
  mode: z.enum(['none', 'all', 'selected']),
  groupIds: z.array(uuid).max(500),
  clientIds: z.array(uuid).max(3000),
});

export async function setCollectionsAccessAction(input: unknown): Promise<ActionResult<{ added: number; removed: number }>> {
  const me = await requireRole(['admin']);
  return guarded(async () => {
    const i = parse(schema, input);
    const result = await collectionsAccess.setAccess(me, { userId: i.userId, input: { mode: i.mode, groupIds: i.groupIds, clientIds: i.clientIds } });
    revalidatePath(`/admin/team/${i.userId}/capabilities`);
    return result;
  });
}
