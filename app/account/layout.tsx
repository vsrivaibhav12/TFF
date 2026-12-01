import { requireRole } from '@/lib/auth/require-role';
import AppShell from '@/components/shell/app-shell';

export const dynamic = 'force-dynamic';

/**
 * /account/* is reachable from any role.
 * Sidebar nav is intentionally minimal - this section is preferences-only.
 */
export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const user = await requireRole(['admin', 'team']);
  const role = user.role;
  return (
    <AppShell
      user={user}
      userRole={role}
      nav={[
        { href: '/account/notifications', label: 'Notifications', icon: 'message' },
        { href: '/account/payslips', label: 'My payslips', icon: 'wallet' },
        {
          href: role === 'admin' ? '/admin' : '/team',
          label: 'Back to app',
          icon: 'layout',
        },
      ]}
    >
      {children}
    </AppShell>
  );
}
