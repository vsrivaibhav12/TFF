import { redirect } from 'next/navigation';

export default async function SubServiceIndexPage({ params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  redirect(`/admin/services/sub-services/${params.id}/clients`);
}
