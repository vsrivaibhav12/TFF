import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildProfit, hourlyCost, profitWindowStart, sortProfit } from '../lib/services/client-profit';

const client = (id: string) => ({ id, name: `Client ${id}`, groupName: null });
// December 2026 has 27 days that are not Sundays: 43,200 / 27 / 8 = 200 an hour.
const pay = new Map([['asha', { monthlyPay: 43200, hoursPerDay: 8 }]]);
const run = (over = {}) => buildProfit({
  clients: ['a', 'b', 'c', 'd'].map(client), weeklyOffs: [], pay, linkedClientIds: new Set(['a', 'b', 'd']),
  invoices: [{ clientId: 'a', date: '2026-12-02', amount: 1180, fee: 1000 }, { clientId: 'd', date: '2026-12-02', amount: 118, fee: null }],
  work: [
    { clientId: 'a', userId: 'asha', date: '2026-12-03', minutes: 120 }, { clientId: 'b', userId: 'asha', date: '2026-12-03', minutes: 60 },
    { clientId: 'a', userId: 'ravi', date: '2026-12-03', minutes: 30 }, { clientId: 'c', userId: 'asha', date: '2026-12-03', minutes: 60 },
    { clientId: null, userId: 'asha', date: '2026-12-03', minutes: 45 },
  ], ...over,
});

describe('profit by client', () => {
  it('costs an hour the way payroll does', () => assert.equal(hourlyCost(pay.get('asha')!, '2026-12', []), 200));

  it('takes the cost of hours off the fee without GST, and flags hours it cannot cost', () => {
    const r = run();
    const a = r.rows.find((x) => x.clientId === 'a')!;
    assert.deepEqual([a.fee, a.cost, a.profit, a.margin, a.unpricedMinutes], [1000, 400, 600, 60, 30]);
    assert.equal(r.internalMinutes, 45);
    assert.equal(r.unpricedPeople, 1);
  });

  it('work with no invoice is a loss for a linked client, and unknown for an unlinked one', () => {
    const r = run();
    assert.equal(r.rows.find((x) => x.clientId === 'b')!.profit, -200);
    assert.equal(r.rows.find((x) => x.clientId === 'c')!.profit, null);
    assert.equal(r.losses, 1);
  });

  it('never treats a GST-inclusive amount as a fee', () => {
    const r = run();
    assert.equal(r.rows.find((x) => x.clientId === 'd')!.profit, null);
    assert.equal(r.feesMissing, true);
    assert.deepEqual(r.total, { fee: 1000, cost: 600, profit: 400, clients: 2 });
  });

  it('keeps unknown rows last in either order', () => {
    const r = run();
    assert.deepEqual(sortProfit(r.rows, 'low').map((x) => x.clientId), ['b', 'a', 'c', 'd']);
    assert.deepEqual(sortProfit(r.rows, 'high').map((x) => x.clientId), ['a', 'b', 'c', 'd']);
  });

  it('starts fees and hours on the same day', () => {
    assert.equal(profitWindowStart('2026-04-01', '2026-06-13'), '2026-06-01');
    assert.equal(profitWindowStart('2026-04-01', '2026-04-05'), '2026-04-01');
    assert.equal(profitWindowStart('2026-04-01', null), '2026-04-01');
  });

  it('is for super admins only, on the page and in the service', () => {
    assert.match(readFileSync('app/admin/billing/profit/page.tsx', 'utf8'), /is_prime_admin !== true\) notFound\(\)/);
    assert.match(readFileSync('lib/services/client-profit-service.ts', 'utf8'), /is_prime_admin !== true\) throw/);
  });
});
