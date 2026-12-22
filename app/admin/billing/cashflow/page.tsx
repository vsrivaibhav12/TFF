import BillingCashFlowPage from '@/components/shell/pages/billing-cashflow-page';

export default function AdminBillingCashFlowPage(props: { searchParams: Promise<{ min?: string }> }) {
  return <BillingCashFlowPage {...props} rolePrefix="/admin" />;
}
