import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { makeCollectionsAccessService, type AccessDeps } from '../lib/services/collections-access-service';
import type { Grant } from '../lib/services/collections-access';

const superAdmin = { id: 'sa', is_prime_admin: true };
const ordinaryAdmin = { id: 'ad', is_prime_admin: false };

function fake(opts: { target?: { id: string; role: string; isActive: boolean } | null; existing?: Grant[] } = {}) {
  const calls: Record<string, any[][]> = {};
  const rec = (name: string, ret?: any) => async (...a: any[]) => { (calls[name] ??= []).push(a); return ret; };
  const audits: any[] = [];
  const repo: any = {
    getUser: async () => (opts.target === undefined ? { id: 'u1', role: 'team', isActive: true } : opts.target),
    listGrants: async () => opts.existing ?? [],
    applyGrantChanges: rec('applyGrantChanges'),
  };
  const deps: AccessDeps = { repo, audit: async (e) => { audits.push(e); } };
  return { svc: makeCollectionsAccessService(deps), calls, audits };
}

describe('setAccess', () => {
  test('only a super admin can change anyone\'s access', async () => {
    const { svc, calls } = fake();
    await assert.rejects(svc.setAccess(ordinaryAdmin, { userId: 'u1', input: { mode: 'all', groupIds: [], clientIds: [] } }), (e: any) => e.code === 'FORBIDDEN');
    assert.equal(calls.applyGrantChanges, undefined);
  });
  test('giving all receivables adds one all grant and removes nothing it replaces from the audit trail', async () => {
    const { svc, calls, audits } = fake({ existing: [{ scope: 'group', groupId: 'g1' }] });
    await svc.setAccess(superAdmin, { userId: 'u1', input: { mode: 'all', groupIds: [], clientIds: [] } });
    const [userId, add, remove, by] = calls.applyGrantChanges[0];
    assert.equal(userId, 'u1');
    assert.deepEqual(add, [{ scope: 'all' }]);
    assert.deepEqual(remove, [{ scope: 'group', groupId: 'g1' }]);
    assert.equal(by, 'sa');
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, 'collections.access_set');
    assert.deepEqual(audits[0].details.after, [{ scope: 'all' }]);
    assert.deepEqual(audits[0].details.before, [{ scope: 'group', groupId: 'g1' }]);
  });
  test('only the difference is applied: a kept grant is neither removed nor added again', async () => {
    const { svc, calls } = fake({ existing: [{ scope: 'group', groupId: 'g1' }, { scope: 'client', clientId: 'c1' }] });
    await svc.setAccess(superAdmin, { userId: 'u1', input: { mode: 'selected', groupIds: ['g1', 'g2'], clientIds: [] } });
    const [, add, remove] = calls.applyGrantChanges[0];
    assert.deepEqual(add, [{ scope: 'group', groupId: 'g2' }]);
    assert.deepEqual(remove, [{ scope: 'client', clientId: 'c1' }]);
  });
  test('no change writes nothing and leaves no audit entry', async () => {
    const { svc, calls, audits } = fake({ existing: [{ scope: 'all' }] });
    await svc.setAccess(superAdmin, { userId: 'u1', input: { mode: 'all', groupIds: [], clientIds: [] } });
    assert.equal(calls.applyGrantChanges, undefined);
    assert.equal(audits.length, 0);
  });
  test('removing access (none) removes every grant', async () => {
    const { svc, calls } = fake({ existing: [{ scope: 'all' }] });
    await svc.setAccess(superAdmin, { userId: 'u1', input: { mode: 'none', groupIds: [], clientIds: [] } });
    const [, add, remove] = calls.applyGrantChanges[0];
    assert.deepEqual(add, []);
    assert.deepEqual(remove, [{ scope: 'all' }]);
  });
  test('admins already reach everything, so granting an admin is refused; a missing or inactive person is refused too', async () => {
    await assert.rejects(fake({ target: { id: 'u1', role: 'admin', isActive: true } }).svc.setAccess(superAdmin, { userId: 'u1', input: { mode: 'all', groupIds: [], clientIds: [] } }), (e: any) => e.code === 'ADMIN_TARGET');
    await assert.rejects(fake({ target: null }).svc.setAccess(superAdmin, { userId: 'u1', input: { mode: 'all', groupIds: [], clientIds: [] } }), (e: any) => e.code === 'NOT_FOUND');
    await assert.rejects(fake({ target: { id: 'u1', role: 'team', isActive: false } }).svc.setAccess(superAdmin, { userId: 'u1', input: { mode: 'all', groupIds: [], clientIds: [] } }), (e: any) => e.code === 'INACTIVE');
  });
});

describe('getAccess', () => {
  test('returns the stored grants as the form input for anyone who is an admin', async () => {
    const { svc } = fake({ existing: [{ scope: 'group', groupId: 'g1' }] });
    assert.deepEqual(await svc.getAccess(ordinaryAdmin, 'u1'), { mode: 'selected', groupIds: ['g1'], clientIds: [] });
  });
});
