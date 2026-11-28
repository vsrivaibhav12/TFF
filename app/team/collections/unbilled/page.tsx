import CollectionsUnbilledPage from '@/components/shell/pages/collections-unbilled-page';

export default function TeamCollectionsUnbilledPage(props: { searchParams: { gap?: string; min?: string } }) {
  return <CollectionsUnbilledPage {...props} rolePrefix="/team" />;
}
