import SubServiceClientsPage from '@/components/shell/pages/sub-service-clients-page';

export default function TeamSubServiceClientsPage(props: { params: Promise<{ id: string }> }) {
  return <SubServiceClientsPage {...props} rolePrefix="/team" />;
}
