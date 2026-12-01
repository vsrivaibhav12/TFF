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

describe('snapshot balances and pending bills', () => {
  const base = {
    company: 'SVMD & Associates', complete: true, asOf: '2026-11-28',
    groups: [{ name: 'Office Clients', tallyGuid: 'g1', parent: 'Sundry Debtors' }],
    ledgers: [
      { name: 'A', tallyGuid: 'l1', parent: 'Office Clients', incomeTaxNumber: null, aliases: [], closingBalance: { amount: '5900', side: 'debit' } },
      { name: 'B', tallyGuid: 'l2', parent: 'Office Clients', incomeTaxNumber: null, aliases: [], closingBalance: { amount: '200', side: 'credit' } },
      { name: 'C', tallyGuid: 'l3', parent: 'Office Clients', incomeTaxNumber: null, aliases: [], closingBalance: { amount: null, side: null } },
    ],
    bills: [
      { ledgerName: 'A', reference: 'PRJ001', billDate: '2026-05-15', dueDate: '2026-06-14', isAdvance: false, closingBalance: { amount: '5900', side: 'debit' } },
      { ledgerName: 'B', reference: 'ADV1', billDate: '2026-06-01', dueDate: '2026-06-01', isAdvance: true, closingBalance: { amount: '200', side: 'credit' } },
    ],
  };
  test('ledger balances become signed numbers where positive means the client owes', () => {
    const r = snapshotFromConnectorFile(base);
    assert.ok(r.ok);
    if (r.ok) {
      assert.deepEqual(r.snapshot.ledgers.map((l) => l.closingBalance), [5900, -200, null]);
      assert.equal(r.snapshot.asOf, '2026-11-28');
    }
  });
  test('pending bills become signed amounts keyed by ledger name', () => {
    const r = snapshotFromConnectorFile(base);
    assert.ok(r.ok);
    if (r.ok) {
      assert.deepEqual(r.snapshot.bills?.map((b) => [b.ledgerName, b.reference, b.amount, b.isAdvance]), [['A', 'PRJ001', 5900, false], ['B', 'ADV1', -200, true]]);
    }
  });
  test('a file without bills leaves bills undefined so existing bills are not wiped', () => {
    const { bills: _omit, ...noBills } = base;
    const r = snapshotFromConnectorFile(noBills);
    assert.ok(r.ok);
    if (r.ok) assert.equal(r.snapshot.bills, undefined);
  });
  test('a bill with no due date or an invalid date is rejected', () => {
    const bad = { ...base, bills: [{ ledgerName: 'A', reference: 'X', billDate: '2026-05-15', dueDate: null, closingBalance: { amount: '1', side: 'debit' } }] };
    assert.equal(snapshotFromConnectorFile(bad).ok, false);
  });
});

describe('snapshot invoices', () => {
  const base = {
    company: 'SVMD & Associates', complete: true, asOf: '2026-11-28',
    groups: [{ name: 'Office Clients', tallyGuid: 'g1', parent: 'Sundry Debtors' }],
    ledgers: [{ name: 'A', tallyGuid: 'l1', parent: 'Office Clients', incomeTaxNumber: null, aliases: [] }],
    invoices: [{ guid: 'v1', number: 'GST001', date: '2026-05-20', voucherType: 'GST', partyName: 'A', amount: 1180 }],
  };
  test('sales invoices are carried through as they are', () => {
    const r = snapshotFromConnectorFile(base);
    assert.ok(r.ok);
    if (r.ok) assert.deepEqual(r.snapshot.invoices, base.invoices);
  });
  test('a file without invoices leaves invoices undefined so stored invoices are kept', () => {
    const { invoices: _drop, ...rest } = base;
    const r = snapshotFromConnectorFile(rest);
    assert.ok(r.ok);
    if (r.ok) assert.equal(r.snapshot.invoices, undefined);
  });
  test('an invoice with a bad date or no party is rejected', () => {
    assert.equal(snapshotFromConnectorFile({ ...base, invoices: [{ ...base.invoices[0], date: 'May 20' }] }).ok, false);
    assert.equal(snapshotFromConnectorFile({ ...base, invoices: [{ ...base.invoices[0], partyName: '' }] }).ok, false);
  });
});

describe('snapshot receipts', () => {
  const base = {
    company: 'SVMD & Associates', complete: true, asOf: '2026-12-01',
    groups: [{ name: 'Office Clients', tallyGuid: 'g1', parent: 'Sundry Debtors' }],
    ledgers: [{ name: 'A', tallyGuid: 'l1', parent: 'Office Clients', incomeTaxNumber: null, aliases: [] }],
    receipts: [{ guid: 'r1', date: '2026-06-10', partyName: 'A', amount: 5000, allocations: [{ reference: 'INV1', amount: 3000 }, { reference: 'INV2', amount: 2000 }] }],
  };
  test('receipts with their bill allocations are carried through', () => {
    const r = snapshotFromConnectorFile(base);
    assert.ok(r.ok);
    if (r.ok) assert.deepEqual(r.snapshot.receipts, base.receipts);
  });
  test('a file without receipts leaves receipts undefined so stored receipts are kept', () => {
    const { receipts: _drop, ...rest } = base;
    const r = snapshotFromConnectorFile(rest);
    assert.ok(r.ok);
    if (r.ok) assert.equal(r.snapshot.receipts, undefined);
  });
  test('a receipt with a bad date, no party, or a negative allocation is rejected', () => {
    assert.equal(snapshotFromConnectorFile({ ...base, receipts: [{ ...base.receipts[0], date: 'June 10' }] }).ok, false);
    assert.equal(snapshotFromConnectorFile({ ...base, receipts: [{ ...base.receipts[0], partyName: '' }] }).ok, false);
    assert.equal(snapshotFromConnectorFile({ ...base, receipts: [{ ...base.receipts[0], allocations: [{ reference: 'X', amount: -1 }] }] }).ok, false);
  });
});
