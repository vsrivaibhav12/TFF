import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { makeTallySyncService, type TallySyncDeps } from '../lib/services/tally-sync-service';
import type { TallySnapshot } from '../lib/services/tally-snapshot';
import type { LedgerDbRow } from '../lib/repositories/tally-sync';
import type { ClientRow } from '../lib/services/tally-match';

const admin = { id: 'u1', is_prime_admin: true };
const plain = { id: 'u2', is_prime_admin: false };

const snapshot = (over: Partial<TallySnapshot> = {}): TallySnapshot => ({
  company: 'SVMD & Associates', complete: true,
  groups: [{ guid: 'g1', name: 'Office Clients', parent: 'Sundry Debtors' }],
  ledgers: [{ guid: 'l1', name: 'Ravi S_Sample', parent: 'Office Clients', incomeTaxNumber: 'AAAPA1111A', aliases: [] }],
  ...over,
});

function fake(state: { ledgers?: LedgerDbRow[]; clients?: ClientRow[]; expected?: string | null; hook?: (actor: any) => Promise<number>; staleBills?: number; staleInvoices?: number; staleRows?: Array<{ ledger_guid: string; reference: string }>; staleReceipts?: number } = {}) {
  const calls: Record<string, any[][]> = {};
  const rec = (name: string, ret?: any) => async (...args: any[]) => { (calls[name] ??= []).push(args); return ret; };
  const audits: any[] = [];
  const ledgers = state.ledgers ?? [];
  const clients = state.clients ?? [];
  const repo: any = {
    getExpectedCompany: async () => state.expected ?? null,
    setExpectedCompany: rec('setExpectedCompany'),
    upsertLedgers: rec('upsertLedgers'), upsertGroups: rec('upsertGroups'),
    markMissing: rec('markMissing', 1), recordRun: rec('recordRun'),
    getLedger: async (g: string) => ledgers.find((l) => l.guid === g) ?? null,
    listLedgers: async () => ledgers, listGroups: async () => { (calls.listGroups ??= []).push([]); return [{ guid: 'g1', name: 'Office Clients', parentName: 'Sundry Debtors', isPresent: true }]; },
    listClientsForReview: async () => clients, listClientGroups: async () => { (calls.listClientGroups ??= []).push([]); return []; },
    getLastRun: async () => null,
    getClient: async (id: string) => { const c = clients.find((x) => x.id === id); return c ? { id: c.id, name: c.name, groupId: c.groupId, isDeleted: c.isDeleted } : null; },
    renameClient: rec('renameClient'), setClientGroup: rec('setClientGroup'), setLedgerClient: rec('setLedgerClient'),
    setLedgerIgnored: rec('setLedgerIgnored'), createClientFromLedger: rec('createClientFromLedger', 'new-client'),
    archiveClients: rec('archiveClients'), setNotBilledReason: rec('setNotBilledReason'),
    upsertClientGroup: rec('upsertClientGroup', 'grp-1'),
    upsertBills: rec('upsertBills'), markBillsCleared: rec('markBillsCleared'),
    listStaleBills: async () => state.staleRows ?? [{ ledger_guid: 'l1', reference: 'OLD1' }, { ledger_guid: 'l1', reference: 'OLD2' }],
    replaceCashAccounts: rec('replaceCashAccounts'), upsertMonthlyOutflows: rec('upsertMonthlyOutflows'),
    upsertReceipts: rec('upsertReceipts'), deleteUnseenReceipts: rec('deleteUnseenReceipts', 1), countStaleReceipts: async () => state.staleReceipts ?? 0,
    upsertInvoices: rec('upsertInvoices'), deleteUnseenInvoices: rec('deleteUnseenInvoices', 4),
    countStaleBills: async () => state.staleBills ?? 0, countStaleInvoices: async () => state.staleInvoices ?? 0,
    findActiveClientIdByPan: async (pan: string) => clients.find((c) => c.pan === pan && !c.isDeleted)?.id ?? null,
  };
  const deps: TallySyncDeps = { repo, audit: async (e) => { audits.push(e); }, afterBillsSynced: state.hook };
  return { svc: makeTallySyncService(deps), calls, audits };
}

