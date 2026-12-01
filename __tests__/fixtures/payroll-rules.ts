// Example rules used only by tests. The product ships no built-in rules: the firm writes its own.
import type { PayrollRule } from '@/lib/services/payroll-rules';

export const EXAMPLE_RULES: PayrollRule[] = [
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
