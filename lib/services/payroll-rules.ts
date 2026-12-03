// The payroll rule engine. Pure: a person's pay and a month's numbers go in, a worked-out payslip comes out.
//
// A rule reads like a sentence: "when [conditions] then [effect]". Rules run in the order listed, so a rule can
// turn a shortfall into leave days before a later rule deducts for leave beyond the allowance. A rule marked
// "stop" ends the list once it matches, which gives if / else if behaviour.

export const METRICS = [
  { id: 'working_days', label: 'Working days in the month', unit: 'days' },
  { id: 'days_present', label: 'Days present', unit: 'days' },
  { id: 'absent_days', label: 'Days absent without leave', unit: 'days' },
  { id: 'leaves_taken', label: 'Leave taken', unit: 'days' },
  { id: 'leaves_allowed', label: 'Leave allowed', unit: 'days' },
  { id: 'leaves_excess', label: 'Leave beyond the allowance', unit: 'days' },
  { id: 'leave_days_comp', label: 'Comp-off days taken', unit: 'days' },
  { id: 'leaves_carried_in', label: 'Leave carried in from earlier months', unit: 'days' },
  { id: 'holidays', label: 'Paid holidays in the month', unit: 'days' },
  { id: 'hours_target', label: 'Hours expected', unit: 'hours' },
  { id: 'hours_worked', label: 'Hours worked', unit: 'hours' },
  { id: 'hours_shortfall', label: 'Hours short of the target', unit: 'hours' },
  { id: 'hours_overtime', label: 'Hours above the target', unit: 'hours' },
] as const;
export type MetricId = (typeof METRICS)[number]['id'];

export interface Metrics extends Record<MetricId, number> {
  days_in_month: number;
}

export const OPS = ['>', '>=', '<', '<=', '==', '!='] as const;
export type Op = (typeof OPS)[number];
export const OP_LABEL: Record<Op, string> = { '>': 'is more than', '>=': 'is at least', '<': 'is less than', '<=': 'is at most', '==': 'is exactly', '!=': 'is not' };

export interface Condition { metric: MetricId; op: Op; value: number }

export const UNITS = ['rupees', 'percent_of_pay', 'days_of_pay', 'hours_of_pay'] as const;
export type Unit = (typeof UNITS)[number];
export const UNIT_LABEL: Record<Unit, string> = { rupees: 'rupees', percent_of_pay: '% of monthly pay', days_of_pay: 'day(s) of pay', hours_of_pay: 'hour(s) of pay' };

/** Scaling shared by every effect: repeat for each unit of `per`, after the first `above`, counted in blocks of `every`. */
export interface Scale { per?: MetricId; above?: number; every?: number }

export type Effect =
  | ({ type: 'add_leave_days'; days: number } & Scale)
  | ({ type: 'deduct' | 'add'; amount: number; unit: Unit } & Scale);

export interface PayrollRule { id: string; label: string; enabled: boolean; when: Condition[]; effect: Effect; stop: boolean }

export interface PayProfile {
  monthlyPay: number;
  /** Kept for stored profiles. Ignored: a day of pay is always monthly pay over working days plus paid holidays. */
  dayBasis?: 'calendar' | 'working' | 'fixed30';
  hoursPerDay: number;
  /** false for people whose salary is never cut for leave or shortfall. */
  deductionsApply: boolean;
}

export interface PayLine { ruleId: string; label: string; kind: 'deduction' | 'addition' | 'leave'; amount: number; detail: string; skipped?: boolean }