const L = (over: Partial<LedgerDbRow> = {}): LedgerDbRow => ({ guid: 'l1', name: 'Ravi S_Sample', groupName: 'Office Clients', pan: 'AAAPA1111A', aliases: [], clientId: 'c1', isPresent: true, ignored: false, ...over });
const C = (over: Partial<ClientRow> = {}): ClientRow => ({ id: 'c1', name: 'Kumar. K', pan: 'AAAPA1111A', groupId: null, groupName: null, notBilledReason: null, taskCount: 0, isDeleted: false, ...over });

describe('ingestSnapshot', () => {
  test('an incomplete snapshot never marks ledgers missing', async () => {
    const { svc, calls } = fake({ expected: 'SVMD & Associates' });
    const r = await svc.ingestSnapshot(admin, snapshot({ complete: false }), 'upload');
    assert.equal(calls.markMissing, undefined);
    assert.ok(r.missingSkippedReason);
  });
  test('review focus: an empty snapshot never marks every ledger missing', async () => {
    const { svc, calls } = fake({ expected: 'SVMD & Associates' });
    await svc.ingestSnapshot(admin, snapshot({ ledgers: [] }), 'upload');
    assert.equal(calls.markMissing, undefined);
  });
  test('a complete snapshot for the expected company marks the unseen ledgers missing and records the run', async () => {
    const { svc, calls } = fake({ expected: 'SVMD & Associates' });
    const r = await svc.ingestSnapshot(admin, snapshot(), 'upload');
    assert.deepEqual(calls.markMissing[0], [['l1'], ['g1']]);
    assert.equal(r.markedMissing, 1);
    assert.equal(calls.recordRun.length, 1);
  });
  test('the first complete snapshot sets the expected company, and stores the PAN from the income-tax number', async () => {
    const { svc, calls } = fake({ expected: null });
    await svc.ingestSnapshot(admin, snapshot(), 'upload', { confirmedCompany: 'SVMD & Associates' });
    assert.deepEqual(calls.setExpectedCompany[0], ['SVMD & Associates']);
    assert.equal(calls.upsertLedgers[0][0][0].pan, 'AAAPA1111A');
  });
});

describe('review fixes', () => {
  test('a snapshot for another company is rejected before anything is stored', async () => {
    const { svc, calls } = fake({ expected: 'SVMD & Associates' });
    await assert.rejects(svc.ingestSnapshot(admin, snapshot({ company: 'Other Co' }), 'upload'), (e: any) => e.code === 'WRONG_COMPANY');
    assert.equal(calls.upsertLedgers, undefined);
    assert.equal(calls.upsertGroups, undefined);
  });
  test('the first snapshot must be confirmed before it sets the company', async () => {
    const { svc, calls } = fake({ expected: null });
    await assert.rejects(svc.ingestSnapshot(admin, snapshot(), 'upload'), (e: any) => e.code === 'COMPANY_NOT_CONFIRMED');
    await assert.rejects(svc.ingestSnapshot(admin, snapshot(), 'upload', { confirmedCompany: 'Someone else' }), (e: any) => e.code === 'COMPANY_NOT_CONFIRMED');
    assert.equal(calls.setExpectedCompany, undefined);
    assert.equal(calls.upsertLedgers, undefined);
  });
  test('a ledger directly under Sundry Debtors is stored with no group', async () => {
    const { svc, calls } = fake({ expected: 'SVMD & Associates' });
    await svc.ingestSnapshot(admin, snapshot({ ledgers: [{ guid: 'l9', name: 'Direct', parent: 'Sundry Debtors', incomeTaxNumber: null, aliases: [] }] }), 'upload');
    assert.equal(calls.upsertLedgers[0][0][0].group_name, null);
  });
  test('a snapshot that would mark most ledgers missing is stored but does not mark them', async () => {
    const existing = Array.from({ length: 100 }, (_, i) => L({ guid: `old${i}`, clientId: null }));
    const { svc, calls } = fake({ expected: 'SVMD & Associates', ledgers: existing });
    const r = await svc.ingestSnapshot(admin, snapshot(), 'upload');
    assert.equal(calls.markMissing, undefined);
    assert.match(r.missingSkippedReason ?? '', /missing/);
  });
  test('creating a client for a PAN that already has an active client is refused with a clear code', async () => {
    const { svc, calls } = fake({ ledgers: [L({ clientId: null })], clients: [C({ pan: 'AAAPA1111A' })] });
    await assert.rejects(svc.createClientFromLedger(admin, { ledgerGuid: 'l1' }), (e: any) => e.code === 'PAN_EXISTS');
    assert.equal(calls.createClientFromLedger, undefined);
  });
  test('a confirmed separate business gets its own client with the same PAN', async () => {
    const { svc, calls } = fake({ ledgers: [L({ clientId: null })], clients: [C({ pan: 'AAAPA1111A' })] });
    assert.equal(await svc.createClientFromLedger(admin, { ledgerGuid: 'l1', separateBusiness: true }), 'new-client');
    assert.equal(calls.createClientFromLedger[0][0].sharesPan, true);
  });
});

