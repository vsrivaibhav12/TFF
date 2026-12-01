import BillingHubPage, { type BillingSearchParams } from '@/components/shell/pages/billing-hub-page';

export default function AdminBillingPage(props: { searchParams: BillingSearchParams }) {
  return <BillingHubPage {...props} rolePrefix="/admin" />;
}
