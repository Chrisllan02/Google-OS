import { createHash, timingSafeEqual } from 'node:crypto';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import { getNeonDb } from '../../db/client.ts';
import type { NeonEnvSource } from '../../db/env.ts';
import {
  deleteOAuthConnection,
  listOAuthConnections,
  updateOAuthConnectionStatus,
  upsertOAuthConnection,
  type StoredOAuthConnectionRecord,
  type UpsertOAuthConnectionInput,
} from '../../db/repositories/oauthRepository.ts';
import { createSlidingWindowRateLimiter, withTimeout } from '../../utils/perfUtils.ts';
import { getWorkspaceScopesForAccount } from '../../utils/workspaceScopes.ts';
import {
  extractBearerToken,
  isSameOriginRequest,
  readHeader,
  verifyFirebaseIdToken,
  type IdTokenVerifier,
  type RequestHeaders,
} from './gemini.ts';
import {
  decryptSecret,
  deriveStateSigningKey,
  encryptSecret,
  generateOpaqueNonce,
  generatePkcePair,
  parseEncryptionKey,
  signOAuthState,
  verifyOAuthState,
} from './tokenCrypto.ts';

const OAUTH_COOKIE_NAME = 'google_os_oauth_tx';
const OAUTH_POPUP_CHANNEL_NAME = 'google-os-oauth-popup-v1';
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_USERINFO_ENDPOINT = 'https://www.googleapis.com/oauth2/v2/userinfo';
const UPSTREAM_TIMEOUT_MS = 12_000;

const ipRateLimiter = createSlidingWindowRateLimiter(45, 60_000, 1000);
const userRateLimiter = createSlidingWindowRateLimiter(30, 60_000, 1000);

export interface OAuthRepositoryAdapter {
  upsertConnection: (input: UpsertOAuthConnectionInput) => Promise<{ accountId: string; email: string }>;
  listConnections: (ownerUid: string, accountId?: string) => Promise<StoredOAuthConnectionRecord[]>;
  updateStatus: (
    ownerUid: string,
    publicAccountId: string,
    patch: {
      status: 'connected' | 'needs_reconnect' | 'revoked';
      accessTokenExpiresAtMs?: number | null;
      lastError?: string | null;
    },
  ) => Promise<void>;
  deleteConnection: (ownerUid: string, publicAccountId: string) => Promise<boolean>;
}

export interface GoogleOAuthApiRequest {
  method: string;
  url?: string;
  body?: unknown;
  ip?: string;
  headers?: RequestHeaders;
}

export interface GoogleOAuthApiResult {
  status: number;
  body?: Record<string, unknown>;
  html?: string;
  headers?: Record<string, string | string[]>;
}

export interface GoogleOAuthApiDeps {
  verifyToken?: IdTokenVerifier;
  env?: NeonEnvSource;
  repo?: OAuthRepositoryAdapter | null;
  fetchImpl?: typeof fetch;
  nowMs?: () => number;
}

interface OAuthTxCookiePayload {
  nonce: string;
  codeVerifier: string;
  uid: string;
  ownerEmail: string;
  origin: string;
  redirectUri: string;
}

function buildTokenAad(ownerUid: string, email: string): string {
  return `${ownerUid}::google::${email.trim().toLowerCase()}`;
}

function resolveOAuthConfig(env: NeonEnvSource = process.env): {
  configured: boolean;
  clientId: string;
  clientSecret: string;
  encryptionKey: string;
  stateSigningKey: Buffer | null;
  explicitRedirectUri: string;
} {
  const clientId = (
    env.GOOGLE_OAUTH_CLIENT_ID ||
    (firebaseConfig as { oAuthClientId?: string }).oAuthClientId ||
    ''
  ).trim();
  const clientSecret = (env.GOOGLE_OAUTH_CLIENT_SECRET || '').trim();
  const encryptionKey = (env.OAUTH_TOKEN_ENCRYPTION_KEY || '').trim();
  const hasValidKey = Boolean(parseEncryptionKey(encryptionKey));
  const stateSigningKey = deriveStateSigningKey(env.OAUTH_STATE_SECRET, encryptionKey);
  const explicitRedirectUri = (env.GOOGLE_OAUTH_REDIRECT_URI || '').trim();

  return {
    configured: Boolean(clientId && clientSecret && hasValidKey && stateSigningKey),
    clientId,
    clientSecret,
    encryptionKey,
    stateSigningKey,
    explicitRedirectUri,
  };
}