describe('bulk link and bulk group', () => {
  const ready = () => fake({
    ledgers: [L({ guid: 'a', name: 'A', clientId: null }), L({ guid: 'b', name: 'B', pan: 'BBBPB2222B', clientId: null })],
    clients: [C({ id: 'c1', name: 'A' }), C({ id: 'c2', name: 'B2', pan: 'BBBPB2222B' })],
  });
  test('previewLinkAllReady lists only ready_to_link pairs', async () => {
    const { svc } = ready();
    const p = await svc.previewLinkAllReady(admin);
    assert.deepEqual(p.map((x) => [x.clientId, x.ledgerGuid]).sort(), [['c1', 'a'], ['c2', 'b']]);
  });
  test('linkAllReady links each pair, audits each, and reports a ledger that is already linked', async () => {
    const { svc, calls, audits } = ready();
    const r = await svc.linkAllReady(admin, [{ clientId: 'c1', ledgerGuid: 'a' }, { clientId: 'c9', ledgerGuid: 'b' }]);
    assert.equal(r.done, 1);
    assert.equal(r.failed.length, 1);
    assert.equal(calls.setLedgerClient.length, 1);
    assert.equal(audits.length, 1);
  });
  test('linkAllReady refuses a ledger that has been linked since the preview', async () => {
    const { svc, calls } = fake({ ledgers: [L({ guid: 'a', clientId: 'other' })], clients: [C({ id: 'c1' })] });
    const r = await svc.linkAllReady(admin, [{ clientId: 'c1', ledgerGuid: 'a' }]);
    assert.equal(r.done, 0);
    assert.equal(calls.setLedgerClient, undefined);
  });
  test('previewAcceptAllGroups lists group_differs rows and acceptAllGroups loads the group lists once per batch', async () => {
    const { svc, calls } = fake({
      ledgers: [L({ guid: 'a', name: 'A', clientId: 'c1' }), L({ guid: 'b', name: 'B', clientId: 'c2' })],
      clients: [C({ id: 'c1', name: 'A', groupName: 'Old' }), C({ id: 'c2', name: 'B', groupName: 'Old' })],
    });
    const p = await svc.previewAcceptAllGroups(admin);
    assert.equal(p.length, 2);
    assert.equal(p[0].newGroup, 'Office Clients');
    calls.listGroups = []; calls.listClientGroups = [];
    const r = await svc.acceptAllGroups(admin, p.map((x) => ({ clientId: x.clientId, ledgerGuid: x.ledgerGuid, expectedGroupName: x.newGroup })));
    assert.equal(r.done, 2);
    assert.equal(calls.listGroups.length, 1);
    assert.equal(calls.listClientGroups.length, 1);
    assert.equal(calls.setClientGroup.length, 2);
  });
});

