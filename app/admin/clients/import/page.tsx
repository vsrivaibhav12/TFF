import ClientImportForm from './import-form';
import BackButton from '@/components/sophistication/back-button';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { dayIST } from '@/lib/utils';
import { DataList } from '@/components/list/DataList';
import { Badge } from '@/components/ui/badge';
import EmptyState from '@/components/sophistication/empty-state';

export const dynamic = 'force-dynamic';

async function getRecentBatches() {
  const sb = createClient();
  const { data } = await sb
    .from('client_import_batches')
    .select(
      'id, source_filename, total_rows, successful_rows, skipped_rows, error_rows, status, uploaded_at, users_profile:uploaded_by(full_name)',
    )
    .order('uploaded_at', { ascending: false })
    .limit(10);
  return data ?? [];
}

export default async function ClientImportPage() {
  const me = await requireRole('admin');
  await requireCapabilityOrRedirect(me, 'clients.create');
  const batches = await getRecentBatches();
  return (
    <div className="space-y-12">
      <BackButton href="/admin/clients" />
      <ClientImportForm />

      <div className="max-w-5xl">
        <h2 className="tff-section-title mb-3">Recent imports</h2>
        {batches.length === 0 ? (
          <EmptyState
            title="No imports yet"
            body="Upload a CSV or Excel file to import clients in bulk."
            variant="document"
          />
        ) : (
          <DataList id="client-imports" label="Recent imports" noun={{ one: 'import', many: 'imports' }}
            columns={[
              { id: 'date', label: 'Date', kind: 'date', width: 110 },
              { id: 'file', label: 'File', kind: 'text', width: 240, fixed: true, grow: true },
              { id: 'by', label: 'By', kind: 'text', width: 150 },
              { id: 'inserted', label: 'Inserted', kind: 'amount', width: 90, total: true },
              { id: 'skipped', label: 'Skipped', kind: 'amount', width: 90, total: true },
              { id: 'failed', label: 'Failed', kind: 'amount', width: 90, total: true },
              { id: 'status', label: 'Status', kind: 'text', width: 120 },
            ]}
            rows={batches.map((b: any) => ({
              id: b.id, href: `/admin/clients/import/${b.id}`,
              values: { date: dayIST(new Date(b.uploaded_at)), file: b.source_filename ?? null, by: b.users_profile?.full_name ?? null, inserted: b.successful_rows, skipped: b.skipped_rows, failed: b.error_rows, status: b.status },
              sorts: { date: b.uploaded_at },
              cells: {
                file: <Link href={`/admin/clients/import/${b.id}`} className="block truncate font-medium text-slate-900 hover:text-teal-700">{b.source_filename ?? 'No file name'}</Link>,
                status: <Badge variant={b.status === 'completed' ? 'success' : 'outline'}>{b.status}</Badge>,
              },
            }))} />
        )}
      </div>
    </div>
  );
}
