import { auth } from './firebase';

const OAUTH_START_ENDPOINT = '/api/auth/google/start';
const OAUTH_TOKEN_ENDPOINT = '/api/auth/google/token';
const OAUTH_DISCONNECT_ENDPOINT = '/api/auth/google/disconnect';
const UNCONFIGURED_COOLDOWN_MS = 5 * 60_000;
const REQUEST_TIMEOUT_MS = 10_000;
const POPUP_TIMEOUT_MS = 3 * 60_000;

let unconfiguredUntilMs = 0;
let serverOAuthAvailability: 'unknown' | 'available' | 'unavailable' = 'unknown';

export function isServerOAuthAvailable(): boolean {
  return serverOAuthAvailability === 'available' && Date.now() >= unconfiguredUntilMs;
}

export function getServerOAuthAvailability(): 'unknown' | 'available' | 'unavailable' {
  if (serverOAuthAvailability === 'unavailable' && Date.now() >= unconfiguredUntilMs) return 'unknown';
  return serverOAuthAvailability;
}

export interface ServerOAuthAccountToken {
  accountId: string;
  email: string;
  name: string;
  avatar?: string;
  color?: string;
  status: 'connected' | 'needs_reconnect' | 'error';
  accessToken: string | null;
  expiresIn: number;
}

export interface ServerOAuthPopupResult {
  configured: boolean;
  ok: boolean;
  persistent?: boolean;
  cancelled?: boolean;
  error?: string;
  account?: {
    id: string;
    email: string;
    name: string;
    avatar?: string;
    accessToken: string;
    expiresIn: number;
  };
}

function canAttemptServerOAuth(): boolean {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (Date.now() < unconfiguredUntilMs) return false;
  return Boolean(auth.currentUser);
}

async function buildAuthHeaders(): Promise<Record<string, string> | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    const idToken = await user.getIdToken();
    if (!idToken) return null;
    return {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
      'X-Requested-With': 'GoogleOS',
    };
  } catch {
    return null;
  }
}

async function fetchWithGuard(input: string, init: RequestInit): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(input, { ...init, signal: controller.signal, credentials: 'same-origin' });
    if (res.status === 503 || res.status === 404) {
      serverOAuthAvailability = 'unavailable';
      unconfiguredUntilMs = Date.now() + UNCONFIGURED_COOLDOWN_MS;
    }
    return res;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches silently refreshed access tokens for all Google accounts stored in the server vault
 * (Neon `oauth_connections`), allowing multi-account sessions to survive page reloads (F5).
 */
export async function fetchPersistentGoogleTokens(accountId?: string): Promise<{
  configured: boolean;
  accounts: ServerOAuthAccountToken[];
}> {
  if (!canAttemptServerOAuth()) {
    return { configured: Date.now() >= unconfiguredUntilMs, accounts: [] };
  }
  const headers = await buildAuthHeaders();
  if (!headers) return { configured: true, accounts: [] };

  const res = await fetchWithGuard(OAUTH_TOKEN_ENDPOINT, {
    method: 'POST',
    headers,
    body: JSON.stringify(accountId ? { accountId } : {}),
  });
  if (res && (res.status === 503 || res.status === 404)) {
    return { configured: false, accounts: [] };
  }
  if (!res?.ok) {
    return { configured: true, accounts: [] };
  }
  try {
    const data = (await res.json()) as {
      configured?: boolean;
      accounts?: ServerOAuthAccountToken[];
    };
    if (!data?.configured) {
      serverOAuthAvailability = 'unavailable';
      unconfiguredUntilMs = Date.now() + UNCONFIGURED_COOLDOWN_MS;
      return { configured: false, accounts: [] };
    }
    serverOAuthAvailability = 'available';
    return {
      configured: true,
      accounts: Array.isArray(data.accounts) ? data.accounts : [],
    };
  } catch {
    return { configured: true, accounts: [] };
  }
}

/**
 * Initiates the server-side offline OAuth popup so the connected account's refresh token is stored
 * encrypted in Neon. Returns `{ configured: false }` cleanly when the server vault isn't configured,
 * allowing callers to fall back to the client Firebase popup.
 */
