import 'server-only';
import { hasCapability, requireCapability } from '@/lib/auth/require-capability';

type Me = Parameters<typeof hasCapability>[0];

/** Client pages open for anyone who may read every client, or edit clients. Row level security limits which ones. */
export async function canOpenClients(me: Me): Promise<boolean> {
  return (await hasCapability(me, 'clients.read.all')) || (await hasCapability(me, 'clients.edit'));
}

export async function requireClientAccess(me: Me): Promise<void> {
  if (!(await canOpenClients(me))) await requireCapability(me, 'clients.read.all');
}
