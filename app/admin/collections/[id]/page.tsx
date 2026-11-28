import CollectionsClientPage from '@/components/shell/pages/collections-client-page';

export default function AdminCollectionsClientPage(props: { params: { id: string } }) {
  return <CollectionsClientPage {...props} rolePrefix="/admin" />;
}
