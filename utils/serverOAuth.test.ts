import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAuthOwner,
  auth,
  ensureFreshWorkspaceTokens,
  formatGoogleAuthError,
  getAccountSessionPersistence,
  getConnectedAccountIds,
  getRefreshBackoffForTests,
  getWorkspaceAccessToken,
  handleWorkspaceUnauthorized,
  hydratePersistentGoogleTokens,
  initAuthSyncChannelForTests,
  requestTokensFromSiblingTabsForTests,
  resetTabSessionTokensForTests,
  setAccountTokenForTests,
  subscribeTokenExpiry,
} from './firebase';
import { confirmAccountRemoval, loadStoredAccounts, markAccountRemoved } from './accountsStore';
import {
  fetchPersistentGoogleTokens,
  isServerOAuthAvailable,
  probeServerOAuthAvailability,
  resetServerOAuthAvailabilityForTests,
  startServerGoogleOAuthPopup,
} from './serverOAuth';
import { getWorkspaceScopesForAccount, isConsumerGoogleEmail, WORKSPACE_SCOPES } from './workspaceScopes';
import { requestByokGoogleAccessToken } from './googleGisOAuth';

test('isServerOAuthAvailable defaults to false so multi-account popup opens synchronously without waiting on network', () => {
  resetServerOAuthAvailabilityForTests();
  assert.equal(isServerOAuthAvailable(), false);
});

test('fetchPersistentGoogleTokens keeps server OAuth unavailable on 503/404 and activates only on 200 configured:true', async () => {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  const originalCurrentUserDescriptor = Object.getOwnPropertyDescriptor(auth, 'currentUser');

  try {
    resetServerOAuthAvailabilityForTests();
    (globalThis as Record<string, unknown>).window = {};
    Object.defineProperty(auth, 'currentUser', {
      configurable: true,
      get: () => ({
        uid: 'uid_test_1',
        email: 'chris@gmail.com',
        getIdToken: async () => 'fake-id-token',
      }),
    });

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ configured: false }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    const res503 = await fetchPersistentGoogleTokens();
    assert.equal(res503.configured, false);
    assert.equal(isServerOAuthAvailable(), false);

    resetServerOAuthAvailabilityForTests();
    globalThis.fetch = (async () =>
      new Response('Not Found', { status: 404 })) as typeof fetch;

    const res404 = await fetchPersistentGoogleTokens();
    assert.equal(res404.configured, false);
    assert.equal(isServerOAuthAvailable(), false);

    resetServerOAuthAvailabilityForTests();
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          configured: true,
          accounts: [
            {
              accountId: 'chris@gmail.com',
              email: 'chris@gmail.com',
              name: 'Chris',
              status: 'connected',
              accessToken: 'tok_123',
              expiresIn: 3300,
            },
          ],
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )) as typeof fetch;

    const res200 = await fetchPersistentGoogleTokens();
    assert.equal(res200.configured, true);
    assert.equal(res200.accounts.length, 1);
    assert.equal(isServerOAuthAvailable(), true);
  } finally {
    resetServerOAuthAvailabilityForTests();
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      globalThis.window = originalWindow;
    }
    if (originalCurrentUserDescriptor) {
      Object.defineProperty(auth, 'currentUser', originalCurrentUserDescriptor);
    } else {
      delete (auth as unknown as Record<string, unknown>).currentUser;
    }
  }
});

async function withBrowserStubs(
  windowStub: Record<string, unknown>,
  fetchStub: typeof fetch,
  getIdToken: (forceRefresh?: boolean) => Promise<string>,
  run: () => Promise<void>,
): Promise<void> {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  try {
    resetServerOAuthAvailabilityForTests();
    (globalThis as Record<string, unknown>).window = windowStub;
    globalThis.fetch = fetchStub;
    Object.defineProperty(auth, 'currentUser', {
      configurable: true,
      get: () => ({ uid: 'uid_test_2', email: 'chris@gmail.com', getIdToken }),
    });
    await run();
  } finally {
    resetTabSessionTokensForTests();
    resetServerOAuthAvailabilityForTests();
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else globalThis.window = originalWindow;
    delete (auth as unknown as Record<string, unknown>).currentUser;
  }
}

