import BillingCashFlowPage from '@/components/shell/pages/billing-cashflow-page';

export default function AdminBillingCashFlowPage(props: { searchParams: { min?: string } }) {
  return <BillingCashFlowPage {...props} rolePrefix="/admin" />;
}
