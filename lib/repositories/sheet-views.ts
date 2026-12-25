import 'server-only';
import { ServiceError } from '@/lib/actions/result';
import { createClient } from '@/lib/supabase/server';
import { isNotApplied } from '@/lib/repositories/trackers';
import type { SheetLayout, SheetView } from '@/lib/services/sheet/layout';

/** The server's clock, taken before a read: what tells an old read from a newer save. */
export const readClock = (): number => Date.now();

/** The person's own layouts of a sheet and the shared ones. Row level security decides which come back. */
export async function listSheetViews(scope: string): Promise<Array<Omit<SheetView, 'layout' | 'owner_name'> & { layout: unknown }>> {
  const { data, error } = await createClient().from('saved_views').select('id, owner_id, name, layout, is_shared, is_default').eq('scope', scope).order('name').limit(200);
  if (error) { if (isNotApplied(error)) return []; throw error; }
  return (data ?? []).map((r) => ({ id: r.id, owner_id: r.owner_id, name: r.name, layout: r.layout, is_shared: r.is_shared, is_default: r.is_default }));
}

export async function upsertSheetView(ownerId: string, v: { scope: string; name: string; layout: SheetLayout; is_shared: boolean }): Promise<string> {
  const { data, error } = await createClient().from('saved_views')
    .upsert({ owner_id: ownerId, scope: v.scope, name: v.name, query: '', layout: v.layout, is_shared: v.is_shared, updated_at: new Date().toISOString() }, { onConflict: 'owner_id,scope,name' }).select('id');
  if (error) {
    // The list of sheets that may keep views is in the database; a sheet newer than it has to wait for its update.
    if (error.code === '23514') throw new ServiceError('Saving views for this sheet needs a database update first. Ask a super admin', 'NOT_APPLIED');
    throw error;
  }
  if (!data || data.length === 0) throw new Error('save view: no row returned');
  return data[0].id as string;
}

/** The view everyone starts a sheet with, or null for none. */
export async function setDefaultView(scope: string, id: string | null): Promise<void> {
  const { error } = await createClient().rpc('set_default_view', { p_scope: scope, p_view_id: id });
  if (error) { if (error.code === '23514') throw new ServiceError(error.message, 'NOT_SHARED'); throw error; }
}