test('the OAuth popup is opened before any await and navigated once the server returns the URL', async () => {
  const events: string[] = [];
  const popup = {
    closed: false,
    close: () => void (popup.closed = true),
    location: {
      set href(url: string) {
        events.push(`navigate ${url}`);
        popup.closed = true;
      },
    },
  };
  await withBrowserStubs(
    {
      open: (url: string) => (events.push(`open ${url}`), popup),
      addEventListener: () => {},
      removeEventListener: () => {},
      location: { origin: 'http://localhost' },
    },
    (async () => {
      events.push('fetch');
      return new Response(JSON.stringify({ configured: true, authUrl: 'https://accounts.google.com/x' }));
    }) as typeof fetch,
    async () => (events.push('token'), 'id-token'),
    async () => {
      const pending = startServerGoogleOAuthPopup();
      assert.equal(events[0], 'open ');
      const result = await pending;
      assert.equal(result.cancelled, true);
      assert.deepEqual(events, ['open ', 'token', 'fetch', 'navigate https://accounts.google.com/x']);
    },
  );
});

test('a transient 500 keeps server OAuth available', async () => {
  let status = 200;
  await withBrowserStubs(
    {},
    (async () => new Response(JSON.stringify({ configured: true, accounts: [] }), { status })) as typeof fetch,
    async () => 'id-token',
    async () => {
      await fetchPersistentGoogleTokens();
      status = 500;
      await fetchPersistentGoogleTokens();
      assert.equal(isServerOAuthAvailable(), true);
    },
  );
});

test('an account removed on this device is not resurrected by the server vault', async () => {
  const data = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
  const revoked: string[] = [];
  const account = (email: string) => ({
    accountId: email,
    email,
    name: email,
    status: 'connected',
    accessToken: `tok-${email}`,
    expiresIn: 3300,
  });
  await withBrowserStubs(
    { localStorage },
    (async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        revoked.push(JSON.parse(String(init.body)).accountId);
        return new Response('{}');
      }
      return new Response(
        JSON.stringify({ configured: true, accounts: [account('fica@gmail.com'), account('saiu@gmail.com')] }),
      );
    }) as typeof fetch,
    async () => 'id-token',
    async () => {
      markAccountRemoved('saiu@gmail.com');
      assert.equal(await hydratePersistentGoogleTokens(), 1);
      await new Promise((resolve) => setTimeout(resolve, 0));
      assert.deepEqual(revoked, ['saiu@gmail.com']);
      // Confirmed by the server: a later hydration only skips it, even if it was reconnected elsewhere.
      assert.equal(await hydratePersistentGoogleTokens(), 1);
      assert.deepEqual(loadStoredAccounts().map((a) => a.id), ['fica@gmail.com']);
      await new Promise((resolve) => setTimeout(resolve, 0));
      assert.deepEqual(revoked, ['saiu@gmail.com']);
    },
  );
});

test('an unconfirmed removal retries the disconnect and a confirmed one never does', async () => {
  const data = new Map<string, string>([['workspace_removed_accounts_v1', JSON.stringify(['antiga@gmail.com'])]]);
  const localStorage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
  const revoked: string[] = [];
  await withBrowserStubs(
    { localStorage },
    (async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        revoked.push(JSON.parse(String(init.body)).accountId);
        return new Response('{}', { status: 500 });
      }
      const accounts = ['antiga@gmail.com', 'confirmada@gmail.com'].map((email) => ({ accountId: email, email }));
      return new Response(JSON.stringify({ configured: true, accounts }));
    }) as typeof fetch,
    async () => 'id-token',
    async () => {
      markAccountRemoved('confirmada@gmail.com');
      confirmAccountRemoval('confirmada@gmail.com');
      for (let i = 0; i < 2; i++) {
        await hydratePersistentGoogleTokens();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      assert.deepEqual(revoked, ['antiga@gmail.com', 'antiga@gmail.com']);
    },
  );
});

