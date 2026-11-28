import CollectionsFollowUpsPage from '@/components/shell/pages/collections-followups-page';

export default function AdminCollectionsFollowUpsPage(props: { searchParams: { mine?: string } }) {
  return <CollectionsFollowUpsPage {...props} rolePrefix="/admin" />;
}
