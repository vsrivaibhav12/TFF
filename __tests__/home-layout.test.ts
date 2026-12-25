import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movePanel, nudgePanel, placePanels, type PanelPlace } from '../lib/services/home-board';
import { moveInMenu, orderMenu } from '../lib/services/menu-order';

const panels: PanelPlace[] = [{ id: 'a', zone: 'main' }, { id: 'b', zone: 'main' }, { id: 'c', zone: 'side' }];

test('an unarranged or broken saved layout gives the usual one', () => {
  for (const saved of [null, 'x', { main: 'a' }, { main: [1, null] }]) assert.deepEqual(placePanels(saved, panels), { top: [], main: ['a', 'b'], side: ['c'], bottom: [], hidden: [] });
});
test('a panel is never lost or doubled: gone ones drop out, new ones appear beside their neighbour', () => {
  assert.deepEqual(placePanels({ main: ['gone', 'c', 'a', 'a'], hidden: ['a'] }, panels), { top: [], main: ['c', 'a', 'b'], side: [], bottom: [], hidden: [] });
  assert.deepEqual(placePanels({ hidden: ['a', 'b', 'c'] }, panels).hidden, ['a', 'b', 'c']);
});
test('panels move before another, to the end, out of sight, or one step', () => {
  const l = placePanels(null, panels);
  assert.deepEqual(movePanel(l, 'c', 'main', 'b').main, ['a', 'c', 'b']);
  assert.deepEqual(movePanel(l, 'a', 'main').main, ['b', 'a']);
  assert.deepEqual(movePanel(l, 'a', 'hidden'), { top: [], main: ['b'], side: ['c'], bottom: [], hidden: ['a'] });
  assert.equal(movePanel(l, 'a', 'main', 'a'), l);
  assert.deepEqual(nudgePanel(l, 'b', -1).main, ['b', 'a']);
  assert.equal(nudgePanel(l, 'a', -1), l);
});

const nav = [{ href: '/h' }, { href: '/i' }, { href: '/t', section: 'Work' }, { href: '/r', section: 'Work' }];
test('menu items move within their section only, and new ones keep their place', () => {
  assert.deepEqual(moveInMenu(nav, '/r', '/t'), ['/h', '/i', '/r', '/t']);
  assert.deepEqual(moveInMenu(nav, '/h', '/i'), ['/i', '/h', '/t', '/r']);
  assert.equal(moveInMenu(nav, '/h', '/t'), null);
  assert.deepEqual(orderMenu(nav, ['/i', '/h', '/r', '/old']).map((n) => n.href), ['/i', '/h', '/t', '/r']);
  assert.equal(orderMenu(nav, []), nav);
});
