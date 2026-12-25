'use client';

import dynamic from 'next/dynamic';
import { Skeleton } from '@/components/ui/skeleton';
import type { TrackerSheetProps } from '@/components/trackers/TrackerSheet';

/** The sheet opens the way this person left it, which only their browser knows, so it is drawn there and not on the server. */
const Sheet = dynamic(() => import('@/components/trackers/TrackerSheet'), { ssr: false, loading: () => <Skeleton className="h-[60vh] w-full rounded-2xl" /> });

export function TrackerSheetLoader(props: TrackerSheetProps) {
  return <Sheet {...props} />;
}
