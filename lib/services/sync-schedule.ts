import type { SyncHealth, SyncKeyStatus } from '@/lib/services/tally-key';

// When the Tally computer should have synced by itself, and how many of those times went by without it.
// Kept apart from tally-key.ts, which the sync itself runs on.

/** Monday to Saturday, India time. The same times as tools/tally-auto-sync/setup.bat. */
const RUNS = ['10:30', '13:30', '16:30'];
/** A run gets this long to finish before it counts as missed. */
const GRACE = 30 * 60_000;
const DAY = 86_400_000;
const IST = 5.5 * 3_600_000;

/** Scheduled runs since the last one that worked, at most a fortnight back. Sundays and the firm's holidays do not count. */
export function missedRuns(since: number, now: number, holidays: ReadonlySet<string>): number {
  let missed = 0;
  for (let t = Math.max(since, now - 14 * DAY); ; t += DAY) {
    const day = new Date(t + IST).toISOString().slice(0, 10);
    if (day > new Date(now + IST).toISOString().slice(0, 10)) return missed;
    if (new Date(`${day}T00:00:00Z`).getUTCDay() === 0 || holidays.has(day)) continue;
    for (const run of RUNS) {
      const at = Date.parse(`${day}T${run}:00+05:30`);
      if (at > since && at + GRACE < now) missed += 1;
    }
  }
}

/** Adds missed runs to what the screen says. An error or a longer silence is already said, and stays. */
export function withMissedRuns(health: SyncHealth, s: SyncKeyStatus, now: number, holidays: ReadonlySet<string>): SyncHealth {
  if (health.tone !== 'good') return health;
  const missed = missedRuns(Date.parse(s.lastOkAt ?? s.createdAt), now, holidays);
  if (missed === 0) return health;
  return {
    tone: 'warn',
    text: missed === 1 ? '1 run missed' : `${missed} runs missed`,
    detail: 'Check that the Tally computer is on, with Tally and the connector open. Sync now still works meanwhile.',
  };
}
