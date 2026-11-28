import CollectionsClientPage from '@/components/shell/pages/collections-client-page';

export default function TeamCollectionsClientPage(props: { params: { id: string } }) {
  return <CollectionsClientPage {...props} rolePrefix="/team" />;
}
