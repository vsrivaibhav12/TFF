import { requireRole } from '@/lib/auth/require-role';
import Link from 'next/link';
import { parseParams, IdParamSchema } from '@/lib/validation/params';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { ALL_CAPABILITIES } from '@/lib/auth/capabilities';
import { listEffectiveCapabilities } from '@/lib/repositories/staff-capabilities';
import CapabilitiesForm from './capabilities-form';
import { ReceivablesAccessForm } from '@/components/collections/ReceivablesAccessForm';
import { collectionsAccess } from '@/lib/services/collections-access-wired';
import { listGroups, clientNames } from '@/lib/repositories/collections-access';
import { ChevronLeft } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function CapabilitiesPage({ params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  const me = await requireRole('admin');
  const { id } = parseParams(params, IdParamSchema);
  const sb = createClient();
  const { data: user } = await sb
    .from('users_profile')
    .select('id, full_name, email, role, active_role_template_id, staff_role_templates:active_role_template_id(name)')
    .eq('id', id)
    .maybeSingle();
  if (!user) notFound();
  if ((user as any).role === 'admin') {
    return (
      <div className="space-y-4">
        <Link href={`/admin/team/${id}`} className="inline-flex items-center gap-1 text-sm text-slate-500"><ChevronLeft className="h-4 w-4" /> Back</Link>
        <h1 className="tff-page-title">{(user as any).full_name}</h1>
        <div className="tff-card tff-card-pad bg-slate-50 text-sm text-slate-600">Admins implicitly hold every capability. There is nothing to grant.</div>
      </div>
    );
  }

  const [initialAccess, groups] = await Promise.all([collectionsAccess.getAccess(me, id), listGroups()]);
  const names = await clientNames(initialAccess.clientIds);

  const [granted, templateCaps] = await Promise.all([
    listEffectiveCapabilities(id),
    (async () => {
      if (!user.active_role_template_id) return [] as string[];
      const { data } = await sb
        .from('staff_role_template_capabilities')
        .select('capability')
        .eq('template_id', user.active_role_template_id);
      return (data ?? []).map((r: any) => r.capability as string);
    })(),
  ]);

  return (
    <div className="space-y-8 max-w-3xl">
      <Link href={`/admin/team/${id}`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ChevronLeft className="h-4 w-4" /> Back to {(user as any).full_name}
      </Link>
      <div>
        <h1 className="tff-page-title">Access for {(user as any).full_name}</h1>
        <p className="tff-page-subtitle">
          {`Choose what ${(user as any).full_name} can do. Each item says what it opens and what is lost without it.`}
        </p>
      </div>
      <CapabilitiesForm
        userId={id}
        userName={(user as any).full_name}
        all={ALL_CAPABILITIES as unknown as string[]}
        granted={granted}
        templateCaps={templateCaps}
        templateName={(user as any).staff_role_templates?.name ?? null}
        isSuperAdmin={me.is_prime_admin === true}
      />
      <ReceivablesAccessForm
        userId={id}
        userName={(user as any).full_name}
        initial={initialAccess}
        groups={groups}
        clientNames={Object.fromEntries(names)}
        canEdit={me.is_prime_admin === true}
      />
    </div>
  );
}
