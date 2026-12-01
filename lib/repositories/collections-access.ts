import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { fetchAll, chunkArray } from '@/lib/supabase/fetch-all';
import type { Grant } from '@/lib/services/collections-access';

// Database access only. Row level security: anyone can read their own grants and admins read all;
// only the super admin can add or remove them.

export async function getUser(id: string): Promise<{ id: string; role: string; isActive: boolean; fullName: string } | null> {
  const sb = createClient();
  const { data, error } = await sb.from('users_profile').select('id, role, is_active, is_deleted, full_name').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data || data.is_deleted) return null;
  return { id: data.id, role: data.role, isActive: !!data.is_active, fullName: data.full_name };
}

const toGrant = (r: any): Grant => ({ scope: r.scope, groupId: r.group_id, clientId: r.client_id });

export async function listGrants(userId: string): Promise<Grant[]> {
  const sb = createClient();
  const { data, error } = await sb.from('collections_access').select('scope, group_id, client_id').eq('user_id', userId);
  if (error) throw error;
  return (data ?? []).map(toGrant);
}

/** Every person's grants, for the team list. Paged: at most a few hundred rows, but never assume. */
export async function listAllGrants(): Promise<Array<{ userId: string; grant: Grant }>> {
  const sb = createClient();
  const rows = await fetchAll<any>(() => sb.from('collections_access').select('id, user_id, scope, group_id, client_id'));
  return rows.map((r) => ({ userId: r.user_id as string, grant: toGrant(r) }));
}

export async function applyGrantChanges(userId: string, add: Grant[], remove: Grant[], grantedBy: string): Promise<void> {
  const sb = createClient();
  // Remove first, then add, so a change from one grant to another never briefly leaves both.
  for (const g of remove) {
    let q = sb.from('collections_access').delete().eq('user_id', userId).eq('scope', g.scope);
    q = g.groupId ? q.eq('group_id', g.groupId) : q.is('group_id', null);
    q = g.clientId ? q.eq('client_id', g.clientId) : q.is('client_id', null);
    const { data, error } = await q.select('id');
    if (error) throw error;
    if (!data || data.length === 0) throw new Error('remove access: no row changed');
  }
  for (const part of chunkArray(add, 200)) {
    if (part.length === 0) continue;
    const { data, error } = await sb.from('collections_access')
      .insert(part.map((g) => ({ user_id: userId, scope: g.scope, group_id: g.groupId ?? null, client_id: g.clientId ?? null, granted_by: grantedBy })))
      .select('id');
    if (error) throw error;
    if (!data || data.length !== part.length) throw new Error('grant access: not every row was saved');
  }
}

/** Names for the picker: the TFF groups, and the names of clients that already hold a grant. */
export async function listGroups(): Promise<Array<{ id: string; name: string }>> {
  const sb = createClient();
  const rows = await fetchAll<any>(() => sb.from('client_groups').select('id, name').eq('is_deleted', false));
  return rows.map((r) => ({ id: r.id as string, name: r.name as string })).sort((a, b) => a.name.localeCompare(b.name));
}

export async function clientNames(ids: string[]): Promise<Map<string, string>> {
  const sb = createClient();
  const out = new Map<string, string>();
  for (const part of chunkArray([...new Set(ids)], 150)) {
    if (part.length === 0) continue;
    const { data, error } = await sb.from('clients').select('id, business_name').in('id', part);
    if (error) throw error;
    for (const c of data ?? []) out.set(c.id, c.business_name);
  }
  return out;
}
