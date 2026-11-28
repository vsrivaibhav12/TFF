import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { tallySnapshotSchema, debtorLedgers, canMarkMissing, type TallySnapshot } from '../lib/services/tally-snapshot';

const snap = (over: Partial<TallySnapshot> = {}): TallySnapshot => ({
  company: 'SVMD & Associates',
  complete: true,
  groups: [
    { guid: 'g1', name: 'Office Clients', parent: 'Sundry Debtors' },
    { guid: 'g2', name: 'Tax Audit Group', parent: 'Office Clients' },
    { guid: 'g3', name: 'Sales Accounts', parent: 'Primary' },
  ],
  ledgers: [
    { guid: 'l1', name: 'A', parent: 'Office Clients', incomeTaxNumber: 'AAAPA1111A', aliases: [] },
    { guid: 'l2', name: 'B', parent: 'Tax Audit Group', incomeTaxNumber: null, aliases: ['BBBPB2222B'] },
    { guid: 'l3', name: 'Sales', parent: 'Sales Accounts', incomeTaxNumber: null, aliases: [] },
    { guid: 'l4', name: 'Direct', parent: 'Sundry Debtors', incomeTaxNumber: null, aliases: [] },
  ],
  ...over,
});

describe('debtorLedgers', () => {
  test('keeps ledgers in the Sundry Debtors tree, including nested groups, and drops the rest', () => {
    assert.deepEqual(debtorLedgers(snap()).map((l) => l.guid).sort(), ['l1', 'l2', 'l4']);
  });
  test('a group cycle terminates and is excluded', () => {
    const s = snap({
      groups: [{ guid: 'a', name: 'A', parent: 'B' }, { guid: 'b', name: 'B', parent: 'A' }],
      ledgers: [{ guid: 'l1', name: 'X', parent: 'A', incomeTaxNumber: null, aliases: [] }],
    });
    assert.deepEqual(debtorLedgers(s), []);
  });
});

describe('canMarkMissing', () => {
  test('ok for a complete snapshot of the expected company with debtor ledgers', () => {
    assert.equal(canMarkMissing(snap(), 'SVMD & Associates').ok, true);
  });
  test('refuses a different company, an incomplete snapshot, zero debtor ledgers and an unset expected company', () => {
    const wrong = canMarkMissing(snap({ company: 'Other Co' }), 'SVMD & Associates');
    assert.equal(wrong.ok, false);
    assert.ok(wrong.reason);
    assert.equal(canMarkMissing(snap({ complete: false }), 'SVMD & Associates').ok, false);
    assert.equal(canMarkMissing(snap({ ledgers: [] }), 'SVMD & Associates').ok, false);
    assert.equal(canMarkMissing(snap(), null).ok, false);
  });
});

describe('tallySnapshotSchema', () => {
  test('accepts a valid snapshot and rejects a ledger with an empty guid', () => {
    assert.equal(tallySnapshotSchema.safeParse(snap()).success, true);
    const bad = snap({ ledgers: [{ guid: '', name: 'A', parent: null, incomeTaxNumber: null, aliases: [] }] });
    assert.equal(tallySnapshotSchema.safeParse(bad).success, false);
  });
});

import { snapshotFromConnectorFile } from '../lib/services/tally-snapshot';

describe('snapshotFromConnectorFile', () => {
  const file = {
    company: 'SVMD & Associates', complete: true,
    groups: [{ name: 'Office Clients', tallyGuid: 'g1', parent: 'Sundry Debtors' }],
    ledgers: [{ name: 'A', tallyGuid: 'l1', parent: 'Office Clients', incomeTaxNumber: 'AAAPA1111A', aliases: ['x'] }],
  };
  test('maps connector records (tallyGuid) to snapshot records (guid)', () => {
    const r = snapshotFromConnectorFile(file);
    assert.ok(r.ok);
    if (r.ok) {
      assert.equal(r.snapshot.groups[0].guid, 'g1');
      assert.equal(r.snapshot.ledgers[0].guid, 'l1');
      assert.equal(r.snapshot.ledgers[0].incomeTaxNumber, 'AAAPA1111A');
    }
  });
  test('rejects a file without a company, and a record without a tallyGuid', () => {
    assert.equal(snapshotFromConnectorFile({ ...file, company: '' }).ok, false);
    assert.equal(snapshotFromConnectorFile({ ...file, ledgers: [{ name: 'A', parent: null }] }).ok, false);
    assert.equal(snapshotFromConnectorFile('nonsense').ok, false);
  });
  test('complete is true only when the file says so', () => {
    const r = snapshotFromConnectorFile({ ...file, complete: undefined });
    assert.ok(r.ok);
    if (r.ok) assert.equal(r.snapshot.complete, false);
  });
});
