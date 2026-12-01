import BillingHubPage, { type BillingSearchParams } from '@/components/shell/pages/billing-hub-page';

export default function TeamBillingPage(props: { searchParams: BillingSearchParams }) {
  return <BillingHubPage {...props} rolePrefix="/team" />;
}
