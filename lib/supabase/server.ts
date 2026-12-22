import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { scopedClient } from '@/lib/supabase/service-scope';

/**
 * Server-side Supabase client tied to the user's session cookies.
 * Use in: Server Components, Server Actions, Route Handlers.
 * Respects RLS as the authenticated user.
 * Stays synchronous: the request's cookies are awaited inside the callbacks, when the client first needs them.
 * The one exception is the automatic Tally sync, which has no session (see service-scope.ts).
 */
export function createClient(): ReturnType<typeof sessionClient> {
  return (scopedClient() as unknown as ReturnType<typeof sessionClient> | undefined) ?? sessionClient();
}

function sessionClient() {
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        async getAll() {
          return (await cookies()).getAll();
        },
        async setAll(cookiesToSet: { name: string; value: string; options?: any }[]) {
          try {
            const cookieStore = await cookies();
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Server Component: setAll called in read-only context. Safe to ignore.
          }
        },
      },
    }
  );
}
