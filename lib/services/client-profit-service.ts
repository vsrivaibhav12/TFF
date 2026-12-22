import 'server-only';
import { ServiceError } from '@/lib/actions/result';
import { firstLoggedOn, listProfitClients, listProfitInvoices, listProfitWork } from '@/lib/repositories/client-profit';
import { loadProfiles, loadSettings } from '@/lib/repositories/payroll';
import { buildProfit, profitWindowStart, type ProfitReport } from '@/lib/services/client-profit';

export async function loadClientProfit(actor: { is_prime_admin?: boolean | null }, fyStart: string, today: string): Promise<ProfitReport & { from: string }> {
  if (actor.is_prime_admin !== true) throw new ServiceError('Only a super admin can see this', 'FORBIDDEN');
  const from = profitWindowStart(fyStart, await firstLoggedOn(fyStart));
  const [{ invoices, linkedClientIds }, work, pay, settings] = await Promise.all([listProfitInvoices(from, today), listProfitWork(from, today), loadProfiles(), loadSettings()]);
  const ids = [...new Set([...invoices.map((i) => i.clientId), ...work.flatMap((w) => (w.clientId ? [w.clientId] : []))])];
  const clients = await listProfitClients(ids);
  return { ...buildProfit({ clients, invoices, work, pay, weeklyOffs: settings.weeklyOffs, linkedClientIds }), from };
}
