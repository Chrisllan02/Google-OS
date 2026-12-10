export const BYOK_GOOGLE_OAUTH_STORAGE_KEY = 'workspace_byok_google_oauth_v1';
export const BYOK_GEMINI_KEY_STORAGE_KEY = 'workspace_byok_gemini_key_v1';

export type ByokGoogleCredentialType = 'web' | 'installed' | 'manual';

export interface ByokGoogleOAuthConfig {
  enabled: boolean;
  clientId: string;
  projectId?: string;
  credentialType: ByokGoogleCredentialType;
  javascriptOrigins?: string[];
  updatedAt?: string;
}

export interface ParsedGoogleOAuthCredentialResult {
  valid: boolean;
  clientId?: string;
  projectId?: string;
  credentialType?: ByokGoogleCredentialType;
  javascriptOrigins?: string[];
  discardedSecret?: boolean;
  warnings: string[];
  error?: string;
}

export const DEFAULT_BYOK_GOOGLE_OAUTH_CONFIG: ByokGoogleOAuthConfig = {
  enabled: false,
  clientId: '',
  credentialType: 'manual',
};

const GOOGLE_CLIENT_ID_REGEX = /^[0-9]{6,25}-[a-zA-Z0-9_-]{8,128}\.apps\.googleusercontent\.com$/;
const GEMINI_API_KEY_REGEX = /^AIza[0-9A-Za-z_-]{25,100}$/;

export function validateGoogleOAuthClientId(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = (raw || '').trim();
  if (!normalized) {
    return {
      valid: false,
      normalized: '',
      error: 'Informe o Client ID do Google Cloud (termina com .apps.googleusercontent.com).',
    };
  }
  if (!GOOGLE_CLIENT_ID_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      error:
        'Formato inválido. Um Client ID do Google tem o formato 123456789-abcdef.apps.googleusercontent.com.',
    };
  }
  return { valid: true, normalized };
}

/**
 * Parses either a full Google Cloud downloaded `client_secret_*.json` file OR a plain Client ID string.
 * Any `client_secret` field found in the JSON is intentionally discarded so no OAuth secret is ever
 * stored in browser localStorage.
 */
export function parseGoogleOAuthCredentialsJson(
  rawInput: string,
  currentOrigin?: string,
): ParsedGoogleOAuthCredentialResult {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      warnings: [],
      error: 'Cole o Client ID ou importe o arquivo JSON baixado do Google Cloud Console.',
    };
  }

  if (!trimmed.startsWith('{')) {
    const check = validateGoogleOAuthClientId(trimmed);
    if (!check.valid) {
      return { valid: false, warnings: [], error: check.error };
    }
    return {
      valid: true,
      clientId: check.normalized,
      credentialType: 'manual',
      warnings: [],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      valid: false,
      warnings: [],
      error: 'O arquivo JSON está inválido ou incompleto. Baixe novamente em Google Cloud > Credenciais.',
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      valid: false,
      warnings: [],
      error: 'Formato JSON não reconhecido para credencial OAuth do Google.',
    };
  }

  const root = parsed as Record<string, unknown>;
  let section: Record<string, unknown> | null = null;
  let credentialType: ByokGoogleCredentialType = 'web';

  if (root.web && typeof root.web === 'object') {
    section = root.web as Record<string, unknown>;
    credentialType = 'web';
  } else if (root.installed && typeof root.installed === 'object') {
    section = root.installed as Record<string, unknown>;
    credentialType = 'installed';
  } else if (typeof root.client_id === 'string') {
    section = root;
    credentialType = 'web';
  }

  if (!section) {
    return {
      valid: false,
      warnings: [],
      error: 'Este JSON não contém um bloco "web" ou "installed" de credencial OAuth do Google.',
    };
  }

  const clientIdRaw = typeof section.client_id === 'string' ? section.client_id : '';
  const idCheck = validateGoogleOAuthClientId(clientIdRaw);
  if (!idCheck.valid) {
    return {
      valid: false,
      warnings: [],
      error: idCheck.error || 'Client ID ausente ou inválido no arquivo JSON.',
    };
  }

  const projectId =
    typeof section.project_id === 'string' && section.project_id.trim()
      ? section.project_id.trim().slice(0, 120)
      : undefined;

  const javascriptOrigins = Array.isArray(section.javascript_origins)
    ? section.javascript_origins
        .filter((o): o is string => typeof o === 'string' && o.trim().length > 0)
        .map((o) => o.trim().replace(/\/+$/, ''))
        .slice(0, 20)
    : undefined;

  const discardedSecret = typeof section.client_secret === 'string' && section.client_secret.trim().length > 0;
  const warnings: string[] = [];

  if (credentialType === 'installed') {
    warnings.push(
      'Esta credencial é do tipo "Aplicativo para computador". Para funcionar no navegador, crie uma credencial do tipo "Aplicativo da Web" e libere a origem atual.',
    );
  }

  const cleanOrigin = (currentOrigin || '').trim().replace(/\/+$/, '');
  if (
    credentialType === 'web' &&
    cleanOrigin &&
    javascriptOrigins &&
    javascriptOrigins.length > 0 &&
    !javascriptOrigins.some((o) => o.toLowerCase() === cleanOrigin.toLowerCase())
  ) {
    warnings.push(
      `A origem atual (${cleanOrigin}) não aparece em "Origens JavaScript autorizadas" neste JSON. Adicione-a no Google Cloud Console para o login funcionar sem bloqueio.`,
    );
  }

  if (discardedSecret) {
    warnings.push(
      'O campo client_secret foi descartado automaticamente por segurança. No navegador o Google OS usa apenas o Client ID público.',
    );
  }

  return {
    valid: true,
    clientId: idCheck.normalized,
    projectId,
    credentialType,
    javascriptOrigins,
    discardedSecret,
    warnings,
  };
}

