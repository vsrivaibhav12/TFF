import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { priorityFor, suggestCases, statusAfterAttempt, followUpState, promiseBroken, validateAttempt } from '../lib/services/collections-cases';
import { buildOutstanding } from '../lib/services/collections-view';

const asOf = '2026-11-28';
const mk = (id: string, dueDate: string, amount: number) => buildOutstanding({
  asOf,
  clients: [{ id, name: `Client ${id}`, groupName: null }],
  ledgers: [{ guid: `l${id}`, name: `L${id}`, clientId: id, groupName: null, closingBalance: amount }],
  bills: [{ ledgerGuid: `l${id}`, reference: 'B', billDate: '2026-04-01', dueDate, amount, isAdvance: false }],
}).clients[0];

describe('priorityFor', () => {
  test('high from 60 days overdue or any amount over 90 days, medium from 30, low from 15, none below', () => {
    assert.equal(priorityFor(mk('a', '2026-09-28', 100).summary), 'high');   // 61 days
    assert.equal(priorityFor(mk('b', '2026-10-20', 100).summary), 'medium'); // 39 days
    assert.equal(priorityFor(mk('c', '2026-11-08', 100).summary), 'low');    // 20 days
    assert.equal(priorityFor(mk('d', '2026-11-20', 100).summary), 'none');   // 8 days
    assert.equal(priorityFor(mk('e', '2026-12-10', 100).summary), 'none');   // not due
  });
});

describe('suggestCases', () => {
  test('suggests overdue clients without an open case, most urgent first', () => {
    const clients = [mk('a', '2026-11-08', 5000), mk('b', '2026-09-01', 100), mk('c', '2026-09-01', 900)];
    const s = suggestCases(clients, (id) => id === 'c');
    assert.deepEqual(s.map((x) => x.clientId), ['b', 'a']);
    assert.equal(s[0].priority, 'high');
  });
  test('ignores clients not overdue by the minimum days', () => {
    assert.deepEqual(suggestCases([mk('a', '2026-11-20', 5000)], () => false), []);
  });
});

describe('statusAfterAttempt', () => {
  test('a promise sets promised, a dispute escalates, no answer keeps or reopens it as open', () => {
    assert.equal(statusAfterAttempt('open', 'promised'), 'promised');
    assert.equal(statusAfterAttempt('open', 'disputed'), 'escalated');
    assert.equal(statusAfterAttempt('open', 'no_answer'), 'open');
    assert.equal(statusAfterAttempt('promised', 'no_answer'), 'open');
    assert.equal(statusAfterAttempt('escalated', 'no_answer'), 'escalated');
  });
  test('a paid outcome does not close the case by itself; the next sync or the reviewer does', () => {
    assert.equal(statusAfterAttempt('promised', 'paid'), 'promised');
  });
});

describe('followUpState and promiseBroken', () => {
  test('classifies the next follow-up date against today', () => {
    assert.equal(followUpState('2026-11-27', '2026-11-28'), 'overdue');
    assert.equal(followUpState('2026-11-28', '2026-11-28'), 'today');
    assert.equal(followUpState('2026-11-29', '2026-11-28'), 'upcoming');
    assert.equal(followUpState(null, '2026-11-28'), 'none');
  });
  test('a promise is broken when its date has passed while the case is still promised', () => {
    assert.equal(promiseBroken({ status: 'promised', promiseDate: '2026-11-20' }, '2026-11-28'), true);
    assert.equal(promiseBroken({ status: 'promised', promiseDate: '2026-11-28' }, '2026-11-28'), false);
    assert.equal(promiseBroken({ status: 'closed', promiseDate: '2026-11-20' }, '2026-11-28'), false);
    assert.equal(promiseBroken({ status: 'open', promiseDate: null }, '2026-11-28'), false);
  });
});

describe('validateAttempt', () => {
  const base = { channel: 'call', outcome: 'no_answer', note: '', promiseDate: null, promiseAmount: null, nextFollowUpDate: '2026-12-01' };
  test('a promise needs a date; a next follow-up is needed unless the outcome is paid', () => {
    assert.equal(validateAttempt({ ...base, outcome: 'promised' }).ok, false);
    assert.equal(validateAttempt({ ...base, outcome: 'promised', promiseDate: '2026-12-05' }).ok, true);
    assert.equal(validateAttempt({ ...base, nextFollowUpDate: null }).ok, false);
    assert.equal(validateAttempt({ ...base, outcome: 'paid', nextFollowUpDate: null }).ok, true);
  });
  test('rejects an unknown channel or outcome, a negative promise amount and an over-long note', () => {
    assert.equal(validateAttempt({ ...base, channel: 'pigeon' }).ok, false);
    assert.equal(validateAttempt({ ...base, outcome: 'maybe' }).ok, false);
    assert.equal(validateAttempt({ ...base, outcome: 'promised', promiseDate: '2026-12-05', promiseAmount: -5 }).ok, false);
    assert.equal(validateAttempt({ ...base, note: 'x'.repeat(1001) }).ok, false);
  });
});
