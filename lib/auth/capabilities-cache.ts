import 'server-only';

import { cache } from 'react';
import { type AppUser } from '@/lib/auth/require-role';
import { type Capability } from '@/lib/auth/capabilities';
import { listEffectiveCapabilities } from '@/lib/repositories/staff-capabilities';

/**
 * Cached per-request effective capability lookup.
 * Resolves the user's full capability set once per request and answers
 * multiple capability questions without repeated DB round trips.
 */
export const getCachedCapabilities = cache(async (userId: string): Promise<Set<Capability>> => {
  const caps = await listEffectiveCapabilities(userId);
  return new Set(caps);
});

/**
 * Returns the subset of requested capabilities the user actually holds.
 * Admin always receives the full requested set.
 */
export async function hasCapabilities(
  user: AppUser,
  capabilities: Capability | Capability[]
): Promise<Set<Capability>> {
  const wanted = Array.isArray(capabilities) ? capabilities : [capabilities];

  if (user.role === 'admin') {
    return new Set(wanted);
  }

  const effective = await getCachedCapabilities(user.id);
  return new Set(wanted.filter((cap) => effective.has(cap)));
}
