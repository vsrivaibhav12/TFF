import { requireRole } from '@/lib/auth/require-role';
import { hasCapability } from '@/lib/auth/require-capability';
import { importTargets } from '@/lib/services/open-file';
import { OpenFilePage } from '@/components/shell/open-file';

/** Opened by Windows when a spreadsheet is opened with the installed portal (file_handlers in portal.webmanifest). */
export default async function Page() {
  const me = await requireRole(['admin', 'team']);
  const [tasks, credentials, dsc] = await Promise.all([hasCapability(me, 'tasks.create'), hasCapability(me, 'credentials.manage'), hasCapability(me, 'dsc.manage')]);
  return <OpenFilePage role={me.role} targets={importTargets(me.role, { tasks, credentials, dsc })} />;
}
