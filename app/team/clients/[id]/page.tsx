import ClientDetailPage from '@/components/shell/pages/client-detail-page';

export default function TeamClientDetailPage(props: { params: Promise<{ id: string }> }) {
  return <ClientDetailPage {...props} rolePrefix="/team" />;
}
