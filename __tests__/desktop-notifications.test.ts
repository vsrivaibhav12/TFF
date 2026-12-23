import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { canAct, isPushEndpoint, notificationButtons, notificationPath, pushPayload, shortcutPath } from '@/lib/services/push-message';
import { followUpNotices, type FollowUpRow } from '@/lib/services/billing-followup';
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
    assert.equal(notificationPath('admin', { related_entity_type: 'billing', related_entity_id: null }), '/admin/billing?tab=followups');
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
  function load(reply: () => Promise<unknown> = async () => ({ ok: true, message: null })) {
    const sent: Array<{ url: string; body: { id: string; action: string } }> = [];
    const badges: Array<number | undefined> = [];
    const handlers: Record<string, (e: unknown) => void> = {};
    const shown: Array<{ title: string; options: { body: string; data: { id?: string }; actions: Array<{ action: string }> } }> = [];
    const opened: string[] = [];
    const self = {
      addEventListener: (n: string, h: (e: unknown) => void) => { handlers[n] = h; },
      skipWaiting() {},
      navigator: { setAppBadge: async (n?: number) => { badges.push(n); }, clearAppBadge: async () => { badges.push(0); } },
      registration: { showNotification: async (title: string, options: never) => { shown.push({ title, options }); } },
      clients: { claim: async () => {}, openWindow: async (u: string) => { opened.push(u); } },
    };
    const fetch = async (url: string, o: { body: string }) => { sent.push({ url, body: JSON.parse(o.body) }); return { json: reply }; };
    vm.runInNewContext(read('public/sw.js'), { self, encodeURIComponent, Promise, JSON, Array, fetch });
    const click = async (action: string, id: string | undefined = 'n1') => {
      let work: unknown;
      handlers.notificationclick({ action, notification: { close() {}, data: { id } }, waitUntil(p: unknown) { work = p; } });
      await work;
    };
    return { handlers, shown, opened, sent, badges, click };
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
  it('a button that needs the portal opens it; the others do not', async () => {
    const w = load();
    await w.click('open');
    await w.click('start-timer');
    assert.deepEqual(w.opened, ['/account/open?notification=n1', '/account/open?notification=n1&timer=1']);
    assert.equal(w.sent.length, 0);
  });
  it('does the action, says how it went and updates the icon', async () => {
    const w = load(async () => ({ ok: true, message: 'Follow-up logged.', unread: 0, actions: [{ action: 'undo-followed-up', title: 'Undo' }] }));
    await w.click('followed-up');
    assert.deepEqual(w.sent, [{ url: '/api/notifications/act', body: { id: 'n1', action: 'followed-up' } }]);
    assert.equal(w.shown[0].title, 'Done');
    assert.equal(w.shown[0].options.actions[0].action, 'undo-followed-up');
    assert.deepEqual(w.badges, [0]);
    assert.equal(w.opened.length, 0);
  });
  it('marking as read says nothing more', async () => {
    const w = load();
    await w.click('read');
    assert.equal(w.shown.length, 0);
  });
  it('never fails silently', async () => {
    const w = load(async () => { throw new Error('not json'); });
    await w.click('check-out');
    assert.equal(w.shown[0].title, 'That did not work');
  });
  it('keeps no copy of any page', () => {
    assert.doesNotMatch(read('public/sw.js'), /caches|addEventListener\('fetch'/);
  });
});

describe('notification buttons', () => {
  const kinds = ['task', 'task_list', 'leave_request', 'leave_approval', 'permission_approval', 'attendance', 'bill', 'billing', 'dsc_record', 'sub_service', null];
  it('never more than the two Windows shows', () => {
    for (const k of kinds) assert.ok(notificationButtons(k).length <= 2, String(k));
  });
  it('the server only does what that kind of notification offers', () => {
    assert.equal(canAct('attendance', 'check-out'), true);
    assert.equal(canAct('task', 'check-out'), false);
    assert.equal(canAct('bill', 'followed-up'), true);
    assert.equal(canAct('bill', 'undo-followed-up'), true);
    assert.equal(canAct('billing', 'followed-up'), false);
    assert.equal(canAct('task', 'undo-followed-up'), false);
    assert.equal(canAct('task', 'start-timer'), false);
    for (const k of kinds) assert.equal(canAct(k, 'open') || canAct(k, 'approve') || canAct(k, ''), false);
  });
  it('checking out from an old reminder cannot move a check-out already made', () => {
    const src = read('lib/actions/attendance.ts');
    const body = src.slice(src.indexOf('function checkOutAction'), src.indexOf('overrideSchema'));
    assert.match(body, /\.is\('check_out_time', null\)\s*\.select\('id'\)/);
  });
  it('approvals are only opened, never decided, from a notification', () => {
    for (const k of ['leave_approval', 'permission_approval']) assert.deepEqual(notificationButtons(k).map((b) => b.action), ['open', 'read']);
    assert.equal(notificationPath('admin', { related_entity_type: 'leave_approval', related_entity_id: 'x' }), '/admin/approvals');
  });
  it('the route checks who is asking, whose notification it is and what it allows', () => {
    const src = read('app/api/notifications/act/route.ts');
    assert.match(src, /sec-fetch-site'\) !== 'same-origin'/);
    assert.match(src, /getOwnNotification\(me\.id, id\)/);
    assert.match(src, /!canAct\(n\.related_entity_type, action\)/);
    assert.doesNotMatch(src, /createServiceClient/);
  });
});

describe('morning bill notifications', () => {
  const row = (o: Partial<FollowUpRow> = {}): FollowUpRow => ({ assignedTo: 'a', nextFollowUpDate: '2026-12-23', status: 'open', billId: 'b1', clientName: 'Example Mills', reference: 'INV-1', amount: 11800, ...o });
  it('names each bill when there are a few', () => {
    const n = followUpNotices([row(), row({ billId: 'b2', reference: 'INV-2' }), row({ billId: 'b3', nextFollowUpDate: '2026-12-24' })], ['adm'], '2026-12-23');
    assert.deepEqual(n.map((x) => [x.userId, x.entityType, x.billId]), [['a', 'bill', 'b1'], ['a', 'bill', 'b2']]);
    assert.match(n[0].title, /Example Mills/);
    assert.match(n[0].message, /INV-1.*11,800/);
  });
  it('sums them up when there are many, and tells admins about bills nobody holds', () => {
    const many = [1, 2, 3, 4].map((i) => row({ billId: `b${i}` }));
    const n = followUpNotices([...many, row({ assignedTo: null, billId: 'u' })], ['adm1', 'adm2'], '2026-12-23');
    assert.equal(n.length, 3);
    assert.match(n[0].message, /^4 bills are due/);
    assert.deepEqual(n.slice(1).map((x) => x.userId), ['adm1', 'adm2']);
  });
});
