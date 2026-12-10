import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

const CIPHER_ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_BYTES = 32;
const AUTH_TAG_BYTES = 16;

export interface EncryptedSecretPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyVersion: number;
}

export interface SignedOAuthStatePayload {
  uid: string;
  nonce: string;
  origin: string;
  exp: number;
  loginHint?: string;
}

/**
 * Parses a 32-byte symmetric encryption key encoded as base64, base64url, or 64-char hex.
 * Rejects short or malformed secrets so tokens are never encrypted with weak keys.
 */
export function parseEncryptionKey(rawKey: string | undefined): Buffer | null {
  if (!rawKey || typeof rawKey !== 'string') return null;
  const trimmed = rawKey.trim();
  if (!trimmed) return null;

  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    const hexBuf = Buffer.from(trimmed, 'hex');
    return hexBuf.length === KEY_BYTES ? hexBuf : null;
  }

  try {
    const normalized = trimmed.replace(/-/g, '+').replace(/_/g, '/');
    const b64Buf = Buffer.from(normalized, 'base64');
    return b64Buf.length === KEY_BYTES ? b64Buf : null;
  } catch {
    return null;
  }
}

/**
 * Encrypts a sensitive string (such as a Google OAuth refresh token) with AES-256-GCM
 * and binds it to Additional Authenticated Data (`aad`, e.g., ownerUid + accountId)
 * so ciphertext cannot be transplanted across tenants or accounts.
 */
export function encryptSecret(
  plaintext: string,
  rawKey: string | undefined,
  aad: string,
  keyVersion = 1,
): EncryptedSecretPayload {
  if (!plaintext) {
    throw new Error('Segredo vazio não pode ser criptografado.');
  }
  const key = parseEncryptionKey(rawKey);
  if (!key) {
    throw new Error('OAUTH_TOKEN_ENCRYPTION_KEY ausente ou inválida (exige 32 bytes em base64 ou hex).');
  }

  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(CIPHER_ALGORITHM, key, iv, { authTagLength: AUTH_TAG_BYTES });
  if (aad) {
    cipher.setAAD(Buffer.from(aad, 'utf8'));
  }

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString('base64url'),
    iv: iv.toString('base64url'),
    authTag: authTag.toString('base64url'),
    keyVersion,
  };
}

/**
 * Decrypts and authenticates an AES-256-GCM secret payload. Throws on tampering,
 * wrong key, or mismatched tenant AAD.
 */
export function decryptSecret(
  payload: Pick<EncryptedSecretPayload, 'ciphertext' | 'iv' | 'authTag'>,
  rawKey: string | undefined,
  aad: string,
): string {
  const key = parseEncryptionKey(rawKey);
  if (!key) {
    throw new Error('OAUTH_TOKEN_ENCRYPTION_KEY ausente ou inválida.');
  }

  const iv = Buffer.from(payload.iv, 'base64url');
  const authTag = Buffer.from(payload.authTag, 'base64url');
  const ciphertext = Buffer.from(payload.ciphertext, 'base64url');

  if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES || ciphertext.length === 0) {
    throw new Error('Payload criptografado corrompido.');
  }

  const decipher = createDecipheriv(CIPHER_ALGORITHM, key, iv, { authTagLength: AUTH_TAG_BYTES });
  if (aad) {
    decipher.setAAD(Buffer.from(aad, 'utf8'));
  }
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function deriveStateSigningKey(stateSecret: string | undefined, encryptionKey: string | undefined): Buffer | null {
  if (stateSecret && stateSecret.trim().length >= 16) {
    return createHash('sha256').update(`google-os-oauth-state:${stateSecret.trim()}`).digest();
  }
  const parsedEnc = parseEncryptionKey(encryptionKey);
  if (!parsedEnc) return null;
  return createHmac('sha256', parsedEnc).update('google-os-oauth-state-v1').digest();
}

export function signOAuthState(
  payload: SignedOAuthStatePayload,
  signingKey: Buffer,
): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', signingKey).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyOAuthState(
  stateToken: string,
  signingKey: Buffer,
  nowMs = Date.now(),
): SignedOAuthStatePayload | null {
  if (!stateToken || typeof stateToken !== 'string') return null;
  const parts = stateToken.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = createHmac('sha256', signingKey).update(encoded).digest();
  const actualSig = Buffer.from(providedSig, 'base64url');
  if (actualSig.length !== expectedSig.length || !timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Record<string, unknown>;
    if (
      typeof parsed.uid !== 'string' ||
      !parsed.uid ||
      typeof parsed.nonce !== 'string' ||
      !parsed.nonce ||
      typeof parsed.origin !== 'string' ||
      !parsed.origin ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= nowMs
    ) {
      return null;
    }
    return {
      uid: parsed.uid,
      nonce: parsed.nonce,
      origin: parsed.origin,
      exp: parsed.exp,
      loginHint: typeof parsed.loginHint === 'string' && parsed.loginHint ? parsed.loginHint : undefined,
    };
  } catch {
    return null;
  }
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge };
}

export function generateOpaqueNonce(bytes = 18): string {
  return randomBytes(bytes).toString('base64url');
}
