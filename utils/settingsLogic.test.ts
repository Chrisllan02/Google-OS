import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_USER_SETTINGS,
  PRESERVED_WORKSPACE_KEYS,
  WORKSPACE_SETTINGS_KEY,
  parseUserSettings,
  computeWorkspaceStorageStats,
  clearTransientWorkspaceCache,
  exportSettingsJson,
  resetUserSettings,
} from './settingsLogic';

test('parseUserSettings merges stored partial settings with safe defaults and supports export/reset', () => {
  const defaults = parseUserSettings(null);
  assert.equal(defaults.storagePlanGb, 15);
  assert.equal(defaults.language, 'pt-BR');
  assert.equal(defaults.timezone, 'America/Sao_Paulo');
  assert.equal(defaults.density, 'comfortable');
  assert.equal(defaults.privacy.sessionLockOnIdle, true);

  const corrupted = parseUserSettings('{invalid json');
  assert.deepEqual(corrupted, DEFAULT_USER_SETTINGS);

  const partial = parseUserSettings(
    JSON.stringify({
      storagePlanGb: 100,
      language: 'en-US',
      timezone: 'Europe/Lisbon',
      density: 'compact',
      notifications: { emailPriority: false, doNotDisturb: true },
      privacy: { historyRetentionDays: 365, telemetryEnabled: true },
    })
  );
  assert.equal(partial.storagePlanGb, 100);
  assert.equal(partial.language, 'en-US');
  assert.equal(partial.timezone, 'Europe/Lisbon');
  assert.equal(partial.density, 'compact');
  assert.equal(partial.notifications.emailPriority, false);
  assert.equal(partial.notifications.doNotDisturb, true);
  assert.equal(partial.notifications.calendarInvites, true);
  assert.equal(partial.privacy.historyRetentionDays, 365);
  assert.equal(partial.privacy.telemetryEnabled, true);

  const exported = exportSettingsJson(partial);
  assert.deepEqual(parseUserSettings(exported), partial);

  const reset = resetUserSettings('Ana Lima');
  assert.equal(reset.displayName, 'Ana Lima');
  assert.equal(reset.storagePlanGb, 15);
  assert.equal(reset.density, 'comfortable');
});

test('computeWorkspaceStorageStats calculates accurate storage breakdown and percentage by plan', () => {
  const emptyStats = computeWorkspaceStorageStats([], 0, 15);
  assert.equal(emptyStats.totalUsedGb, 0);
  assert.equal(emptyStats.percentUsed, 0);

  const stats15 = computeWorkspaceStorageStats(
    [
      { type: 'doc', sizeBytes: 1024 * 1024 * 1024 },
      { type: 'pdf', sizeBytes: 2 * 1024 * 1024 * 1024 },
      { type: 'image', sizeBytes: 5 * 1024 * 1024 * 1024, trashed: true },
    ],
    10,
    15
  );
  assert.equal(stats15.planGb, 15);
  assert.equal(stats15.categories.length, 4);
  assert.equal(stats15.totalUsedGb, 3.01);
  assert.equal(stats15.percentUsed, 20);

  const stats100 = computeWorkspaceStorageStats(
    [{ type: 'pdf', sizeBytes: 3 * 1024 * 1024 * 1024 }],
    0,
    100
  );
  assert.ok(stats100.percentUsed < stats15.percentUsed);
});

test('clearTransientWorkspaceCache removes transient workspace keys while preserving settings, security, and multi-account data', () => {
  const store = new Map<string, string>([
    [WORKSPACE_SETTINGS_KEY, '{}'],
    ['workspace_nickname', 'Cris'],
    ['workspace_theme', 'dark'],
    ['workspace_security', '{"mfaEnabled":true}'],
    ['workspace_audit_logs', '[{"id":"1"}]'],
    ['workspace_permissions', '[{"id":"p1"}]'],
    ['workspace_active_sessions_v2', '[{"id":"s1"}]'],
    ['workspace_connected_accounts_v1', '[{"id":"acc1"}]'],
    ['workspace_default_account_id_v1', 'acc1'],
    ['workspace_ai_provider_config_v1', '{"mode":"byok"}'],
    ['workspace_byok_google_oauth_v1', '{"enabled":true,"clientId":"123-abc.apps.googleusercontent.com"}'],
    ['workspace_byok_gemini_key_v1', 'AIzaSyTestPreservedKey123456789012345'],
    ['workspace_dock_apps_v1', '["calendar","mail"]'],
    ['workspace_mail_sendas_v1', '{}'],
    ['workspace_tasks_v2', '[]'],
    ['workspace_emails_v2', '[]'],
    ['workspace_search_history_v1', '[]'],
    ['unrelated_key', 'keep'],
  ]);

  const mockStorage = {
    get length() {
      return store.size;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };

  const removedCount = clearTransientWorkspaceCache(mockStorage);
  assert.equal(removedCount, 3);
  for (const key of PRESERVED_WORKSPACE_KEYS) {
    assert.equal(store.has(key), true, `Expected ${key} to be preserved`);
  }
  assert.equal(store.has('unrelated_key'), true);
  assert.equal(store.has('workspace_tasks_v2'), false);
  assert.equal(store.has('workspace_emails_v2'), false);
  assert.equal(store.has('workspace_search_history_v1'), false);
});
