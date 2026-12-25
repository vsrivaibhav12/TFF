import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const read = (f: string) => readFileSync(join(ROOT, f), 'utf-8');
function pages(dir: string, acc: string[] = []): string[] {
  for (const n of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${n}`;
    if (statSync(join(ROOT, rel)).isDirectory()) pages(rel, acc);
    else if (n === 'page.tsx') acc.push(rel);
  }
  return acc;
}

describe('payroll is for the super admin only', () => {
  const payrollPages = pages('app/admin/payroll');
  it('has all eight pages', () => assert.equal(payrollPages.length, 8));
  for (const p of payrollPages) {
    it(`${p} returns a 404 to anyone who is not a super admin`, () => {
      const src = read(p);
      assert.match(src, /requireRole\('admin'\)/);
      assert.match(src, /is_prime_admin !== true\) notFound\(\)/);
    });
    it(`${p} has a way back and the payroll switcher`, () => assert.match(read(p), /<PayrollNav [^>]*back=\{\{/));
  }
  it('every exported action checks for a super admin before doing anything', () => {
    const src = read('lib/actions/payroll.ts');
    const parts = src.split(/\nexport async function /).slice(1);
    assert.ok(parts.length >= 5);
    for (const part of parts) assert.match(part, /await superAdmin\(\)/, `${part.split('(')[0]} does not check for a super admin`);
    assert.doesNotMatch(src, /requireCapability/, 'admins pass every capability, so a capability here would protect nothing');
  });
  it('actions recompute a payslip from the database and never accept one from the browser', () => {
    const src = read('lib/actions/payroll.ts');
    assert.match(src, /computeFromContext\(/);
    assert.doesNotMatch(src, /snapshot:\s*input|result:\s*input/);
  });
  it('the audit entries never carry the pay itself', () => {
    const src = read('lib/actions/payroll.ts');
    assert.doesNotMatch(src, /details:\s*\{[^}]*monthlyPay:\s*p\.monthlyPay/);
  });
  it('adjustment actions are super admin only and cannot touch a finalised month', () => {
    const src = read('lib/actions/payroll.ts');
    for (const name of ['addPayrollAdjustmentAction', 'removePayrollAdjustmentAction']) assert.match(src.slice(src.indexOf(name)), /await superAdmin\(\)/);
    assert.match(src, /This month is finalised\. Reopen it/);
    assert.doesNotMatch(src, /details:\s*\{[^}]*amount:\s*a\.amount/, 'the audit entry must not carry the amount');
  });
  it('my payslips: each person reads only their own, from finalised runs', () => {
    const list = read('app/account/payslips/page.tsx');
    const one = read('app/account/payslips/[month]/page.tsx');
    assert.match(list, /loadOwnRuns\(me\.id\)/);
    assert.match(one, /loadOwnRun\(me\.id,/);
    assert.doesNotMatch(one + list, /searchParams|params\.userId/, 'the person is never taken from the URL');
    assert.match(read('lib/repositories/payroll.ts'), /loadRun\(userId, month\)/);
  });
  it('the navigation shows Payroll to a super admin only', () => {
    const src = read('app/admin/layout.tsx');
    const i = src.indexOf("href: '/admin/payroll'");
    assert.ok(i > src.indexOf('if (user.is_prime_admin)'), 'the Payroll entry must sit inside the super admin block');
  });
});

describe('billing screens', () => {
  it('every billing page has the section switcher, and the sub-pages a way back', () => {
    for (const f of ['components/shell/pages/billing-hub-page.tsx', 'components/shell/pages/billing-cashflow-page.tsx', 'components/shell/pages/collections-analytics-page.tsx', 'components/shell/pages/collections-unbilled-page.tsx']) {
      assert.match(read(f), /<BillingNav /, f);
    }
    assert.match(read('components/billing/BillingNav.tsx'), /Back to billing/);
    assert.match(read('components/billing/BillingNav.tsx'), /Back to dashboard/);
  });
  it('team members do not see firm-wide totals or the ageing beam', () => {
    const src = read('components/shell/pages/billing-hub-page.tsx');
    assert.match(src, /const showTotals = me\.role === 'admin'/);
    const totalsAt = src.indexOf('{showTotals && (');
    assert.ok(totalsAt > 0);
    assert.ok(src.indexOf('<StatCard label="Open"') > totalsAt, 'the stat cards must sit inside the showTotals block');
    assert.ok(src.indexOf('<Beam title="Open bills by age"') > totalsAt, 'the ageing beam must sit inside the showTotals block');
  });
  it('the list headings sort and the filters round-trip through the URL', () => {
    const src = read('components/shell/pages/billing-hub-page.tsx');
    assert.match(src, /<DataList/);
    assert.match(src, /<BillList/);
    // Links that carry a sort still open in that order.
    for (const f of ['sortClients', 'sortGroups', 'sortBills']) assert.match(src, new RegExp(`${f}\\(`));
    assert.match(read('components/list/DataList.tsx'), /aria-sort/);
    assert.match(src, /<BillingFilters/);
    const filters = read('components/billing/BillingFilters.tsx');
    for (const name of ['bucket', 'stage', 'assignee', 'min', 'attention', 'group', 'q']) assert.match(filters, new RegExp(`name="${name}"`), `${name} filter is missing`);
  });
});

describe('payroll calendar, leave plans and attendance fixes', () => {
  it('ships no built-in rules: the firm writes its own', () => {
    assert.doesNotMatch(read('lib/services/payroll-rules.ts'), /STARTER_RULES/);
    assert.doesNotMatch(read('components/payroll/RuleEditor.tsx'), /ready-made|STARTER/);
  });
  it('attendance corrections are super admin only, need a reason, and are audited', () => {
    const src = read('lib/actions/payroll.ts');
    const part = src.slice(src.indexOf('export async function fixAttendanceAction'));
    assert.match(part, /await superAdmin\(\)/);
    assert.match(part, /attendanceFixSchema/);
    assert.match(part, /writeAudit\(\{ action: 'attendance\.override'/);
    assert.match(read('lib/validation/payroll.ts'), /Say why this is being changed/);
  });
  it('every payroll page gives a way back, and the payslip links to the attendance fix', () => {
    assert.match(read('components/payroll/PayrollNav.tsx'), /BackButton/);
    assert.match(read('app/admin/payroll/[userId]/page.tsx'), /Fix attendance/);
    assert.match(read('components/payroll/PayslipView.tsx'), /fixHref/);
  });
  it('the new screens use the shared form controls and cards, not one-off styling', () => {
    for (const f of ['components/payroll/PayrollForms.tsx', 'components/payroll/LeavePlans.tsx', 'components/payroll/RuleEditor.tsx', 'components/payroll/AttendanceFixer.tsx']) {
      const src = read(f);
      assert.match(src, /from '@\/components\/ui\/button'/, f);
      assert.doesNotMatch(src, /zinc-/, f);
    }
  });
});