describe('balances and bills', () => {
  const withBills = (over: Partial<TallySnapshot> = {}): TallySnapshot => snapshot({
    asOf: '2026-11-28',
    ledgers: [{ guid: 'l1', name: 'Ravi S_Sample', parent: 'Office Clients', incomeTaxNumber: 'AAAPA1111A', aliases: [], closingBalance: 5900 }],
    bills: [{ ledgerName: 'Ravi S_Sample', reference: 'PRJ001', billDate: '2026-05-15', dueDate: '2026-06-14', isAdvance: false, amount: 5900 }],
    ...over,
  });
  test('stores each ledger balance with its as-of date', async () => {
    const { svc, calls } = fake({ expected: 'SVMD & Associates' });
    await svc.ingestSnapshot(admin, withBills(), 'upload');
    const row = calls.upsertLedgers[0][0][0];
    assert.equal(row.closing_balance, 5900);
    assert.equal(row.balance_as_of, '2026-11-28');
  });
  test('stores bills against the matching ledger and removes bills that are no longer pending (complete snapshot)', async () => {
    const { svc, calls } = fake({ expected: 'SVMD & Associates' });
    const r = await svc.ingestSnapshot(admin, withBills(), 'upload');
    assert.deepEqual(calls.upsertBills[0][0].map((b: any) => [b.ledger_guid, b.reference, b.amount]), [['l1', 'PRJ001', 5900]]);
    assert.equal(calls.markBillsCleared.length, 1);
    assert.equal(r.billsStored, 1);
    assert.equal(r.billsCleared, 2);
  });
  test('an incomplete snapshot stores bills but never removes any', async () => {
    const { svc, calls } = fake({ expected: 'SVMD & Associates' });
    await svc.ingestSnapshot(admin, withBills({ complete: false }), 'upload');
    assert.equal(calls.upsertBills.length, 1);
    assert.equal(calls.markBillsCleared, undefined);
  });
  test('a snapshot without bills leaves the stored bills alone', async () => {
    const { svc, calls } = fake({ expected: 'SVMD & Associates' });
    await svc.ingestSnapshot(admin, withBills({ bills: undefined }), 'upload');
    assert.equal(calls.upsertBills, undefined);
    assert.equal(calls.markBillsCleared, undefined);
  });
  test('after a complete snapshot with bills, cases for paid clients are closed through the hook', async () => {
    const seen: any[] = [];
    const { svc } = fake({ expected: 'SVMD & Associates', hook: async (a) => { seen.push(a); return 3; } });
    const r = await svc.ingestSnapshot(admin, withBills(), 'upload');
    assert.equal(seen.length, 1);
    assert.equal(seen[0].id, 'u1');
    assert.equal(r.casesClosed, 3);
  });
  test('an incomplete snapshot never closes cases, and no hook means no cases closed', async () => {
    const seen: any[] = [];
    const withHook = fake({ expected: 'SVMD & Associates', hook: async (a) => { seen.push(a); return 3; } });
    const r1 = await withHook.svc.ingestSnapshot(admin, withBills({ complete: false }), 'upload');
    assert.equal(seen.length, 0);
    assert.equal(r1.casesClosed, 0);
    const noHook = fake({ expected: 'SVMD & Associates' });
    assert.equal((await noHook.svc.ingestSnapshot(admin, withBills(), 'upload')).casesClosed, 0);
  });
  test('a bill on a ledger that is not in the snapshot is skipped and counted', async () => {
    const { svc, calls } = fake({ expected: 'SVMD & Associates' });
    const r = await svc.ingestSnapshot(admin, withBills({ bills: [{ ledgerName: 'Nobody', reference: 'X', billDate: '2026-05-15', dueDate: '2026-06-14', isAdvance: false, amount: 1 }] }), 'upload');
    assert.equal(r.billsSkipped, 1);
    assert.equal(calls.upsertBills?.[0]?.[0]?.length ?? 0, 0);
  });
});

describe('sales invoices', () => {
  const withInvoices = (over: Partial<TallySnapshot> = {}): TallySnapshot => snapshot({
    ledgers: [{ guid: 'l1', name: 'Ravi S_Sample', parent: 'Office Clients', incomeTaxNumber: 'AAAPA1111A', aliases: [] }],
    invoices: [
      { guid: 'v1', number: 'GST001', date: '2026-05-20', voucherType: 'GST', partyName: 'Ravi S_Sample', amount: 1180 },
      { guid: 'v2', number: 'X', date: '2026-05-21', voucherType: 'GST', partyName: 'Nobody', amount: 5 },
    ],
    ...over,
  });
  test('stores invoices against the matching ledger, skips unknown parties, and removes invoices no longer in Tally (complete snapshot)', async () => {
    const { svc, calls } = fake({ expected: 'SVMD & Associates' });
    const r = await svc.ingestSnapshot(admin, withInvoices(), 'upload');
    assert.deepEqual(calls.upsertInvoices[0][0].map((i: any) => [i.guid, i.ledger_guid, i.invoice_date, i.amount]), [['v1', 'l1', '2026-05-20', 1180]]);
    assert.equal(r.invoicesStored, 1);
    assert.equal(r.invoicesSkipped, 1);
    assert.equal(calls.deleteUnseenInvoices.length, 1);
  });
  test('an incomplete snapshot stores invoices but never removes any; no invoices means stored ones are kept', async () => {
    const a = fake({ expected: 'SVMD & Associates' });
    await a.svc.ingestSnapshot(admin, withInvoices({ complete: false }), 'upload');
    assert.equal(a.calls.upsertInvoices.length, 1);
    assert.equal(a.calls.deleteUnseenInvoices, undefined);
    const b = fake({ expected: 'SVMD & Associates' });
    await b.svc.ingestSnapshot(admin, withInvoices({ invoices: undefined }), 'upload');
    assert.equal(b.calls.upsertInvoices, undefined);
    assert.equal(b.calls.deleteUnseenInvoices, undefined);
  });
});

