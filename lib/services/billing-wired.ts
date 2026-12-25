import 'server-only';
import * as repo from '@/lib/repositories/billing';
import { makeBillingService } from '@/lib/services/billing-service';
import { getFirmSettings } from '@/lib/repositories/firm-settings';
import { todayIST } from '@/lib/utils';

/** The billing service wired to the real repository, with today in India. */
export const billing = makeBillingService({ repo, today: todayIST, settings: getFirmSettings });
