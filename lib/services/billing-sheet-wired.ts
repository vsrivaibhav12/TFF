import 'server-only';
import { randomUUID } from 'node:crypto';
import { getBill, getTracking, listEligibleAssignees } from '@/lib/repositories/billing';
import * as repo from '@/lib/repositories/billing-sheet';
import { makeBillingSheetService } from '@/lib/services/billing-sheet-service';
import { getFirmSettings } from '@/lib/repositories/firm-settings';
import { todayIST } from '@/lib/utils';

/** The billing sheet wired to the real repositories, with today in India. */
export const billingSheet = makeBillingSheetService({ repo: { ...repo, getBill, getTracking, listEligibleAssignees }, today: todayIST, newId: randomUUID, followUpDays: async () => (await getFirmSettings()).follow_up_days });
