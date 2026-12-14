import test from 'node:test';
import assert from 'node:assert/strict';
import { auth } from './firebase';
import {
  fetchPersistentGoogleTokens,
  isServerOAuthAvailable,
  resetServerOAuthAvailabilityForTests,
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
