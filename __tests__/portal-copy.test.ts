import { it } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

/** The portal's own screens; the public site has its own voice. */
const files = execSync('git ls-files -co --exclude-standard app/admin app/team app/account components').toString().split('\n')
  .filter((f) => f.endsWith('.tsx') && !f.startsWith('components/site/') && existsSync(f));

it('no screen shows an emoji, an exclamation mark in its text, or a browser pop-up', () => {
  assert.ok(files.length > 200);
  const bad: string[] = [];
  for (const f of files) {
    const src = readFileSync(f, 'utf-8');
    if (/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(src)) bad.push(`${f}: emoji`);
    if (/(['"`])[^'"`\n]*[A-Za-z]!['"`\s][^'"`\n]*\1/.test(src) || />[^<>{}\n]*[a-z]!\s*</.test(src)) bad.push(`${f}: exclamation mark`);
    if (/window\.(confirm|alert|prompt)\(/.test(src)) bad.push(`${f}: pop-up`);
  }
  assert.deepEqual(bad, []);
});
