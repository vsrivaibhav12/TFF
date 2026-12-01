import { ServiceError } from '@/lib/actions/result';
import type * as Repo from '@/lib/repositories/collections-access';
import type { AuditEntry } from '@/lib/services/audit-service';
import { grantsFromInput, grantsToInput, type Grant, type GrantInput } from '@/lib/services/collections-access';

// Who can reach which receivables. Only a super admin changes it; admins already reach everything,
// so a grant is only meaningful for team members. The database enforces the same rule (row level security).

export interface AccessDeps {
  repo: typeof Repo;
  audit: (entry: Pick<AuditEntry, 'action' | 'entity_type' | 'entity_id' | 'performed_by' | 'details'>) => Promise<void>;
}

export interface Actor { id: string; is_prime_admin?: boolean | null }

const key = (g: Grant) => `${g.scope}:${g.groupId ?? ''}:${g.clientId ?? ''}`;

export function makeCollectionsAccessService({ repo, audit }: AccessDeps) {
  async function setAccess(actor: Actor, input: { userId: string; input: GrantInput }): Promise<{ added: number; removed: number }> {
    if (actor.is_prime_admin !== true) throw new ServiceError('Only a super admin can change receivables access', 'FORBIDDEN');
    const user = await repo.getUser(input.userId);
    if (!user) throw new ServiceError('Person not found', 'NOT_FOUND');
    if (user.role === 'admin') throw new ServiceError('Admins already reach every receivable', 'ADMIN_TARGET');
    if (!user.isActive) throw new ServiceError('This person is not active', 'INACTIVE');

    const before = await repo.listGrants(input.userId);
    const after = grantsFromInput(input.input);
    const beforeKeys = new Set(before.map(key));
    const afterKeys = new Set(after.map(key));
    const add = after.filter((g) => !beforeKeys.has(key(g)));
    const remove = before.filter((g) => !afterKeys.has(key(g)));
    if (add.length === 0 && remove.length === 0) return { added: 0, removed: 0 };

    await repo.applyGrantChanges(input.userId, add, remove, actor.id);
    await audit({ action: 'collections.access_set', entity_type: 'user', entity_id: input.userId, performed_by: actor.id, details: { before, after } });
    return { added: add.length, removed: remove.length };
  }

  async function getAccess(actor: Actor, userId: string): Promise<GrantInput> {
    void actor;
    return grantsToInput(await repo.listGrants(userId));
  }

  return { setAccess, getAccess };
}

export type CollectionsAccessService = ReturnType<typeof makeCollectionsAccessService>;
