import BillingSheetPage from '@/components/shell/pages/billing-sheet-page';

export const dynamic = 'force-dynamic';

export default function AdminBillingSheetPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <BillingSheetPage {...props} rolePrefix="/admin" />;
}
