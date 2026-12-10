import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import {
  decryptSecret,
  deriveStateSigningKey,
  encryptSecret,
  generatePkcePair,
  parseEncryptionKey,
  signOAuthState,
  verifyOAuthState,
} from './tokenCrypto.ts';

const VALID_KEY_B64 = randomBytes(32).toString('base64');
const VALID_KEY_HEX = randomBytes(32).toString('hex');

test('parseEncryptionKey accepts 32-byte base64 or hex and rejects weak keys', () => {
  assert.equal(parseEncryptionKey(VALID_KEY_B64)?.length, 32);
  assert.equal(parseEncryptionKey(VALID_KEY_HEX)?.length, 32);
  assert.equal(parseEncryptionKey('too-short'), null);
  assert.equal(parseEncryptionKey(''), null);
  assert.equal(parseEncryptionKey(undefined), null);
});

test('encryptSecret and decryptSecret round-trip with AES-256-GCM and reject tampering or wrong tenant AAD', () => {
  const secret = '1//0g-fake-google-refresh-token-value';
  const aad = 'uid-owner-1::google::work@empresa.com';
  const encrypted = encryptSecret(secret, VALID_KEY_B64, aad, 1);

  assert.notEqual(encrypted.ciphertext, secret);
  assert.equal(encrypted.keyVersion, 1);
  assert.equal(decryptSecret(encrypted, VALID_KEY_B64, aad), secret);

  // Transplanting ciphertext to another user/account must fail authentication tag check
  assert.throws(() => {
    decryptSecret(encrypted, VALID_KEY_B64, 'uid-attacker::google::work@empresa.com');
  });

  // Tampering ciphertext must fail authentication tag check
  const tampered = { ...encrypted, ciphertext: `${encrypted.ciphertext.slice(0, -2)}AA` };
  assert.throws(() => {
    decryptSecret(tampered, VALID_KEY_B64, aad);
  });

  // Wrong key must fail
  assert.throws(() => {
    decryptSecret(encrypted, VALID_KEY_HEX, aad);
  });
});

test('signOAuthState and verifyOAuthState validate HMAC signature and TTL expiration', () => {
  const signingKey = deriveStateSigningKey(undefined, VALID_KEY_B64);
  assert.ok(signingKey);

  const now = 1_800_000_000_000;
  const token = signOAuthState(
    {
      uid: 'user-1',
      nonce: 'nonce-abc',
      origin: 'http://localhost:5173',
      exp: now + 60_000,
    },
    signingKey,
  );

  const verified = verifyOAuthState(token, signingKey, now + 10_000);
  assert.equal(verified?.uid, 'user-1');
  assert.equal(verified?.nonce, 'nonce-abc');
  assert.equal(verified?.origin, 'http://localhost:5173');

  // Expired state rejected
  assert.equal(verifyOAuthState(token, signingKey, now + 120_000), null);

  // Tampered state rejected
  assert.equal(verifyOAuthState(`${token.slice(0, -3)}XYZ`, signingKey, now + 10_000), null);
});

test('generatePkcePair produces valid RFC 7636 S256 verifier and challenge', () => {
  const { codeVerifier, codeChallenge } = generatePkcePair();
  assert.ok(codeVerifier.length >= 40);
  const expected = createHash('sha256').update(codeVerifier).digest('base64url');
  assert.equal(codeChallenge, expected);
});
