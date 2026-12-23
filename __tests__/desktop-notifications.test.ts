import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { isPushEndpoint, notificationPath, pushPayload, shortcutPath } from '@/lib/services/push-message';
import { safeRedirectPath } from '@/lib/auth/safe-redirect';
import { peopleToTell } from '@/lib/services/task-notices';

const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf8');

describe('push addresses', () => {
  it('accepts the push services of Chrome, Edge, Firefox and Safari', () => {
    for (const u of [
      'https://fcm.googleapis.com/fcm/send/abc', 'https://wns2-pn1p.notify.windows.com/w/?token=x',
      'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x',
    ]) assert.equal(isPushEndpoint(u), true, u);
  });
  it('refuses anything else, so the server cannot be pointed at other addresses', () => {
    for (const u of [
      'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.example.com/x', 'https://evilfcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x',
      'https://user@fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://notify.windows.com.example.com/x', 'not a url', '',
    ]) assert.equal(isPushEndpoint(u), false, u);
  });
});

describe('what a notification says and opens', () => {
  it('cuts long text to fit the push limit', () => {
    const p = pushPayload({ id: 'a', title: 'T'.repeat(500), message: 'अ'.repeat(5000) });
    assert.ok(Buffer.byteLength(p) < 3000);
    assert.equal(JSON.parse(p).title.length, 120);
  });
  it('opens the page in the person\'s own section', () => {
    assert.equal(notificationPath('team', { related_entity_type: 'task', related_entity_id: 'x' }), '/team/tasks/x');
    assert.equal(notificationPath('admin', { related_entity_type: 'billing', related_entity_id: null }), '/admin/billing');
    assert.equal(notificationPath('admin', { related_entity_type: 'something new', related_entity_id: null }), '/account/notifications');
    assert.equal(notificationPath('team', null), '/account/notifications');
  });
  it('shortcuts only lead to known pages', () => {
    assert.equal(shortcutPath('team', 'work-done'), '/team/work-done');
    assert.equal(shortcutPath('admin', '//example.com'), '/admin');
    assert.equal(shortcutPath('admin', null), '/admin');
  });
  it('survives signing in first', () => {
    for (const p of ['/account/open?to=home', '/account/open?notification=3f0c1a52-7a55-4c3e-9a53-0d6f1c2b3a4d']) {
      assert.equal(safeRedirectPath(p), p);
    }
  });
  it('every manifest shortcut and icon exists', () => {
    const m = JSON.parse(read('public/portal.webmanifest'));
    for (const s of m.shortcuts) {
      const to = new URL(s.url, 'https://x').searchParams.get('to');
      for (const role of ['admin', 'team'] as const) {
        assert.equal(shortcutPath(role, to), `/${role}/${to}`);
        assert.ok(fs.existsSync(path.join('app', role, to!, 'page.tsx')), `${role}/${to}`);
      }
    }
    for (const i of m.icons) assert.ok(fs.existsSync(path.join('public', i.src)), i.src);
  });
});

describe('who is told about new tasks', () => {
  it('skips the person assigning, anyone who already had it, blanks and repeats', () => {
    assert.deepEqual(peopleToTell(['a', 'b', 'b', null, undefined, 'me', 'c'], 'me', ['c', null]), ['a', 'b']);
  });
});

describe('saving a notification for somebody else', () => {
  it('never reads the row back: the database refuses the insert if it is asked to', () => {
    const src = read('lib/services/notification-service.ts');
    assert.doesNotMatch(src, /from\('notifications'\)[\s\S]{0,80}\.insert\([\s\S]{0,40}\)\s*\.select/);
  });
  it('scheduled jobs pass their own client and go through the shared function', () => {
    const dir = path.join('app', 'api', 'cron');
    for (const d of fs.readdirSync(dir)) {
      const src = read(path.join(dir, d, 'route.ts'));
      assert.doesNotMatch(src, /from\('notifications'\)\s*\.insert/, d);
      const calls = (src.match(/await notify\(/g) ?? []).length;
      assert.equal((src.match(/\}, sb\);/g) ?? []).length >= calls, true, `${d}: notify without the service client writes nothing`);
    }
  });
});

describe('the service worker', () => {
  function load() {
    const handlers: Record<string, (e: unknown) => void> = {};
    const shown: Array<{ title: string; options: { body: string; data: { id?: string } } }> = [];
    const opened: string[] = [];
    const self = {
      addEventListener: (n: string, h: (e: unknown) => void) => { handlers[n] = h; },
      skipWaiting() {}, navigator: {},
      registration: { showNotification: async (title: string, options: never) => { shown.push({ title, options }); } },
      clients: { claim: async () => {}, openWindow: async (u: string) => { opened.push(u); } },
    };
    vm.runInNewContext(read('public/sw.js'), { self, encodeURIComponent, Promise });
    return { handlers, shown, opened };
  }
  it('shows the message and opens it when clicked', () => {
    const w = load();
    const payload = pushPayload({ id: 'n1', title: 'New task for you', message: 'GST return' });
    w.handlers.push({ data: { json: () => JSON.parse(payload) }, waitUntil() {} });
    assert.equal(w.shown[0].title, 'New task for you');
    assert.equal(w.shown[0].options.body, 'GST return');
    w.handlers.notificationclick({ notification: { close() {}, data: w.shown[0].options.data }, waitUntil() {} });
    assert.deepEqual(w.opened, ['/account/open?notification=n1']);
  });
  it('still shows something when the message cannot be read', () => {
    const w = load();
    w.handlers.push({ data: { json: () => { throw new Error('bad'); } }, waitUntil() {} });
    assert.equal(w.shown.length, 1);
  });
  it('keeps no copy of any page', () => {
    assert.doesNotMatch(read('public/sw.js'), /caches|addEventListener\('fetch'/);
  });
});
