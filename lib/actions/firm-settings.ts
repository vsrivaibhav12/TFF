'use server';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { requireRole } from '@/lib/auth/require-role';
import { ServiceError, type ActionResult } from '@/lib/actions/result';
import { guarded, parse } from '@/lib/actions/run';
import { readFirmSettingsStrict, saveFirmSetting } from '@/lib/repositories/firm-settings';
import { writeAudit } from '@/lib/services/audit-service';
import { NUMBER_LIMITS, planList, readBands, type FirmSettings, type ListEntry } from '@/lib/services/firm-settings';

const PATHS = ['/admin/settings/lists', '/admin/billing', '/team/billing', '/admin', '/team'];

async function current(): Promise<FirmSettings> {
  const s = await readFirmSettingsStrict();
  if (!s) throw new ServiceError('Lists and numbers need a database update first. A super admin can apply 2027-01-01-firm-settings.sql', 'NOT_APPLIED');
  return s;
}
const save = async (key: string, from: unknown, to: unknown, by: string) => {
  await saveFirmSetting(key, to, by);
  await writeAudit({ action: 'settings.change', entity_type: 'firm_settings', performed_by: by, details: { setting: key, from, to } });
};

export async function saveListAction(input: unknown): Promise<ActionResult<ListEntry[]>> {
  const me = await requireRole('admin');
  const schema = z.object({ key: z.enum(['outcomes', 'channels', 'modes']), entries: z.array(z.object({ code: z.string().max(40).nullable(), label: z.string().max(200), means: z.string().max(40).optional(), hidden: z.boolean() })).max(60) });
  return guarded(async () => {
    const i = parse(schema, input);
    const now = (await current())[i.key];
    const plan = planList(i.key, now, i.entries, () => `own_${randomBytes(4).toString('hex')}`);
    if (!plan.ok) throw new ServiceError(plan.error, 'VALIDATION');
    await save(i.key, now, plan.list, me.id);
    return plan.list;
  }, PATHS);
}

export async function saveNumbersAction(input: unknown): Promise<ActionResult<void>> {
  const me = await requireRole('admin');
  const day = (key: keyof typeof NUMBER_LIMITS) => z.number().int('Use whole days').min(NUMBER_LIMITS[key][0], `Use ${NUMBER_LIMITS[key][0]} to ${NUMBER_LIMITS[key][1]} days`).max(NUMBER_LIMITS[key][1], `Use ${NUMBER_LIMITS[key][0]} to ${NUMBER_LIMITS[key][1]} days`);
  const schema = z.object({
    bands: z.array(z.number().int()).length(3).refine((b) => String(readBands(b)) === String(b), 'Each age band must end later than the one before, up to 999 days'),
    follow_up_days: day('follow_up_days'), remind_days: day('remind_days'), soon_days: day('soon_days'),
  });
  return guarded(async () => {
    const i = parse(schema, input);
    const now = await current();
    for (const key of ['bands', 'follow_up_days', 'remind_days', 'soon_days'] as const) if (String(now[key]) !== String(i[key])) await save(key, now[key], i[key], me.id);
  }, PATHS);
}
