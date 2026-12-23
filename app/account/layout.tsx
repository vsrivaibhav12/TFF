import { requireRole } from '@/lib/auth/require-role';
import AppShell from '@/components/shell/app-shell';

export const dynamic = 'force-dynamic';
// Here and not in the root layout, so the public website does not offer to install itself.
export const metadata = { manifest: '/portal.webmanifest' };
// The title bar of the installed app takes this colour: the page's own background, so the window reads as one piece.
export const viewport = { themeColor: '#F6F7F9' };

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
