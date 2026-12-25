import RegisterPage, { type RegisterPageProps } from '@/components/shell/pages/register-page';

export const dynamic = 'force-dynamic';

export default function Page(props: RegisterPageProps) {
  return <RegisterPage {...props} base="/admin" />;
}