export function parseStoredByokGoogleOAuthConfig(raw: string | null): ByokGoogleOAuthConfig {
  if (!raw) return { ...DEFAULT_BYOK_GOOGLE_OAUTH_CONFIG };
  try {
    const parsed = JSON.parse(raw) as Partial<ByokGoogleOAuthConfig>;
    const idCheck = validateGoogleOAuthClientId(typeof parsed.clientId === 'string' ? parsed.clientId : '');
    if (!idCheck.valid) return { ...DEFAULT_BYOK_GOOGLE_OAUTH_CONFIG };
    const credentialType: ByokGoogleCredentialType =
      parsed.credentialType === 'web' || parsed.credentialType === 'installed' ? parsed.credentialType : 'manual';
    return {
      enabled: parsed.enabled !== false,
      clientId: idCheck.normalized,
      projectId: typeof parsed.projectId === 'string' ? parsed.projectId.slice(0, 120) : undefined,
      credentialType,
      javascriptOrigins: Array.isArray(parsed.javascriptOrigins)
        ? parsed.javascriptOrigins.filter((o): o is string => typeof o === 'string').slice(0, 20)
        : undefined,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
    };
  } catch {
    return { ...DEFAULT_BYOK_GOOGLE_OAUTH_CONFIG };
  }
}

export function loadByokGoogleOAuthConfig(): ByokGoogleOAuthConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_BYOK_GOOGLE_OAUTH_CONFIG };
  try {
    return parseStoredByokGoogleOAuthConfig(window.localStorage.getItem(BYOK_GOOGLE_OAUTH_STORAGE_KEY));
  } catch {
    return { ...DEFAULT_BYOK_GOOGLE_OAUTH_CONFIG };
  }
}

export function saveByokGoogleOAuthConfig(config: ByokGoogleOAuthConfig): ByokGoogleOAuthConfig {
  const idCheck = validateGoogleOAuthClientId(config.clientId);
  if (!idCheck.valid) {
    throw new Error(idCheck.error || 'Client ID do Google inválido.');
  }
  const clean: ByokGoogleOAuthConfig = {
    enabled: Boolean(config.enabled),
    clientId: idCheck.normalized,
    projectId: config.projectId ? config.projectId.trim().slice(0, 120) : undefined,
    credentialType: config.credentialType || 'manual',
    javascriptOrigins: Array.isArray(config.javascriptOrigins) ? config.javascriptOrigins.slice(0, 20) : undefined,
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(BYOK_GOOGLE_OAUTH_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // ignore storage quota errors
    }
  }
  return clean;
}

