import { fetchWithTimeout } from './perfUtils';

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';
const GIS_LOAD_TIMEOUT_MS = 12_000;
const GIS_AUTH_TIMEOUT_MS = 120_000;
const USERINFO_TIMEOUT_MS = 10_000;

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface GisErrorCallback {
  type?: string;
  message?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
}

interface GoogleIdentityWindow extends Window {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient: (config: {
          client_id: string;
          scope: string;
          hint?: string;
          prompt?: string;
          include_granted_scopes?: boolean;
          callback: (response: GisTokenResponse) => void;
          error_callback?: (error: GisErrorCallback) => void;
        }) => GisTokenClient;
        revoke?: (token: string, done?: () => void) => void;
      };
    };
  };
}

let gisScriptPromise: Promise<void> | null = null;

function unrefTimer(timer: ReturnType<typeof setTimeout>): void {
  const maybeNodeTimer = timer as unknown as { unref?: () => void };
  if (typeof maybeNodeTimer?.unref === 'function') {
    maybeNodeTimer.unref();
  }
}

export function isGoogleIdentityScriptReady(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as GoogleIdentityWindow;
  return Boolean(win.google?.accounts?.oauth2?.initTokenClient);
}

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google Identity Services requer um navegador ativo.'));
  }
  const win = window as GoogleIdentityWindow;
  if (win.google?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve();
  }
  if (gisScriptPromise) return gisScriptPromise;

  gisScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SCRIPT_URL}"]`);
    const timer = setTimeout(() => {
      gisScriptPromise = null;
      reject(new Error('Tempo limite ao carregar o Google Identity Services. Verifique sua conexão.'));
    }, GIS_LOAD_TIMEOUT_MS);
    unrefTimer(timer);

    const onSuccess = (scriptEl?: HTMLScriptElement | null) => {
      clearTimeout(timer);
      if (win.google?.accounts?.oauth2?.initTokenClient) {
        if (scriptEl) scriptEl.dataset.gisStatus = 'loaded';
        resolve();
      } else {
        if (scriptEl) scriptEl.dataset.gisStatus = 'error';
        gisScriptPromise = null;
        reject(new Error('Biblioteca de login do Google carregou sem suporte a OAuth2.'));
      }
    };

    const onError = (scriptEl?: HTMLScriptElement | null) => {
      clearTimeout(timer);
      if (scriptEl) scriptEl.dataset.gisStatus = 'error';
      gisScriptPromise = null;
      reject(new Error('Não foi possível carregar o script de login do Google (accounts.google.com).'));
    };

    // Only attach to an existing script if it is actively loading right now.
    // A previously failed or stale tag without initTokenClient would otherwise hang until timeout.
    if (existing && existing.dataset.gisStatus === 'loading') {
      existing.addEventListener('load', () => onSuccess(existing), { once: true });
      existing.addEventListener('error', () => onError(existing), { once: true });
      return;
    }
    if (existing) {
      existing.remove();
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.dataset.gisStatus = 'loading';
    script.onload = () => onSuccess(script);
    script.onerror = () => onError(script);
    document.head.appendChild(script);
  });

  return gisScriptPromise;
}

export function preloadGoogleIdentityScript(): void {
  void loadGoogleIdentityScript().catch(() => {});
}

export interface ByokGoogleAuthResult {
  accessToken: string;
  expiresIn: number;
  email: string;
  name: string;
  avatar?: string;
}

/**
 * Authenticates a Google account directly in the browser against the customer's OWN Google Cloud
 * OAuth Client ID via Google Identity Services (zero server hop, zero shared OAuth quota).
 */