export interface PayrollResult {
  gross: number;
  deductions: number;
  additions: number;
  net: number;
  lines: PayLine[];
  metrics: Metrics;
  rates: { day: number; hour: number };
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const fmt = (n: number) => String(round2(n));

/** The days a month's pay is spread over: working days plus paid holidays. */
export const payableDays = (m: Pick<Metrics, 'working_days' | 'holidays'>) => (m.working_days ?? 0) + (m.holidays ?? 0);

export function unitRates(p: PayProfile, m: Metrics): { day: number; hour: number } {
  // One rule for everyone: working days plus paid holidays (weekly offs such as Sundays are not in the base).
  const basisDays = payableDays(m);
  const day = basisDays > 0 ? p.monthlyPay / basisDays : 0;
  const hour = p.hoursPerDay > 0 ? day / p.hoursPerDay : 0;
  return { day: round2(day * 1e6) / 1e6, hour: round2(hour * 1e6) / 1e6 };
}

const test = (a: number, op: Op, b: number) => {
  switch (op) {
    case '>': return a > b;
    case '>=': return a >= b;
    case '<': return a < b;
    case '<=': return a <= b;
    case '==': return a === b;
    default: return a !== b;
  }
};

const metricUnit = (id: MetricId) => METRICS.find((x) => x.id === id)?.unit ?? 'days';
const metricName = (id: MetricId) => METRICS.find((x) => x.id === id)?.label.toLowerCase() ?? id;

/** How many times an effect repeats: once, or for each unit (or block of units) of a measure beyond a threshold. */
export function unitsFor(e: Scale, m: Metrics): number {
  if (!e.per) return 1;
  const over = Math.max(0, (m[e.per] ?? 0) - (e.above ?? 0));
  return e.every && e.every > 0 ? Math.floor(over / e.every + 1e-9) : over;
}

/** "each hour of hours short of the target, after the first 4" as plain words. */
export function scaleText(e: Scale): string {
  if (!e.per) return '';
  const u = metricUnit(e.per) === 'hours' ? 'hour' : 'day';
  const block = e.every && e.every > 0 ? `${fmt(e.every)} ${u}(s)` : `${u}`;
  return `${e.every && e.every > 0 ? 'full block of ' : ''}${block} in ${metricName(e.per)}${e.above ? `, after the first ${fmt(e.above)}` : ''}`;
}

export function evaluatePayroll(profile: PayProfile, input: Metrics, rules: PayrollRule[]): PayrollResult {
  const m: Metrics = { ...input };
  const rates = unitRates(profile, m);
  const lines: PayLine[] = [];
  let deductions = 0;
  let additions = 0;

  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (!rule.when.every((c) => test(m[c.metric] ?? 0, c.op, c.value))) continue;
    const e = rule.effect;

    const units = unitsFor(e, m);
    const scaled = scaleText(e);
    if (e.type === 'add_leave_days') {
      const days = round2(e.days * units);
      if (days > 0) {
        m.leaves_taken = round2(m.leaves_taken + days);
        m.leaves_excess = Math.max(0, round2(m.leaves_taken - m.leaves_allowed));
        lines.push({ ruleId: rule.id, label: rule.label, kind: 'leave', amount: 0, detail: `${fmt(days)} day(s) counted as leave${scaled ? ` (${fmt(e.days)} per ${scaled})` : ''}` });
      }
    } else if (units > 0) {
      const base = e.unit === 'rupees' ? 1 : e.unit === 'percent_of_pay' ? profile.monthlyPay / 100 : e.unit === 'days_of_pay' ? rates.day : rates.hour;
      const amount = round2(e.amount * units * base);
      const detail = `${fmt(e.amount)} ${UNIT_LABEL[e.unit]}${scaled ? ` for each ${scaled}: ${fmt(units)} time(s)` : ''}`;
      if (e.type === 'deduct') {
        if (profile.deductionsApply) {
          deductions += amount;
          lines.push({ ruleId: rule.id, label: rule.label, kind: 'deduction', amount, detail });
        } else {
          lines.push({ ruleId: rule.id, label: rule.label, kind: 'deduction', amount, detail: `${detail}. Not applied: no salary deductions for this person`, skipped: true });
        }
      } else {
        additions += amount;
        lines.push({ ruleId: rule.id, label: rule.label, kind: 'addition', amount, detail });
      }
    }
    if (rule.stop) break;
  }

  const gross = round2(profile.monthlyPay);
  const cut = Math.min(gross, round2(deductions));
  const add = round2(additions);
  return { gross, deductions: cut, additions: add, net: round2(gross - cut + add), lines, metrics: m, rates };
}

const metricLabel = (id: MetricId) => METRICS.find((m) => m.id === id)?.label.toLowerCase() ?? id;

/** A rule as one plain sentence, so nobody has to read the fields to know what it does. */
export function describeRule(rule: PayrollRule): string {
  const when = rule.when.length === 0 ? 'Every month' : `When ${rule.when.map((c) => `${metricLabel(c.metric)} ${OP_LABEL[c.op]} ${fmt(c.value)}`).join(' and ')}`;
  const e = rule.effect;
  let then: string;
  const scaled = scaleText(e);
  if (e.type === 'add_leave_days') then = `count ${fmt(e.days)} day(s) as leave${scaled ? ` for each ${scaled}` : ''}`;
  else then = `${e.type === 'deduct' ? 'deduct' : 'add'} ${fmt(e.amount)} ${UNIT_LABEL[e.unit]}${scaled ? ` for each ${scaled}` : ''}`;
  return `${when}, ${then}.${rule.stop ? ' Then stop checking further rules.' : ''}`;
}
