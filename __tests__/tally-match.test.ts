import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePan, extractPan, namesMatch, buildReview, syncedClientIds,
  type LedgerRow, type ClientRow,
} from '../lib/services/tally-match';

const ledger = (guid: string, over: Partial<LedgerRow> = {}): LedgerRow => ({
  guid, name: `Ledger ${guid}`, groupName: 'Office Clients', pan: null, clientId: null, isPresent: true, ignored: false, ...over,
});
const client = (id: string, over: Partial<ClientRow> = {}): ClientRow => ({
  id, name: `Client ${id}`, pan: null, groupId: null, groupName: 'Office Clients', notBilledReason: null, taskCount: 0, isDeleted: false, ...over,
});
const review = (ledgers: LedgerRow[], clients: ClientRow[]) => buildReview({ ledgers, clients, clientGroups: [] });
const tabs = (r: ReturnType<typeof review>) => r.rows.map((x) => x.tab).sort();

describe('PAN helpers', () => {
  test('normalizePan trims, removes spaces, upper-cases and rejects malformed values', () => {
    assert.equal(normalizePan(' abcde1234f '), 'ABCDE1234F');
    assert.equal(normalizePan('ABCDE 1234 F'), 'ABCDE1234F');
    assert.equal(normalizePan('ABCDE1234'), null);
    assert.equal(normalizePan(null), null);
    assert.equal(normalizePan(undefined), null);
  });
  test('extractPan prefers the income-tax number, falls back to an alias, else null', () => {
    assert.equal(extractPan('AAAPA1111A', ['BBBPB2222B']), 'AAAPA1111A');
    assert.equal(extractPan(null, ['not a pan', 'bbbpb2222b']), 'BBBPB2222B');
    assert.equal(extractPan('junk', ['also junk']), null);
  });
  test('namesMatch collapses whitespace but stays case-sensitive', () => {
    assert.equal(namesMatch(' Ravi  S_Sample ', 'Ravi S_Sample'), true);
    assert.equal(namesMatch('kumar k', 'Kumar K'), false);
  });
});

describe('buildReview', () => {
  test('linked pair with equal name and group is in_sync', () => {
    const r = review([ledger('L1', { name: 'A', clientId: 'C1' })], [client('C1', { name: 'A' })]);
    assert.deepEqual(tabs(r), ['in_sync']);
  });
  test('linked pair with different names is name_differs', () => {
    const r = review([ledger('L1', { name: 'Ravi S_Sample', clientId: 'C1' })], [client('C1', { name: 'Kumar. K' })]);
    assert.deepEqual(tabs(r), ['name_differs']);
  });
  test('different groups give group_differs; both differing gives one row of each', () => {
    const g = review([ledger('L1', { name: 'A', groupName: 'Mithuna Clients', clientId: 'C1' })], [client('C1', { name: 'A' })]);
    assert.deepEqual(tabs(g), ['group_differs']);
    const both = review([ledger('L1', { name: 'B', groupName: 'Mithuna Clients', clientId: 'C1' })], [client('C1', { name: 'A' })]);
    assert.deepEqual(tabs(both), ['group_differs', 'name_differs']);
  });
  test('review focus: a ledger linked to an archived client is ledger_missing and the client is not synced', () => {
    const input = { ledgers: [ledger('L1', { name: 'A', clientId: 'C1' })], clients: [client('C1', { name: 'A', isDeleted: true })], clientGroups: [] };
    assert.deepEqual(buildReview(input).rows.map((x) => x.tab), ['ledger_missing']);
    assert.equal(syncedClientIds(input).has('C1'), false);
  });
  test('a linked ledger no longer present is ledger_missing', () => {
    const r = review([ledger('L1', { name: 'A', clientId: 'C1', isPresent: false })], [client('C1', { name: 'A' })]);
    assert.deepEqual(tabs(r), ['ledger_missing']);
  });
  test('one unlinked ledger and one client sharing a PAN is ready_to_link', () => {
    const r = review([ledger('L1', { pan: 'AAAPA1111A' })], [client('C1', { pan: 'AAAPA1111A' })]);
    assert.deepEqual(tabs(r), ['ready_to_link']);
    assert.equal(r.rows[0].ledgers.length, 1);
    assert.equal(r.rows[0].clients.length, 1);
  });
  test('two unlinked ledgers and one client sharing a PAN is one needs_decision row holding all three', () => {
    const r = review([ledger('L1', { pan: 'AAAPA1111A' }), ledger('L2', { pan: 'AAAPA1111A' })], [client('C1', { pan: 'AAAPA1111A' })]);
    assert.deepEqual(tabs(r), ['needs_decision']);
    assert.equal(r.rows[0].ledgers.length, 2);
    assert.equal(r.rows[0].clients.length, 1);
  });
  test('an unlinked ledger sharing a PAN with an already linked client needs a decision', () => {
    const r = review(
      [ledger('L1', { name: 'A', pan: 'AAAPA1111A', clientId: 'C1' }), ledger('L2', { pan: 'AAAPA1111A' })],
      [client('C1', { name: 'A', pan: 'AAAPA1111A' })],
    );
    assert.deepEqual(tabs(r), ['in_sync', 'needs_decision']);
  });
  test('ledger with a PAN no client has is tally_only; ledger without a PAN is no_pan', () => {
    const r = review([ledger('L1', { pan: 'AAAPA1111A' }), ledger('L2')], []);
    assert.deepEqual(tabs(r), ['no_pan', 'tally_only']);
    assert.equal(r.rows.find((x) => x.tab === 'no_pan')?.detail, 'ledger_no_pan');
  });
  test('client with no ledger: no tasks and no reason is no_tasks, with tasks or a reason is has_tasks', () => {
    const r = review([], [
      client('C1', { pan: 'AAAPA1111A', taskCount: 0 }),
      client('C2', { pan: 'BBBPB2222B', taskCount: 3 }),
      client('C3', { pan: 'CCCPC3333C', taskCount: 0, notBilledReason: 'new_client' }),
    ]);
    const by = Object.fromEntries(r.rows.map((x) => [x.clients[0].id, x.detail]));
    assert.deepEqual(by, { C1: 'no_tasks', C2: 'has_tasks', C3: 'has_tasks' });
    assert.ok(r.rows.every((x) => x.tab === 'not_in_tally'));
  });
  test('client without a valid PAN and no ledger is no_pan/client_no_pan; deleted clients are ignored', () => {
    const r = review([], [client('C1'), client('C2', { isDeleted: true })]);
    assert.deepEqual(tabs(r), ['no_pan']);
    assert.equal(r.rows[0].detail, 'client_no_pan');
  });
  test('ignored ledgers produce no row and counts match the rows per tab', () => {
    const r = review([ledger('L1', { ignored: true, pan: 'AAAPA1111A' }), ledger('L2', { pan: 'BBBPB2222B' })], []);
    assert.equal(r.rows.length, 1);
    assert.equal(r.counts.tally_only, 1);
    assert.equal(r.counts.in_sync, 0);
  });
});

