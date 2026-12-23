import 'server-only';
import { createClient } from '@/lib/supabase/server';

/** How the billing screens name a bill, from its id. Null when the signed-in person may not see it. */
export async function getBillKeyById(id: string): Promise<{ ledgerGuid: string; reference: string } | null> {
  const { data, error } = await createClient().from('tally_bills').select('ledger_guid, reference').eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? { ledgerGuid: data.ledger_guid, reference: data.reference } : null;
}
