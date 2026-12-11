import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DOCK_APP_IDS,
  parseDockAppIds,
  reorderDockApps,
  resetDockAppIds,
  toggleDockApp,
} from './dockConfig';

test('parseDockAppIds falls back to the 7 core apps and filters invalid or duplicate IDs', () => {
  assert.deepEqual(parseDockAppIds(null), [...DEFAULT_DOCK_APP_IDS]);
  assert.deepEqual(parseDockAppIds('{bad json'), [...DEFAULT_DOCK_APP_IDS]);
  assert.deepEqual(parseDockAppIds('[]'), [...DEFAULT_DOCK_APP_IDS]);
  assert.deepEqual(
    parseDockAppIds(JSON.stringify(['mail', 'unknown_app', 'mail', 'calendar', 'chat'])),
    ['mail', 'calendar', 'chat'],
  );
  assert.deepEqual(DEFAULT_DOCK_APP_IDS, ['calendar', 'mail', 'chat', 'drive', 'meet', 'keep', 'tasks']);
});

test('toggleDockApp adds/removes apps while preventing an empty dock', () => {
  const withDocs = toggleDockApp(DEFAULT_DOCK_APP_IDS, 'doc');
  assert.equal(withDocs.includes('doc'), true);
  assert.equal(withDocs.length, 8);

  const removed = toggleDockApp(withDocs, 'doc');
  assert.deepEqual(removed, [...DEFAULT_DOCK_APP_IDS]);

  // Never allow removing the last remaining item
  const single = ['mail'];
  assert.deepEqual(toggleDockApp(single, 'mail'), ['mail']);
});

test('reorderDockApps and resetDockAppIds update order safely', () => {
  const moved = reorderDockApps(['calendar', 'mail', 'chat'], 2, 0);
  assert.deepEqual(moved, ['chat', 'calendar', 'mail']);
  assert.deepEqual(reorderDockApps(moved, -1, 1), moved);
  assert.deepEqual(resetDockAppIds(), [...DEFAULT_DOCK_APP_IDS]);
});
