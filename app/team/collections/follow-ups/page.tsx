import CollectionsFollowUpsPage from '@/components/shell/pages/collections-followups-page';

export default function TeamCollectionsFollowUpsPage(props: { searchParams: { mine?: string } }) {
  return <CollectionsFollowUpsPage {...props} rolePrefix="/team" />;
}
