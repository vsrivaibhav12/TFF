import 'server-only';
import { loadBillingData } from '@/lib/repositories/billing-data';
import { buildBillItems, totalsFor, type BillTotals } from '@/lib/services/billing-view';
import { todayIST } from '@/lib/utils';

/**
 * The few numbers shown on the home pages. Limited by row level security to what the person may see.
 * Returns null when the billing tables are not available, so a home page never fails because of it.
 */
export async function getBillingHeadline(): Promise<BillTotals | null> {
  try {
    const data = await loadBillingData();
    return totalsFor(buildBillItems({ asOf: todayIST(), clients: data.clients, bills: data.bills, tracking: data.tracking, claims: data.claims, names: data.names }));
  } catch {
    return null;
  }
}
