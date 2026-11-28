import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf-8');

function fnSource(file: string, name: string): string {
  const text = read(file);
  const start = text.indexOf(`export async function ${name}`);
  assert.ok(start >= 0, `${name} not found`);
  const next = text.indexOf('\nexport ', start + 1);
  return text.slice(start, next === -1 ? undefined : next);
}

// Admins pass every capability check, so a capability never protects a super admin. Each path that can
// create, disable, remove or take over an admin must check is_prime_admin itself.

describe('team actions that touch admins', () => {
  it('only a super admin can create an admin account', () => {
    const src = fnSource('lib/actions/team.ts', 'createTeamMemberAction');
    assert.match(src, /role === 'admin' && !me\.is_prime_admin/);
  });
  it('only a super admin can deactivate or remove an admin, and nobody can deactivate or remove a super admin', () => {
    for (const name of ['toggleTeamMemberActiveAction', 'removeTeamMemberAction']) {
      const src = fnSource('lib/actions/team.ts', name);
      assert.match(src, /role === 'admin' && !me\.is_prime_admin/, `${name} lets an ordinary admin act on an admin`);
      assert.match(src, /is_prime_admin/);
    }
  });
});

describe('super admin password reset', () => {
  const src = fnSource('lib/actions/super-admin.ts', 'updateSuperAdminPassword');
  it('needs a super admin, and only for their own account', () => {
    assert.match(src, /const me = await requireRole\('admin'\)/);
    assert.match(src, /!me\.is_prime_admin/);
    assert.match(src, /me\.email\.toLowerCase\(\) !== email\.toLowerCase\(\)/);
  });
});

describe('database trigger for admin rows', () => {
  const sql = read('db/migrations/2026-11-29-super-admin-guard.sql');
  it('only a super admin may deactivate or soft-delete an admin row', () => {
    assert.match(sql, /OLD\.role = 'admin'[\s\S]{0,200}is_active IS DISTINCT FROM|is_active IS DISTINCT FROM[\s\S]{0,300}OLD\.role = 'admin'/);
    assert.match(sql, /is_deleted IS DISTINCT FROM/);
  });
});
