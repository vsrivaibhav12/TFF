import ClientDetailPage from '@/components/shell/pages/client-detail-page';

export default function AdminClientDetailPage(props: { params: Promise<{ id: string }> }) {
  return <ClientDetailPage {...props} rolePrefix="/admin" />;
}
