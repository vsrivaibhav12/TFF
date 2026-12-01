import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { loadBillingData } from '@/lib/repositories/billing-data';
import type { CashAccount } from '@/lib/services/cash-flow';
import type { BillInput, TrackingInput } from '@/lib/services/billing-view';

// Everything the cash flow page needs. Super admin only: row level security on the two cash tables returns nothing to anyone else.

export interface CashFlowInputs {
  accounts: Array<CashAccount & { asOf: string | null }>;
  months: Array<{ month: string; amount: number }>;
  openBills: BillInput[];
  tracking: TrackingInput[];
  cleared: Array<{ ledgerGuid: string; dueDate: string; clearedOn: string }>;
}

export async function loadCashFlowInputs(): Promise<CashFlowInputs> {
  const sb = createClient();
  const [accounts, months, billing, clearedRows] = await Promise.all([
    sb.from('tally_cash_accounts').select('guid, name, kind, balance, as_of').order('name'),
    sb.from('tally_monthly_outflows').select('month, amount').order('month'),
    loadBillingData(),
    fetchAll<any>(() => sb.from('tally_bills').select('ledger_guid, due_date, cleared_on').eq('status', 'cleared').not('cleared_on', 'is', null)),
  ]);
  if (accounts.error) throw accounts.error;
  if (months.error) throw months.error;
  return {
    accounts: (accounts.data ?? []).map((a: any) => ({ guid: a.guid, name: a.name, kind: a.kind, balance: Number(a.balance), asOf: a.as_of })),
    months: (months.data ?? []).map((m: any) => ({ month: m.month, amount: Number(m.amount) })),
    openBills: billing.bills.filter((b) => b.status === 'open'),
    tracking: billing.tracking,
    cleared: clearedRows.map((r) => ({ ledgerGuid: r.ledger_guid, dueDate: r.due_date, clearedOn: r.cleared_on })),
  };
}
