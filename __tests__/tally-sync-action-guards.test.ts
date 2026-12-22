import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const FILE = 'lib/actions/tally-sync.ts';
const text = readFileSync(join(process.cwd(), FILE), 'utf-8');

function exportedFunctions(): Array<{ name: string; source: string }> {
  const out: Array<{ name: string; source: string }> = [];
  const re = /export async function (\w+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const next = text.indexOf('\nexport ', m.index + 1);
    out.push({ name: m[1], source: text.slice(m.index, next === -1 ? undefined : next) });
  }
  return out;
}

const EXPECTED = [
  'uploadTallySnapshotAction', 'syncTallySnapshotAction', 'acceptNameAction', 'acceptGroupAction', 'linkLedgerAction',
  'unlinkLedgerAction', 'createClientFromLedgerAction', 'createSyncKeyAction', 'archiveClientsAction', 'revokeSyncKeyAction', 'setNotBilledReasonAction',
  'ignoreLedgerAction', 'previewAcceptAllNamesAction', 'acceptAllNamesAction',
  'previewLinkAllReadyAction', 'linkAllReadyAction', 'previewAcceptAllGroupsAction', 'acceptAllGroupsAction',
];

describe('tally sync action guards', () => {
  it('exports exactly the planned actions', () => {
    assert.deepEqual(exportedFunctions().map((f) => f.name).sort(), [...EXPECTED].sort());
  });
  for (const name of EXPECTED) {
    it(`${name} requires an admin before doing anything else, and converts errors into a result`, () => {
      const fn = exportedFunctions().find((f) => f.name === name);
      assert.ok(fn, `${name} missing`);
      assert.match(fn!.source, /\)\s*:\s*Promise<[^\n]*>\s*\{\r?\n\s*const me = await requireRole\(\['admin'\]\);/);
      assert.match(fn!.source, /guarded\(/);
    });
  }
  it('the file never touches the database or the service-role client directly', () => {
    assert.doesNotMatch(text, /service-role/);
    assert.doesNotMatch(text, /@\/lib\/repositories\//);
    assert.doesNotMatch(text, /\.from\(/);
  });
  it('the service, not just the role, enforces super admin', () => {
    const svc = readFileSync(join(process.cwd(), 'lib/services/tally-sync-service.ts'), 'utf-8');
    assert.match(svc, /is_prime_admin !== true/);
  });
});
