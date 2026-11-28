import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth/require-role';
import { tallySync } from '@/lib/services/tally-sync-wired';
import { TallySyncScreen } from '@/components/tally/TallySyncScreen';

export const dynamic = 'force-dynamic';
// Bulk renames and snapshot loads run as actions under this page; give them the Vercel Pro limit.
export const maxDuration = 60;

export default async function TallySyncPage() {
  const me = await requireRole('admin');
  // Super admin only. Anyone else sees a plain 404 so the page is not discoverable.
  if (me.is_prime_admin !== true) notFound();

  const review = await tallySync.loadReview(me);
  return (
    <div className="max-w-7xl space-y-6">
      <TallySyncScreen rows={review.rows} counts={review.counts} lastRun={review.lastRun} />
    </div>
  );
}
