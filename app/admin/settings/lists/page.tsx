import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import { readFirmSettingsStrict } from '@/lib/repositories/firm-settings';
import { DEFAULT_SETTINGS } from '@/lib/services/firm-settings';
import { PageHeader } from '@/components/ui/page-header';
import { ListsAndNumbers } from '@/components/settings/ListsAndNumbers';

export const dynamic = 'force-dynamic';

export default async function ListsPage() {
  await requireRole('admin');
  const settings = await readFirmSettingsStrict();
  return (
    <div className="max-w-5xl space-y-5">
      <Link href="/admin/settings" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ChevronLeft className="h-4 w-4" aria-hidden="true" />Settings</Link>
      <PageHeader title="Lists and numbers" subtitle="What people can choose in Billing, and the day counts behind it and the reminders. Every change is recorded." />
      {!settings && <p className="tff-note border border-amber-200 bg-amber-50 text-slate-900">Changing these needs a database update first. A super admin can apply 2027-01-01-firm-settings.sql. Until then the values below are used.</p>}
      <ListsAndNumbers settings={settings ?? DEFAULT_SETTINGS} ready={!!settings} />
    </div>
  );
}