test('tokens of a Firebase user are discarded when the user changes, pure BYOK tokens are kept', async () => {
  const memory = () => {
    const data = new Map<string, string>();
    return {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
    };
  };
  await withBrowserStubs(
    { localStorage: memory(), sessionStorage: memory() },
    (async () => new Response('{}')) as typeof fetch,
    async () => 'id-token',
    async () => {
      setAccountTokenForTests('byok@gmail.com', 'tok');
      applyAuthOwner(null);
      assert.deepEqual(getConnectedAccountIds(), ['byok@gmail.com']);

      applyAuthOwner('uid-a');
      applyAuthOwner(null);
      assert.deepEqual(getConnectedAccountIds(), []);

      applyAuthOwner('uid-a');
      setAccountTokenForTests('a@gmail.com', 'tok-a');
      applyAuthOwner('uid-b');
      assert.deepEqual(getConnectedAccountIds(), []);
    },
  );
});

test('formatGoogleAuthError explica chave do Firebase inválida ou expirada', () => {
  for (const code of [
    'auth/api-key-not-valid.-please-pass-a-valid-api-key.',
    'auth/invalid-api-key',
    'auth/api-key-expired.-please-renew-the-api-key.',
  ]) {
    assert.match(formatGoogleAuthError({ code }), /VITE_FIREBASE_API_KEY/);
    assert.match(formatGoogleAuthError(new Error(`Firebase: Error (${code}).`)), /VITE_FIREBASE_API_KEY/);
  }
});