describe('super admin gate', () => {
  test('every exported operation refuses an actor who is not a super admin', async () => {
    const { svc } = fake({ ledgers: [L()], clients: [C()] });
    const ops: Array<() => Promise<unknown>> = [
      () => svc.ingestSnapshot(plain, snapshot(), 'upload'),
      () => svc.loadReview(plain),
      () => svc.acceptName(plain, { clientId: 'c1', ledgerGuid: 'l1', expectedTallyName: 'Ravi S_Sample' }),
      () => svc.acceptGroup(plain, { clientId: 'c1', ledgerGuid: 'l1', expectedGroupName: 'Office Clients' }),
      () => svc.linkLedger(plain, { clientId: 'c1', ledgerGuid: 'l1' }),
      () => svc.unlinkLedger(plain, { ledgerGuid: 'l1' }),
      () => svc.createClientFromLedger(plain, { ledgerGuid: 'l1' }),
      () => svc.archiveClients(plain, { clientIds: ['c1'] }),
      () => svc.setNotBilledReason(plain, { clientId: 'c1', reason: 'dormant' }),
      () => svc.ignoreLedger(plain, { ledgerGuid: 'l1', reason: 'x' }),
      () => svc.previewAcceptAllNames(plain),
      () => svc.acceptAllNames(plain, []),
      () => svc.previewLinkAllReady(plain),
      () => svc.linkAllReady(plain, []),
      () => svc.previewAcceptAllGroups(plain),
      () => svc.acceptAllGroups(plain, []),
    ];
    for (const op of ops) await assert.rejects(op, (e: any) => e.code === 'FORBIDDEN');
  });
});

describe('acceptName', () => {
  test('review focus: a stale Tally name is refused and nothing is renamed', async () => {
    const { svc, calls } = fake({ ledgers: [L({ name: 'Kumar K_Renamed' })], clients: [C()] });
    await assert.rejects(
      svc.acceptName(admin, { clientId: 'c1', ledgerGuid: 'l1', expectedTallyName: 'Ravi S_Sample' }),
      (e: any) => e.code === 'STALE',
    );
    assert.equal(calls.renameClient, undefined);
  });
  test('renames the client to the Tally name once and audits the old and new name', async () => {
    const { svc, calls, audits } = fake({ ledgers: [L()], clients: [C()] });
    await svc.acceptName(admin, { clientId: 'c1', ledgerGuid: 'l1', expectedTallyName: 'Ravi S_Sample' });
    assert.deepEqual(calls.renameClient, [['c1', 'Ravi S_Sample']]);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].details.old, 'Kumar. K');
    assert.equal(audits[0].details.new, 'Ravi S_Sample');
  });
});

describe('linking and archiving', () => {
  test('linking to an archived client is refused', async () => {
    const { svc, calls } = fake({ ledgers: [L({ clientId: null })], clients: [C({ isDeleted: true })] });
    await assert.rejects(svc.linkLedger(admin, { clientId: 'c1', ledgerGuid: 'l1' }), (e: any) => e.code === 'ARCHIVED');
    assert.equal(calls.setLedgerClient, undefined);
  });
  test('archiveClients checks the whole batch first: one client with tasks means none are archived', async () => {
    const { svc, calls } = fake({ ledgers: [], clients: [C({ id: 'a', taskCount: 0 }), C({ id: 'b', taskCount: 4 })] });
    await assert.rejects(svc.archiveClients(admin, { clientIds: ['a', 'b'] }), (e: any) => e.code === 'NOT_ARCHIVABLE');
    assert.equal(calls.archiveClients, undefined);
  });
  test('archiveClients archives clients with no ledger and no tasks and audits each one', async () => {
    const { svc, calls, audits } = fake({ ledgers: [], clients: [C({ id: 'a' }), C({ id: 'b' })] });
    await svc.archiveClients(admin, { clientIds: ['a', 'b'] });
    assert.deepEqual(calls.archiveClients, [[['a', 'b'], 'u1']]);
    assert.equal(audits.length, 2);
  });
});

