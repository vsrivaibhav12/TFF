import CollectionsPage from '@/components/shell/pages/collections-page';

export default function TeamCollectionsPage(props: { searchParams: { q?: string; group?: string; check?: string } }) {
  return <CollectionsPage {...props} rolePrefix="/team" />;
}
