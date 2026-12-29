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

test('handleGoogleOAuthTokens persists rotated refresh_token and coalesces concurrent refreshes', async () => {
  const { repo, store } = createInMemoryOAuthRepo();
  const encrypted = encryptSecret('1//rt-initial', TEST_ENC_KEY, 'uid-rot::google::rot@empresa.com', 1);
  await repo.upsertConnection({
    ownerUid: 'uid-rot',
    ownerEmail: 'rot@empresa.com',
    email: 'rot@empresa.com',
    scopes: ['openid', 'email'],
    refreshTokenCiphertext: encrypted.ciphertext,
    iv: encrypted.iv,
    authTag: encrypted.authTag,
    keyVersion: 1,
  });
  const initialCiphertext = store.get('uid-rot::rot@empresa.com')?.refreshTokenCiphertext;

  let upstreamCalls = 0;
  const fetchImpl: typeof fetch = (async () => {
    upstreamCalls += 1;
    await new Promise((resolve) => setTimeout(resolve, 25));
    return new Response(
      JSON.stringify({
        access_token: 'ya29.rotated-access',
        refresh_token: '1//rt-rotated-new',
        expires_in: 3599,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  const verify = async () => ({ uid: 'uid-rot', email: 'rot@empresa.com', emailVerified: true });
  const [res1, res2] = await Promise.all([
    handleGoogleOAuthTokens(
      { method: 'POST', headers: VALID_HEADERS, body: {}, ip: '10.2.0.3' },
      { verifyToken: verify, env: TEST_ENV, repo, fetchImpl },
    ),
    handleGoogleOAuthTokens(
      { method: 'POST', headers: VALID_HEADERS, body: {}, ip: '10.2.0.4' },
      { verifyToken: verify, env: TEST_ENV, repo, fetchImpl },
    ),
  ]);

  assert.equal(res1.status, 200);
  assert.equal(res2.status, 200);
  assert.equal(upstreamCalls, 1, 'Concurrent refreshes for the same account must share a single Google token request');
  const updatedCiphertext = store.get('uid-rot::rot@empresa.com')?.refreshTokenCiphertext;
  assert.ok(updatedCiphertext);
  assert.notEqual(updatedCiphertext, initialCiphertext, 'Rotated refresh_token must be encrypted and persisted');
});

test('handleGoogleOAuthStart uses prompt=consent when loginHint is provided to avoid redundant account picker', async () => {
  const { repo } = createInMemoryOAuthRepo();
  const withHint = await handleGoogleOAuthStart(
    { method: 'POST', headers: VALID_HEADERS, body: { loginHint: 'user@empresa.com' }, ip: '10.2.0.5' },
    { verifyToken: mockVerifyOk, env: TEST_ENV, repo },
  );
  assert.equal(withHint.status, 200);
  const hintUrl = new URL(String(withHint.body?.authUrl || ''));
  assert.equal(hintUrl.searchParams.get('prompt'), 'consent');
  assert.equal(hintUrl.searchParams.get('login_hint'), 'user@empresa.com');

  const withoutHint = await handleGoogleOAuthStart(
    { method: 'POST', headers: VALID_HEADERS, body: {}, ip: '10.2.0.6' },
    { verifyToken: mockVerifyOk, env: TEST_ENV, repo },
  );
  assert.equal(withoutHint.status, 200);
  const noHintUrl = new URL(String(withoutHint.body?.authUrl || ''));
  assert.equal(noHintUrl.searchParams.get('prompt'), 'consent select_account');
});

test('concurrent OAuth popups use isolated per-flow PKCE cookies and never collide', async () => {
  const { repo } = createInMemoryOAuthRepo();
  const now = 1_800_100_000_000;

  const startA = await handleGoogleOAuthStart(
    { method: 'POST', headers: VALID_HEADERS, body: { loginHint: 'a@empresa.com' }, ip: '10.2.0.10' },
    { verifyToken: mockVerifyOk, env: TEST_ENV, repo, nowMs: () => now },
  );
  const startB = await handleGoogleOAuthStart(
    { method: 'POST', headers: VALID_HEADERS, body: { loginHint: 'b@empresa.com' }, ip: '10.2.0.10' },
    { verifyToken: mockVerifyOk, env: TEST_ENV, repo, nowMs: () => now + 10 },
  );

  assert.equal(startA.status, 200);
  assert.equal(startB.status, 200);
  const cookieA = String(startA.headers?.['Set-Cookie'] || '').split(';')[0];
  const cookieB = String(startB.headers?.['Set-Cookie'] || '').split(';')[0];
  const nameA = cookieA.split('=')[0];
  const nameB = cookieB.split('=')[0];
  assert.match(nameA, /^google_os_oauth_tx_[A-Za-z0-9_-]+$/);
  assert.match(nameB, /^google_os_oauth_tx_[A-Za-z0-9_-]+$/);
  assert.notEqual(nameA, nameB, 'Each OAuth start must receive its own isolated PKCE cookie');

  const stateA = new URL(String(startA.body?.authUrl || '')).searchParams.get('state') || '';
  const stateB = new URL(String(startB.body?.authUrl || '')).searchParams.get('state') || '';

  const makeMockFetch = (email: string): typeof fetch =>
    (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes('oauth2.googleapis.com/token')) {
        return new Response(
          JSON.stringify({ access_token: `ya29.${email}`, refresh_token: `1//rt-${email}`, expires_in: 3600 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({ email, name: email }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

  // Browser sends both cookies simultaneously; callback B finishes before callback A.
  const combinedCookies = `${cookieA}; ${cookieB}`;
  const cbB = await handleGoogleOAuthCallback(
    {
      method: 'GET',
      url: `/api/auth/google/callback?code=code-b&state=${encodeURIComponent(stateB)}`,
      headers: { host: 'localhost:5173', cookie: combinedCookies },
      ip: '10.2.0.10',
    },
    { env: TEST_ENV, repo, fetchImpl: makeMockFetch('b@empresa.com'), nowMs: () => now + 5_000 },
  );
  const cbA = await handleGoogleOAuthCallback(
    {
      method: 'GET',
      url: `/api/auth/google/callback?code=code-a&state=${encodeURIComponent(stateA)}`,
      headers: { host: 'localhost:5173', cookie: combinedCookies },
      ip: '10.2.0.10',
    },
    { env: TEST_ENV, repo, fetchImpl: makeMockFetch('a@empresa.com'), nowMs: () => now + 6_000 },
  );

  assert.equal(cbB.status, 200);
  assert.equal(cbA.status, 200);
  assert.ok(cbA.html?.includes('google-os-oauth-popup-v1'), 'Callback HTML should include BroadcastChannel fallback');
});

test('HTTPS requests set SameSite=None; Secure; Partitioned cookies while localhost HTTP uses SameSite=Lax', async () => {
  const { repo } = createInMemoryOAuthRepo();
  const httpsRes = await handleGoogleOAuthStart(
    {
      method: 'POST',
      headers: {
        host: 'googleos.example.com',
        origin: 'https://googleos.example.com',
        'x-forwarded-proto': 'https',
        'x-requested-with': 'GoogleOS',
        authorization: 'Bearer valid-firebase-jwt',
      },
      body: { loginHint: 'pessoal@gmail.com' },
      ip: '10.2.0.11',
    },
    { verifyToken: mockVerifyOk, env: TEST_ENV, repo },
  );
  assert.equal(httpsRes.status, 200);
  const httpsCookie = String(httpsRes.headers?.['Set-Cookie'] || '');
  assert.ok(httpsCookie.includes('SameSite=None'));
  assert.ok(httpsCookie.includes('Secure'));
  assert.ok(httpsCookie.includes('Partitioned'));

  // Gmail consumer login hint should omit Workspace-only Chat/Directory scopes
  const scopeStr = new URL(String(httpsRes.body?.authUrl || '')).searchParams.get('scope') || '';
  assert.equal(scopeStr.includes('chat.spaces'), false);
  assert.equal(scopeStr.includes('directory.readonly'), false);

  const httpRes = await handleGoogleOAuthStart(
    { method: 'POST', headers: VALID_HEADERS, body: { loginHint: 'work@empresa.com' }, ip: '10.2.0.12' },
    { verifyToken: mockVerifyOk, env: TEST_ENV, repo },
  );
  assert.equal(httpRes.status, 200);
  const httpCookie = String(httpRes.headers?.['Set-Cookie'] || '');
  assert.ok(httpCookie.includes('SameSite=Lax'));
  const corpScopeStr = new URL(String(httpRes.body?.authUrl || '')).searchParams.get('scope') || '';
  assert.ok(corpScopeStr.includes('chat.spaces'));
});

test('callback without refresh_token warns when no vault row exists and preserves persistence when vault row exists', async () => {
  const { repo } = createInMemoryOAuthRepo();
  const now = 1_800_200_000_000;

  const runCallback = async (email: string, withRefreshToken: boolean) => {
    const startRes = await handleGoogleOAuthStart(
      { method: 'POST', headers: VALID_HEADERS, body: { loginHint: email }, ip: '10.2.0.13' },
      { verifyToken: mockVerifyOk, env: TEST_ENV, repo, nowMs: () => now },
    );
    const cookiePair = String(startRes.headers?.['Set-Cookie'] || '').split(';')[0];
    const state = new URL(String(startRes.body?.authUrl || '')).searchParams.get('state') || '';
    const mockFetch: typeof fetch = (async (url: string | URL | Request) => {
      if (String(url).includes('oauth2.googleapis.com/token')) {
        return new Response(
          JSON.stringify({
            access_token: 'ya29.temp-token',
            ...(withRefreshToken ? { refresh_token: '1//rt-saved' } : {}),
            expires_in: 3600,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ email, name: 'Test User' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    return handleGoogleOAuthCallback(
      {
        method: 'GET',
        url: `/api/auth/google/callback?code=code-1&state=${encodeURIComponent(state)}`,
        headers: { host: 'localhost:5173', cookie: cookiePair },
        ip: '10.2.0.13',
      },
      { env: TEST_ENV, repo, fetchImpl: mockFetch, nowMs: () => now + 2_000 },
    );
  };

  // First connect without refresh_token -> persistent: false + warning
  const firstRes = await runCallback('norefresh@empresa.com', false);
  assert.equal(firstRes.status, 200);
  assert.ok(firstRes.html?.includes('"persistent":false'));
  assert.ok(firstRes.html?.includes('"warning":'));

  // Connect with refresh_token -> stored in vault
  const secondRes = await runCallback('saved@empresa.com', true);
  assert.equal(secondRes.status, 200);
  assert.ok(secondRes.html?.includes('"persistent":true'));

  // Reconnect same account without a new refresh_token -> existing vault row preserves persistent: true
  const thirdRes = await runCallback('saved@empresa.com', false);
  assert.equal(thirdRes.status, 200);
  assert.ok(thirdRes.html?.includes('"persistent":true'));
});

test('GET /api/auth/google/token returns capability probe without requiring auth or leaking secrets', async () => {
  const { repo } = createInMemoryOAuthRepo();
  const baseHeaders = {
    host: 'localhost:5173',
    origin: 'http://localhost:5173',
    'x-requested-with': 'GoogleOS',
  };

  const configuredRes = await handleGoogleOAuthTokens(
    { method: 'GET', headers: baseHeaders, ip: '10.2.0.20' },
    { env: TEST_ENV, repo },
  );
  assert.equal(configuredRes.status, 200);
  assert.deepEqual(configuredRes.body, { configured: true, mode: 'neon-oauth' });

  const unconfiguredRes = await handleGoogleOAuthTokens(
    { method: 'GET', headers: baseHeaders, ip: '10.2.0.21' },
    { env: {}, repo: null },
  );
  assert.equal(unconfiguredRes.status, 200);
  assert.deepEqual(unconfiguredRes.body, { configured: false, mode: 'client-popup' });
});


