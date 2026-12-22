import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth/require-role';
import { hasCapabilities } from '@/lib/auth/capabilities-cache';
import { countOverdueComplianceTasks } from '@/lib/repositories/compliance-tasks';
import { getPendingApprovals } from '@/lib/repositories/dashboard';
import { countOverdueTasks } from '@/lib/repositories/tasks';
import { getBillingHeadline } from '@/lib/services/billing-headline';
import { todayIST } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const NONE = { approvals: 0, tasks: 0, compliance: 0, billing: 0 };

/**
 * Small counts for the side menu. Row level security decides what the caller can see, so a team
 * member without approval rights simply gets zero. Tasks count the person's own for team members.
 * One failing count never hides the others.
 */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json(NONE, { status: 401 });
  const zero = () => 0;
  const seesBills = me.role === 'admin' || (await hasCapabilities(me, ['collections.view', 'collections.manage']).then((c) => c.size > 0, () => false));
  const [approvals, tasks, compliance, billing] = await Promise.all([
    getPendingApprovals().then((p) => p.total, zero),
    countOverdueTasks(me.role === 'admin' ? {} : { assignedTo: me.id }).catch(zero),
    countOverdueComplianceTasks(todayIST()).catch(zero),
    seesBills ? getBillingHeadline().then((b) => b?.followUpsDue ?? 0, zero) : 0,
  ]);
  return NextResponse.json({ approvals, tasks, compliance, billing });
}
