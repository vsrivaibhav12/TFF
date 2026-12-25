// The Tally link must not change by accident. These tests fail when other code starts writing Tally data, when the
// sync starts depending on something new, or when a file the sync relies on is edited.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';

const ROOT = process.cwd();
const read = (f: string) => readFileSync(join(ROOT, f), 'utf-8').replace(/\r\n/g, '\n');

function walk(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(join(ROOT, dir))) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, acc);
    else if (/\.(ts|tsx)$/.test(name)) acc.push(rel);
  }
  return acc;
}

/** Where a snapshot comes in, by hand, on schedule, and the helper on the Tally PC. */
const ENTRIES = ['lib/services/tally-sync-wired.ts', 'app/api/webhooks/tally-sync/route.ts', 'lib/actions/tally-sync.ts', 'tools/tally-auto-sync/main.ts'];

/** Everything those files run, directly or indirectly. Types disappear when the code is built, so they do not count. */
function importTree(entries: string[]): string[] {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const m of read(file).matchAll(/(?:^|\n)\s*(import|export)\s+(?!type\b)([^;]*?\sfrom\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const spec = m[3] ?? m[4];
      const base = spec.startsWith('@/') ? spec.slice(2) : spec.startsWith('.') ? posix.join(dirname(file).replace(/\\/g, '/'), spec) : null;
      if (!base) continue;
      const hit = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((f) => /\.tsx?$/.test(f) && existsSync(join(ROOT, f)));
      if (hit) visit(hit);
    }
  };
  entries.forEach(visit);
  return [...seen].sort();
}

const pins = JSON.parse(read('__tests__/tally-safety.json')) as { tree: string[]; core: Record<string, string> };
const print = (f: string) => createHash('sha256').update(read(f)).digest('hex').slice(0, 16);
const HELP = 'If this change to the Tally sync is meant, release it on its own, check the next scheduled sync, then update __tests__/tally-safety.json';

describe('Tally safety', () => {
  const sources = ['app', 'lib', 'components', 'tools'].flatMap((d) => walk(d));

  it('only the sync writes Tally data', () => {
    const allowed = new Set(['lib/repositories/tally-sync.ts', 'lib/repositories/tally-sync-keys.ts']);
    const bad: string[] = [];
    for (const f of sources) {
      if (allowed.has(f)) continue;
      const src = read(f);
      if (/\.from\(\s*['"`]tally_\w+['"`]\s*\)\s*\.(insert|update|upsert|delete)\b/.test(src)) bad.push(`${f} writes a Tally table`);
      if (/\.rpc\(\s*['"`]tally_mark/.test(src)) bad.push(`${f} calls a function that writes Tally data`);
    }
    assert.deepEqual(bad, []);
  });

  it('the sync depends on nothing new', () => {
    assert.deepEqual(importTree(ENTRIES), pins.tree, HELP);
  });

  it('the sync never reaches the sheet or the firm\'s own columns', () => {
    for (const f of importTree(ENTRIES)) {
      assert.doesNotMatch(f, /sheet(?!-rows)/, f);
      assert.doesNotMatch(read(f), /bill_values|bill_value_history|save_bill_row/, f);
    }
  });

  for (const [file, want] of Object.entries(pins.core)) {
    it(`${file} is unchanged`, () => assert.equal(print(file), want, HELP));
  }

  it('no later migration alters a Tally table', () => {
    const later = readdirSync(join(ROOT, 'db/migrations')).filter((f) => f.endsWith('.sql') && f > '2026-12-29-zz');
    for (const f of later) {
      const sql = read(`db/migrations/${f}`).replace(/--.*$/gm, '');
      assert.doesNotMatch(sql, /alter\s+table\s+(if\s+exists\s+)?(public\.)?tally_/i, f);
      assert.doesNotMatch(sql, /create\s+(or\s+replace\s+)?(constraint\s+)?trigger[\s\S]{0,200}?\son\s+(public\.)?tally_/i, f);
      assert.doesNotMatch(sql, /(insert\s+into|update|delete\s+from|truncate|drop\s+table(\s+if\s+exists)?)\s+(public\.)?tally_/i, f);
      assert.doesNotMatch(sql, /(function|policy)\s+(if\s+exists\s+)?(public\.)?tally_/i, f);
    }
  });
});

export { importTree, ENTRIES, print };
