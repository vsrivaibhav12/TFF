import { requireRole } from '@/lib/auth/require-role';
import { getCachedCapabilities } from '@/lib/auth/capabilities-cache';
import { filterNavByCapabilities } from '@/lib/auth/nav-capabilities';
import AppShell from '@/components/shell/app-shell';
import type { NavItem } from '@/components/shell/nav-icons';

// Every page here needs the signed-in person, so none is prerendered at build time.
export const dynamic = 'force-dynamic';
// Here and not in the root layout, so the public website does not offer to install itself.
export const metadata = { manifest: '/portal.webmanifest' };
// The title bar of the installed app takes this colour: the page's own background, so the window reads as one piece.
export const viewport = { themeColor: '#F6F7F9' };


export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireRole('admin');
  const capabilities = user.role === 'admin'
    ? []
    : [...(await getCachedCapabilities(user.id))];

  // Grouped by what the person is doing: daily work, looking after the team, time and pay, then firm set-up.
  const fullNav: NavItem[] = [
    /* ── Primary ── */
    { href: '/admin', label: 'Home', icon: 'dashboard' as const },
    { href: '/admin/inbox', label: 'Inbox', icon: 'inbox' as const },
    { href: '/admin/clients', label: 'Clients', icon: 'users' as const },
    { href: '/admin/tasks', label: 'Tasks', icon: 'clipboard' as const },

    /* ── Work: what is due and what is owed ── */
    { href: '/admin/trackers', label: 'Trackers', icon: 'table' as const, section: 'Work' },
    { href: '/admin/registers', label: 'Registers', icon: 'scroll' as const, section: 'Work' },
    { href: '/admin/compliance', label: 'Compliance', icon: 'file-check' as const, section: 'Work' },
    { href: '/admin/dsc', label: 'DSC', icon: 'key' as const, section: 'Work' },
    { href: '/admin/billing', label: 'Billing', icon: 'receipt' as const, section: 'Work' },
    { href: '/admin/reports', label: 'Reports', icon: 'chart' as const, section: 'Work' },

    /* ── Team: who does what ── */
    { href: '/admin/team', label: 'Team', icon: 'users-round' as const, section: 'Team' },
    { href: '/admin/workload', label: 'Workload', icon: 'chart' as const, section: 'Team' },
    { href: '/admin/work-done', label: 'Work done', icon: 'timer' as const, section: 'Team' },

    /* ── Time and pay: attendance through to payroll ── */
    { href: '/admin/attendance', label: 'Attendance', icon: 'calendar-check' as const, section: 'Time and pay' },
    { href: '/admin/leave', label: 'Leave', icon: 'calendar-off' as const, section: 'Time and pay' },
    { href: '/admin/approvals', label: 'Approvals', icon: 'file-check' as const, section: 'Time and pay' },
    ...(user.is_prime_admin ? [{ href: '/admin/payroll', label: 'Payroll', icon: 'wallet' as const, section: 'Time and pay' }] : []),

    /* ── Firm: set-up and controls (starts closed in the side menu) ── */
    { href: '/admin/services', label: 'Services', icon: 'layers' as const, section: 'Firm' },
    { href: '/admin/credentials', label: 'Credentials', icon: 'lock' as const, section: 'Firm' },
    ...(user.is_prime_admin ? [{ href: '/admin/tally-sync', label: 'Tally sync', icon: 'layers' as const, section: 'Firm' }] : []),
    { href: '/admin/rules', label: 'Rules', icon: 'layers' as const, section: 'Firm' },
    { href: '/admin/audit', label: 'Audit', icon: 'scroll' as const, section: 'Firm' },
    { href: '/admin/super-admins', label: 'Super admins', icon: 'crown' as const, section: 'Firm' },
    { href: '/admin/settings', label: 'Settings', icon: 'settings' as const, section: 'Firm' },
  ];

  const nav = filterNavByCapabilities(fullNav, user.role, capabilities);

  return (
    <AppShell
      user={user}
      userRole="admin"
      nav={nav}
    >
      <div data-admin-only>
        {children}
      </div>
    </AppShell>
  );
}
