import 'server-only';
import { loadBillingData } from '@/lib/repositories/billing-data';
import { buildBillItems, totalsFor, type BillItem, type BillTotals } from '@/lib/services/billing-view';
import { todayIST } from '@/lib/utils';

/**
 * The few numbers shown on the home pages, with the bills behind them for My day. Limited by row level security to what the person may see.
 * Returns null when the billing tables are not available, so a home page never fails because of it.
 */
export async function getBillingHeadline(): Promise<(BillTotals & { items: BillItem[] }) | null> {
  try {
    const data = await loadBillingData();
    const items = buildBillItems({ asOf: todayIST(), clients: data.clients, bills: data.bills, tracking: data.tracking, claims: data.claims, names: data.names });
    return { ...totalsFor(items), items };
  } catch {
    return null;
  }
}
