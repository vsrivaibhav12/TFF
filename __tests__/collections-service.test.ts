import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { makeCollectionsService, type CollectionsDeps, type CaseRow } from '../lib/services/collections-service';

const me = { id: 'u1' };

const aCase = (over: Partial<CaseRow> = {}): CaseRow => ({
  id: 'case1', clientId: 'c1', assignedTo: 'u1', status: 'open', amountAtOpen: 5000, nextFollowUpDate: '2026-12-01',
  promiseDate: null, promiseAmount: null, closedReason: null, ...over,
});

function fake(cases: CaseRow[] = []) {
  const calls: Record<string, any[][]> = {};
  const rec = (name: string, ret?: any) => async (...a: any[]) => { (calls[name] ??= []).push(a); return ret; };
  const audits: any[] = [];
  const repo: any = {
    createCase: rec('createCase', 'new-case'),
    getCase: async (id: string) => cases.find((c) => c.id === id) ?? null,
    updateCase: rec('updateCase'),
    insertAttempt: rec('insertAttempt'),
    listOpenCases: async () => cases.filter((c) => c.status !== 'closed'),
    closeCase: rec('closeCase'),
  };
  const deps: CollectionsDeps = { repo, audit: async (e) => { audits.push(e); } };
  return { svc: makeCollectionsService(deps), calls, audits };
}

const attempt = (over: any = {}) => ({ caseId: 'case1', channel: 'call', outcome: 'no_answer', note: 'Phone off', promiseDate: null, promiseAmount: null, nextFollowUpDate: '2026-12-03', ...over });

describe('openCase', () => {
  test('opens a case for a client, records the amount owed and audits it', async () => {
    const { svc, calls, audits } = fake();
    const id = await svc.openCase(me, { clientId: 'c1', assignedTo: 'u2', nextFollowUpDate: '2026-12-01', amountAtOpen: 5000 });
    assert.equal(id, 'new-case');
    assert.deepEqual(calls.createCase[0][0], { clientId: 'c1', assignedTo: 'u2', nextFollowUpDate: '2026-12-01', amountAtOpen: 5000, createdBy: 'u1' });
    assert.equal(audits[0].action, 'collections.open_case');
  });
  test('a client that already has an open case gets a clear CASE_EXISTS error', async () => {
    const dup = makeCollectionsService({
      repo: { createCase: async () => { throw Object.assign(new Error('duplicate key'), { code: '23505' }); } } as any,
      audit: async () => {},
    });
    await assert.rejects(
      dup.openCase(me, { clientId: 'c1', assignedTo: 'u1', nextFollowUpDate: '2026-12-01', amountAtOpen: 1 }),
      (e: any) => e.code === 'CASE_EXISTS',
    );
  });
});

describe('logAttempt', () => {
  test('records the attempt and moves the case: a promise sets status, date and amount', async () => {
    const { svc, calls, audits } = fake([aCase()]);
    await svc.logAttempt(me, attempt({ outcome: 'promised', promiseDate: '2026-12-05', promiseAmount: 3000, nextFollowUpDate: '2026-12-06' }));
    assert.equal(calls.insertAttempt[0][0].performedBy, 'u1');
    assert.deepEqual(calls.updateCase[0], ['case1', { status: 'promised', nextFollowUpDate: '2026-12-06', promiseDate: '2026-12-05', promiseAmount: 3000 }]);
    assert.equal(audits.length, 1);
  });
  test('a dispute escalates the case and leaves the promise fields untouched', async () => {
    const { svc, calls } = fake([aCase({ promiseDate: '2026-11-20', promiseAmount: 100 })]);
    await svc.logAttempt(me, attempt({ outcome: 'disputed' }));
    assert.deepEqual(calls.updateCase[0][1], { status: 'escalated', nextFollowUpDate: '2026-12-03' });
  });
  test('a paid outcome with no next date keeps the existing follow-up date', async () => {
    const { svc, calls } = fake([aCase()]);
    await svc.logAttempt(me, attempt({ outcome: 'paid', nextFollowUpDate: null }));
    assert.equal('nextFollowUpDate' in calls.updateCase[0][1], false);
  });
  test('refuses an attempt on a closed case or a missing case, and an invalid attempt, writing nothing', async () => {
    const closed = fake([aCase({ status: 'closed' })]);
    await assert.rejects(closed.svc.logAttempt(me, attempt()), (e: any) => e.code === 'CASE_CLOSED');
    const none = fake([]);
    await assert.rejects(none.svc.logAttempt(me, attempt()), (e: any) => e.code === 'NOT_FOUND');
    const bad = fake([aCase()]);
    await assert.rejects(bad.svc.logAttempt(me, attempt({ outcome: 'promised' })), (e: any) => e.code === 'VALIDATION');
    assert.equal(bad.calls.insertAttempt, undefined);
  });
});

describe('assignCase and closeCase', () => {
  test('reassigns an open case and audits the change', async () => {
    const { svc, calls, audits } = fake([aCase()]);
    await svc.assignCase(me, { caseId: 'case1', assignedTo: 'u2' });
    assert.deepEqual(calls.updateCase[0], ['case1', { assignedTo: 'u2' }]);
    assert.equal(audits[0].details.old, 'u1');
  });
  test('closes a case with a reason; an unknown reason is refused', async () => {
    const { svc, calls } = fake([aCase()]);
    await svc.closeCase(me, { caseId: 'case1', reason: 'written_off' });
    assert.deepEqual(calls.closeCase[0], ['case1', 'written_off']);
    await assert.rejects(svc.closeCase(me, { caseId: 'case1', reason: 'because' as any }), (e: any) => e.code === 'VALIDATION');
  });
});

describe('closePaidCases', () => {
  test('closes open cases only for clients shown to be fully paid, and leaves the rest', async () => {
    const { svc, calls, audits } = fake([aCase({ id: 'a', clientId: 'c1' }), aCase({ id: 'b', clientId: 'c2' }), aCase({ id: 'x', clientId: 'c3', status: 'closed' })]);
    const closed = await svc.closePaidCases(me, new Set(['c1', 'c3']));
    assert.equal(closed, 1);
    assert.deepEqual(calls.closeCase, [['a', 'paid']]);
    assert.equal(audits[0].action, 'collections.auto_close_case');
  });
});
