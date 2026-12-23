import { type NextRequest, NextResponse } from 'next/server';
import { isAuthorizedCron } from '@/lib/auth/cron-auth';
import { chunkArray } from '@/lib/supabase/fetch-all';
import { insertNotifications } from '@/lib/services/notification-service';
import { createServiceClient } from '@/lib/supabase/service-role';
import { listSchedulableSubServices } from '@/lib/repositories/deadlines';
import { autoCreateRows, listActiveStaffIds, listAutoCreateIds } from '@/lib/repositories/recurring-tasks';
import { periodToColumns, parsePeriodKey } from '@/lib/periods';
import { assigneeCounts } from '@/lib/services/recurring-tasks';
import { planFiling } from '@/lib/services/recurring-tasks-service';
import { formatDateIST, todayIST } from '@/lib/utils';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const TIME_BUDGET_MS = 45_000;

/**
 * Vercel Cron: for each service switched on under Compliance, Recurring tasks, create the tasks of the period that has
 * just ended, for every client that does not have one. It runs daily until the due date, so a client linked late is
 * picked up; a second run finds nothing left to do.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const startedAt = Date.now();
  const sb = createServiceClient();
  const today = todayIST();
  try {
    const on = await listAutoCreateIds(sb);
    if (on === null) return NextResponse.json({ ok: true, skipped: 'The recurring tasks database update has not been applied' });
    const [subs, staff] = await Promise.all([listSchedulableSubServices(sb), listActiveStaffIds(sb)]);
    let created = 0;
    let timedOut = false;
    const errors: string[] = [];

    for (const sub of subs.filter((s) => on.has(s.id))) {
      if (Date.now() - startedAt > TIME_BUDGET_MS) { timedOut = true; break; }
      try {
        for (const p of await planFiling(sb, sub, today, staff.all, 'now')) {
          if (p.blocked) continue;
          const notices: Array<{ user_id: string; type: string; title: string; message: string }> = [];
          if (p.create.length > 0) {
            const c = periodToColumns(parsePeriodKey(p.periodKey)!);
            // In parts, so a service with hundreds of clients does not become one long database call.
            const r: Awaited<ReturnType<typeof autoCreateRows>> = { created: [], failed: [] };
            for (const rows of chunkArray(p.create, 50)) {
              const part = await autoCreateRows(sb, {
                p_sub_service_id: sub.id, p_period_key: p.periodKey, p_period_type: c.period_type, p_period_year: c.period_year,
                p_period_month: c.period_month, p_period_quarter: c.period_quarter, p_due_date: p.dueDate, p_rows: rows,
              });
              r.created.push(...part.created);
              r.failed.push(...part.failed);
            }
            created += r.created.length;
            if (r.failed.length > 0) errors.push(`${sub.name} ${p.periodKey}: ${r.failed.length} not created (${r.failed[0].reason})`);
            for (const [user_id, n] of assigneeCounts(r.created)) {
              notices.push({ user_id, type: 'task_assigned', title: `${n} new ${n === 1 ? 'task' : 'tasks'}: ${sub.name}, ${p.periodLabel}`, message: `Created for you automatically. Due ${formatDateIST(p.dueDate)}.` });
            }
          }
          // Told once, on the first morning: the plus signs on the period grid show the same clients after that.
          if (p.noPerson.length > 0 && p.opensOn === today) {
            const n = p.noPerson.length;
            for (const user_id of staff.admins) notices.push({ user_id, type: 'compliance_due', title: `${sub.name}, ${p.periodLabel}: ${n} ${n === 1 ? 'client needs' : 'clients need'} someone assigned`, message: `No task was created for ${p.noPerson.slice(0, 5).join(', ')}${n > 5 ? ` and ${n - 5} more` : ''}, because nobody did it last time and there is no default person.` });
          }
          if (notices.length > 0) {
            const { error } = await insertNotifications(sb, notices.map((x) => ({
              user_id: x.user_id, notification_type: x.type, title: x.title, message: x.message, related_entity_type: 'sub_service', related_entity_id: sub.id, send_via_email: true, email_sent: false,
            })));
            if (error) errors.push(`${sub.name} notices: ${error.message}`);
          }
        }
      } catch (e: unknown) {
        errors.push(`${sub.name}: ${e instanceof Error ? e.message : 'failed'}`);
      }
    }
    return NextResponse.json({ ok: !timedOut && errors.length === 0, timedOut, today, services: on.size, created, errors });
  } catch (e: unknown) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 });
  }
}
