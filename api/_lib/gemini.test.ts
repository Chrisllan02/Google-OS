import test from 'node:test';
import assert from 'node:assert/strict';
import { createSign, generateKeyPairSync } from 'node:crypto';
import {
  extractTrustedClientIp,
  handleGeminiRequest,
  isSameOriginRequest,
  verifySignedJwtWithKey,
} from './gemini';

const SAME_ORIGIN_HEADERS = {
  host: 'localhost:3000',
  origin: 'http://localhost:3000',
  'x-requested-with': 'GoogleOS',
  authorization: 'Bearer valid-test-token',
};

const ALLOW_TEST_USER = async (token: string) =>
  token === 'valid-test-token' ? { uid: 'user-123' } : null;

test('handleGeminiRequest rejects non-POST methods with 405', async () => {
  const res = await handleGeminiRequest(
    { method: 'GET', body: {}, ip: '127.0.0.1', headers: SAME_ORIGIN_HEADERS },
    'fake-key',
    { verifyIdToken: ALLOW_TEST_USER },
  );
  assert.equal(res.status, 405);
});

test('handleGeminiRequest rejects missing X-Requested-With or cross-origin requests with 403', async () => {
  const noHeader = await handleGeminiRequest(
    {
      method: 'POST',
      body: { task: 'chat', prompt: 'Olá' },
      ip: '127.0.0.10',
      headers: { host: 'app.example.com', origin: 'https://app.example.com', authorization: 'Bearer valid-test-token' },
    },
    'fake-key',
    { verifyIdToken: ALLOW_TEST_USER },
  );
  assert.equal(noHeader.status, 403);

  const crossOrigin = await handleGeminiRequest(
    {
      method: 'POST',
      body: { task: 'chat', prompt: 'Olá' },
      ip: '127.0.0.11',
      headers: {
        host: 'app.example.com',
        origin: 'https://evil.example.net',
        'x-requested-with': 'GoogleOS',
        authorization: 'Bearer valid-test-token',
      },
    },
    'fake-key',
    { verifyIdToken: ALLOW_TEST_USER },
  );
  assert.equal(crossOrigin.status, 403);
  assert.equal(isSameOriginRequest(SAME_ORIGIN_HEADERS), true);
});

test('handleGeminiRequest rejects unauthenticated or invalid Bearer token with 401', async () => {
  const missingAuth = await handleGeminiRequest(
    {
      method: 'POST',
      body: { task: 'chat', prompt: 'Olá' },
      ip: '127.0.0.12',
      headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'x-requested-with': 'GoogleOS' },
    },
    'fake-key',
    { verifyIdToken: ALLOW_TEST_USER },
  );
  assert.equal(missingAuth.status, 401);

  const badToken = await handleGeminiRequest(
    {
      method: 'POST',
      body: { task: 'chat', prompt: 'Olá' },
      ip: '127.0.0.13',
      headers: { ...SAME_ORIGIN_HEADERS, authorization: 'Bearer forged-token' },
    },
    'fake-key',
    { verifyIdToken: ALLOW_TEST_USER },
  );
  assert.equal(badToken.status, 401);
});

test('handleGeminiRequest validates payload task, prompt, and history bounds', async () => {
  const invalidTask = await handleGeminiRequest(
    { method: 'POST', body: { task: 'invalid', prompt: 'oi' }, ip: '127.0.0.1', headers: SAME_ORIGIN_HEADERS },
    'fake-key',
    { verifyIdToken: ALLOW_TEST_USER },
  );
  assert.equal(invalidTask.status, 400);

  const emptyPrompt = await handleGeminiRequest(
    { method: 'POST', body: { task: 'chat', prompt: '   ' }, ip: '127.0.0.1', headers: SAME_ORIGIN_HEADERS },
    'fake-key',
    { verifyIdToken: ALLOW_TEST_USER },
  );
  assert.equal(emptyPrompt.status, 400);
});

test('handleGeminiRequest returns 503 when GEMINI_API_KEY is missing for authenticated user', async () => {
  const res = await handleGeminiRequest(
    { method: 'POST', body: { task: 'chat', prompt: 'Olá' }, ip: '127.0.0.2', headers: SAME_ORIGIN_HEADERS },
    undefined,
    { verifyIdToken: ALLOW_TEST_USER },
  );
  assert.equal(res.status, 503);
});

test('extractTrustedClientIp ignores spoofed x-forwarded-for header', () => {
  const ip = extractTrustedClientIp(
    { 'x-forwarded-for': '1.2.3.4, 5.6.7.8' },
    '198.51.100.42',
  );
  assert.equal(ip, '198.51.100.42');

  const vercelIp = extractTrustedClientIp(
    { 'x-forwarded-for': '1.2.3.4', 'x-vercel-forwarded-for': '203.0.113.9' },
    '198.51.100.42',
  );
  assert.equal(vercelIp, '203.0.113.9');
});

test('verifySignedJwtWithKey accepts valid RS256 Firebase JWT and rejects tampered or expired tokens', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const projectId = 'gen-lang-client-0911184903';
  const nowSec = 1_800_000_000;

  const signJwt = (payloadObj: Record<string, unknown>) => {
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
    const signer = createSign('RSA-SHA256');
    signer.update(`${header}.${payload}`);
    signer.end();
    const sig = signer.sign(privateKey).toString('base64url');
    return `${header}.${payload}.${sig}`;
  };

  const validToken = signJwt({
    aud: projectId,
    iss: `https://securetoken.google.com/${projectId}`,
    sub: 'firebase-uid-777',
    iat: nowSec - 60,
    exp: nowSec + 3600,
    auth_time: nowSec - 60,
  });
  assert.deepEqual(verifySignedJwtWithKey(validToken, publicPem, projectId, nowSec), { uid: 'firebase-uid-777' });

  const expiredToken = signJwt({
    aud: projectId,
    iss: `https://securetoken.google.com/${projectId}`,
    sub: 'firebase-uid-777',
    iat: nowSec - 7200,
    exp: nowSec - 10,
  });
  assert.equal(verifySignedJwtWithKey(expiredToken, publicPem, projectId, nowSec), null);

  const wrongAudience = signJwt({
    aud: 'other-project',
    iss: `https://securetoken.google.com/${projectId}`,
    sub: 'firebase-uid-777',
    iat: nowSec - 60,
    exp: nowSec + 3600,
  });
  assert.equal(verifySignedJwtWithKey(wrongAudience, publicPem, projectId, nowSec), null);

  const tampered = `${validToken.slice(0, -4)}AAAA`;
  assert.equal(verifySignedJwtWithKey(tampered, publicPem, projectId, nowSec), null);

  const unverifiedEmail = signJwt({
    aud: projectId,
    iss: `https://securetoken.google.com/${projectId}`,
    sub: 'firebase-uid-777',
    email: 'nao-verificado@example.com',
    email_verified: false,
    iat: nowSec - 60,
    exp: nowSec + 3600,
  });
  assert.equal(verifySignedJwtWithKey(unverifiedEmail, publicPem, projectId, nowSec), null);

  const verifiedEmail = signJwt({
    aud: projectId,
    iss: `https://securetoken.google.com/${projectId}`,
    sub: 'firebase-uid-777',
    email: 'chris@example.com',
    email_verified: true,
    iat: nowSec - 60,
    exp: nowSec + 3600,
  });
  assert.deepEqual(verifySignedJwtWithKey(verifiedEmail, publicPem, projectId, nowSec), {
    uid: 'firebase-uid-777',
    email: 'chris@example.com',
    emailVerified: true,
  });
});
