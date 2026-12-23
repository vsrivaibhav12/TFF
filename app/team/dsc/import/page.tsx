import { requireRole } from '@/lib/auth/require-role';
import { requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import { VaultImport } from '@/components/vault/vault-import';

export const dynamic = 'force-dynamic';

export default async function DscImportPage() {
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, 'dsc.manage');
  return <VaultImport kind="dsc" />;
}
