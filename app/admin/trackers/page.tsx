import TrackersPage, { type TrackerParams } from '@/components/shell/pages/trackers-page';

export const dynamic = 'force-dynamic';

export default function Page({ searchParams }: { searchParams: TrackerParams }) {
  return <TrackersPage searchParams={searchParams} base="/admin" />;
}
