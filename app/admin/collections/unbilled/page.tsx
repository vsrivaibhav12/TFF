import CollectionsUnbilledPage from '@/components/shell/pages/collections-unbilled-page';

export default function AdminCollectionsUnbilledPage(props: { searchParams: { gap?: string; min?: string } }) {
  return <CollectionsUnbilledPage {...props} rolePrefix="/admin" />;
}
