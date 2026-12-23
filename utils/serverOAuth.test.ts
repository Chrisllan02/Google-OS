import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAuthOwner,
  auth,
  formatGoogleAuthError,
  getConnectedAccountIds,
  hydratePersistentGoogleTokens,
  resetTabSessionTokensForTests,
  setAccountTokenForTests,
} from './firebase';
import { confirmAccountRemoval, loadStoredAccounts, markAccountRemoved } from './accountsStore';
import {
  fetchPersistentGoogleTokens,
  isServerOAuthAvailable,
  resetServerOAuthAvailabilityForTests,
  startServerGoogleOAuthPopup,
} from './serverOAuth';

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
  getIdToken: () => Promise<string>,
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
