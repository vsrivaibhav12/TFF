import CollectionsUnbilledPage from '@/components/shell/pages/collections-unbilled-page';

export default function AdminBillingUnbilledPage(props: { searchParams: Promise<{ gap?: string; min?: string }> }) {
  return <CollectionsUnbilledPage {...props} rolePrefix="/admin" />;
}