describe('bulk accept', () => {
  test('preview lists old and new names for name_differs rows only', async () => {
    const { svc } = fake({ ledgers: [L(), L({ guid: 'l2', name: 'Same', clientId: 'c2' })], clients: [C(), C({ id: 'c2', name: 'Same' })] });
    const p = await svc.previewAcceptAllNames(admin);
    assert.deepEqual(p, [{ clientId: 'c1', ledgerGuid: 'l1', oldName: 'Kumar. K', newName: 'Ravi S_Sample' }]);
  });
  test('acceptAllNames reports failures per client and keeps going', async () => {
    const { svc } = fake({ ledgers: [L({ name: 'Changed' })], clients: [C()] });
    const r = await svc.acceptAllNames(admin, [{ clientId: 'c1', ledgerGuid: 'l1', expectedTallyName: 'Ravi S_Sample' }]);
    assert.equal(r.done, 0);
    assert.equal(r.failed.length, 1);
    assert.equal(r.failed[0].clientId, 'c1');
  });
});

describe('mass-removal guard for bills and invoices', () => {
  const snap = (over: Partial<TallySnapshot> = {}): TallySnapshot => snapshot({
    asOf: '2026-11-28',
    ledgers: [{ guid: 'l1', name: 'Ravi S_Sample', parent: 'Office Clients', incomeTaxNumber: null, aliases: [], closingBalance: 5900 }],
    bills: [{ ledgerName: 'Ravi S_Sample', reference: 'PRJ001', billDate: '2026-05-15', dueDate: '2026-06-14', isAdvance: false, amount: 5900 }],
    invoices: [{ guid: 'v1', number: 'G1', date: '2026-05-20', voucherType: 'GST', partyName: 'Ravi S_Sample', amount: 1180 }],
    ...over,
  });
  test('a sync that would remove most stored bills removes none, says why, and does not close cases or write history', async () => {
    const seen: any[] = [];
    const { svc, calls } = fake({ expected: 'SVMD & Associates', staleBills: 500, hook: async (a) => { seen.push(a); return 1; } });
    const r = await svc.ingestSnapshot(admin, snap(), 'upload');
    assert.equal(calls.markBillsCleared, undefined);
    assert.match(r.billsDeleteSkippedReason ?? '', /bills/i);
    assert.equal(seen.length, 0);
    assert.equal(r.casesClosed, 0);
  });
  test('a handful of paid bills (within 20, or 10 percent) is removed normally', async () => {
    const { svc, calls } = fake({ expected: 'SVMD & Associates', staleBills: 15 });
    const r = await svc.ingestSnapshot(admin, snap(), 'upload');
    assert.equal(calls.markBillsCleared.length, 1);
    assert.equal(r.billsDeleteSkippedReason, undefined);
  });
  test('an empty bill list while ledgers still carry balances is treated as a bad read, not as everything being paid', async () => {
    const { svc, calls } = fake({ expected: 'SVMD & Associates', staleBills: 3 });
    const r = await svc.ingestSnapshot(admin, snap({ bills: [] }), 'upload');
    assert.equal(calls.markBillsCleared, undefined);
    assert.ok(r.billsDeleteSkippedReason);
  });
  test('invoices have the same guard', async () => {
    const { svc, calls } = fake({ expected: 'SVMD & Associates', staleInvoices: 400 });
    const r = await svc.ingestSnapshot(admin, snap(), 'upload');
    assert.equal(calls.deleteUnseenInvoices, undefined);
    assert.match(r.invoicesDeleteSkippedReason ?? '', /invoices/i);
  });
});