export async function startServerGoogleOAuthPopup(loginHint?: string): Promise<ServerOAuthPopupResult> {
  if (!canAttemptServerOAuth()) {
    return { configured: false, ok: false };
  }

  const width = 520;
  const height = 680;
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
  // Opened before any await, otherwise popup blockers no longer see a user gesture.
  const popup = window.open(
    '',
    'google_os_oauth_connect',
    `popup=yes,width=${width},height=${height},left=${left},top=${top},noopener=no`,
  );
  if (!popup) {
    return {
      configured: true,
      ok: false,
      error: 'O navegador bloqueou o popup de login do Google. Libere popups para este endereço e tente novamente.',
    };
  }
  const abort = (result: ServerOAuthPopupResult): ServerOAuthPopupResult => {
    const closedByUser = popup.closed;
    try {
      popup.close();
    } catch {
      // ignore
    }
    return closedByUser ? { configured: true, ok: false, cancelled: true } : result;
  };

  const headers = await buildAuthHeaders();
  if (!headers) return abort({ configured: false, ok: false });

  const res = await fetchWithGuard(OAUTH_START_ENDPOINT, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      loginHint,
      ownerEmail: auth.currentUser?.email || undefined,
    }),
  });
  if (!res || res.status === 503 || res.status === 404) {
    return abort({ configured: false, ok: false });
  }
  if (!res.ok) {
    let error = 'Não foi possível iniciar a conexão da conta Google.';
    try {
      const data = (await res.json()) as { error?: unknown };
      if (typeof data?.error === 'string' && data.error) error = data.error;
    } catch {
      // keep generic message
    }
    return abort({ configured: true, ok: false, error });
  }

  let authUrl = '';
  try {
    const data = (await res.json()) as { configured?: boolean; authUrl?: string };
    if (data?.configured && data.authUrl) authUrl = data.authUrl;
  } catch {
    // handled below
  }
  if (!authUrl || popup.closed) {
    return abort({ configured: false, ok: false });
  }
  popup.location.href = authUrl;

  return await new Promise<ServerOAuthPopupResult>((resolve) => {
    let settled = false;
    const finish = (result: ServerOAuthPopupResult) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMessage);
      clearInterval(closePoll);
      clearTimeout(timeoutId);
      resolve(result);
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as Record<string, unknown> | null;
      if (!data || data.type !== 'google-os-oauth-complete') return;
      if (data.ok === true && data.account && typeof data.account === 'object') {
        const acc = data.account as Record<string, unknown>;
        const email = typeof acc.email === 'string' ? acc.email.trim().toLowerCase() : '';
        const accessToken = typeof acc.accessToken === 'string' ? acc.accessToken : '';
        if (email && accessToken) {
          finish({
            configured: true,
            ok: true,
            persistent: Boolean(data.persistent),
            account: {
              id: email,
              email,
              name: typeof acc.name === 'string' && acc.name ? acc.name : email,
              avatar: typeof acc.avatar === 'string' ? acc.avatar : undefined,
              accessToken,
              expiresIn: typeof acc.expiresIn === 'number' ? acc.expiresIn : 3300,
            },
          });
          return;
        }
      }
      finish({
        configured: true,
        ok: false,
        error: typeof data.error === 'string' ? data.error : 'Não foi possível conectar a conta Google.',
      });
    };

    window.addEventListener('message', onMessage);

    const closePoll = setInterval(() => {
      try {
        if (popup.closed) {
          clearInterval(closePoll);
          // The result message can arrive after the window is already reported as closed.
          setTimeout(() => finish({ configured: true, ok: false, cancelled: true }), 700);
        }
      } catch {
        // ignore COOP cross-origin checks while Google page is loaded
      }
    }, 500);

    const timeoutId = setTimeout(() => {
      try {
        if (!popup.closed) popup.close();
      } catch {
        // ignore
      }
      finish({ configured: true, ok: false, error: 'Tempo limite da autenticação Google excedido.' });
    }, POPUP_TIMEOUT_MS);
  });
}

export async function disconnectServerGoogleOAuth(accountId: string): Promise<boolean> {
  if (!accountId || !canAttemptServerOAuth()) return false;
  const headers = await buildAuthHeaders();
  if (!headers) return false;
  const res = await fetchWithGuard(OAUTH_DISCONNECT_ENDPOINT, {
    method: 'DELETE',
    headers,
    body: JSON.stringify({ accountId }),
    keepalive: true,
  });
  return Boolean(res?.ok);
}

export function resetServerOAuthCooldownForTests(): void {
  unconfiguredUntilMs = 0;
  serverOAuthAvailability = 'unknown';
}

export function resetServerOAuthAvailabilityForTests(): void {
  resetServerOAuthCooldownForTests();
}
