import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf-8');

const PAGES = [
  'components/shell/pages/collections-page.tsx',
  'components/shell/pages/collections-client-page.tsx',
  'components/shell/pages/collections-followups-page.tsx',
];

describe('collections pages', () => {
  for (const f of PAGES) {
    it(`${f} needs the collections.view capability before reading anything`, () => {
      const src = read(f);
      const gate = src.indexOf("requireCapabilityOrRedirect(me, 'collections.view')");
      const load = src.indexOf('loadOutstandingInputs(');
      assert.ok(gate > 0, 'capability gate missing');
      assert.ok(gate < load, 'data is loaded before the capability check');
    });
    it(`${f} shows money in rupees through the shared formatter and has no emoji or exclamation marks`, () => {
      const src = read(f);
      assert.match(src, /formatCurrencyINR/);
      assert.doesNotMatch(src, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
      assert.doesNotMatch(src, /(['"`])[^'"`\n]*[A-Za-z]!['"`\s][^'"`\n]*\1/);
    });
  }
  it('the admin and team routes both exist for the list and the client page', () => {
    for (const r of ['admin', 'team']) {
      assert.match(read(`app/${r}/collections/page.tsx`), /rolePrefix="\/(admin|team)"/);
      assert.match(read(`app/${r}/collections/[id]/page.tsx`), /rolePrefix="\/(admin|team)"/);
    }
  });
  it('the repository never uses the service-role client, so row level security decides what each person sees', () => {
    assert.doesNotMatch(read('lib/repositories/collections.ts'), /service-role/);
  });
  it('the migration lets staff read only ledgers linked to clients they can see', () => {
    const sql = read('db/migrations/2026-11-29-collections-bills.sql');
    assert.match(sql, /can_view_collections/);
    assert.match(sql, /collections\.view/);
    assert.match(sql, /team_client_assignment/);
  });
});

describe('follow-up case panel', () => {
  it('the case panel has no emoji, no exclamation marks and no native pop-ups', () => {
    const src = read('components/collections/CasePanel.tsx');
    assert.doesNotMatch(src, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
    assert.doesNotMatch(src, /(['"`])[^'"`\n]*[A-Za-z]!['"`\s][^'"`\n]*\1/);
    assert.doesNotMatch(src, /window\.(confirm|alert|prompt)/);
  });
  it('manage controls only show when the person holds collections.manage', () => {
    const page = read('components/shell/pages/collections-client-page.tsx');
    assert.match(page, /hasCapability\(me, 'collections\.manage'\)/);
    assert.match(read('components/collections/CasePanel.tsx'), /canManage/);
  });
  it('the followups migration makes attempts append-only and scopes case access to the client', () => {
    const sql = read('db/migrations/2026-11-29-collections-followups.sql');
    assert.doesNotMatch(sql, /create policy collection_attempts_(update|delete)/);
    assert.match(sql, /grant select, insert on table public\.collection_attempts/);
    assert.match(sql, /can_manage_collections\(client_id\)/);
    assert.match(sql, /idx_collection_cases_one_open_per_client/);
  });
});
