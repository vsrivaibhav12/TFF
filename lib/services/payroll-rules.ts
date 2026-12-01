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

export type Effect =
  | { type: 'add_leave_days'; days: number }
  | { type: 'deduct' | 'add'; amount: number; unit: Unit; /** Multiply by this metric, minus `above`, when set. */ per?: MetricId; above?: number };

export interface PayrollRule { id: string; label: string; enabled: boolean; when: Condition[]; effect: Effect; stop: boolean }

export interface PayProfile {
  monthlyPay: number;
  /** What a day of pay is: pay over the calendar days, over the working days, or over a flat 30. */
  dayBasis: 'calendar' | 'working' | 'fixed30';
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

export function unitRates(p: PayProfile, m: Metrics): { day: number; hour: number } {
  const basisDays = p.dayBasis === 'calendar' ? m.days_in_month : p.dayBasis === 'working' ? m.working_days : 30;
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

    if (e.type === 'add_leave_days') {
      m.leaves_taken = round2(m.leaves_taken + e.days);
      m.leaves_excess = Math.max(0, round2(m.leaves_taken - m.leaves_allowed));
      lines.push({ ruleId: rule.id, label: rule.label, kind: 'leave', amount: 0, detail: `${fmt(e.days)} day(s) counted as leave` });
    } else {
      const units = e.per ? Math.max(0, (m[e.per] ?? 0) - (e.above ?? 0)) : 1;
      const base = e.unit === 'rupees' ? 1 : e.unit === 'percent_of_pay' ? profile.monthlyPay / 100 : e.unit === 'days_of_pay' ? rates.day : rates.hour;
      const amount = round2(e.amount * units * base);
      const perUnit = e.per && METRICS.find((x) => x.id === e.per)?.unit === 'hours' ? 'hour' : 'day';
      const detail = `${fmt(e.amount)} ${UNIT_LABEL[e.unit]}${e.per ? ` for each ${perUnit} counted in ${e.per && METRICS.find((x) => x.id === e.per)?.label.toLowerCase()}${e.above ? `, after the first ${fmt(e.above)}` : ''}: ${fmt(units)} ${perUnit}(s)` : ''}`;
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

/** Rules the admin can switch on and edit. They ship disabled: the firm chooses what it uses. */
export const STARTER_RULES: PayrollRule[] = [
  { id: 'shortfall_half_day', label: 'A shortfall of 4 or more hours counts as half a day of leave', enabled: false, stop: false,
    when: [{ metric: 'hours_shortfall', op: '>=', value: 4 }], effect: { type: 'add_leave_days', days: 0.5 } },
  { id: 'excess_leave', label: 'Leave beyond the monthly allowance is unpaid', enabled: false, stop: false,
    when: [{ metric: 'leaves_excess', op: '>', value: 0 }], effect: { type: 'deduct', amount: 1, unit: 'days_of_pay', per: 'leaves_excess' } },
  { id: 'hourly_shortfall', label: 'Deduct hourly pay for each hour short beyond 4 hours', enabled: false, stop: false,
    when: [{ metric: 'hours_shortfall', op: '>', value: 4 }], effect: { type: 'deduct', amount: 1, unit: 'hours_of_pay', per: 'hours_shortfall', above: 4 } },
  { id: 'absent_unpaid', label: 'Days absent without leave are unpaid', enabled: false, stop: false,
    when: [{ metric: 'absent_days', op: '>', value: 0 }], effect: { type: 'deduct', amount: 1, unit: 'days_of_pay', per: 'absent_days' } },
  { id: 'overtime', label: 'Pay overtime at the hourly rate', enabled: false, stop: false,
    when: [{ metric: 'hours_overtime', op: '>', value: 0 }], effect: { type: 'add', amount: 1, unit: 'hours_of_pay', per: 'hours_overtime' } },
];

const metricLabel = (id: MetricId) => METRICS.find((m) => m.id === id)?.label.toLowerCase() ?? id;

/** A rule as one plain sentence, so nobody has to read the fields to know what it does. */
export function describeRule(rule: PayrollRule): string {
  const when = rule.when.length === 0 ? 'Every month' : `When ${rule.when.map((c) => `${metricLabel(c.metric)} ${OP_LABEL[c.op]} ${fmt(c.value)}`).join(' and ')}`;
  const e = rule.effect;
  let then: string;
  if (e.type === 'add_leave_days') then = `count ${fmt(e.days)} day(s) as leave`;
  else {
    const per = e.per ? ` for each ${METRICS.find((x) => x.id === e.per)?.unit === 'hours' ? 'hour' : 'day'} counted in ${metricLabel(e.per)}${e.above ? `, after the first ${fmt(e.above)}` : ''}` : '';
    then = `${e.type === 'deduct' ? 'deduct' : 'add'} ${fmt(e.amount)} ${UNIT_LABEL[e.unit]}${per}`;
  }
  return `${when}, ${then}.${rule.stop ? ' Then stop checking further rules.' : ''}`;
}
