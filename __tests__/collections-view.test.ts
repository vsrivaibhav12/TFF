import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildOutstanding } from '../lib/services/collections-view';

const asOf = '2026-11-28';
const ledger = (guid: string, clientId: string, closingBalance: number | null, name = `Ledger ${guid}`) => ({ guid, name, clientId, groupName: 'Office Clients', closingBalance });
const bill = (ledgerGuid: string, reference: string, dueDate: string, amount: number, isAdvance = false) => ({ ledgerGuid, reference, billDate: '2026-04-10', dueDate, amount, isAdvance });
const client = (id: string, name = `Client ${id}`) => ({ id, name, groupName: 'Office Clients' });

describe('buildOutstanding', () => {
  test('groups bills by client, sums several ledgers of one client, and sorts by amount owed', () => {
    const r = buildOutstanding({
      asOf,
      clients: [client('c1'), client('c2')],
      ledgers: [ledger('l1', 'c1', 100), ledger('l2', 'c1', 50), ledger('l3', 'c2', 900)],
      bills: [bill('l1', 'A', '2026-11-01', 100), bill('l2', 'B', '2026-11-30', 50), bill('l3', 'C', '2026-09-01', 900)],
    });
    assert.deepEqual(r.clients.map((c) => c.clientId), ['c2', 'c1']);
    const c1 = r.clients.find((c) => c.clientId === 'c1')!;
    assert.equal(c1.summary.owed, 150);
    assert.equal(c1.ledgers.length, 2);
    assert.equal(c1.summary.reconciles, true);
  });
  test('clients with nothing owed and no credit are left out', () => {
    const r = buildOutstanding({ asOf, clients: [client('c1')], ledgers: [ledger('l1', 'c1', 0)], bills: [] });
    assert.equal(r.clients.length, 0);
  });
  test('a ledger whose bills do not match its balance is flagged on the client', () => {
    const r = buildOutstanding({ asOf, clients: [client('c1')], ledgers: [ledger('l1', 'c1', 0)], bills: [bill('l1', 'A', '2026-11-01', 3540)] });
    assert.equal(r.clients[0].summary.reconciles, false);
    assert.equal(r.totals.notReconciling, 1);
  });
  test('a ledger with credit only (an advance) is shown with credit and no amount owed', () => {
    const r = buildOutstanding({ asOf, clients: [client('c1')], ledgers: [ledger('l1', 'c1', -200)], bills: [bill('l1', 'ADV', '2026-06-01', -200, true)] });
    assert.equal(r.clients[0].summary.owed, 0);
    assert.equal(r.clients[0].summary.credit, 200);
    assert.equal(r.totals.clientsOwing, 0);
  });
  test('totals add the ageing buckets and count clients owing', () => {
    const r = buildOutstanding({
      asOf,
      clients: [client('c1'), client('c2')],
      ledgers: [ledger('l1', 'c1', 100), ledger('l2', 'c2', 200)],
      bills: [bill('l1', 'A', '2026-11-20', 100), bill('l2', 'B', '2026-05-01', 200)],
    });
    assert.equal(r.totals.owed, 300);
    assert.equal(r.totals.buckets.d1_30, 100);
    assert.equal(r.totals.buckets.d90_plus, 200);
    assert.equal(r.totals.clientsOwing, 2);
  });
  test('bills on a ledger that is not linked to any listed client are ignored, not crashed on', () => {
    const r = buildOutstanding({ asOf, clients: [client('c1')], ledgers: [ledger('l1', 'c1', 10)], bills: [bill('l1', 'A', '2026-11-01', 10), bill('zzz', 'X', '2026-11-01', 99)] });
    assert.equal(r.totals.owed, 10);
  });
});

import { clientsFullyPaid } from '../lib/services/collections-view';

describe('clientsFullyPaid', () => {
  const asOf2 = '2026-11-28';
  test('a client is paid only when every linked ledger has a known zero balance and no open bills', () => {
    const paid = clientsFullyPaid({
      asOf: asOf2,
      ledgers: [ledger('l1', 'c1', 0), ledger('l2', 'c2', 500), ledger('l3', 'c3', null), ledger('l4', 'c4', 0)],
      bills: [bill('l2', 'B', '2026-11-01', 500), bill('l4', 'X', '2026-11-01', 90)],
    });
    assert.deepEqual([...paid], ['c1']);
  });
  test('a client with a credit balance only is not treated as paid', () => {
    const paid = clientsFullyPaid({ asOf: asOf2, ledgers: [ledger('l1', 'c1', -200)], bills: [bill('l1', 'ADV', '2026-06-01', -200, true)] });
    assert.equal(paid.has('c1'), false);
  });
  test('a client with several ledgers is paid only when all of them are', () => {
    const paid = clientsFullyPaid({ asOf: asOf2, ledgers: [ledger('l1', 'c1', 0), ledger('l2', 'c1', 100)], bills: [bill('l2', 'B', '2026-11-01', 100)] });
    assert.equal(paid.has('c1'), false);
  });
});
