'use client';

import dynamic from 'next/dynamic';
import { Skeleton } from '@/components/ui/skeleton';
import type { BillingSheetProps } from '@/components/billing/sheet/BillingSheet';

/** The sheet opens the way this person left it, which only their browser knows, so it is drawn there and not on the server. */
const Sheet = dynamic(() => import('@/components/billing/sheet/BillingSheet'), { ssr: false, loading: () => <Skeleton className="h-[60vh] w-full rounded-2xl" /> });

export function BillingSheetLoader(props: BillingSheetProps) {
  return <Sheet {...props} />;
}
