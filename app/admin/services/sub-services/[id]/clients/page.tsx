import SubServiceClientsPage from '@/components/shell/pages/sub-service-clients-page';

export default function AdminSubServiceClientsPage(props: { params: Promise<{ id: string }> }) {
  return <SubServiceClientsPage {...props} rolePrefix="/admin" />;
}