export function clearByokGoogleOAuthConfig(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(BYOK_GOOGLE_OAUTH_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function hasActiveByokGoogleClientId(): boolean {
  const cfg = loadByokGoogleOAuthConfig();
  return cfg.enabled && validateGoogleOAuthClientId(cfg.clientId).valid;
}

export function validateGeminiApiKey(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = (raw || '').trim();
  if (!normalized) {
    return {
      valid: false,
      normalized: '',
      error: 'Cole sua chave do Google AI Studio (começa com AIza).',
    };
  }
  if (/\s/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'A chave não pode conter espaços ou quebras de linha.',
    };
  }
  if (!GEMINI_API_KEY_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Formato inválido. Chaves do Google AI Studio começam com "AIza" e têm cerca de 39 caracteres.',
    };
  }
  return { valid: true, normalized };
}

export function maskApiKey(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.length <= 10) return '••••••••';
  return `${trimmed.slice(0, 6)}••••••${trimmed.slice(-4)}`;
}

export interface KeyStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export function loadByokGeminiKey(
  localStore?: KeyStorageLike | null,
  sessionStore?: KeyStorageLike | null,
): { key: string; persisted: boolean } {
  const sStore =
    sessionStore !== undefined
      ? sessionStore
      : typeof window !== 'undefined'
        ? window.sessionStorage
        : null;
  const lStore =
    localStore !== undefined
      ? localStore
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;

  try {
    const fromSession = (sStore?.getItem(BYOK_GEMINI_KEY_STORAGE_KEY) || '').trim();
    if (fromSession) {
      return { key: fromSession, persisted: false };
    }
  } catch {
    // ignore
  }
  try {
    const fromLocal = (lStore?.getItem(BYOK_GEMINI_KEY_STORAGE_KEY) || '').trim();
    if (fromLocal) {
      return { key: fromLocal, persisted: true };
    }
  } catch {
    // ignore
  }
  return { key: '', persisted: true };
}

export function saveByokGeminiKey(
  rawKey: string,
  persistOnDevice: boolean,
  localStore?: KeyStorageLike | null,
  sessionStore?: KeyStorageLike | null,
): string {
  const check = validateGeminiApiKey(rawKey);
  if (!check.valid) {
    throw new Error(check.error || 'Chave Gemini inválida.');
  }
  const sStore =
    sessionStore !== undefined
      ? sessionStore
      : typeof window !== 'undefined'
        ? window.sessionStorage
        : null;
  const lStore =
    localStore !== undefined
      ? localStore
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;

  try {
    if (persistOnDevice) {
      sStore?.removeItem(BYOK_GEMINI_KEY_STORAGE_KEY);
      lStore?.setItem(BYOK_GEMINI_KEY_STORAGE_KEY, check.normalized);
    } else {
      lStore?.removeItem(BYOK_GEMINI_KEY_STORAGE_KEY);
      sStore?.setItem(BYOK_GEMINI_KEY_STORAGE_KEY, check.normalized);
    }
  } catch {
    // ignore storage quota errors
  }
  return check.normalized;
}

export function clearByokGeminiKey(
  localStore?: KeyStorageLike | null,
  sessionStore?: KeyStorageLike | null,
): void {
  const sStore =
    sessionStore !== undefined
      ? sessionStore
      : typeof window !== 'undefined'
        ? window.sessionStorage
        : null;
  const lStore =
    localStore !== undefined
      ? localStore
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  try {
    sStore?.removeItem(BYOK_GEMINI_KEY_STORAGE_KEY);
    lStore?.removeItem(BYOK_GEMINI_KEY_STORAGE_KEY);
  } catch {
    // ignore
  }
}
