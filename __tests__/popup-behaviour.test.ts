import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { dayIST } from '@/lib/utils';
import { matchPeople } from '@/lib/services/task-people-text';
import { parseNaturalLanguage } from '@/lib/cmdk/natural-language';

const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(p) ? [p] : []; });

describe('pickers and pop-ups', () => {
  it('a search box never submits the form it sits in', () => {
    for (const p of files('components')) {
      const src = readFileSync(p, 'utf8');
      for (const m of src.matchAll(/<Button\b[^>]*role="combobox"/g)) assert.match(m[0], /type="button"/, `${p}: a combobox button needs type="button"`);
    }
  });
  it('nobody cuts today out of toISOString, which is the day in London', () => {
    const bad = [...files('components'), ...files('app')].filter((p) => !p.includes('cron') && /new Date\(\)\.toISOString\(\)\.slice\(0, ?10\)/.test(readFileSync(p, 'utf8')));
    assert.deepEqual(bad, []);
  });
  it('early morning in India is already the new day', () => {
    assert.equal(dayIST(new Date('2026-12-22T20:00:00Z')), '2026-12-23');
    assert.equal(dayIST(new Date('2026-12-22T18:00:00Z')), '2026-12-22');
  });
  it('typed searches for due tasks use filters the task list knows', () => {
    const href = (q: string) => parseNaturalLanguage(q, '/team', 'team')?.href ?? '';
    assert.match(href('tasks due overdue'), /\?due_to=\d{4}-\d\d-\d\d$/);
    assert.match(href('tasks due next week'), /due_from=.+&due_to=/);
    const [, from, to] = href('tasks due tomorrow').match(/due_from=(.+)&due_to=(.+)/)!;
    assert.equal(from, to);
  });
});

describe('several people in an imported sheet', () => {
  const team = new Map([['asha sample', 'a'], ['ravi sample', 'r'], ['sample, meena', 'm']]);
  it('reads one name or several, the main person first and each once', () => {
    assert.deepEqual(matchPeople('Ravi Sample', team), { ids: ['r'] });
    assert.deepEqual(matchPeople('Ravi Sample, asha sample; Ravi Sample', team), { ids: ['r', 'a'] });
    assert.deepEqual(matchPeople('Sample, Meena', team), { ids: ['m'] });
    assert.deepEqual(matchPeople('', team), { ids: [] });
  });
  it('names the person it does not know instead of dropping them', () => {
    assert.deepEqual(matchPeople('Asha Sample, Nobody', team), { unknown: 'Nobody' });
  });
});
