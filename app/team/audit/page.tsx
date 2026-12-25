import { AuditList } from '@/components/reports/AuditList';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import { createClient } from '@/lib/supabase/server';
import { PageHeader } from '@/components/ui/page-header';
import { FullExport } from '@/components/reports/full-export';
import AuditFilters from './filters';

import { Pagination } from '@/components/ui/pagination';

export const dynamic = 'force-dynamic';

export default async function AuditPage({ searchParams: searchParamsPromise }: { searchParams: Promise<{ actor?: string; action?: string; entity?: string; from?: string; to?: string; page?: string }> }) {
  const searchParams = await searchParamsPromise;
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, 'audit.view');
  const sb = createClient();
  const page = parseInt(searchParams.page || '1', 10);
  const limit = 500;
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  let q = sb
    .from('global_audit_log')
    .select('id, action, entity_type, entity_id, details, performed_by, performed_at, users_profile(full_name, email)', { count: 'exact' })
    .order('performed_at', { ascending: false })
    .range(from, to);
  if (searchParams.actor) q = q.eq('performed_by', searchParams.actor);
  if (searchParams.action) q = q.eq('action', searchParams.action);
  if (searchParams.entity) q = q.eq('entity_type', searchParams.entity);
  if (searchParams.from) q = q.gte('performed_at', searchParams.from);
  if (searchParams.to) q = q.lte('performed_at', searchParams.to);
  const { data, count } = await q;


  return (
    <div className="space-y-4">
      <PageHeader
        title="Audit trail"
        subtitle="Every privileged action across the firm. Filterable and exportable."
        actions={<FullExport source={{ kind: 'audit', filters: { actor: searchParams.actor, action: searchParams.action, entity: searchParams.entity, from: searchParams.from, to: searchParams.to } }} label="audit entries" filename="audit" total={count ?? undefined} />}
      />
      <AuditFilters initial={searchParams} />
      <AuditList entries={(data ?? []) as never} total={count ?? undefined} />
      <Pagination page={page} total={count || 0} limit={limit} />
    </div>
  );
}
