import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BYOK_GEMINI_KEY_STORAGE_KEY,
  clearByokGeminiKey,
  loadByokGeminiKey,
  maskApiKey,
  parseGoogleOAuthCredentialsJson,
  parseStoredByokGoogleOAuthConfig,
  saveByokGeminiKey,
  validateGeminiApiKey,
  validateGoogleOAuthClientId,
  type KeyStorageLike,
} from './byokConfig';

function createMemoryStorage(): KeyStorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('validateGoogleOAuthClientId accepts official Google Cloud Client IDs and rejects invalid values', () => {
  const validId = '123456789012-abc123def456ghi789jkl.apps.googleusercontent.com';
  assert.deepEqual(validateGoogleOAuthClientId(`  ${validId}  `), {
    valid: true,
    normalized: validId,
  });
  assert.equal(validateGoogleOAuthClientId('').valid, false);
  assert.equal(validateGoogleOAuthClientId('my-random-client-id').valid, false);
  assert.equal(validateGoogleOAuthClientId('javascript:alert(1).apps.googleusercontent.com').valid, false);
});

test('parseGoogleOAuthCredentialsJson parses web JSON, strips client_secret, and detects missing origin', () => {
  const validId = '987654321098-xyz987uvw654rst321.apps.googleusercontent.com';
  const rawJson = JSON.stringify({
    web: {
      client_id: validId,
      project_id: 'meu-projeto-workspace',
      client_secret: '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re',
      javascript_origins: ['https://meu-dominio.com.br'],
    },
  });

  const result = parseGoogleOAuthCredentialsJson(rawJson, 'http://localhost:5173');
  assert.equal(result.valid, true);
  assert.equal(result.clientId, validId);
  assert.equal(result.projectId, 'meu-projeto-workspace');
  assert.equal(result.credentialType, 'web');
  assert.equal(result.discardedSecret, true);
  assert.equal('client_secret' in result, false);
  assert.equal(result.warnings.length, 2);
  assert.match(result.warnings[0], /http:\/\/localhost:5173/);
  assert.match(result.warnings[1], /client_secret/);

  const matchedOrigin = parseGoogleOAuthCredentialsJson(rawJson, 'https://meu-dominio.com.br/');
  assert.equal(matchedOrigin.valid, true);
  assert.equal(matchedOrigin.warnings.length, 1);

  const installedJson = JSON.stringify({
    installed: {
      client_id: validId,
      project_id: 'desktop-proj',
    },
  });
  const installedRes = parseGoogleOAuthCredentialsJson(installedJson, 'http://localhost:5173');
  assert.equal(installedRes.valid, true);
  assert.equal(installedRes.credentialType, 'installed');
  assert.match(installedRes.warnings[0], /Aplicativo da Web/);

  const manualRes = parseGoogleOAuthCredentialsJson(validId);
  assert.equal(manualRes.valid, true);
  assert.equal(manualRes.credentialType, 'manual');
  assert.equal(manualRes.warnings.length, 0);

  assert.equal(parseGoogleOAuthCredentialsJson('{invalid json').valid, false);
});

test('parseStoredByokGoogleOAuthConfig rejects malformed entries cleanly', () => {
  const validId = '123456789012-abc123def456ghi789jkl.apps.googleusercontent.com';
  const parsed = parseStoredByokGoogleOAuthConfig(
    JSON.stringify({ enabled: true, clientId: validId, projectId: 'proj-1', credentialType: 'web' }),
  );
  assert.equal(parsed.enabled, true);
  assert.equal(parsed.clientId, validId);
  assert.equal(parsed.projectId, 'proj-1');

  const broken = parseStoredByokGoogleOAuthConfig(JSON.stringify({ enabled: true, clientId: 'invalid' }));
  assert.equal(broken.enabled, false);
  assert.equal(broken.clientId, '');
});

test('Gemini BYOK key validation, masking, and local vs session storage isolation work properly', () => {
  const sampleKey = 'AIzaSyD1234567890abcdefghijklmnopQRSTUV';
  assert.equal(validateGeminiApiKey(sampleKey).valid, true);
  assert.equal(validateGeminiApiKey('sk-openai-key').valid, false);
  assert.equal(validateGeminiApiKey('AIzaSy with spaces 12345678901234567890').valid, false);
  assert.equal(maskApiKey(sampleKey), 'AIzaSy••••••STUV');

  const localStore = createMemoryStorage();
  const sessionStore = createMemoryStorage();

  // Session-only save must NOT touch localStorage
  saveByokGeminiKey(sampleKey, false, localStore, sessionStore);
  assert.equal(localStore.map.has(BYOK_GEMINI_KEY_STORAGE_KEY), false);
  assert.equal(sessionStore.map.get(BYOK_GEMINI_KEY_STORAGE_KEY), sampleKey);
  assert.deepEqual(loadByokGeminiKey(localStore, sessionStore), { key: sampleKey, persisted: false });

  // Persistent save moves key to localStorage and removes sessionStorage copy
  saveByokGeminiKey(sampleKey, true, localStore, sessionStore);
  assert.equal(sessionStore.map.has(BYOK_GEMINI_KEY_STORAGE_KEY), false);
  assert.equal(localStore.map.get(BYOK_GEMINI_KEY_STORAGE_KEY), sampleKey);
  assert.deepEqual(loadByokGeminiKey(localStore, sessionStore), { key: sampleKey, persisted: true });

  // Clear wipes both storages
  clearByokGeminiKey(localStore, sessionStore);
  assert.deepEqual(loadByokGeminiKey(localStore, sessionStore), { key: '', persisted: true });
});
