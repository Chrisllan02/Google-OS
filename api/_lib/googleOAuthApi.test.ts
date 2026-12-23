import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  handleGoogleOAuthCallback,
  handleGoogleOAuthDisconnect,
  handleGoogleOAuthStart,
  handleGoogleOAuthTokens,
  type OAuthRepositoryAdapter,
} from './googleOAuthApi.ts';
import { encryptSecret } from './tokenCrypto.ts';
import type { StoredOAuthConnectionRecord, UpsertOAuthConnectionInput } from '../../db/repositories/oauthRepository.ts';

const TEST_ENC_KEY = randomBytes(32).toString('base64');
const TEST_ENV = {
  GOOGLE_OAUTH_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
  GOOGLE_OAUTH_CLIENT_SECRET: 'test-client-secret',
  OAUTH_TOKEN_ENCRYPTION_KEY: TEST_ENC_KEY,
};

const VALID_HEADERS = {
  host: 'localhost:5173',
  origin: 'http://localhost:5173',
  'x-requested-with': 'GoogleOS',
  authorization: 'Bearer valid-firebase-jwt',
};

const mockVerifyOk = async () => ({
  uid: 'chris-uid-1',
  email: 'chris@pessoal.com',
  emailVerified: true,
});

function createInMemoryOAuthRepo() {
  const store = new Map<string, StoredOAuthConnectionRecord>();
  const statusUpdates: Array<{ uid: string; acc: string; status: string }> = [];

  const repo: OAuthRepositoryAdapter = {
    async upsertConnection(input: UpsertOAuthConnectionInput) {
      const email = input.email.trim().toLowerCase();
      const key = `${input.ownerUid}::${email}`;
      store.set(key, {
        id: key,
        ownerUid: input.ownerUid,
        accountId: key,
        publicAccountId: email,
        provider: input.provider || 'google',
        email,
        displayName: input.displayName || email,
        avatarUrl: input.avatarUrl,
        color: input.color || '#4285F4',
        scopes: input.scopes,
        refreshTokenCiphertext: input.refreshTokenCiphertext,
        iv: input.iv,
        authTag: input.authTag,
        keyVersion: input.keyVersion ?? 1,
        accessTokenExpiresAtMs: input.accessTokenExpiresAtMs ?? null,
        status: 'connected',
        lastRefreshedAtMs: Date.now(),
        lastError: null,
      });
      return { accountId: email, email };
    },
    async listConnections(ownerUid, accountId) {
      return Array.from(store.values()).filter(
        (row) => row.ownerUid === ownerUid && (!accountId || row.publicAccountId === accountId),
      );
    },
    async updateStatus(ownerUid, publicAccountId, patch) {
      statusUpdates.push({ uid: ownerUid, acc: publicAccountId, status: patch.status });
      const key = `${ownerUid}::${publicAccountId.toLowerCase()}`;
      const existing = store.get(key);
      if (existing) {
        existing.status = patch.status;
        existing.lastError = patch.lastError ?? null;
      }
    },
    async deleteConnection(ownerUid, publicAccountId) {
      return store.delete(`${ownerUid}::${publicAccountId.toLowerCase()}`);
    },
  };

  return { repo, store, statusUpdates };
}

test('handleGoogleOAuthStart degrades gracefully with 503 when server secrets or Neon are missing', async () => {
  const res = await handleGoogleOAuthStart(
    { method: 'POST', headers: VALID_HEADERS, ip: '10.1.0.1' },
    { verifyToken: mockVerifyOk, env: {}, repo: null },
  );
  assert.equal(res.status, 503);
  assert.equal(res.body?.configured, false);
  assert.equal(res.body?.mode, 'client-popup');
});

