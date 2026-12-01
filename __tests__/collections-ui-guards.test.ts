import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf-8');

const REPORT_PAGE = 'components/shell/pages/collections-analytics-page.tsx';

describe('billing pages', () => {
  const hub = 'components/shell/pages/billing-hub-page.tsx';
  it('the billing hub needs a collections capability before reading anything', () => {
    const src = read(hub);
    const gate = src.indexOf("requireCapabilityOrRedirect(me, ['collections.view', 'collections.manage'])");
    assert.ok(gate > 0 && gate < src.indexOf('loadBillingData('));
  });
  it('the billing UI shows money through the shared formatter and has no emoji, exclamation marks or native pop-ups', () => {
    assert.match(read(hub), /formatCurrencyINR/);
    for (const f of [hub, 'components/billing/BillingActions.tsx', 'components/billing/BillingDetail.tsx', 'components/billing/HistoryTimeline.tsx']) {
      const src = read(f);
      assert.doesNotMatch(src, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u, f);
      assert.doesNotMatch(src, /(['"`])[^'"`\n]*[A-Za-z]!['"`\s][^'"`\n]*\1/, f);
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
  it('the followups migration makes attempts append-only and scopes case access to the client', () => {
    const sql = read('db/migrations/2026-11-29-collections-followups.sql');
    assert.doesNotMatch(sql, /create policy collection_attempts_(update|delete)/);
    assert.match(sql, /grant select, insert on table public\.collection_attempts/);
    assert.match(sql, /can_manage_collections\(client_id\)/);
    assert.match(sql, /idx_collection_cases_one_open_per_client/);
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
  it('history is recorded by the sync hook, and the migration limits writes to admins', () => {
    assert.match(read('lib/services/tally-sync-wired.ts'), /upsertHistory\(historyRow\(/);
    const sql = read('db/migrations/2026-11-29-collections-analytics.sql');
    assert.match(sql, /collections_history_write[\s\S]*current_user_role\(\) = 'admin'/);
    assert.match(sql, /collections\.reports/);
  });
  it('the analytics page has no emoji or exclamation marks', () => {
    for (const f of [REPORT_PAGE, 'components/collections/TrendChart.tsx']) {
      const src = read(f);
      assert.doesNotMatch(src, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
      assert.doesNotMatch(src, /(['"`])[^'"`\n]*[A-Za-z]!['"`\s][^'"`\n]*\1/);
    }
  });
});

describe('unbilled work report', () => {
  const page = 'components/shell/pages/collections-unbilled-page.tsx';
  it('is for a super admin only, checked before reading anything', () => {
    const src = read(page);
    const gate = src.indexOf('me.is_prime_admin !== true');
    assert.ok(gate > 0 && gate < src.indexOf('loadUnbilledInputs('));
    assert.match(read('app/admin/billing/unbilled/page.tsx'), /rolePrefix="\/admin"/);
  });
  it('is described as a prompt to check, has no emoji or exclamation marks, and uses the shared money format', () => {
    const src = read(page);
    assert.match(src, /prompt to check, not a verdict/);
    assert.match(src, /formatCurrencyINR/);
    assert.doesNotMatch(src, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
    assert.doesNotMatch(src, /(['"`])[^'"`\n]*[A-Za-z]!['"`\s][^'"`\n]*\1/);
  });
  it('the invoices migration lets only admins and reports holders read, and only the super admin write', () => {
    const sql = read('db/migrations/2026-11-29-collections-invoices.sql');
    assert.match(sql, /tally_invoices_super_admin[\s\S]*current_user_is_prime_admin/);
    assert.match(sql, /tally_invoices_reports_read[\s\S]*collections\.reports/);
  });
});

describe('cash flow', () => {
  it('is for a super admin only, checked before reading anything', () => {
    const src = read('components/shell/pages/billing-cashflow-page.tsx');
    const gate = src.indexOf('me.is_prime_admin !== true');
    assert.ok(gate > 0 && gate < src.indexOf('loadCashFlowInputs('));
    assert.match(read('app/admin/billing/cashflow/page.tsx'), /rolePrefix="\/admin"/);
    assert.doesNotMatch(src, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
    assert.match(src, /formatCurrencyINR/);
  });
  it('the migration limits both tables to a super admin', () => {
    const sql = read('db/migrations/2026-12-02-cash-flow.sql');
    assert.match(sql, /tally_cash_accounts_super_admin[\s\S]*current_user_is_prime_admin/);
    assert.match(sql, /tally_monthly_outflows_super_admin[\s\S]*current_user_is_prime_admin/);
    assert.doesNotMatch(sql, /collections\.view|role\(\) = 'admin'/);
  });
});

describe('review fixes in the migrations and reads', () => {
  const followups = read('db/migrations/2026-11-29-collections-followups.sql');
  const invoices = read('db/migrations/2026-11-29-collections-invoices.sql');
  it('case rows cannot be rewritten or reopened, and an attempt log cannot be deleted through its case', () => {
    assert.match(followups, /guard_collection_case_update/);
    assert.match(followups, /A closed case cannot be changed/);
    assert.match(followups, /amount_at_open IS DISTINCT FROM/i);
    assert.match(followups, /references public\.collection_cases\(id\) on delete restrict/);
    assert.doesNotMatch(followups, /on delete cascade/);
  });
  it('reports read ledger links through a narrow view, not the whole ledger table', () => {
    assert.match(invoices, /create or replace view public\.tally_ledger_links/);
    assert.doesNotMatch(invoices, /create policy tally_ledgers_reports_read/);
    const view = invoices.slice(invoices.indexOf('create or replace view public.tally_ledger_links'));
    assert.doesNotMatch(view.slice(0, view.indexOf(';')), /\bpan\b|aliases|ignored_reason/);
    assert.match(read('lib/repositories/unbilled.ts'), /from\('tally_ledger_links'\)/);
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
    const sql = read('db/migrations/2026-12-01-billing-tracking.sql');
    assert.match(sql, /tally_bills_guard/);
    assert.match(sql, /status in \('open', 'cleared'\)/);
  });
});
