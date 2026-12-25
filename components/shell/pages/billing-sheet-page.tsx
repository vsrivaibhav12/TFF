import Link from 'next/link';
import { requireRole } from '@/lib/auth/require-role';
import { hasCapability, requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import { loadBillingData } from '@/lib/repositories/billing-data';
import { listBillColumns, listBillValues, listClientFacts } from '@/lib/repositories/billing-sheet';
import { getFirmSettings } from '@/lib/repositories/firm-settings';
import { bandLabels } from '@/lib/services/firm-settings';
import { listSheetViews, readClock } from '@/lib/repositories/sheet-views';
import { buildSheetRows, rowId } from '@/lib/services/billing-sheet';
import { normalizeSheetLayout } from '@/lib/services/billing-sheet-layout';
import { buildBillItems } from '@/lib/services/billing-view';
import { formatDateIST, todayIST } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import EmptyState from '@/components/sophistication/empty-state';
import { BillingDetail } from '@/components/billing/BillingDetail';
import { BillingNav } from '@/components/billing/BillingNav';
import { BillingSheetLoader } from '@/components/billing/sheet/BillingSheetLoader';

interface Props { rolePrefix: string; searchParams: Promise<Record<string, string | string[] | undefined>> }
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/** The billing sheet: every open bill the person may see, worked on as in a spreadsheet. */
export default async function BillingSheetPage({ rolePrefix, searchParams }: Props) {
  const params = await searchParams;
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, ['collections.view', 'collections.manage']);
  const today = todayIST();
  const base = `${rolePrefix}/billing`;
  const readAt = readClock();
  // The sheet's own data is read apart from the billing loader, which the Tally sync shares.
  const [canManage, { bands }, data, sheet] = await Promise.all([
    hasCapability(me, 'collections.manage'),
    getFirmSettings(),
    loadBillingData(),
    listBillColumns().then(async (custom) => {
      if (!custom) return null;
      const [values, facts, views] = await Promise.all([listBillValues(), listClientFacts(), listSheetViews('billing')]);
      return { custom, values, facts, views };
    }),
  ]);
  const items = buildBillItems({ asOf: today, clients: data.clients, bills: data.bills, tracking: data.tracking, claims: data.claims, names: data.names, bands });
  const head = (
    <div className="space-y-2">
      <PageHeader title="Billing sheet" subtitle={`Tally balances as of ${formatDateIST(data.asOf ?? today)}.`} />
      <BillingNav rolePrefix={rolePrefix} current="sheet" superAdmin={!!me.is_prime_admin} />
    </div>
  );
  if (!sheet) return <div className="space-y-4">{head}<p className="tff-note border border-amber-200 bg-amber-50 text-slate-900">The billing sheet needs a database update first. A super admin can apply 2026-12-30-billing-sheet.sql. The rest of Billing works as usual.</p></div>;
  if (data.bills.length === 0) return <div className="space-y-4">{head}<EmptyState title="Nothing to show yet" body="Either no Tally data has been synced, or you have not been given access to any clients. Ask a super admin." variant="clients" /></div>;

  const rows = buildSheetRows({
    items, values: sheet.values, clientValues: sheet.facts.values, custom: sheet.custom, client: sheet.facts.columns,
    followedUp: new Set(data.tracking.filter((t) => t.lastFollowUpOn).map((t) => rowId(t.ledgerGuid, t.reference))),
  });
  const people = [...data.names].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  const views = sheet.views.map((v) => ({ ...v, owner_name: data.names.get(v.owner_id) ?? null, layout: normalizeSheetLayout(v.layout) }));

  const [ledgerGuid, ...rest] = first(params.bill).split('~');
  const detail = rest.length > 0 ? await BillingDetail({
    items, mode: { ledgerGuid, reference: rest.join('~') }, openPayment: first(params.act) === 'payment', today, canManage, names: data.names, meId: me.id,
    closeHref: `${base}/sheet`, billHref: (l, r) => `${base}/sheet?bill=${encodeURIComponent(rowId(l, r))}`, clientHref: (id) => `${base}?client=${id}`,
  }) : null;

  return (
    <div className="space-y-4">
      {head}
      <div className="tff-card tff-card-pad space-y-2 md:hidden">
        <p className="text-sm text-slate-900">The sheet is made for a computer.</p>
        <Link href={base} className="text-sm font-medium text-teal-700">Open the outstanding list instead</Link>
      </div>
      <div className="max-md:hidden">
        <BillingSheetLoader bands={bandLabels(bands)} rows={rows} readAt={readAt} custom={sheet.custom} clientColumns={sheet.facts.columns} people={people} views={views} meId={me.id} isAdmin={me.role === 'admin'} canManage={canManage} today={today} base={base} />
      </div>
      {detail}
    </div>
  );
}
