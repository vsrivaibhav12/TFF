import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { missedRuns, withMissedRuns } from '../lib/services/sync-schedule';

const at = (s: string) => Date.parse(`${s}:00+05:30`);
const none = new Set<string>();

describe('missed Tally runs', () => {
  // 24 Dec 2026 is a Thursday.
  it('counts each scheduled time that passed since the last one that worked', () => {
    assert.equal(missedRuns(at('2026-12-24T13:31'), at('2026-12-24T16:20'), none), 0);
    assert.equal(missedRuns(at('2026-12-24T13:31'), at('2026-12-24T16:50'), none), 0, 'still within its half hour');
    assert.equal(missedRuns(at('2026-12-24T13:31'), at('2026-12-24T17:05'), none), 1);
    assert.equal(missedRuns(at('2026-12-24T13:31'), at('2026-12-26T09:00'), none), 4);
  });
  it('reaches today even when the last one worked later in the day than now', () => {
    assert.equal(missedRuns(at('2026-12-24T16:31'), at('2026-12-25T11:05'), none), 1);
  });
  it('leaves out Sundays and holidays', () => {
    assert.equal(missedRuns(at('2026-12-26T16:31'), at('2026-12-28T10:00'), none), 0);
    assert.equal(missedRuns(at('2026-12-24T16:31'), at('2026-12-26T10:00'), new Set(['2026-12-25'])), 0);
  });
  it('warns only when the screen would otherwise say it is working', () => {
    const s = { createdAt: '2026-12-01T00:00:00Z', lastAttemptAt: null, lastOkAt: new Date(at('2026-12-24T13:31')).toISOString(), lastError: null };
    const now = at('2026-12-26T09:00');
    const good = { tone: 'good' as const, text: 'Working', detail: null };
    assert.deepEqual([withMissedRuns(good, s, now, none).tone, withMissedRuns(good, s, now, none).text], ['warn', '4 runs missed']);
    assert.equal(withMissedRuns(good, s, at('2026-12-24T14:00'), none), good);
    const bad = { tone: 'bad' as const, text: 'Last sync did not work', detail: 'Tally was closed' };
    assert.equal(withMissedRuns(bad, s, now, none), bad);
  });
});
