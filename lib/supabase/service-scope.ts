import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { SupabaseClient } from '@supabase/supabase-js';

// A request from the Tally PC carries a key, not a signed-in person, so the usual cookie client would read nothing.
// Inside this scope createClient() returns the client given here. Only app/api/webhooks/tally-sync/route.ts may open it,
// after it has checked the key and the person it belongs to (guarded by __tests__/tally-auto-sync.test.ts).
const scope = new AsyncLocalStorage<SupabaseClient>();

export const runWithServiceClient = <T>(client: SupabaseClient, fn: () => Promise<T>): Promise<T> => scope.run(client, fn);
export const scopedClient = (): SupabaseClient | undefined => scope.getStore();
