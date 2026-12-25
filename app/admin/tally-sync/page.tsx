import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth/require-role';
import { tallySync } from '@/lib/services/tally-sync-wired';
import { getActiveSyncKey } from '@/lib/repositories/tally-sync-keys';
import { syncHealth } from '@/lib/services/tally-key';
import { withMissedRuns } from '@/lib/services/sync-schedule';
import { loadSettings } from '@/lib/repositories/payroll';
import { AutoSyncCard } from '@/components/tally/AutoSyncCard';
import { TallySyncScreen } from '@/components/tally/TallySyncScreen';

export const dynamic = 'force-dynamic';
// Bulk renames and snapshot loads run as actions under this page; give them the Vercel Pro limit.
export const maxDuration = 60;

export default async function TallySyncPage() {
  const me = await requireRole('admin');
  // Super admin only. Anyone else sees a plain 404 so the page is not discoverable.
  if (me.is_prime_admin !== true) notFound();

  const [review, key, holidays] = await Promise.all([
    tallySync.loadReview(me),
    getActiveSyncKey(),
    // Only decides which days count as missed, so a fault here must not take the sync page down.
    loadSettings().then((s) => new Set(s.holidays.map((h) => h.date)), () => new Set<string>()),
  ]);
  const now = Date.now();
  const active = key && key !== 'unavailable' ? key : null;
  return (
    <div className="max-w-7xl space-y-6">
      <TallySyncScreen rows={review.rows} counts={review.counts} lastRun={review.lastRun}>
        <AutoSyncCard
          state={key === 'unavailable' ? 'unavailable' : active ? 'active' : 'none'}
          health={active ? withMissedRuns(syncHealth(active, now), active, now, holidays) : null}
          lastOk={active?.lastOkAt ? new Date(active.lastOkAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : null}
        />
      </TallySyncScreen>
    </div>
  );
}
