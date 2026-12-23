import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { cannotOpen, importPath, importTargets, MAX_OPEN_BYTES } from '@/lib/services/open-file';

const manifest = JSON.parse(fs.readFileSync('public/portal.webmanifest', 'utf8'));

describe('opening files with the portal', () => {
  it('takes spreadsheets only, within the import limit', () => {
    for (const name of ['a.csv', 'A.XLSX', 'old.xls']) assert.equal(cannotOpen({ name, size: 10 }), null, name);
    for (const name of ['a.pdf', 'csv', 'a.csv.exe', 'a.xlsm']) assert.ok(cannotOpen({ name, size: 10 }), name);
    assert.ok(cannotOpen({ name: 'a.csv', size: 0 }));
    assert.ok(cannotOpen({ name: 'a.csv', size: MAX_OPEN_BYTES + 1 }));
  });
  it('offers only what the person may import, on pages that exist', () => {
    const none = { tasks: false, credentials: false, dsc: false };
    const all = { tasks: true, credentials: true, dsc: true };
    assert.deepEqual(importTargets('team', none), []);
    assert.deepEqual(importTargets('team', { ...none, tasks: true }), ['tasks']);
    assert.deepEqual(importTargets('team', { ...none, dsc: true }), ['dsc'], 'a vault opens only to people who manage it');
    for (const role of ['admin', 'team'] as const) for (const t of importTargets(role, all)) {
      assert.ok(fs.existsSync(`app${importPath(role, t)}/page.tsx`), `${role} ${t}`);
    }
  });
  it('Windows is told about the same files, and sends them to a real page', () => {
    const h = manifest.file_handlers[0];
    assert.ok(fs.existsSync(`app${h.action}/page.tsx`));
    for (const ext of Object.values(h.accept).flat() as string[]) assert.equal(cannotOpen({ name: `x${ext}`, size: 1 }), null);
  });
});

describe('the app window', () => {
  it('the title bar colour matches on every portal page and in the manifest', () => {
    for (const f of ['app/admin/layout.tsx', 'app/team/layout.tsx', 'app/account/layout.tsx', 'app/login/page.tsx']) {
      assert.match(fs.readFileSync(f, 'utf8'), new RegExp(`themeColor: '${manifest.theme_color}'`), f);
    }
  });
  it('keeps the normal window for browsers without a hideable title bar', () => {
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.display_override.at(-1), 'standalone');
  });
});
