import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf-8');

describe('receivables access screen and action', () => {
  it('the action checks the admin role first and never touches the database or the service role itself', () => {
    const src = read('lib/actions/collections-access.ts');
    assert.match(src, /const me = await requireRole\(\['admin'\]\);/);
    assert.doesNotMatch(src, /service-role/);
    assert.doesNotMatch(src, /\.from\(/);
  });
  it('the service, not the screen, enforces that only a super admin changes access', () => {
    assert.match(read('lib/services/collections-access-service.ts'), /is_prime_admin !== true/);
  });
  it('the access form is shown on the team member capabilities page and is read-only unless the viewer is a super admin', () => {
    const page = read('app/admin/team/[id]/capabilities/page.tsx');
    assert.match(page, /ReceivablesAccessForm/);
    assert.match(page, /canEdit=\{me\.is_prime_admin === true\}/);
  });
  it('the form has no emoji, no exclamation marks and no native pop-ups, and labels its controls', () => {
    const src = read('components/collections/ReceivablesAccessForm.tsx');
    assert.doesNotMatch(src, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
    assert.doesNotMatch(src, /(['"`])[^'"`\n]*[A-Za-z]!['"`\s][^'"`\n]*\1/);
    assert.doesNotMatch(src, /window\.(confirm|alert|prompt)/);
    assert.match(src, /htmlFor=/);
  });
});