describe('durable bills and receipts', () => {
  const snap = (over: Partial<TallySnapshot> = {}): TallySnapshot => snapshot({
    asOf: '2026-12-01',
    ledgers: [{ guid: 'l1', name: 'Ravi S_Sample', parent: 'Office Clients', incomeTaxNumber: null, aliases: [], closingBalance: 0 }],
    bills: [],
    receipts: [
      { guid: 'r1', date: '2026-11-20', partyName: 'Ravi S_Sample', amount: 5000, allocations: [{ reference: 'OLD1', amount: 3000 }, { reference: 'OLD2', amount: 2000 }] },
      { guid: 'r2', date: '2026-11-25', partyName: 'Nobody', amount: 10, allocations: [] },
    ],
    ...over,
  });
  test('bills gone from Tally are marked cleared with the date of the receipt that paid them, or the sync date', async () => {
    const { svc, calls } = fake({ expected: 'SVMD & Associates', staleRows: [{ ledger_guid: 'l1', reference: 'OLD1' }, { ledger_guid: 'l1', reference: 'NOMATCH' }], ledgers: [] });
    const r = await svc.ingestSnapshot(admin, snap({ ledgers: [{ guid: 'l1', name: 'Ravi S_Sample', parent: 'Office Clients', incomeTaxNumber: null, aliases: [], closingBalance: null }] }), 'upload');
    assert.deepEqual(calls.markBillsCleared[0][0], [
      { ledger_guid: 'l1', reference: 'OLD1', cleared_on: '2026-11-20' },
      { ledger_guid: 'l1', reference: 'NOMATCH', cleared_on: '2026-12-01' },
    ]);
    assert.equal(r.billsCleared, 2);
  });
  test('a part payment keeps the bill open: only bills absent from Tally are cleared, and nothing is deleted', async () => {
    const { svc, calls } = fake({ expected: 'SVMD & Associates', staleRows: [] });
    await svc.ingestSnapshot(admin, snap({ ledgers: [{ guid: 'l1', name: 'Ravi S_Sample', parent: 'Office Clients', incomeTaxNumber: null, aliases: [], closingBalance: null }] }), 'upload');
    assert.equal(calls.markBillsCleared, undefined);
  });
  test('receipts are stored with their allocations against the matching ledger; unknown parties are skipped and counted', async () => {
    const { svc, calls } = fake({ expected: 'SVMD & Associates' });
    const r = await svc.ingestSnapshot(admin, snap({ ledgers: [{ guid: 'l1', name: 'Ravi S_Sample', parent: 'Office Clients', incomeTaxNumber: null, aliases: [], closingBalance: null }] }), 'upload');
    assert.deepEqual(calls.upsertReceipts[0][0].map((x: any) => [x.guid, x.ledger_guid, x.receipt_date, x.amount, x.allocations.length]), [['r1', 'l1', '2026-11-20', 5000, 2]]);
    assert.equal(r.receiptsStored, 1);
    assert.equal(r.receiptsSkipped, 1);
  });
  test('bank and cash ledgers are stored for the cash flow forecast, only from a complete snapshot, with the monthly money out', async () => {
    const bank = { guid: 'b1', name: 'HDFC', parent: 'Bank Accounts', incomeTaxNumber: null, aliases: [], closingBalance: 1500 };
    const groups = [{ guid: 'g1', name: 'Office Clients', parent: 'Sundry Debtors' }, { guid: 'g9', name: 'Bank Accounts', parent: null }];
    const full = fake({ expected: 'SVMD & Associates' });
    await full.svc.ingestSnapshot(admin, snap({ groups, ledgers: [{ guid: 'l1', name: 'Ravi S_Sample', parent: 'Office Clients', incomeTaxNumber: null, aliases: [], closingBalance: null }, bank], monthlyOutflows: [{ month: '2026-11', amount: 900 }] }), 'upload');
    assert.deepEqual(full.calls.replaceCashAccounts[0][0].map((a: any) => [a.guid, a.kind, a.balance]), [['b1', 'bank', 1500]]);
    assert.deepEqual(full.calls.upsertMonthlyOutflows[0][0], [{ month: '2026-11', amount: 900 }]);
    const partial = fake({ expected: 'SVMD & Associates' });
    await partial.svc.ingestSnapshot(admin, snap({ complete: false, groups, ledgers: [{ guid: 'l1', name: 'Ravi S_Sample', parent: 'Office Clients', incomeTaxNumber: null, aliases: [], closingBalance: null }, bank] }), 'upload');
    assert.equal(partial.calls.replaceCashAccounts, undefined);
  });
  test('an incomplete snapshot stores receipts but removes none; a snapshot without receipts keeps the stored ones', async () => {
    const a = fake({ expected: 'SVMD & Associates' });
    await a.svc.ingestSnapshot(admin, snap({ complete: false }), 'upload');
    assert.equal(a.calls.upsertReceipts.length, 1);
    assert.equal(a.calls.deleteUnseenReceipts, undefined);
    const b = fake({ expected: 'SVMD & Associates' });
    await b.svc.ingestSnapshot(admin, snap({ receipts: undefined }), 'upload');
    assert.equal(b.calls.upsertReceipts, undefined);
  });
});
