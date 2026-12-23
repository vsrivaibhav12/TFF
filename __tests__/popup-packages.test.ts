import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// A dropdown inside a dialog works only when both share one copy of these two packages. With two copies the dialog takes
// the cursor back and clicks fall through, so nobody can type in a search box (December 2026: no client could be chosen
// for a new task). If this fails, bring every @radix-ui package in package.json to its latest version together.
it('dialogs and dropdowns share one copy of the focus and click packages', () => {
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')) as { packages: Record<string, { version: string }> };
  for (const name of ['react-focus-scope', 'react-dismissable-layer']) {
    const copies = Object.keys(lock.packages).filter((p) => p.endsWith(`node_modules/@radix-ui/${name}`));
    assert.equal(copies.length, 1, `${name}: ${copies.join(', ')}`);
  }
});
