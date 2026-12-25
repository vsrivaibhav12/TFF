import { requireRole } from '@/lib/auth/require-role';
import { getCachedCapabilities } from '@/lib/auth/capabilities-cache';
import { filterNavByCapabilities } from '@/lib/auth/nav-capabilities';
import AppShell from '@/components/shell/app-shell';

// Every page here needs the signed-in person, so none is prerendered at build time.
export const dynamic = 'force-dynamic';
// Here and not in the root layout, so the public website does not offer to install itself.
export const metadata = { manifest: '/portal.webmanifest' };
// The title bar of the installed app takes this colour: the page's own background, so the window reads as one piece.
export const viewport = { themeColor: '#F6F7F9' };


export default async function TeamLayout({ children }: { children: React.ReactNode }) {
  const user = await requireRole(['team', 'admin']);
  const capabilities = user.role === 'admin'
    ? []
    : [...(await getCachedCapabilities(user.id))];

  const fullNav = [
    /* ── Primary ── */
    { href: '/team', label: 'Home', icon: 'dashboard' as const },
    { href: '/team/inbox', label: 'Inbox', icon: 'inbox' as const },
    { href: '/team/clients', label: 'Clients', icon: 'users' as const },
    { href: '/team/tasks', label: 'Tasks', icon: 'clipboard' as const },

    /* ── Work (capability-gated) ── */
    { href: '/team/trackers', label: 'Trackers', icon: 'table' as const, section: 'Work' },
    { href: '/team/registers', label: 'Registers', icon: 'scroll' as const, section: 'Work' },
    { href: '/team/dsc', label: 'DSC', icon: 'key' as const, section: 'Work' },
    { href: '/team/billing', label: 'Billing', icon: 'receipt' as const, section: 'Work' },
    { href: '/team/services', label: 'Services', icon: 'layers' as const, section: 'Work' },
    { href: '/team/compliance/create-tasks', label: 'Deadline tasks', icon: 'calendar-check' as const, section: 'Work' },

    /* ── My workplace ── */
    { href: '/team/attendance', label: 'Attendance', icon: 'calendar-check' as const, section: 'My workplace' },
    { href: '/team/leave', label: 'Leave', icon: 'calendar-off' as const, section: 'My workplace' },
    { href: '/team/approvals', label: 'Approvals', icon: 'file-check' as const, section: 'My workplace' },
    { href: '/team/work-done', label: 'Work done', icon: 'timer' as const, section: 'My workplace' },
    { href: '/account/payslips', label: 'My payslips', icon: 'wallet' as const, section: 'My workplace' },

    /* ── Admin functions (capability-gated) ── */
    { href: '/team/reports', label: 'Reports', icon: 'chart' as const, section: 'Admin' },
    { href: '/team/credentials', label: 'Credentials', icon: 'lock' as const, section: 'Admin' },
    { href: '/team/audit', label: 'Audit', icon: 'scroll' as const, section: 'Admin' },
    { href: '/team/settings', label: 'Settings', icon: 'settings' as const, section: 'Admin' },
  ];

  const nav = filterNavByCapabilities(fullNav, user.role, capabilities);

  return (
    <AppShell
      user={user}
      userRole="team"
      nav={nav}
    >
      {children}
    </AppShell>
  );
}
