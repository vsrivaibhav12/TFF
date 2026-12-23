import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fetchAll, readInChunks } from '../lib/supabase/fetch-all';
import { tabCountsOf } from '../lib/tasks/tab-counts';

/** A stand-in for a query over `total` rows that records which ranges were read. */
function table(total: number, failAt?: number) {
  const reads: Array<[number, number]> = [];
  const query = () => ({
    order() { return this; },
    async range(from: number, to: number) {
      reads.push([from, to]);
      if (failAt === from) return { data: null, error: new Error('no') };
      return { data: Array.from({ length: Math.max(0, Math.min(total, to + 1) - from) }, (_, i) => from + i), error: null };
    },
  });
  return { query, reads };
}

describe('fetchAll', () => {
  it('returns every row once and in order, whatever the size', async () => {
    for (const total of [0, 1, 999, 1000, 1001, 4000, 4001, 7300]) {
      const rows = await fetchAll<number>(table(total).query);
      assert.equal(rows.length, total);
      assert.ok(rows.every((r, i) => r === i));
    }
  });
  it('asks once for a list that fits in one page', async () => {
    const t = table(300);
    await fetchAll(t.query);
    assert.deepEqual(t.reads, [[0, 999]]);
  });
  it('never returns more than the limit', async () => {
    const t = table(5000);
    assert.equal((await fetchAll(t.query, 1501)).length, 1501);
    assert.deepEqual(t.reads, [[0, 999], [1000, 1500]]);
  });
  it('fails when any page fails', async () => {
    await assert.rejects(fetchAll(table(5000, 2000).query));
  });
});

describe('readInChunks', () => {
  it('keeps the order and reads a few pieces at a time', async () => {
    let now = 0; let most = 0;
    const items = Array.from({ length: 1000 }, (_, i) => i);
    const out = await readInChunks(items, 50, async (part) => {
      now += 1; most = Math.max(most, now);
      await new Promise((r) => setTimeout(r, part[0] % 3));
      now -= 1;
      return part;
    });
    assert.deepEqual(out, items);
    assert.ok(most > 1 && most <= 6, `ran ${most} at once`);
  });
  it('reads nothing for an empty list', async () => {
    assert.deepEqual(await readInChunks([], 50, async () => { throw new Error('asked'); }), []);
  });
});

describe('tab counts while searching', () => {
  const t = (due_date: string | null, assigned_to: string | null, is_blocked_on_client = false) => ({ due_date, assigned_to, is_blocked_on_client });
  const tasks = [t('2026-12-20', 'a'), t('2026-12-23', 'a', true), t('2026-12-30', 'b'), t('2026-12-31', 'b'), t(null, null)];
  const dates = { todayIso: '2026-12-23', weekEndIso: '2026-12-30' };
  it('counts the firm', () => assert.deepEqual(tabCountsOf(tasks, undefined, dates), { open: 5, overdue: 1, today: 1, week: 2, waiting: 1, unassigned: 1 }));
  it('counts one person, but unassigned stays firm-wide like the database function', () =>
    assert.deepEqual(tabCountsOf(tasks, 'b', dates), { open: 2, overdue: 0, today: 0, week: 1, waiting: 0, unassigned: 1 }));
  it('counts unassigned tasks', () => assert.equal(tabCountsOf(tasks, 'unassigned', dates).open, 1));
});

describe('access rules', () => {
  it('no new rule calls the per-row check', () => {
    const sql = readFileSync('db/migrations/2026-12-26-faster-access-rules.sql', 'utf8').replace(/--.*$/gm, '');
    assert.doesNotMatch(sql, /can_view_collections\(/);
  });
});