test('full OAuth flow (start -> callback -> multi-account refresh -> disconnect) encrypts tokens and isolates failures', async () => {
  const { repo, store, statusUpdates } = createInMemoryOAuthRepo();
  const now = 1_800_000_000_000;

  const connectOneAccount = async (email: string, refreshToken: string, accessToken: string) => {
    const startRes = await handleGoogleOAuthStart(
      { method: 'POST', headers: VALID_HEADERS, body: { loginHint: email }, ip: '10.1.0.2' },
      { verifyToken: mockVerifyOk, env: TEST_ENV, repo, nowMs: () => now },
    );
    assert.equal(startRes.status, 200);
    const authUrl = String(startRes.body?.authUrl || '');
    assert.ok(authUrl.includes('access_type=offline'));
    assert.ok(authUrl.includes('code_challenge_method=S256'));

    const setCookie = String(startRes.headers?.['Set-Cookie'] || '');
    assert.ok(setCookie.includes('HttpOnly'));
    const cookiePair = setCookie.split(';')[0];
    const parsedAuthUrl = new URL(authUrl);
    const state = parsedAuthUrl.searchParams.get('state') || '';

    const mockFetch: typeof fetch = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes('oauth2.googleapis.com/token')) {
        return new Response(
          JSON.stringify({
            access_token: accessToken,
            refresh_token: refreshToken,
            expires_in: 3600,
            scope: 'openid email profile',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (u.includes('userinfo')) {
        return new Response(
          JSON.stringify({ email, name: `Nome ${email}`, picture: 'https://lh3.googleusercontent.com/pic' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const cbRes = await handleGoogleOAuthCallback(
      {
        method: 'GET',
        url: `/api/auth/google/callback?code=auth-code-123&state=${encodeURIComponent(state)}`,
        headers: { host: 'localhost:5173', cookie: cookiePair },
        ip: '10.1.0.2',
      },
      { env: TEST_ENV, repo, fetchImpl: mockFetch, nowMs: () => now + 5_000 },
    );

    assert.equal(cbRes.status, 200);
    assert.ok(cbRes.html?.includes('google-os-oauth-complete'));
    // Refresh token must NEVER be sent to the browser HTML
    assert.equal(cbRes.html?.includes(refreshToken), false);
    // Stored refresh token must be ciphertext, never plaintext
    const stored = store.get(`chris-uid-1::${email}`);
    assert.ok(stored);
    assert.notEqual(stored.refreshTokenCiphertext, refreshToken);
  };

  // Connect 3 distinct Google accounts (simulating Chris's 3 jobs)
  await connectOneAccount('conta1@empresa-a.com', '1//rt-conta-1', 'ya29.init-1');
  await connectOneAccount('conta2@empresa-b.com', '1//rt-conta-2', 'ya29.init-2');
  await connectOneAccount('conta3@pessoal.com', '1//rt-conta-3', 'ya29.init-3');
  assert.equal(store.size, 3);

  // Silent refresh after F5: account 2 is revoked (invalid_grant), accounts 1 and 3 must still succeed
  const refreshFetch: typeof fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const bodyText = String(init?.body || '');
    if (bodyText.includes('1%2F%2Frt-conta-2')) {
      return new Response(JSON.stringify({ error: 'invalid_grant' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const suffix = bodyText.includes('rt-conta-1') ? '1' : '3';
    return new Response(
      JSON.stringify({ access_token: `ya29.fresh-${suffix}`, expires_in: 3599 }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  const tokenRes = await handleGoogleOAuthTokens(
    { method: 'POST', headers: VALID_HEADERS, body: {}, ip: '10.1.0.3' },
    { verifyToken: mockVerifyOk, env: TEST_ENV, repo, fetchImpl: refreshFetch, nowMs: () => now + 60_000 },
  );

  assert.equal(tokenRes.status, 200);
  const accounts = (tokenRes.body?.accounts || []) as Array<{
    accountId: string;
    status: string;
    accessToken: string | null;
  }>;
  assert.equal(accounts.length, 3);
  const acc1 = accounts.find((a) => a.accountId === 'conta1@empresa-a.com');
  const acc2 = accounts.find((a) => a.accountId === 'conta2@empresa-b.com');
  const acc3 = accounts.find((a) => a.accountId === 'conta3@pessoal.com');
  assert.equal(acc1?.status, 'connected');
  assert.equal(acc1?.accessToken, 'ya29.fresh-1');
  assert.equal(acc2?.status, 'needs_reconnect');
  assert.equal(acc2?.accessToken, null);
  assert.equal(acc3?.status, 'connected');
  assert.equal(acc3?.accessToken, 'ya29.fresh-3');
  assert.ok(statusUpdates.some((u) => u.acc === 'conta2@empresa-b.com' && u.status === 'needs_reconnect'));

  // Disconnect account 2
  let revokedTokenSent = false;
  const revokeFetch: typeof fetch = (async (url: string | URL | Request) => {
    if (String(url).includes('oauth2.googleapis.com/revoke')) revokedTokenSent = true;
    return new Response('', { status: 200 });
  }) as typeof fetch;

  const discRes = await handleGoogleOAuthDisconnect(
    {
      method: 'DELETE',
      url: '/api/auth/google/disconnect',
      body: { accountId: 'conta2@empresa-b.com' },
      headers: VALID_HEADERS,
      ip: '10.1.0.4',
    },
    { verifyToken: mockVerifyOk, env: TEST_ENV, repo, fetchImpl: revokeFetch },
  );
  assert.equal(discRes.status, 200);
  assert.equal(discRes.body?.deleted, true);
  assert.equal(revokedTokenSent, true);
  assert.equal(store.size, 2);
});

test('handleGoogleOAuthCallback rejects missing PKCE cookie or tampered state', async () => {
  const { repo } = createInMemoryOAuthRepo();
  const res = await handleGoogleOAuthCallback(
    {
      method: 'GET',
      url: '/api/auth/google/callback?code=abc&state=forged.signature',
      headers: { host: 'localhost:5173' },
      ip: '10.1.0.5',
    },
    { env: TEST_ENV, repo },
  );
  assert.equal(res.status, 400);
});

test('handleGoogleOAuthStart rejects malformed Host headers (open redirect / host injection defense)', async () => {
  const { repo } = createInMemoryOAuthRepo();
  const res = await handleGoogleOAuthStart(
    {
      method: 'POST',
      headers: {
        host: 'evil.com/phish?x=1',
        'x-requested-with': 'GoogleOS',
        authorization: 'Bearer valid-firebase-jwt',
      },
      body: { returnTo: '/' },
      ip: '10.1.0.6',
    },
    { verifyToken: mockVerifyOk, env: TEST_ENV, repo },
  );
  assert.equal(res.status, 400);
});

test('handleGoogleOAuthDisconnect enforces auth and per-user rate limit', async () => {
  const { repo } = createInMemoryOAuthRepo();

  const unauthRes = await handleGoogleOAuthDisconnect(
    {
      method: 'DELETE',
      url: '/api/auth/google/disconnect',
      body: { accountId: 'conta@empresa.com' },
      headers: {
        host: 'localhost:5173',
        origin: 'http://localhost:5173',
        'x-requested-with': 'GoogleOS',
      },
      ip: '10.1.0.7',
    },
    { env: TEST_ENV, repo },
  );
  assert.equal(unauthRes.status, 401);

  const uniqueUidVerify = async () => ({
    uid: 'uid-disconnect-burst-test',
    email: 'burst@empresa.com',
    emailVerified: true,
  });

  let sawRateLimit = false;
  for (let i = 0; i < 45; i++) {
    const res = await handleGoogleOAuthDisconnect(
      {
        method: 'DELETE',
        url: '/api/auth/google/disconnect',
        body: { accountId: 'naoexiste@empresa.com' },
        headers: VALID_HEADERS,
        ip: `10.99.0.${(i % 20) + 1}`,
      },
      { verifyToken: uniqueUidVerify, env: TEST_ENV, repo },
    );
    if (res.status === 429) {
      sawRateLimit = true;
      break;
    }
  }
  assert.equal(sawRateLimit, true);
});

test('each request consumes a single per-user rate-limit slot (30 per minute)', async () => {
  const { repo } = createInMemoryOAuthRepo();
  const verify = async () => ({ uid: 'uid-single-slot', email: 'slot@empresa.com', emailVerified: true });
  const statuses: number[] = [];
  for (let i = 0; i < 31; i++) {
    const res = await handleGoogleOAuthStart(
      { method: 'POST', headers: VALID_HEADERS, ip: '10.2.0.1' },
      { verifyToken: verify, env: TEST_ENV, repo },
    );
    statuses.push(res.status);
  }
  assert.deepEqual([...new Set(statuses.slice(0, 30))], [200]);
  assert.equal(statuses[30], 429);
});

test('invalid_client on refresh is a server problem and does not mark the account needs_reconnect', async () => {
  const { repo, statusUpdates } = createInMemoryOAuthRepo();
  const encrypted = encryptSecret('1//rt', TEST_ENC_KEY, 'uid-cfg::google::a@empresa.com', 1);
  await repo.upsertConnection({
    ownerUid: 'uid-cfg',
    ownerEmail: 'a@empresa.com',
    email: 'a@empresa.com',
    scopes: [],
    refreshTokenCiphertext: encrypted.ciphertext,
    iv: encrypted.iv,
    authTag: encrypted.authTag,
    keyVersion: 1,
  });
  const res = await handleGoogleOAuthTokens(
    { method: 'POST', headers: VALID_HEADERS, body: {}, ip: '10.2.0.2' },
    {
      verifyToken: async () => ({ uid: 'uid-cfg', email: 'a@empresa.com', emailVerified: true }),
      env: TEST_ENV,
      repo,
      fetchImpl: (async () =>
        new Response(JSON.stringify({ error: 'invalid_client' }), { status: 401 })) as typeof fetch,
    },
  );
  const accounts = res.body?.accounts as Array<{ status: string }>;
  assert.equal(accounts[0].status, 'error');
  assert.deepEqual(statusUpdates.map((u) => u.status), ['connected']);
});