test('fetchPersistentGoogleTokens retries once with a force-refreshed Firebase ID token after 401', async () => {
  const tokenCalls: boolean[] = [];
  const authHeaders: string[] = [];

  await withBrowserStubs(
    {},
    (async (_url: string | URL | Request, init?: RequestInit) => {
      const hdrs = (init?.headers || {}) as Record<string, string>;
      authHeaders.push(hdrs.Authorization || '');
      if (hdrs.Authorization === 'Bearer stale-id-token') {
        return new Response(JSON.stringify({ error: 'Sessão inválida ou expirada.' }), { status: 401 });
      }
      return new Response(
        JSON.stringify({
          configured: true,
          accounts: [
            {
              accountId: 'chris@gmail.com',
              email: 'chris@gmail.com',
              name: 'Chris',
              status: 'connected',
              accessToken: 'ya29.recovered',
              expiresIn: 3500,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch,
    async (forceRefresh?: boolean) => {
      tokenCalls.push(Boolean(forceRefresh));
      return forceRefresh ? 'fresh-id-token' : 'stale-id-token';
    },
    async () => {
      const res = await fetchPersistentGoogleTokens();
      assert.equal(res.configured, true);
      assert.equal(res.accounts.length, 1);
      assert.equal(res.accounts[0].accessToken, 'ya29.recovered');
      assert.deepEqual(tokenCalls, [false, true]);
      assert.deepEqual(authHeaders, ['Bearer stale-id-token', 'Bearer fresh-id-token']);
    },
  );
});

test('handleWorkspaceUnauthorized recovers silently via server OAuth without flashing expired and ignores stale tokens', async () => {
  const expiryEvents: boolean[] = [];
  const unsub = subscribeTokenExpiry((expired) => expiryEvents.push(expired));
  let refreshCalls = 0;

  try {
    await withBrowserStubs(
      {},
      (async () => {
        refreshCalls += 1;
        return new Response(
          JSON.stringify({
            configured: true,
            accounts: [
              {
                accountId: 'work@empresa.com',
                email: 'work@empresa.com',
                name: 'Work',
                status: 'connected',
                accessToken: 'ya29.fresh-token',
                expiresIn: 3500,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch,
      async () => 'valid-id-token',
      async () => {
        setAccountTokenForTests('work@empresa.com', 'ya29.old-token');
        const recovered = await handleWorkspaceUnauthorized('ya29.old-token');
        assert.equal(recovered, true);
        assert.equal(refreshCalls, 1);
        assert.equal(getWorkspaceAccessToken('work@empresa.com'), 'ya29.fresh-token');
        assert.equal(expiryEvents.includes(true), false, 'Silent recovery must not emit tokenExpired(true)');
        assert.equal(getAccountSessionPersistence('work@empresa.com'), 'persistent');

        // A late 401 from an older parallel request with ya29.old-token must be ignored cleanly.
        const ignored = await handleWorkspaceUnauthorized('ya29.old-token');
        assert.equal(ignored, true);
        assert.equal(refreshCalls, 1);
        assert.equal(getWorkspaceAccessToken('work@empresa.com'), 'ya29.fresh-token');
      },
    );
  } finally {
    unsub();
  }
});

test('BroadcastChannel shares fresh tokens across sibling tabs of the same ownerUid and rejects other owners', async () => {
  const origBC = globalThis.BroadcastChannel;
  const channels = new Set<{ name: string; onmessage: ((ev: MessageEvent) => void) | null; postMessage: (data: unknown) => void; close: () => void }>();

  class MockBroadcastChannel {
    name: string;
    onmessage: ((ev: MessageEvent) => void) | null = null;
    constructor(name: string) {
      this.name = name;
      channels.add(this);
    }
    postMessage(data: unknown) {
      for (const peer of channels) {
        if (peer !== this && peer.name === this.name && peer.onmessage) {
          peer.onmessage({ data } as MessageEvent);
        }
      }
    }
    close() {
      channels.delete(this);
    }
  }

  (globalThis as Record<string, unknown>).BroadcastChannel = MockBroadcastChannel;
  try {
    await withBrowserStubs(
      {},
      (async () => new Response('{}')) as typeof fetch,
      async () => 'id-token',
      async () => {
        initAuthSyncChannelForTests();
        const siblingTab = new MockBroadcastChannel('google-os-auth-sync-v1');
        const receivedBySibling: unknown[] = [];
        siblingTab.onmessage = (ev) => receivedBySibling.push(ev.data);

        // Message from a different Firebase user MUST be ignored.
        siblingTab.postMessage({
          type: 'token-updated',
          senderId: 'other-tab',
          ownerUid: 'someone-else-uid',
          accountId: 'intruder@gmail.com',
          token: 'ya29.intruder',
          issuedAt: Date.now(),
          expiresAt: Date.now() + 30 * 60_000,
        });
        assert.equal(getWorkspaceAccessToken('intruder@gmail.com'), null);

        // Message from the same Firebase user (uid_test_2) MUST hydrate in memory immediately.
        siblingTab.postMessage({
          type: 'token-updated',
          senderId: 'other-tab',
          ownerUid: 'uid_test_2',
          accountId: 'synced@empresa.com',
          token: 'ya29.from-sibling',
          issuedAt: Date.now(),
          expiresAt: Date.now() + 30 * 60_000,
          serverBacked: true,
        });
        assert.equal(getWorkspaceAccessToken('synced@empresa.com'), 'ya29.from-sibling');
        assert.equal(getAccountSessionPersistence('synced@empresa.com'), 'persistent');

        // Responding to a sibling's sync request broadcasts active tokens for that owner.
        siblingTab.postMessage({
          type: 'token-sync-request',
          senderId: 'other-tab',
          ownerUid: 'uid_test_2',
        });
        assert.equal(receivedBySibling.length, 1);
        assert.equal((receivedBySibling[0] as { token?: string }).token, 'ya29.from-sibling');

        requestTokensFromSiblingTabsForTests();
        assert.equal(receivedBySibling.length, 2);
        siblingTab.close();
      },
    );
  } finally {
    if (origBC === undefined) delete (globalThis as Record<string, unknown>).BroadcastChannel;
    else globalThis.BroadcastChannel = origBC;
  }
});

test('needs_reconnect backoff isolates revoked accounts while ensureFreshWorkspaceTokens keeps healthy accounts active', async () => {
  const data = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
  let fetchCount = 0;

  await withBrowserStubs(
    { localStorage },
    (async () => {
      fetchCount += 1;
      return new Response(
        JSON.stringify({
          configured: true,
          accounts: [
            {
              accountId: 'healthy@empresa.com',
              email: 'healthy@empresa.com',
              name: 'Healthy',
              status: 'connected',
              accessToken: 'ya29.healthy',
              expiresIn: 3500,
            },
            {
              accountId: 'revoked@empresa.com',
              email: 'revoked@empresa.com',
              name: 'Revoked',
              status: 'needs_reconnect',
              accessToken: null,
              expiresIn: 0,
              errorCode: 'invalid_grant',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch,
    async () => 'id-token',
    async () => {
      const restored = await hydratePersistentGoogleTokens();
      assert.equal(restored, 1);
      assert.equal(getRefreshBackoffForTests('revoked@empresa.com')?.needsReconnect, true);
      assert.equal(getRefreshBackoffForTests('healthy@empresa.com'), undefined);

      // Calling ensureFreshWorkspaceTokens now must NOT re-hit the server because healthy is fresh and revoked is backed off.
      const ok = await ensureFreshWorkspaceTokens();
      assert.equal(ok, true);
      assert.equal(fetchCount, 1);
    },
  );
});

test('startServerGoogleOAuthPopup receives completion via BroadcastChannel when window.opener is unavailable', async () => {
  const origBC = globalThis.BroadcastChannel;
  const channels = new Set<{ name: string; onmessage: ((ev: MessageEvent) => void) | null; postMessage: (data: unknown) => void; close: () => void }>();

  class MockBroadcastChannel {
    name: string;
    onmessage: ((ev: MessageEvent) => void) | null = null;
    constructor(name: string) {
      this.name = name;
      channels.add(this);
    }
    postMessage(data: unknown) {
      for (const peer of channels) {
        if (peer !== this && peer.name === this.name && peer.onmessage) {
          peer.onmessage({ data } as MessageEvent);
        }
      }
    }
    close() {
      channels.delete(this);
    }
  }

  (globalThis as Record<string, unknown>).BroadcastChannel = MockBroadcastChannel;
  try {
    const popup = {
      closed: false,
      close: () => void (popup.closed = true),
      location: {
        set href(_url: string) {
          setTimeout(() => {
            const callbackChannel = new MockBroadcastChannel('google-os-oauth-popup-v1');
            callbackChannel.postMessage({
              type: 'google-os-oauth-complete',
              ok: true,
              persistent: false,
              warning: 'Renovação temporária',
              account: {
                email: 'coop@empresa.com',
                name: 'COOP User',
                accessToken: 'ya29.coop-token',
                expiresIn: 3500,
              },
            });
            callbackChannel.close();
          }, 15);
        },
      },
    };
    await withBrowserStubs(
      {
        open: () => popup,
        addEventListener: () => {},
        removeEventListener: () => {},
        location: { origin: 'https://app.example.com' },
      },
      (async () =>
        new Response(
          JSON.stringify({
            configured: true,
            authUrl: 'https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=https%3A%2F%2Fapp.example.com%2Fapi%2Fauth%2Fgoogle%2Fcallback',
          }),
        )) as typeof fetch,
      async () => 'id-token',
      async () => {
        const result = await startServerGoogleOAuthPopup('coop@empresa.com');
        assert.equal(result.ok, true);
        assert.equal(result.account?.email, 'coop@empresa.com');
        assert.equal(result.account?.accessToken, 'ya29.coop-token');
        assert.equal(result.persistent, false);
        assert.equal(result.warning, 'Renovação temporária');
      },
    );
  } finally {
    if (origBC === undefined) delete (globalThis as Record<string, unknown>).BroadcastChannel;
    else globalThis.BroadcastChannel = origBC;
  }
});

test('workspaceScopes has no duplicate scopes and omits Workspace-only scopes for @gmail.com accounts', () => {
  assert.equal(new Set(WORKSPACE_SCOPES).size, WORKSPACE_SCOPES.length, 'WORKSPACE_SCOPES must not contain duplicates');
  assert.equal(isConsumerGoogleEmail('user@gmail.com'), true);
  assert.equal(isConsumerGoogleEmail('user@googlemail.com'), true);
  assert.equal(isConsumerGoogleEmail('user@empresa.com.br'), false);

  const gmailScopes = getWorkspaceScopesForAccount('user@gmail.com');
  const corpScopes = getWorkspaceScopesForAccount('user@empresa.com.br');
  assert.equal(gmailScopes.some((s) => s.includes('chat.spaces')), false);
  assert.equal(gmailScopes.some((s) => s.includes('directory.readonly')), false);
  assert.equal(corpScopes.some((s) => s.includes('chat.spaces')), true);
  assert.equal(corpScopes.some((s) => s.includes('directory.readonly')), true);
});

test('requestByokGoogleAccessToken rejects cleanly on timeout instead of hanging indefinitely', async () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  try {
    (globalThis as Record<string, unknown>).document = {};
    (globalThis as Record<string, unknown>).window = {
      location: { origin: 'https://app.example.com' },
      google: {
        accounts: {
          oauth2: {
            initTokenClient: () => ({
              requestAccessToken: () => {
                // Simulate GIS silently failing to invoke callback or error_callback
              },
            }),
          },
        },
      },
    };
    await assert.rejects(
      () =>
        requestByokGoogleAccessToken({
          clientId: '12345.apps.googleusercontent.com',
          scopes: ['https://www.googleapis.com/auth/gmail.readonly'],
          timeoutMs: 30,
        }),
      /expirou sem resposta/i,
    );
  } finally {
    if (originalWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else globalThis.window = originalWindow;
    if (originalDocument === undefined) delete (globalThis as Record<string, unknown>).document;
    else globalThis.document = originalDocument;
  }
});

test('server-backed account tokens stay memory-only and are omitted from sessionStorage', async () => {
  const sessionData = new Map<string, string>();
  const localData = new Map<string, string>();
  const makeStorage = (map: Map<string, string>) => ({
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  });

  await withBrowserStubs(
    { localStorage: makeStorage(localData), sessionStorage: makeStorage(sessionData) },
    (async () =>
      new Response(
        JSON.stringify({
          configured: true,
          accounts: [
            {
              accountId: 'vault@empresa.com',
              email: 'vault@empresa.com',
              name: 'Vault Account',
              status: 'connected',
              accessToken: 'ya29.vault-secret-token',
              expiresIn: 3500,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch,
    async () => 'id-token',
    async () => {
      const restored = await hydratePersistentGoogleTokens();
      assert.equal(restored, 1);
      assert.equal(getWorkspaceAccessToken('vault@empresa.com'), 'ya29.vault-secret-token');
      const storedSession = sessionData.get('workspace_google_tokens_v1') || '';
      assert.equal(
        storedSession.includes('ya29.vault-secret-token'),
        false,
        'Server-backed tokens must not be mirrored into sessionStorage',
      );
    },
  );
});

test('probeServerOAuthAvailability detects configured server OAuth before user login and caches unavailable on configured:false', async () => {
  await withBrowserStubs(
    {},
    (async (url: string | URL | Request, init?: RequestInit) => {
      assert.equal(String(url), '/api/auth/google/token');
      assert.equal(init?.method, 'GET');
      return new Response(JSON.stringify({ configured: true, mode: 'neon-oauth' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch,
    async () => 'id-token',
    async () => {
      assert.equal(isServerOAuthAvailable(), false);
      const ok = await probeServerOAuthAvailability();
      assert.equal(ok, true);
      assert.equal(isServerOAuthAvailable(), true);
    },
  );

  let unconfiguredCalls = 0;
  await withBrowserStubs(
    {},
    (async () => {
      unconfiguredCalls += 1;
      return new Response(JSON.stringify({ configured: false, mode: 'client-popup' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch,
    async () => 'id-token',
    async () => {
      const first = await probeServerOAuthAvailability();
      const second = await probeServerOAuthAvailability();
      assert.equal(first, false);
      assert.equal(second, false);
      assert.equal(isServerOAuthAvailable(), false);
      assert.equal(unconfiguredCalls, 1, 'Unavailable capability probe must respect cooldown');
    },
  );
});

test('handleWorkspaceUnauthorized keeps account connected when Google userinfo proves the token is still live (single-API 401)', async () => {
  const expiryEvents: boolean[] = [];
  const unsub = subscribeTokenExpiry((expired) => expiryEvents.push(expired));
  let userInfoChecked = false;

  try {
    await withBrowserStubs(
      {},
      (async (url: string | URL | Request) => {
        const u = String(url);
        if (u.includes('/api/auth/google/token')) {
          return new Response(JSON.stringify({ configured: false }), { status: 503 });
        }
        if (u.includes('oauth2/v3/userinfo')) {
          userInfoChecked = true;
          return new Response(JSON.stringify({ sub: '123456', email: 'consumer@gmail.com' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('{}', { status: 200 });
      }) as typeof fetch,
      async () => 'id-token',
      async () => {
        setAccountTokenForTests('consumer@gmail.com', 'ya29.still-valid-token');
        const recovered = await handleWorkspaceUnauthorized('ya29.still-valid-token');
        assert.equal(userInfoChecked, true);
        assert.equal(recovered, true);
        assert.equal(getWorkspaceAccessToken('consumer@gmail.com'), 'ya29.still-valid-token');
        assert.equal(expiryEvents.includes(true), false, 'Healthy token must never trigger tokenExpired(true)');
      },
    );
  } finally {
    unsub();
  }
});

test('handleWorkspaceUnauthorized and ensureFreshWorkspaceTokens silently renew standard Google accounts via GIS prompt:none', async () => {
  const expiryEvents: boolean[] = [];
  const unsub = subscribeTokenExpiry((expired) => expiryEvents.push(expired));
  const originalDocument = globalThis.document;
  const gisRequests: Array<{ prompt?: string; hint?: string; clientId?: string }> = [];
  let gisCounter = 0;

  try {
    (globalThis as Record<string, unknown>).document = {
      createElement: () => ({}),
      head: { appendChild: () => {} },
      querySelector: () => null,
    };

    const mockGis = {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            hint?: string;
            callback: (resp: { access_token?: string; expires_in?: number }) => void;
          }) => ({
            requestAccessToken: (override?: { prompt?: string; hint?: string }) => {
              gisCounter += 1;
              gisRequests.push({
                prompt: override?.prompt,
                hint: override?.hint ?? config.hint,
                clientId: config.client_id,
              });
              config.callback({ access_token: `ya29.silent-gis-${gisCounter}`, expires_in: 3600 });
            },
          }),
        },
      },
    };

    const localData = new Map<string, string>();
    localData.set(
      'workspace_connected_accounts_v1',
      JSON.stringify([
        {
          id: 'standard@gmail.com',
          email: 'standard@gmail.com',
          name: 'Standard User',
          provider: 'google',
          status: 'connected',
        },
      ]),
    );
    const localStorageStub = {
      getItem: (key: string) => localData.get(key) ?? null,
      setItem: (key: string, value: string) => void localData.set(key, value),
      removeItem: (key: string) => void localData.delete(key),
    };

    await withBrowserStubs(
      {
        localStorage: localStorageStub,
        google: mockGis,
      },
      (async (url: string | URL | Request, init?: RequestInit) => {
        const u = String(url);
        if (u.includes('/api/auth/google/token')) {
          return new Response(JSON.stringify({ configured: false }), { status: 503 });
        }
        if (u.includes('oauth2/v2/userinfo') || u.includes('oauth2/v3/userinfo')) {
          const authHeader = ((init?.headers as Record<string, string> | undefined)?.Authorization || '');
          if (authHeader.includes('ya29.truly-expired')) {
            return new Response(JSON.stringify({ error: 'invalid_token' }), { status: 401 });
          }
          return new Response(JSON.stringify({ sub: '999', email: 'standard@gmail.com', name: 'Standard User' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('{}', { status: 200 });
      }) as typeof fetch,
      async () => 'id-token',
      async () => {
        // 1) handleWorkspaceUnauthorized recovers via silent GIS when userinfo confirms 401
        setAccountTokenForTests('standard@gmail.com', 'ya29.truly-expired');
        const recovered = await handleWorkspaceUnauthorized('ya29.truly-expired');
        assert.equal(recovered, true);
        assert.equal(getWorkspaceAccessToken('standard@gmail.com'), 'ya29.silent-gis-1');
        assert.equal(gisRequests[0]?.prompt, 'none');
        assert.equal(gisRequests[0]?.hint, 'standard@gmail.com');
        assert.equal(expiryEvents.includes(true), false);

        // 2) ensureFreshWorkspaceTokens silently renews a standard account missing a live token
        setAccountTokenForTests('standard@gmail.com', 'ya29.about-to-expire', 1000); // expires in 1s (< 8m buffer)
        const refreshed = await ensureFreshWorkspaceTokens();
        assert.equal(refreshed, true);
        assert.equal(getWorkspaceAccessToken('standard@gmail.com'), 'ya29.silent-gis-2');
        assert.equal(gisRequests.length, 2);
        assert.equal(gisRequests[1]?.prompt, 'none');
      },
    );
  } finally {
    unsub();
    if (originalDocument === undefined) delete (globalThis as Record<string, unknown>).document;
    else globalThis.document = originalDocument;
  }
});


