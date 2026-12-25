import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf-8');

describe('billing pages', () => {
  const hub = 'components/shell/pages/billing-hub-page.tsx';
  it('the billing hub needs a collections capability before reading anything', () => {
    const src = read(hub);
    const gate = src.indexOf("requireCapabilityOrRedirect(me, ['collections.view', 'collections.manage'])");
    assert.ok(gate > 0 && gate < src.indexOf('loadBillingData('));
  });
  it('the billing UI shows money through the shared formatter and uses no native pop-ups', () => {
    assert.match(read(hub), /formatCurrencyINR/);
    for (const f of [hub, 'components/billing/BillingActions.tsx', 'components/billing/BillingDetail.tsx', 'components/billing/HistoryTimeline.tsx']) {
      const src = read(f);
      assert.doesNotMatch(src, /window\.(confirm|alert|prompt)/, f);
    }
  });
  it('manage controls only show when the person holds collections.manage', () => {
    assert.match(read(hub), /hasCapability\(me, 'collections\.manage'\)/);
    assert.match(read('components/billing/BillingActions.tsx'), /canManage/);
  });
  it('the admin and team routes both use the hub', () => {
    for (const r of ['admin', 'team']) assert.match(read(`app/${r}/billing/page.tsx`), /rolePrefix="\/(admin|team)"/);
  });
  it('the old collections routes redirect to billing', () => {
    const cfg = read('next.config.js');
    assert.match(cfg, /\/admin\/collections[^\n]*\/admin\/billing/);
    assert.match(cfg, /\/team\/collections[^\n]*\/team\/billing/);
  });
  it('the repositories never use the service-role client, so row level security decides what each person sees', () => {
    assert.doesNotMatch(read('lib/repositories/collections.ts'), /service-role/);
    assert.doesNotMatch(read('lib/repositories/billing-data.ts'), /service-role/);
  });
});

describe('collections analytics', () => {
  it('the analytics page is for a super admin only, checked before reading anything, on both routes', () => {
    const src = read('components/shell/pages/collections-analytics-page.tsx');
    const gate = src.indexOf('me.is_prime_admin !== true');
    assert.ok(gate > 0 && gate < src.indexOf('listHistory('));
    assert.match(read('app/admin/billing/analytics/page.tsx'), /rolePrefix="\/admin"/);
  });
  it('the trend chart is plain SVG with an accessible description and adds no chart library', () => {
    const src = read('components/collections/TrendChart.tsx');
    assert.match(src, /<svg/);
    assert.match(src, /aria-label/);
    assert.doesNotMatch(src, /from 'recharts'|from 'echarts/);
  });
  it('history is recorded by the sync hook', () => {
    assert.match(read('lib/services/tally-sync-wired.ts'), /upsertHistory\(historyRow\(/);
  });
});

describe('unbilled work report', () => {
  it('reads ledger links through the narrow view, not the whole ledger table', () => assert.match(read('lib/repositories/unbilled.ts'), /from\('tally_ledger_links'\)/));
  const page = 'components/shell/pages/collections-unbilled-page.tsx';
  it('is for a super admin only, checked before reading anything', () => {
    const src = read(page);
    const gate = src.indexOf('me.is_prime_admin !== true');
    assert.ok(gate > 0 && gate < src.indexOf('loadUnbilledInputs('));
    assert.match(read('app/admin/billing/unbilled/page.tsx'), /rolePrefix="\/admin"/);
  });
  it('is described as a prompt to check and uses the shared money format', () => {
    const src = read(page);
    assert.match(src, /prompt to check, not a verdict/);
    // The shared list writes the money: every amount column says it is money.
    assert.match(src, /money: true/);
  });
});

describe('cash flow', () => {
  it('is for a super admin only, checked before reading anything', () => {
    const src = read('components/shell/pages/billing-cashflow-page.tsx');
    const gate = src.indexOf('me.is_prime_admin !== true');
    assert.ok(gate > 0 && gate < src.indexOf('loadCashFlowInputs('));
    assert.match(read('app/admin/billing/cashflow/page.tsx'), /rolePrefix="\/admin"/);
    assert.match(src, /formatCurrencyINR/);
  });
});

describe('durable bills', () => {
  it('the outstanding reader only counts open bills, so cleared bills stay as history', () => {
    assert.match(read('lib/repositories/collections.ts'), /from\('tally_bills'\)[^\n]*\.eq\('status', 'open'\)/);
  });
  it('the sync clears bills instead of deleting them', () => {
    const repo = read('lib/repositories/tally-sync.ts');
    assert.doesNotMatch(repo, /from\('tally_bills'\)\.delete\(\)/);
    assert.match(repo, /tally_mark_bills_cleared/);
  });
});