describe('review fixes', () => {
  test('a client whose PAN sits on a ledger linked to another client needs a decision, not not_in_tally', () => {
    const r = review(
      [ledger('L1', { name: 'A', pan: 'AAAPA1111A', clientId: 'CA' })],
      [client('CA', { name: 'A', pan: 'AAAPA1111A' }), client('CB', { pan: 'AAAPA1111A' })],
    );
    const rowB = r.rows.find((x) => x.clients.some((c) => c.id === 'CB'));
    assert.equal(rowB?.tab, 'needs_decision');
  });
  test('a client confirmed as a separate business is not held up by the ledger of the other one', () => {
    const r = review(
      [ledger('L1', { name: 'A', pan: 'AAAPA1111A', clientId: 'CA' })],
      [client('CA', { name: 'A', pan: 'AAAPA1111A' }), client('CB', { pan: 'AAAPA1111A', sharesPan: true })],
    );
    assert.deepEqual(tabs(r), ['in_sync', 'not_in_tally']);
  });
});

describe('syncedClientIds', () => {
  test('a client is synced when its name matches its primary linked ledger', () => {
    const input = { ledgers: [ledger('L1', { name: 'A', clientId: 'C1' }), ledger('L2', { name: 'B', clientId: 'C2' })], clients: [client('C1', { name: 'A' }), client('C2', { name: 'X' })], clientGroups: [] };
    const s = syncedClientIds(input);
    assert.equal(s.has('C1'), true);
    assert.equal(s.has('C2'), false);
  });
});

import { formatSyncSummary } from '../lib/services/tally-match';

describe('formatSyncSummary', () => {
  test('says how many clients are synced, and says all when every client is', () => {
    assert.equal(formatSyncSummary(1, 3), '1 of 3 clients synced with Tally');
    assert.equal(formatSyncSummary(3, 3), 'All 3 clients synced with Tally');
    assert.equal(formatSyncSummary(0, 1200), '0 of 1,200 clients synced with Tally');
    assert.equal(formatSyncSummary(1, 1), 'All 1 clients synced with Tally'.replace('1 clients', '1 client'));
  });
});