export async function requestByokGoogleAccessToken(params: {
  clientId: string;
  scopes: readonly string[];
  loginHint?: string;
  prompt?: '' | 'none' | 'select_account' | 'consent' | 'select_account consent';
  timeoutMs?: number;
}): Promise<ByokGoogleAuthResult> {
  await loadGoogleIdentityScript();
  const win = window as GoogleIdentityWindow;
  const oauth2 = win.google?.accounts?.oauth2;
  if (!oauth2?.initTokenClient) {
    throw new Error('Serviço de login Google indisponível neste navegador.');
  }

  const scopeString = Array.from(
    new Set([
      'openid',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile',
      ...params.scopes,
    ]),
  ).join(' ');

  const authTimeoutMs =
    typeof params.timeoutMs === 'number' && Number.isFinite(params.timeoutMs) && params.timeoutMs > 0
      ? params.timeoutMs
      : GIS_AUTH_TIMEOUT_MS;

  const tokenData = await new Promise<{ accessToken: string; expiresIn: number }>((resolve, reject) => {
    let settled = false;
    const timeoutTimer = setTimeout(() => {
      const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'este endereço';
      finishError(
        new Error(
          `O login com sua credencial OAuth expirou sem resposta do Google. Confira se ${origin} está autorizado no Google Cloud Console e tente novamente.`,
        ),
      );
    }, authTimeoutMs);

    const finishError = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutTimer);
      reject(err);
    };
    const finishOk = (val: { accessToken: string; expiresIn: number }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutTimer);
      resolve(val);
    };

    const client = oauth2.initTokenClient({
      client_id: params.clientId,
      scope: scopeString,
      hint: params.loginHint?.trim() || undefined,
      include_granted_scopes: true,
      callback: (resp) => {
        if (resp.error) {
          if (resp.error === 'access_denied') {
            finishError(new Error('Permissão negada pelo usuário na janela do Google.'));
            return;
          }
          finishError(
            new Error(
              resp.error_description ||
                `Erro OAuth (${resp.error}). Confira se a origem ${window.location.origin} está autorizada no seu Google Cloud Console.`,
            ),
          );
          return;
        }
        const token = (resp.access_token || '').trim();
        if (!token) {
          finishError(new Error('O Google não retornou um token de acesso válido.'));
          return;
        }
        const expiresRaw = Number(resp.expires_in);
        const expiresIn = Number.isFinite(expiresRaw) && expiresRaw > 60 ? expiresRaw : 3300;
        finishOk({ accessToken: token, expiresIn });
      },
      error_callback: (err) => {
        if (err.type === 'popup_closed') {
          const cancelled = new Error('Login do Google cancelado.') as Error & { code?: string };
          cancelled.code = 'auth/popup-closed-by-user';
          finishError(cancelled);
          return;
        }
        if (err.type === 'popup_failed_to_open') {
          const blocked = new Error(
            'O navegador bloqueou a janela de login do Google. Libere pop-ups para este endereço e tente novamente.',
          ) as Error & { code?: string };
          blocked.code = 'auth/popup-blocked';
          finishError(blocked);
          return;
        }
        finishError(
          new Error(
            err.message ||
              `Não foi possível abrir o login com sua credencial OAuth. Verifique se ${window.location.origin} está liberado no Google Cloud Console.`,
          ),
        );
      },
    });

    client.requestAccessToken({
      prompt: params.prompt ?? 'select_account',
      hint: params.loginHint?.trim() || undefined,
    });
  });

  const userInfoRes = await fetchWithTimeout(
    GOOGLE_USERINFO_URL,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenData.accessToken}` },
    },
    USERINFO_TIMEOUT_MS,
  );

  if (!userInfoRes.ok) {
    throw new Error('Token recebido, mas não foi possível ler o perfil da conta Google conectada.');
  }

  const profile = (await userInfoRes.json()) as {
    email?: string;
    name?: string;
    picture?: string;
  };
  const email = (profile.email || '').trim().toLowerCase();
  if (!email) {
    throw new Error('A conta Google conectada não retornou um endereço de e-mail.');
  }

  return {
    accessToken: tokenData.accessToken,
    expiresIn: tokenData.expiresIn,
    email,
    name: (profile.name || email.split('@')[0] || 'Usuário').trim(),
    avatar: typeof profile.picture === 'string' && profile.picture.trim() ? profile.picture.trim() : undefined,
  };
}

export function revokeByokGoogleToken(token: string): void {
  if (typeof window === 'undefined' || !token) return;
  const win = window as GoogleIdentityWindow;
  try {
    win.google?.accounts?.oauth2?.revoke?.(token);
  } catch {
    // ignore revoke errors
  }
}
