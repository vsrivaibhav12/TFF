import BillingHubPage from '@/components/shell/pages/billing-hub-page';

export default function AdminBillingPage(props: { searchParams: { tab?: string; view?: string; q?: string; group?: string; mine?: string; client?: string; bill?: string } }) {
  return <BillingHubPage {...props} rolePrefix="/admin" />;
}
