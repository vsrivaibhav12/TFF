import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { chunkArray, fetchAll } from '@/lib/supabase/fetch-all';
import type { ExistingCredential } from '@/lib/services/vault-import';

export async function listCredentials(clientId?: string) {
  const sb = createClient();
  return fetchAll<any>(() => {
    const q = sb
      .from('credentials')
      .select('id, client_id, portal_name, portal_url, username, is_active, last_used_date, updated_at, clients(business_name)')
      .eq('is_deleted', false)
      .order('updated_at', { ascending: false });
    return clientId ? q.eq('client_id', clientId) : q;
  });
}

/** Which logins the vault already holds, to spot repeats in an import. */
export async function listExistingLogins(): Promise<ExistingCredential[]> {
  const sb = createClient();
  return fetchAll<ExistingCredential>(() => sb.from('credentials').select('id, client_id, portal_name, username').eq('is_deleted', false));
}

export interface NewCredential {
  client_id: string; portal_name: string; portal_url: string | null; username: string | null; encrypted_password: string | null;
  security_question: string | null; encrypted_security_answer: string | null;
}

/** Save a batch. Each part of 200 is saved whole or not at all; `failed` counts the rows of parts that were refused. */
export async function insertCredentials(rows: NewCredential[]): Promise<{ ids: string[]; failed: number; error: string | null }> {
  const sb = createClient();
  const out = { ids: [] as string[], failed: 0, error: null as string | null };
  for (const part of chunkArray(rows, 200)) {
    const { data, error } = await sb.from('credentials').insert(part).select('id');
    if (error) { out.failed += part.length; out.error = error.message; } else out.ids.push(...(data ?? []).map((d) => d.id as string));
  }
  return out;
}

/** Change what an import brought for a login already in the vault. False when nothing was changed. */
export async function updateImportedCredential(id: string, fields: Partial<NewCredential>): Promise<boolean> {
  const { data, error } = await createClient().from('credentials').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', id).eq('is_deleted', false).select('id');
  return !error && !!data && data.length > 0;
}
