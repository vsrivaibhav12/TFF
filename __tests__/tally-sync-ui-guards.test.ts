import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf-8');
const COMPONENT_DIR = 'components/tally';

function componentFiles(): string[] {
  return readdirSync(join(process.cwd(), COMPONENT_DIR)).filter((f) => f.endsWith('.tsx')).map((f) => `${COMPONENT_DIR}/${f}`);
}

describe('tally sync screen guards', () => {
  it('the page is closed to anyone who is not a super admin', () => {
    const page = read('app/admin/tally-sync/page.tsx');
    assert.match(page, /is_prime_admin/);
    assert.match(page, /notFound\(\)/);
  });
  it('the nav entry only appears for a super admin', () => {
    const layout = read('app/admin/layout.tsx');
    assert.match(layout, /is_prime_admin[\s\S]{0,200}\/admin\/tally-sync|\/admin\/tally-sync[\s\S]{0,200}is_prime_admin/);
  });
  it('no component contains an emoji or an exclamation mark in a string literal', () => {
    for (const f of componentFiles()) {
      const src = read(f);
      assert.doesNotMatch(src, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u, `${f} has an emoji`);
      assert.doesNotMatch(src, /(['"`])[^'"`\n]*[A-Za-z]!['"`\s][^'"`\n]*\1/, `${f} has an exclamation mark in copy`);
    }
  });
  it('bulk accept goes through the preview dialog', () => {
    assert.match(read(`${COMPONENT_DIR}/TallySyncScreen.tsx`), /BulkPreviewDialog/);
  });
  it('actions pass the values the user saw so a stale click is refused', () => {
    const src = componentFiles().map(read).join('\n');
    assert.match(src, /expectedTallyName/);
    assert.match(src, /expectedGroupName/);
  });
  it('the clients page passes the synced flag to the table', () => {
    assert.match(read('app/admin/clients/page.tsx'), /tally_synced:\s*synced\.has/);
  });
  it('the review page allows time for a large bulk rename and the bulk rename runs in chunks', () => {
    assert.match(read('app/admin/tally-sync/page.tsx'), /export const maxDuration = 60/);
    assert.match(read(`${COMPONENT_DIR}/TallySyncScreen.tsx`), /BULK_CHUNK/);
  });
  it('the upload dialog shows the expected file shape', () => {
    assert.match(read(`${COMPONENT_DIR}/SnapshotUpload.tsx`), /tallyGuid/);
  });
  it('task counts exclude only deleted tasks, via the database function that includes null is_deleted', () => {
    assert.match(read('db/migrations/2026-11-28-tally-sync.sql'), /tally_client_task_counts/);
    assert.match(read('lib/repositories/tally-sync.ts'), /rpc\(.tally_client_task_counts.\)/);
  });
  it('the screen offers previewed bulk link and bulk group actions', () => {
    const src = read(`${COMPONENT_DIR}/TallySyncScreen.tsx`);
    assert.match(src, /linkAllReadyAction/);
    assert.match(src, /acceptAllGroupsAction/);
  });
  it('no pop-up dialogs: confirmations use the in-page dialog', () => {
    for (const f of componentFiles()) assert.doesNotMatch(read(f), /window\.(confirm|alert|prompt)|[^.\w](confirm|alert|prompt)\(/, `${f} uses a native dialog`);
    assert.match(read(`${COMPONENT_DIR}/SnapshotUpload.tsx`), /ConfirmDialog/);
  });
  it('Sync now: the portal may connect to the local connector and is not opened to everything', () => {
    const line = read('next.config.js').split('\n').find((l) => l.includes('connect-src')) ?? '';
    assert.ok(line.includes('http://127.0.0.1:4318'), 'connect-src allows the local connector');
    assert.ok(!/connect-src[^"]*\s\*[\s"]/.test(line), 'connect-src is not opened to everything');
  });
  it('Sync now fetches through the connector client and hands the data only to the server action', () => {
    const src = read(`${COMPONENT_DIR}/SnapshotUpload.tsx`);
    assert.match(src, /fetchSnapshotFromConnector/);
    assert.match(src, /Sync now/);
    assert.doesNotMatch(src, /\bfetch\(/);
  });
});
