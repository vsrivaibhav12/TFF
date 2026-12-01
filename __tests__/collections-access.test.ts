import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { covers, grantsFromInput, grantsToInput, describeGrants, type Grant } from '../lib/services/collections-access';

const client = (id: string, groupId: string | null = 'g1') => ({ id, groupId });

describe('covers', () => {
  test('an all grant covers every client, including clients with no group', () => {
    const g: Grant[] = [{ scope: 'all' }];
    assert.equal(covers(g, client('c1')), true);
    assert.equal(covers(g, client('c2', null)), true);
  });
  test('a group grant covers clients in that group only', () => {
    const g: Grant[] = [{ scope: 'group', groupId: 'g1' }];
    assert.equal(covers(g, client('c1', 'g1')), true);
    assert.equal(covers(g, client('c2', 'g2')), false);
    assert.equal(covers(g, client('c3', null)), false);
  });
  test('a client grant covers that client only, whatever its group', () => {
    const g: Grant[] = [{ scope: 'client', clientId: 'c9' }];
    assert.equal(covers(g, client('c9', 'g5')), true);
    assert.equal(covers(g, client('c8', 'g5')), false);
  });
  test('several grants combine, and no grants cover nothing', () => {
    const g: Grant[] = [{ scope: 'group', groupId: 'g1' }, { scope: 'client', clientId: 'c9' }];
    assert.equal(covers(g, client('c1', 'g1')), true);
    assert.equal(covers(g, client('c9', 'g2')), true);
    assert.equal(covers(g, client('c5', 'g3')), false);
    assert.equal(covers([], client('c1')), false);
  });
  test('a malformed grant (group grant without a group) covers nothing rather than everything', () => {
    assert.equal(covers([{ scope: 'group', groupId: null }], client('c1', null)), false);
    assert.equal(covers([{ scope: 'client', clientId: undefined }], client('c1')), false);
  });
});

describe('grantsFromInput and grantsToInput', () => {
  test('none gives no grants; all gives one all grant and ignores any selection', () => {
    assert.deepEqual(grantsFromInput({ mode: 'none', groupIds: ['g1'], clientIds: ['c1'] }), []);
    assert.deepEqual(grantsFromInput({ mode: 'all', groupIds: ['g1'], clientIds: ['c1'] }), [{ scope: 'all' }]);
  });
  test('selected gives one grant per distinct group and client, without duplicates', () => {
    const g = grantsFromInput({ mode: 'selected', groupIds: ['g1', 'g1', 'g2'], clientIds: ['c1', 'c1'] });
    assert.deepEqual(g, [
      { scope: 'group', groupId: 'g1' }, { scope: 'group', groupId: 'g2' }, { scope: 'client', clientId: 'c1' },
    ]);
  });
  test('selected with nothing chosen gives no grants', () => {
    assert.deepEqual(grantsFromInput({ mode: 'selected', groupIds: [], clientIds: [] }), []);
  });
  test('grants convert back to the form input and round trip', () => {
    assert.deepEqual(grantsToInput([]), { mode: 'none', groupIds: [], clientIds: [] });
    assert.deepEqual(grantsToInput([{ scope: 'all' }, { scope: 'group', groupId: 'g1' }]), { mode: 'all', groupIds: [], clientIds: [] });
    const sel = grantsToInput([{ scope: 'group', groupId: 'g1' }, { scope: 'client', clientId: 'c1' }]);
    assert.deepEqual(sel, { mode: 'selected', groupIds: ['g1'], clientIds: ['c1'] });
    assert.deepEqual(grantsFromInput(sel), [{ scope: 'group', groupId: 'g1' }, { scope: 'client', clientId: 'c1' }]);
  });
});

describe('describeGrants', () => {
  test('says all receivables, a count of groups and clients, or no access', () => {
    assert.equal(describeGrants([{ scope: 'all' }]), 'All receivables');
    assert.equal(describeGrants([]), 'No access');
    assert.equal(describeGrants([{ scope: 'group', groupId: 'a' }, { scope: 'group', groupId: 'b' }, { scope: 'client', clientId: 'c' }]), '2 groups and 1 client');
    assert.equal(describeGrants([{ scope: 'group', groupId: 'a' }]), '1 group');
    assert.equal(describeGrants([{ scope: 'client', clientId: 'c' }, { scope: 'client', clientId: 'd' }]), '2 clients');
  });
});
