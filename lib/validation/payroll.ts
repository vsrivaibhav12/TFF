import { z } from 'zod';
import { METRICS, OPS, UNITS, type PayrollRule } from '@/lib/services/payroll-rules';

const metricIds = METRICS.map((m) => m.id) as [string, ...string[]];

const condition = z.object({
  metric: z.enum(metricIds),
  op: z.enum(OPS),
  value: z.number().finite().min(-100000).max(100000),
});

const effect = z.discriminatedUnion('type', [
  z.object({ type: z.literal('add_leave_days'), days: z.number().finite().min(0).max(31) }),
  z.object({
    type: z.enum(['deduct', 'add']),
    amount: z.number().finite().min(0).max(10_000_000),
    unit: z.enum(UNITS),
    per: z.enum(metricIds).optional(),
    above: z.number().finite().min(0).max(100000).optional(),
  }),
]);

export const ruleSchema = z.object({
  id: z.string().min(1).max(60),
  label: z.string().trim().min(1, 'Give every rule a name').max(160),
  enabled: z.boolean(),
  when: z.array(condition).max(8),
  effect,
  stop: z.boolean(),
});

export const rulesSchema = z.array(ruleSchema).max(40);

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), 'Not a real date');

export const settingsSchema = z.object({
  weeklyOffs: z.array(z.number().int().min(0).max(6)).max(6),
  holidays: z.array(isoDate).max(100),
  defaultRules: rulesSchema,
});

export const profileSchema = z.object({
  userId: z.string().uuid(),
  monthlyPay: z.number().finite().min(0).max(100_000_000),
  dayBasis: z.enum(['calendar', 'working', 'fixed30']),
  hoursPerDay: z.number().finite().gt(0).max(24),
  monthlyHoursTarget: z.number().finite().min(0).max(744).nullable(),
  monthlyLeaveAllowance: z.number().finite().min(0).max(31),
  deductionsApply: z.boolean(),
  useDefaultRules: z.boolean(),
  rules: rulesSchema,
});

export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month');
export const adjustmentSchema = z.object({
  userId: z.string().uuid(),
  month: monthSchema,
  label: z.string().trim().min(1, 'Give the adjustment a name').max(120),
  kind: z.enum(['addition', 'deduction']),
  amount: z.number().finite().gt(0, 'Enter an amount above zero').max(10_000_000),
  note: z.string().trim().max(300).default(''),
});
export const adjustmentRemoveSchema = z.object({ id: z.string().uuid() });
export const finaliseSchema =z.object({ userId: z.string().uuid(), month: monthSchema });

/** Parse rules from the database, dropping anything that no longer fits the schema rather than failing the page. */
export function parseStoredRules(raw: unknown): PayrollRule[] {
  const r = rulesSchema.safeParse(raw);
  if (r.success) return r.data as PayrollRule[];
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x) => { const p = ruleSchema.safeParse(x); return p.success ? [p.data as PayrollRule] : []; });
}
