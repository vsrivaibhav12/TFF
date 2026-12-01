// Who can reach which receivables. Pure: no database, no HTTP.
//
// A person is granted all receivables, chosen groups, or chosen clients (several grants combine).
// Capabilities decide what they can do (view, manage); grants decide which clients. The database
// enforces the same rule in collections_covers(); this module is for screens and tests.

export type GrantScope = 'all' | 'group' | 'client';

export interface Grant {
  scope: GrantScope;
  groupId?: string | null;
  clientId?: string | null;
}

export interface GrantInput {
  mode: 'none' | 'all' | 'selected';
  groupIds: string[];
  clientIds: string[];
}

/** True when any grant covers the client. A malformed grant covers nothing. */
export function covers(grants: Grant[], client: { id: string; groupId: string | null }): boolean {
  return grants.some((g) => {
    if (g.scope === 'all') return true;
    if (g.scope === 'group') return !!g.groupId && g.groupId === client.groupId;
    if (g.scope === 'client') return !!g.clientId && g.clientId === client.id;
    return false;
  });
}

const distinct = (ids: string[]) => [...new Set(ids.filter(Boolean))];

/** Turn the access form into grants. All wins over a selection; duplicates are dropped. */
export function grantsFromInput(input: GrantInput): Grant[] {
  if (input.mode === 'none') return [];
  if (input.mode === 'all') return [{ scope: 'all' }];
  return [
    ...distinct(input.groupIds).map((groupId): Grant => ({ scope: 'group', groupId })),
    ...distinct(input.clientIds).map((clientId): Grant => ({ scope: 'client', clientId })),
  ];
}

/** Turn stored grants back into the access form. */
export function grantsToInput(grants: Grant[]): GrantInput {
  if (grants.some((g) => g.scope === 'all')) return { mode: 'all', groupIds: [], clientIds: [] };
  const groupIds = distinct(grants.filter((g) => g.scope === 'group').map((g) => g.groupId ?? ''));
  const clientIds = distinct(grants.filter((g) => g.scope === 'client').map((g) => g.clientId ?? ''));
  return groupIds.length + clientIds.length === 0 ? { mode: 'none', groupIds: [], clientIds: [] } : { mode: 'selected', groupIds, clientIds };
}

export function describeGrants(grants: Grant[]): string {
  if (grants.some((g) => g.scope === 'all')) return 'All receivables';
  const groups = distinct(grants.filter((g) => g.scope === 'group').map((g) => g.groupId ?? '')).length;
  const clients = distinct(grants.filter((g) => g.scope === 'client').map((g) => g.clientId ?? '')).length;
  const parts: string[] = [];
  if (groups) parts.push(`${groups} ${groups === 1 ? 'group' : 'groups'}`);
  if (clients) parts.push(`${clients} ${clients === 1 ? 'client' : 'clients'}`);
  return parts.length ? parts.join(' and ') : 'No access';
}
