import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ALL_CAPABILITIES, CAPABILITY_DETAILS } from '../lib/auth/capabilities';
import { NAV_CAPABILITY_MAP } from '../lib/auth/nav-capabilities';

const ROOT = process.cwd();
const read = (f: string) => readFileSync(join(ROOT, f), 'utf-8');

function walk(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, acc);
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith('database.types.ts')) acc.push(rel);
  }
  return acc;
}
const sources = ['app', 'lib', 'components'].flatMap((d) => walk(d)).filter((f) => f !== 'lib/auth/capabilities.ts');
const text = sources.map((f) => read(f)).join('\n');

describe('capability list', () => {
  it('every capability has a label, description and category', () => {
    for (const c of ALL_CAPABILITIES) {
      const m = CAPABILITY_DETAILS[c];
      assert.ok(m && m.label && m.description && m.category, `${c} is missing details`);
    }
  });
  it('every capability is checked inside a real gate call, not merely named in a list (no dead capabilities)', () => {
    const gated = new Set<string>();
    for (const call of text.matchAll(/(?:requireCapability|hasCapability|hasCapabilities|hasAnyCapability|requireCapabilityOrRedirect|requireCapabilities)\(([\s\S]{0,300}?)\)/g)) {
      for (const m of call[1].matchAll(/'([a-z_.]+)'/g)) gated.add(m[1]);
    }
    for (const m of text.matchAll(/cap:\s*(\[[^\]]*\]|'[^']+')/g)) for (const x of m[1].matchAll(/'([a-z_.]+)'/g)) gated.add(x[1]);
    for (const c of ALL_CAPABILITIES) assert.ok(gated.has(c), `${c} is never checked by a gate, so granting it changes nothing`);
  });
  it('no admin-only action also checks a capability: admins pass every capability check, so it would protect nothing and mislead', () => {
    for (const f of sources.filter((s) => s.startsWith('lib/actions/'))) {
      for (const part of read(f).split(/\nexport async function /).slice(1)) {
        const adminOnly = /requireRole\(\s*(?:\[\s*'admin'\s*\]|'admin')\s*\)/.test(part) && !/requireRole\(\s*\[[^\]]*'team'/.test(part);
        if (adminOnly) assert.doesNotMatch(part, /requireCapability\(me,/, `${f}: ${part.split('(')[0]} is admin-only but checks a capability`);
      }
    }
  });
  it('the retired capabilities stay gone', () => {
    const list: readonly string[] = ALL_CAPABILITIES;
    for (const c of ['staff.manage', 'staff.grant_capabilities', 'compliance.view', 'compliance.enter', 'manage_compliance_rules', 'manage_custom_fields']) {
      assert.ok(!list.includes(c), `${c} has no screen or action a team member can use`);
    }
  });
  it('the capability hardening migration closes the database gaps', () => {
    const sql = read('db/migrations/2026-12-02-capability-hardening.sql');
    assert.match(sql, /drop policy if exists staff_caps_team_grant/);
    assert.match(sql, /drop policy if exists users_profile_team_manage/);
    assert.match(sql, /create policy attendance_own_view[\s\S]*current_user_role\(\)\) = 'admin'/);
    assert.doesNotMatch(sql.slice(0, sql.indexOf('-- 5. Tasks')), /'team'/, 'attendance must not be opened to every team member again');
    const tasks = sql.slice(sql.indexOf('create policy tasks_team_view'));
    assert.match(tasks, /user_has_capability\('tasks\.view'\)/);
    assert.doesNotMatch(tasks, /tasks\.(assign|create|edit|complete)/, 'only tasks.view reads every task');
    assert.match(tasks, /task_assignees/, 'a co-assignee must still read the task');
  });
  it('the capability save action checks that each write changed a row', () => {
    const src = read('lib/actions/staff-capabilities.ts');
    assert.ok((src.match(/\.select\('id'\)/g) ?? []).length >= 4);
    assert.doesNotMatch(src, /setUserCapabilitiesAction/);
  });
  it('every capability named in the navigation map exists', () => {
    const known = new Set<string>(ALL_CAPABILITIES);
    for (const [href, caps] of Object.entries(NAV_CAPABILITY_MAP)) {
      for (const c of Array.isArray(caps) ? caps : [caps]) assert.ok(known.has(c), `${href} names unknown capability ${c}`);
    }
  });
  it('capabilities for removed or unenforced features are gone', () => {
    const list: readonly string[] = ALL_CAPABILITIES;
    assert.ok(!list.includes('documents.view'));
    assert.ok(!list.includes('promote_to_admin'));
    assert.ok(!list.includes('collections.reports'), 'firm-wide reports are for the super admin, not a capability');
  });
  it('descriptions do not mention the removed lifecycle stage', () => {
    for (const c of ALL_CAPABILITIES) assert.doesNotMatch(CAPABILITY_DETAILS[c].description, /lifecycle/i, c);
  });
});

describe('who may promote and demote admins', () => {
  const src = read('lib/actions/admin-hierarchy.ts');
  for (const fn of ['promoteToAdminAction', 'demoteAdminAction']) {
    it(`${fn} is for a super admin only, not for any admin`, () => {
      const start = src.indexOf(`export async function ${fn}`);
      const next = src.indexOf('\nexport ', start + 1);
      const body = src.slice(start, next === -1 ? undefined : next);
      assert.match(body, /is_prime_admin/);
      assert.match(body, /FORBIDDEN/);
      assert.doesNotMatch(body, /requireCapability/, 'admins pass every capability check, so it protects nothing');
    });
  }
});

describe('billing settings gating matches the capability', () => {
  it('every action gated by manage_billing_entities allows the team role, so a granted capability works', () => {
    const src = read('lib/actions/billing-org.ts');
    const parts = src.split(/\nexport async function /).slice(1);
    for (const p of parts) {
      if (!p.includes(`requireCapability(me, 'manage_billing_entities')`)) continue;
      assert.match(p, /requireRole\(\['admin', 'team'\]\)/, `${p.split('(')[0]} blocks team members who hold the capability`);
    }
  });
});

describe('command palette shortcuts', () => {
  it('no shortcut points at the removed GST module', () => {
    assert.doesNotMatch(read('lib/cmdk/natural-language.ts'), /\/gst`/);
  });
});

describe('capability screen text', () => {
  it('every capability says what it allows, what is lost without it, and sits in a listed area', async () => {
    const { CAPABILITY_AREAS, missingPrerequisites, denialMessage } = await import('../lib/auth/capabilities');
    const areas = new Set<string>(CAPABILITY_AREAS.map((a) => a.key));
    for (const c of ALL_CAPABILITIES) {
      const m = CAPABILITY_DETAILS[c];
      assert.ok(areas.has(m.category), `${c} is in an unlisted area`);
      assert.ok(m.allows.length > 0 && m.without.length > 10, `${c} needs allows and without text`);
      for (const n of m.needs ?? []) assert.ok(ALL_CAPABILITIES.includes(n), `${c} needs unknown ${n}`);
    }
    assert.deepEqual(missingPrerequisites(new Set(['clients.edit']), 'clients.edit'), ['clients.read.all']);
    assert.match(denialMessage('workdone.manage'), /Log work done/);
    assert.doesNotMatch(denialMessage('workdone.manage'), /workdone\.manage/);
  });
});