function createDefaultOAuthRepo(env?: NeonEnvSource): OAuthRepositoryAdapter | null {
  const db = getNeonDb(env);
  if (!db) return null;
  return {
    upsertConnection: (input) => upsertOAuthConnection(db, input),
    listConnections: (ownerUid, accountId) => listOAuthConnections(db, ownerUid, accountId),
    updateStatus: (ownerUid, publicAccountId, patch) =>
      updateOAuthConnectionStatus(db, ownerUid, publicAccountId, patch),
    deleteConnection: (ownerUid, publicAccountId) => deleteOAuthConnection(db, ownerUid, publicAccountId),
  };
}

function resolveRequestOrigin(headers: RequestHeaders | undefined): string | null {
  const origin = readHeader(headers, 'origin');
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      return null;
    }
  }
  const host = (readHeader(headers, 'x-forwarded-host') || readHeader(headers, 'host')).split(',')[0].trim();
  if (!host || !/^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)) return null;
  const protoHeader = readHeader(headers, 'x-forwarded-proto').split(',')[0].trim().toLowerCase();
  const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  const proto = protoHeader === 'https' || (!protoHeader && !isLocal) ? 'https' : 'http';
  return `${proto}://${host}`;
}

function parseCookies(cookieHeader: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function buildFlowCookieName(nonce?: string): string {
  const suffix = (nonce || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12);
  return suffix ? `${OAUTH_COOKIE_NAME}_${suffix}` : OAUTH_COOKIE_NAME;
}

function buildSetCookieHeader(
  value: string,
  secure: boolean,
  maxAgeSec: number,
  cookieName = OAUTH_COOKIE_NAME,
): string {
  const parts = [
    `${cookieName}=${encodeURIComponent(value)}`,
    'HttpOnly',
    secure ? 'SameSite=None' : 'SameSite=Lax',
    'Path=/api/auth/google',
    `Max-Age=${maxAgeSec}`,
  ];
  if (secure) {
    parts.push('Secure', 'Partitioned');
  }
  return parts.join('; ');
}

function escapeHtmlBasic(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderPopupResultHtml(
  targetOrigin: string,
  payload: Record<string, unknown>,
  heading: string,
  description: string,
): { html: string; csp: string } {
  const scriptNonce = generateOpaqueNonce(16);
  const safePayloadJson = JSON.stringify(payload).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  const safeOriginJson = JSON.stringify(targetOrigin).replace(/</g, '\\u003c');
  const safeChannelJson = JSON.stringify(OAUTH_POPUP_CHANNEL_NAME);
  const csp = `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${scriptNonce}'; base-uri 'none'; form-action 'none'`;
  const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Google OS</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #0f172a; color: #f8fafc; }
    .card { max-width: 380px; padding: 24px; border-radius: 18px; background: rgba(30,41,59,0.92); border: 1px solid rgba(255,255,255,0.12); text-align: center; }
    h1 { font-size: 18px; margin: 0 0 8px 0; }
    p { font-size: 13px; color: #cbd5e1; margin: 0; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtmlBasic(heading)}</h1>
    <p>${escapeHtmlBasic(description)}</p>
  </div>
  <script nonce="${scriptNonce}">
    (function () {
      var payload = ${safePayloadJson};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, ${safeOriginJson});
        }
      } catch (e) {}
      try {
        if (typeof BroadcastChannel === 'function') {
          var ch = new BroadcastChannel(${safeChannelJson});
          ch.postMessage(payload);
          setTimeout(function () { try { ch.close(); } catch (e) {} }, 150);
        }
      } catch (e) {}
      setTimeout(function () { window.close(); }, 350);
    })();
  </script>
</body>
</html>`;
  return { html, csp };
}

function constantTimeEquals(a: string, b: string): boolean {
  const hashA = createHash('sha256').update(a).digest();
  const hashB = createHash('sha256').update(b).digest();
  return timingSafeEqual(hashA, hashB);
}

/**
 * POST /api/auth/google/start
 * Generates an offline Google OAuth URL (PKCE + HMAC state) so the server can store an
 * encrypted refresh token in Neon and keep all connected Google accounts signed in across reloads.
 */
export async function handleGoogleOAuthStart(
  req: GoogleOAuthApiRequest,
  deps?: GoogleOAuthApiDeps,
): Promise<GoogleOAuthApiResult> {
  if ((req.method || '').toUpperCase() !== 'POST') {
    return { status: 405, body: { error: 'Método não permitido.' } };
  }
  if (!isSameOriginRequest(req.headers)) {
    return { status: 403, body: { error: 'Origem da requisição não autorizada.' } };
  }
  if (ipRateLimiter.isLimited(`ip:${req.ip || 'unknown'}`)) {
    return { status: 429, body: { error: 'Muitas requisições. Tente em instantes.' } };
  }

  const token = extractBearerToken(req.headers);
  if (!token) {
    return { status: 401, body: { error: 'Autenticação obrigatória.' } };
  }
  const verify = deps?.verifyToken || verifyFirebaseIdToken;
  const user = await verify(token);
  if (!user?.uid) {
    return { status: 401, body: { error: 'Sessão inválida ou expirada.' } };
  }
  if (userRateLimiter.isLimited(`uid:${user.uid}`)) {
    return { status: 429, body: { error: 'Muitas solicitações. Tente novamente em instantes.' } };
  }

  const env = deps?.env ?? process.env;
  const cfg = resolveOAuthConfig(env);
  const repo = deps?.repo !== undefined ? deps.repo : createDefaultOAuthRepo(env);
  if (!cfg.configured || !cfg.stateSigningKey || !repo) {
    return {
      status: 503,
      body: {
        configured: false,
        mode: 'client-popup',
        error: 'A conexão persistente ainda não está disponível neste ambiente.',
      },
    };
  }

  const origin = resolveRequestOrigin(req.headers);
  if (!origin) {
    return { status: 400, body: { error: 'Não foi possível determinar a origem da aplicação.' } };
  }

  const redirectUri = cfg.explicitRedirectUri || `${origin}/api/auth/google/callback`;
  const bodyObj = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const loginHint =
    typeof bodyObj.loginHint === 'string' && bodyObj.loginHint.trim().includes('@')
      ? bodyObj.loginHint.trim().slice(0, 254)
      : undefined;
  const ownerEmail =
    user.email ||
    (typeof bodyObj.ownerEmail === 'string' && bodyObj.ownerEmail.trim().includes('@')
      ? bodyObj.ownerEmail.trim().slice(0, 254)
      : `${user.uid}@workspace.local`);

  const now = (deps?.nowMs ?? Date.now)();
  const nonce = generateOpaqueNonce(18);
  const { codeVerifier, codeChallenge } = generatePkcePair();
  const state = signOAuthState(
    {
      uid: user.uid,
      nonce,
      origin,
      exp: now + OAUTH_STATE_TTL_MS,
      loginHint,
    },
    cfg.stateSigningKey,
  );

  const txPayload: OAuthTxCookiePayload = {
    nonce,
    codeVerifier,
    uid: user.uid,
    ownerEmail,
    origin,
    redirectUri,
  };
  const encryptedTx = encryptSecret(
    JSON.stringify(txPayload),
    cfg.encryptionKey,
    `oauth-tx::${user.uid}`,
    1,
  );
  const cookieValue = Buffer.from(JSON.stringify(encryptedTx), 'utf8').toString('base64url');
  const secureCookie = origin.startsWith('https://');
  const flowCookieName = buildFlowCookieName(nonce);
  const scopesForAccount = getWorkspaceScopesForAccount(loginHint);

  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: ['openid', 'email', 'profile', ...scopesForAccount].join(' '),
    access_type: 'offline',
    prompt: loginHint ? 'consent' : 'consent select_account',
    include_granted_scopes: 'true',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });
  if (loginHint) {
    params.set('login_hint', loginHint);
  }

  return {
    status: 200,
    headers: {
      'Set-Cookie': buildSetCookieHeader(cookieValue, secureCookie, Math.floor(OAUTH_STATE_TTL_MS / 1000), flowCookieName),
    },
    body: {
      configured: true,
      mode: 'neon-oauth',
      authUrl: `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`,
    },
  };
}

/**
 * GET /api/auth/google/callback
 * Validates signed state + PKCE HttpOnly cookie, exchanges the authorization code for tokens,
 * stores the AES-256-GCM encrypted refresh token in Neon, and notifies the opener window.
 */
export async function handleGoogleOAuthCallback(
  req: GoogleOAuthApiRequest,
  deps?: GoogleOAuthApiDeps,
): Promise<GoogleOAuthApiResult> {
  if ((req.method || '').toUpperCase() !== 'GET') {
    return { status: 405, body: { error: 'Método não permitido.' } };
  }
  if (ipRateLimiter.isLimited(`ip:${req.ip || 'unknown'}`)) {
    return { status: 429, body: { error: 'Muitas requisições. Tente em instantes.' } };
  }

  const env = deps?.env ?? process.env;
  const cfg = resolveOAuthConfig(env);
  const repo = deps?.repo !== undefined ? deps.repo : createDefaultOAuthRepo(env);
  const fallbackOrigin = resolveRequestOrigin(req.headers) || 'http://localhost:5173';
  const secureCookie = fallbackOrigin.startsWith('https://');
  const clearCookieHeader = buildSetCookieHeader('', secureCookie, 0);

  if (!cfg.configured || !cfg.stateSigningKey || !repo) {
    const rendered = renderPopupResultHtml(
      fallbackOrigin,
      { type: 'google-os-oauth-complete', ok: false, error: 'Servidor OAuth não configurado.' },
      'Conexão indisponível',
      'O servidor ainda não possui as chaves de conexão persistente configuradas.',
    );
    return {
      status: 503,
      html: rendered.html,
      headers: {
        'Content-Security-Policy': rendered.csp,
        'Set-Cookie': clearCookieHeader,
      },
    };
  }

  const parsedUrl = new URL(req.url || '/api/auth/google/callback', fallbackOrigin);
  const oauthError = parsedUrl.searchParams.get('error');
  const code = (parsedUrl.searchParams.get('code') || '').trim();
  const stateParam = (parsedUrl.searchParams.get('state') || '').trim();
  const now = (deps?.nowMs ?? Date.now)();

  const verifiedState = verifyOAuthState(stateParam, cfg.stateSigningKey, now);
  const targetOrigin = verifiedState?.origin || fallbackOrigin;
  const flowCookieName = verifiedState?.nonce ? buildFlowCookieName(verifiedState.nonce) : OAUTH_COOKIE_NAME;
  const clearFlowCookieHeader = buildSetCookieHeader('', secureCookie, 0, flowCookieName);

  if (oauthError) {
    const rendered = renderPopupResultHtml(
      targetOrigin,
      { type: 'google-os-oauth-complete', ok: false, error: 'Autorização cancelada no Google.' },
      'Autorização cancelada',
      'Você pode fechar esta janela e tentar conectar a conta novamente quando quiser.',
    );
    return {
      status: 200,
      html: rendered.html,
      headers: {
        'Content-Security-Policy': rendered.csp,
        'Set-Cookie': clearFlowCookieHeader,
      },
    };
  }

  if (!verifiedState || !code) {
    const rendered = renderPopupResultHtml(
      targetOrigin,
      { type: 'google-os-oauth-complete', ok: false, error: 'Estado de autenticação inválido ou expirado.' },
      'Sessão expirada',
      'A validação de segurança do login expirou. Feche esta janela e tente novamente.',
    );
    return {
      status: 400,
      html: rendered.html,
      headers: {
        'Content-Security-Policy': rendered.csp,
        'Set-Cookie': clearFlowCookieHeader,
      },
    };
  }

  const cookies = parseCookies(readHeader(req.headers, 'cookie'));
  const rawTxCookie = cookies[flowCookieName] || cookies[OAUTH_COOKIE_NAME];
  if (!rawTxCookie) {
    const rendered = renderPopupResultHtml(
      targetOrigin,
      { type: 'google-os-oauth-complete', ok: false, error: 'Cookie de verificação PKCE ausente.' },
      'Verificação incompleta',
      'Não foi possível confirmar a origem do login. Tente conectar a conta novamente.',
    );
    return {
      status: 400,
      html: rendered.html,
      headers: {
        'Content-Security-Policy': rendered.csp,
        'Set-Cookie': clearFlowCookieHeader,
      },
    };
  }

  let tx: OAuthTxCookiePayload;
  try {
    const encPayload = JSON.parse(Buffer.from(rawTxCookie, 'base64url').toString('utf8'));
    const decrypted = decryptSecret(encPayload, cfg.encryptionKey, `oauth-tx::${verifiedState.uid}`);
    tx = JSON.parse(decrypted) as OAuthTxCookiePayload;
  } catch {
    const rendered = renderPopupResultHtml(
      targetOrigin,
      { type: 'google-os-oauth-complete', ok: false, error: 'Cookie de verificação inválido.' },
      'Falha na verificação',
      'Não foi possível validar o retorno do Google. Tente novamente.',
    );
    return {
      status: 400,
      html: rendered.html,
      headers: {
        'Content-Security-Policy': rendered.csp,
        'Set-Cookie': clearCookieHeader,
      },
    };
  }

  if (
    !constantTimeEquals(tx.nonce, verifiedState.nonce) ||
    tx.uid !== verifiedState.uid ||
    tx.origin !== verifiedState.origin
  ) {
    const rendered = renderPopupResultHtml(
      targetOrigin,
      { type: 'google-os-oauth-complete', ok: false, error: 'Estado OAuth não confere com a sessão.' },
      'Falha de segurança',
      'O retorno não corresponde à solicitação original. Tente novamente.',
    );
    return {
      status: 403,
      html: rendered.html,
      headers: {
        'Content-Security-Policy': rendered.csp,
        'Set-Cookie': clearCookieHeader,
      },
    };
  }

  const fetchFn = deps?.fetchImpl ?? fetch;
  try {
    const tokenRes = await withTimeout(
      fetchFn(GOOGLE_TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          redirect_uri: tx.redirectUri,
          grant_type: 'authorization_code',
          code_verifier: tx.codeVerifier,
        }).toString(),
      }),
      UPSTREAM_TIMEOUT_MS,
      'Tempo limite ao validar autorização no Google.',
    );

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
      error?: string;
    };

    if (!tokenRes.ok || !tokenJson.access_token) {
      const rendered = renderPopupResultHtml(
        targetOrigin,
        { type: 'google-os-oauth-complete', ok: false, error: 'Google recusou a troca do código de acesso.' },
        'Não foi possível conectar',
        'O Google não concluiu a autorização desta conta. Tente novamente.',
      );
      return {
        status: 502,
        html: rendered.html,
        headers: {
          'Content-Security-Policy': rendered.csp,
          'Set-Cookie': clearCookieHeader,
        },
      };
    }

    const userInfoRes = await withTimeout(
      fetchFn(GOOGLE_USERINFO_ENDPOINT, {
        method: 'GET',
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      }),
      UPSTREAM_TIMEOUT_MS,
      'Tempo limite ao consultar perfil da conta Google.',
    );
    const userInfo = (await userInfoRes.json()) as {
      email?: string;
      name?: string;
      picture?: string;
    };

    const email = (userInfo.email || '').trim().toLowerCase();
    if (!email) {
      const rendered = renderPopupResultHtml(
        targetOrigin,
        { type: 'google-os-oauth-complete', ok: false, error: 'Não foi possível identificar o e-mail da conta.' },
        'Conta não identificada',
        'O Google não informou o endereço de e-mail desta conta.',
      );
      return {
        status: 502,
        html: rendered.html,
        headers: {
          'Content-Security-Policy': rendered.csp,
          'Set-Cookie': clearCookieHeader,
        },
      };
    }

    const expiresInSec =
      typeof tokenJson.expires_in === 'number' && Number.isFinite(tokenJson.expires_in)
        ? Math.max(300, Math.trunc(tokenJson.expires_in))
        : 3300;
    const expiresAtMs = now + expiresInSec * 1000;
    const grantedScopes = (tokenJson.scope || '').split(/\s+/).filter(Boolean);

    let isPersistent = false;
    if (tokenJson.refresh_token) {
      const encryptedRefresh = encryptSecret(
        tokenJson.refresh_token,
        cfg.encryptionKey,
        buildTokenAad(verifiedState.uid, email),
        1,
      );
      await repo.upsertConnection({
        ownerUid: verifiedState.uid,
        ownerEmail: tx.ownerEmail,
        email,
        displayName: userInfo.name || email,
        avatarUrl: userInfo.picture,
        scopes: grantedScopes,
        refreshTokenCiphertext: encryptedRefresh.ciphertext,
        iv: encryptedRefresh.iv,
        authTag: encryptedRefresh.authTag,
        keyVersion: encryptedRefresh.keyVersion,
        accessTokenExpiresAtMs: expiresAtMs,
      });
      isPersistent = true;
    } else {
      // Google may omit refresh_token if the user already granted offline access earlier;
      // keep any existing vault entry healthy if already stored.
      const existing = await repo.listConnections(verifiedState.uid, email);
      if (existing.length > 0) {
        await repo.updateStatus(verifiedState.uid, email, {
          status: 'connected',
          accessTokenExpiresAtMs: expiresAtMs,
          lastError: null,
        });
        isPersistent = true;
      }
    }

    const warning = isPersistent
      ? undefined
      : 'O Google não emitiu token de renovação automática para esta conta. A sessão ficará ativa por cerca de 1 hora.';

    const rendered = renderPopupResultHtml(
      targetOrigin,
      {
        type: 'google-os-oauth-complete',
        ok: true,
        persistent: isPersistent,
        ...(warning ? { warning } : {}),
        account: {
          id: email,
          email,
          name: userInfo.name || email,
          avatar: userInfo.picture,
          accessToken: tokenJson.access_token,
          expiresIn: expiresInSec,
        },
      },
      'Conta conectada',
      isPersistent
        ? 'Tudo pronto com renovação automática. Esta janela será fechada.'
        : 'Conta conectada em modo temporário (~1h). Esta janela será fechada.',
    );
    return {
      status: 200,
      html: rendered.html,
      headers: {
        'Content-Security-Policy': rendered.csp,
        'Set-Cookie': clearFlowCookieHeader,
      },
    };
  } catch (err) {
    console.error('[api/auth/google/callback] Unexpected error:', err instanceof Error ? err.name : 'unknown');
    const rendered = renderPopupResultHtml(
      targetOrigin,
      { type: 'google-os-oauth-complete', ok: false, error: 'Falha ao concluir conexão com o Google.' },
      'Erro na conexão',
      'Não foi possível salvar esta conta agora. Feche a janela e tente novamente.',
    );
    return {
      status: 500,
      html: rendered.html,
      headers: {
        'Content-Security-Policy': rendered.csp,
        'Set-Cookie': clearFlowCookieHeader,
      },
    };
  }
}

interface RefreshedAccountTokenResult {
  accountId: string;
  email: string;
  name: string;
  avatar?: string;
  color?: string;
  status: 'connected' | 'needs_reconnect' | 'error';
  accessToken: string | null;
  expiresIn: number;
  errorCode?: string;
}

const inFlightTokenRefreshes = new Map<string, Promise<RefreshedAccountTokenResult>>();

/**
 * POST /api/auth/google/token
 * Silently refreshes short-lived access tokens for ALL connected Google accounts (or one `accountId`)
 * belonging to the verified Firebase user, isolating any revoked account without blocking the others.
 */
export async function handleGoogleOAuthTokens(
  req: GoogleOAuthApiRequest,
  deps?: GoogleOAuthApiDeps,
): Promise<GoogleOAuthApiResult> {
  const method = (req.method || '').toUpperCase();
  if (method !== 'POST' && method !== 'GET') {
    return { status: 405, body: { error: 'Método não permitido.' } };
  }
  if (!isSameOriginRequest(req.headers)) {
    return { status: 403, body: { error: 'Origem da requisição não autorizada.' } };
  }
  if (ipRateLimiter.isLimited(`ip:${req.ip || 'unknown'}`)) {
    return { status: 429, body: { error: 'Muitas requisições. Tente em instantes.' } };
  }

  // Lightweight unauthenticated capability probe so the frontend knows whether the Neon OAuth vault
  // is active BEFORE the user clicks "Add account" or "Reconnect" (never returns user data or secrets).
  if (method === 'GET') {
    const env = deps?.env ?? process.env;
    const cfg = resolveOAuthConfig(env);
    const repo = deps?.repo !== undefined ? deps.repo : createDefaultOAuthRepo(env);
    if (!cfg.configured || !repo) {
      return {
        status: 200,
        body: { configured: false, mode: 'client-popup' },
      };
    }
    return {
      status: 200,
      body: { configured: true, mode: 'neon-oauth' },
    };
  }

  const token = extractBearerToken(req.headers);
  if (!token) {
    return { status: 401, body: { error: 'Autenticação obrigatória.' } };
  }
  const verify = deps?.verifyToken || verifyFirebaseIdToken;
  const user = await verify(token);
  if (!user?.uid) {
    return { status: 401, body: { error: 'Sessão inválida ou expirada.' } };
  }
  if (userRateLimiter.isLimited(`uid:${user.uid}`)) {
    return { status: 429, body: { error: 'Muitas solicitações. Tente novamente em instantes.' } };
  }

  const env = deps?.env ?? process.env;
  const cfg = resolveOAuthConfig(env);
  const repo = deps?.repo !== undefined ? deps.repo : createDefaultOAuthRepo(env);
  if (!cfg.configured || !repo) {
    return {
      status: 503,
      body: {
        configured: false,
        mode: 'client-popup',
        accounts: [],
      },
    };
  }

  const bodyObj = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const targetAccountId =
    typeof bodyObj.accountId === 'string' && bodyObj.accountId.trim() && bodyObj.accountId !== 'all'
      ? bodyObj.accountId.trim().toLowerCase()
      : undefined;

  const fetchFn = deps?.fetchImpl ?? fetch;
  const now = (deps?.nowMs ?? Date.now)();

  try {
    const connections = await repo.listConnections(user.uid, targetAccountId);
    if (connections.length === 0) {
      return {
        status: 200,
        body: {
          configured: true,
          mode: 'neon-oauth',
          accounts: [],
        },
      };
    }

    const settled = await Promise.allSettled(
      connections.map(async (conn) => {
        const inflightKey = `${user.uid}::${conn.publicAccountId}`;
        const existingInFlight = inFlightTokenRefreshes.get(inflightKey);
        if (existingInFlight) {
          return existingInFlight;
        }

        const refreshPromise: Promise<RefreshedAccountTokenResult> = (async () => {
          let refreshToken: string;
          try {
            refreshToken = decryptSecret(
              {
                ciphertext: conn.refreshTokenCiphertext,
                iv: conn.iv,
                authTag: conn.authTag,
              },
              cfg.encryptionKey,
              buildTokenAad(user.uid, conn.email),
            );
          } catch {
            await repo.updateStatus(user.uid, conn.publicAccountId, {
              status: 'needs_reconnect',
              lastError: 'chave_criptografia_alterada',
            });
            return {
              accountId: conn.publicAccountId,
              email: conn.email,
              name: conn.displayName,
              avatar: conn.avatarUrl,
              color: conn.color,
              status: 'needs_reconnect' as const,
              accessToken: null,
              expiresIn: 0,
              errorCode: 'chave_criptografia_alterada',
            };
          }

          const tokenRes = await withTimeout(
            fetchFn(GOOGLE_TOKEN_ENDPOINT, {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams({
                client_id: cfg.clientId,
                client_secret: cfg.clientSecret,
                refresh_token: refreshToken,
                grant_type: 'refresh_token',
              }).toString(),
            }),
            UPSTREAM_TIMEOUT_MS,
            'Tempo limite ao renovar sessão da conta Google.',
          );

          const tokenJson = (await tokenRes.json()) as {
            access_token?: string;
            refresh_token?: string;
            expires_in?: number;
            scope?: string;
            error?: string;
          };

          if (!tokenRes.ok || !tokenJson.access_token) {
            const isRevoked =
              tokenJson.error === 'invalid_grant' || tokenJson.error === 'unauthorized_client';
            const errorCode = tokenJson.error || `http_${tokenRes.status}`;
            await repo.updateStatus(user.uid, conn.publicAccountId, {
              status: isRevoked ? 'needs_reconnect' : 'connected',
              lastError: errorCode,
            });
            return {
              accountId: conn.publicAccountId,
              email: conn.email,
              name: conn.displayName,
              avatar: conn.avatarUrl,
              color: conn.color,
              status: isRevoked ? ('needs_reconnect' as const) : ('error' as const),
              accessToken: null,
              expiresIn: 0,
              errorCode,
            };
          }

          const expiresInSec =
            typeof tokenJson.expires_in === 'number' && Number.isFinite(tokenJson.expires_in)
              ? Math.max(300, Math.trunc(tokenJson.expires_in))
              : 3300;
          const nextExpiresAtMs = now + expiresInSec * 1000;

          if (tokenJson.refresh_token && tokenJson.refresh_token !== refreshToken) {
            const rotatedEncrypted = encryptSecret(
              tokenJson.refresh_token,
              cfg.encryptionKey,
              buildTokenAad(user.uid, conn.email),
              conn.keyVersion || 1,
            );
            await repo.upsertConnection({
              ownerUid: user.uid,
              ownerEmail: user.email || conn.email,
              email: conn.email,
              displayName: conn.displayName,
              avatarUrl: conn.avatarUrl,
              color: conn.color,
              scopes: tokenJson.scope ? tokenJson.scope.split(/\s+/).filter(Boolean) : conn.scopes,
              refreshTokenCiphertext: rotatedEncrypted.ciphertext,
              iv: rotatedEncrypted.iv,
              authTag: rotatedEncrypted.authTag,
              keyVersion: rotatedEncrypted.keyVersion,
              accessTokenExpiresAtMs: nextExpiresAtMs,
            });
          } else {
            await repo.updateStatus(user.uid, conn.publicAccountId, {
              status: 'connected',
              accessTokenExpiresAtMs: nextExpiresAtMs,
              lastError: null,
            });
          }

          return {
            accountId: conn.publicAccountId,
            email: conn.email,
            name: conn.displayName,
            avatar: conn.avatarUrl,
            color: conn.color,
            status: 'connected' as const,
            accessToken: tokenJson.access_token,
            expiresIn: expiresInSec,
          };
        })();

        inFlightTokenRefreshes.set(inflightKey, refreshPromise);
        try {
          return await refreshPromise;
        } finally {
          if (inFlightTokenRefreshes.get(inflightKey) === refreshPromise) {
            inFlightTokenRefreshes.delete(inflightKey);
          }
        }
      }),
    );

    const accounts = settled.map((entry, idx) => {
      if (entry.status === 'fulfilled') return entry.value;
      const fallbackConn = connections[idx];
      return {
        accountId: fallbackConn.publicAccountId,
        email: fallbackConn.email,
        name: fallbackConn.displayName,
        avatar: fallbackConn.avatarUrl,
        color: fallbackConn.color,
        status: 'error' as const,
        accessToken: null,
        expiresIn: 0,
        errorCode: 'refresh_failed',
      };
    });

    return {
      status: 200,
      body: {
        configured: true,
        mode: 'neon-oauth',
        accounts,
      },
    };
  } catch (err) {
    console.error('[api/auth/google/token] Unexpected error:', err instanceof Error ? err.name : 'unknown');
    return { status: 500, body: { error: 'Não foi possível renovar as contas conectadas agora.' } };
  }
}

/**
 * DELETE /api/auth/google/disconnect { accountId }
 * Revokes the Google refresh token (best-effort) and deletes the stored connection for `ownerUid`.
 */
export async function handleGoogleOAuthDisconnect(
  req: GoogleOAuthApiRequest,
  deps?: GoogleOAuthApiDeps,
): Promise<GoogleOAuthApiResult> {
  if ((req.method || '').toUpperCase() !== 'DELETE') {
    return { status: 405, body: { error: 'Método não permitido.' } };
  }
  if (!isSameOriginRequest(req.headers)) {
    return { status: 403, body: { error: 'Origem da requisição não autorizada.' } };
  }
  if (ipRateLimiter.isLimited(`ip:${req.ip || 'unknown'}`)) {
    return { status: 429, body: { error: 'Muitas requisições. Tente em instantes.' } };
  }

  const token = extractBearerToken(req.headers);
  if (!token) {
    return { status: 401, body: { error: 'Autenticação obrigatória.' } };
  }
  const verify = deps?.verifyToken || verifyFirebaseIdToken;
  const user = await verify(token);
  if (!user?.uid) {
    return { status: 401, body: { error: 'Sessão inválida ou expirada.' } };
  }
  if (userRateLimiter.isLimited(`uid:${user.uid}`)) {
    return { status: 429, body: { error: 'Muitas solicitações. Tente novamente em instantes.' } };
  }

  const env = deps?.env ?? process.env;
  const cfg = resolveOAuthConfig(env);
  const repo = deps?.repo !== undefined ? deps.repo : createDefaultOAuthRepo(env);
  if (!cfg.configured || !repo) {
    return { status: 503, body: { configured: false, mode: 'client-popup' } };
  }

  const bodyObj = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const accountId = typeof bodyObj.accountId === 'string' ? bodyObj.accountId.trim().toLowerCase().slice(0, 254) : '';
  if (!accountId) {
    return { status: 400, body: { error: 'Informe a conta para desconectar.' } };
  }

  const fetchFn = deps?.fetchImpl ?? fetch;
  try {
    const existing = await repo.listConnections(user.uid, accountId);
    if (existing.length > 0) {
      try {
        const refreshToken = decryptSecret(
          {
            ciphertext: existing[0].refreshTokenCiphertext,
            iv: existing[0].iv,
            authTag: existing[0].authTag,
          },
          cfg.encryptionKey,
          buildTokenAad(user.uid, existing[0].email),
        );
        await withTimeout(
          fetchFn(GOOGLE_REVOKE_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ token: refreshToken }).toString(),
          }),
          5_000,
          'Timeout revogando token',
        ).catch(() => undefined);
      } catch {
        // Proceed with local vault cleanup even if decryption or Google revoke fails.
      }
    }

    const deleted = await repo.deleteConnection(user.uid, accountId);
    return {
      status: 200,
      body: { configured: true, deleted },
    };
  } catch (err) {
    console.error('[api/auth/google/disconnect] Unexpected error:', err instanceof Error ? err.name : 'unknown');
    return { status: 500, body: { error: 'Não foi possível desconectar a conta agora.' } };
  }
}
