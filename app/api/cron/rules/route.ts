import { type NextRequest, NextResponse } from 'next/server';
import { isAuthorizedCron } from '@/lib/auth/cron-auth';
import { isNotApplied } from '@/lib/repositories/trackers';
import { ruleRunnerFor } from '@/lib/services/rule-wired';
import { createServiceClient } from '@/lib/supabase/service-role';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Runs the firm's own rules each morning (~07:50 IST), well before the first Tally sync. Admins can also run one at any time from its card. */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, ...(await ruleRunnerFor(createServiceClient(), null)()) });
  } catch (error) {
    if (isNotApplied(error)) return NextResponse.json({ ok: true, rules: 0 });
    console.error('[rules] run failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: 'The rules could not be run' }, { status: 500 });
  }
}
