'use client';

import dynamic from 'next/dynamic';
import { Skeleton } from '@/components/ui/skeleton';
import type { RegisterSheetProps } from '@/components/registers/RegisterSheet';

/** The sheet opens the way this person left it, which only their browser knows, so it is drawn there and not on the server. */
const Sheet = dynamic(() => import('@/components/registers/RegisterSheet'), { ssr: false, loading: () => <Skeleton className="h-[60vh] w-full rounded-2xl" /> });

export function RegisterSheetLoader(props: RegisterSheetProps) {
  return <Sheet {...props} />;
}
