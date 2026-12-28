import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserPopupRedirectResolver,
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  initializeAuth,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

import { WORKSPACE_SCOPES, setOnWorkspaceUnauthorized } from './googleWorkspaceApi';
import { extractFirebaseUserPhotoUrl, isPhotoUrl } from './avatars';
import {
  CONNECTED_ACCOUNTS_STORAGE_KEY,
  DEFAULT_GOOGLE_CAPABILITIES,
  clearStoredAccounts,
  confirmAccountRemoval,
  filterAccounts,
  getAccountsOwner,
  setAccountsOwner,
  isAccountRemovalConfirmed,
  isAccountRemoved,
  markAccountRemoved,
  unmarkAccountRemoved,
  loadStoredAccounts,
  normalizeAccountId,
  removeAccountRecord,
  saveStoredAccounts,
  serializeAccountsForStorage,
  upsertAccountRecord,
  type AccountFilter,
  type ConnectedAccountRecord,
  type GoogleAccountRecord,
} from './accountsStore';
import { registerConnector, resolveAccountStatus } from './connectorRegistry';
import {
  disconnectServerGoogleOAuth,
  fetchPersistentGoogleTokens,
  getServerOAuthAvailability,
  isServerOAuthAvailable,
  startServerGoogleOAuthPopup,
} from './serverOAuth';
import { hasActiveByokGoogleClientId, loadByokGoogleOAuthConfig } from './byokConfig';
import {
  preloadGoogleIdentityScript,
  requestByokGoogleAccessToken,
  revokeByokGoogleToken,
} from './googleGisOAuth';

export type GoogleSignInUserLike = Pick<User, 'uid' | 'email' | 'displayName' | 'photoURL'> & {
  providerData?: User['providerData'];
};

// VITE_FIREBASE_API_KEY vem do build; o JSON fica só como reserva
const appConfig = {
  ...firebaseConfig,
  apiKey: import.meta.env?.VITE_FIREBASE_API_KEY?.trim() || firebaseConfig.apiKey,
};

const app = initializeApp(appConfig);
export const auth = getAuth(app);
const configuredDbId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
export const db: Firestore = configuredDbId ? getFirestore(app, configuredDbId) : getFirestore(app);

const SECONDARY_AUTH_APP_NAME = 'workspace-multi-account-auth';
let secondaryAuthInstance: Auth | null = null;

function getSecondaryGoogleAuth(): Auth {
  if (secondaryAuthInstance) return secondaryAuthInstance;
  const existing = getApps().find((a: FirebaseApp) => a.name === SECONDARY_AUTH_APP_NAME);
  const secondaryApp = existing ?? initializeApp(appConfig, SECONDARY_AUTH_APP_NAME);
  try {
    secondaryAuthInstance = initializeAuth(secondaryApp, {
      persistence: inMemoryPersistence,
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    secondaryAuthInstance = getAuth(secondaryApp);
  }
  return secondaryAuthInstance;
}

export function formatGoogleAuthError(err: unknown): string {
  const code = typeof err === 'object' && err && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  if (/api-key-not-valid|invalid-api-key|api-key-expired/.test(`${code} ${msg}`)) {
    return 'O login do Google está sem uma chave válida do Firebase. Atualize VITE_FIREBASE_API_KEY na Vercel e publique de novo.';
  }
  if (code === 'auth/popup-blocked' || msg.includes('popup-blocked')) {
    return 'O navegador bloqueou a janela de login do Google. Libere pop-ups para este endereço e tente novamente.';
  }
  if (code === 'auth/popup-closed-by-user' || msg.includes('popup-closed-by-user')) {
    return '';
  }
  if (code === 'auth/cancelled-popup-request' || msg.includes('cancelled-popup-request')) {
    return 'Já existe uma janela de login do Google aberta. Conclua ou feche a janela anterior e tente novamente.';
  }
  if (
    code === 'auth/unauthorized-domain' ||
    msg.includes('unauthorized-domain') ||
    msg.toLowerCase().includes('domain is unauthorized') ||
    msg.toLowerCase().includes('requested action is invalid')
  ) {
    const host = typeof window !== 'undefined' && window.location?.hostname ? ` (${window.location.hostname})` : '';
    return `O domínio${host} não está autorizado no Firebase Authentication deste projeto. Adicione-o em Domínios autorizados no Firebase Console ou conecte com seu Client ID do Google Cloud abaixo.`;
  }
  if (code === 'auth/network-request-failed' || msg.includes('network-request-failed')) {
    return 'Falha de rede ao conectar com o Google. Verifique sua conexão e tente novamente.';
  }
  return 'Não foi possível conectar a conta Google. Tente novamente.';
}

function buildGoogleProvider(options?: {
  loginHint?: string;
  forceAccountPicker?: boolean;
  forceConsent?: boolean;
}): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  const customParams: Record<string, string> = {
    include_granted_scopes: 'true',
  };
  if (options?.forceAccountPicker && options?.forceConsent) {
    customParams.prompt = 'select_account consent';
  } else if (options?.forceAccountPicker) {
    customParams.prompt = 'select_account';
  } else if (options?.forceConsent) {
    customParams.prompt = 'consent';
  }
  if (options?.loginHint?.trim()) {
    customParams.login_hint = options.loginHint.trim();
    if (!customParams.prompt) customParams.prompt = 'select_account';
  }
  provider.setCustomParameters(customParams);
  return provider;
}

function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

// Short-lived OAuth access tokens stay strictly inside tab-scoped memory / sessionStorage
// (never localStorage or server unless Neon server vault is explicitly configured).
const WORKSPACE_TOKEN_TTL_MS = 58 * 60 * 1000;
const SILENT_REFRESH_LEAD_MS = 5 * 60 * 1000;
const DEFAULT_ACCOUNT_STORAGE_KEY = 'workspace_default_account_id_v1';
const TAB_OAUTH_TOKENS_STORAGE_KEY = 'workspace_tab_oauth_tokens_v1';
const TAB_OAUTH_OWNER_STORAGE_KEY = 'workspace_tab_oauth_owner_v1';
let isSigningIn = false;
let primaryAccountId: string | null = null;
let silentRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let persistentHydrateInFlight: Promise<number> | null = null;
const accountTokenMap = new Map<string, { token: string; issuedAt: number; expiresAt: number }>();
const tokenExpiryListeners = new Set<(expired: boolean) => void>();
const accountsListeners = new Set<(accounts: ConnectedAccountRecord[]) => void>();

function persistTabSessionTokens(): void {
  if (typeof window === 'undefined') return;
  try {
    const store = window.sessionStorage;
    if (!store) return;
    const now = Date.now();
    const validEntries: Array<{ accountId: string; token: string; issuedAt: number; expiresAt: number }> = [];
    for (const [accId, entry] of accountTokenMap.entries()) {
      if (entry.token && now < entry.expiresAt) {
        validEntries.push({
          accountId: accId,
          token: entry.token,
          issuedAt: entry.issuedAt,
          expiresAt: entry.expiresAt,
        });
      }
    }
    if (validEntries.length === 0) {
      store.removeItem(TAB_OAUTH_TOKENS_STORAGE_KEY);
    } else {
      store.setItem(TAB_OAUTH_TOKENS_STORAGE_KEY, JSON.stringify(validEntries));
    }
  } catch {
    // ignore storage errors
  }
}

function hydrateTabSessionTokens(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.sessionStorage?.getItem(TAB_OAUTH_TOKENS_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return 0;
    const now = Date.now();
    let count = 0;
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const accId = normalizeAccountId(typeof rec.accountId === 'string' ? rec.accountId : '');
      const token = typeof rec.token === 'string' ? rec.token.trim() : '';
      const issuedAt = typeof rec.issuedAt === 'number' && Number.isFinite(rec.issuedAt) ? rec.issuedAt : now;
      const expiresAt = typeof rec.expiresAt === 'number' && Number.isFinite(rec.expiresAt) ? rec.expiresAt : 0;
      if (!accId || !token || expiresAt <= now) continue;
      accountTokenMap.set(accId, { token, issuedAt, expiresAt });
      if (!primaryAccountId) primaryAccountId = accId;
      count += 1;
    }
    persistTabSessionTokens();
    return count;
  } catch {
    return 0;
  }
}

function setAccountTokenEntry(accountId: string, token: string, ttlMs = WORKSPACE_TOKEN_TTL_MS): void {
  const norm = normalizeAccountId(accountId);
  if (!norm || !token) return;
  const now = Date.now();
  accountTokenMap.set(norm, {
    token,
    issuedAt: now,
    expiresAt: now + ttlMs,
  });
  if (!primaryAccountId) primaryAccountId = norm;
  persistTabSessionTokens();
}

function deleteAccountTokenEntry(accountId: string): boolean {
  const norm = normalizeAccountId(accountId);
  const removed = accountTokenMap.delete(norm);
  if (primaryAccountId === norm) {
    primaryAccountId = accountTokenMap.keys().next().value ?? null;
  }
  if (removed) persistTabSessionTokens();
  return removed;
}

function clearAccountTokenEntries(): boolean {
  const hadAny = accountTokenMap.size > 0;
  accountTokenMap.clear();
  primaryAccountId = null;
  persistTabSessionTokens();
  return hadAny;
}

hydrateTabSessionTokens();

function removeDefaultAccountId(): void {
  try {
    window.localStorage.removeItem(DEFAULT_ACCOUNT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function writeTabOwner(uid: string | null): void {
  try {
    if (uid) window.sessionStorage.setItem(TAB_OAUTH_OWNER_STORAGE_KEY, uid);
    else window.sessionStorage.removeItem(TAB_OAUTH_OWNER_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * Discards whatever belongs to a previous Firebase user. A pure BYOK session never records an owner,
 * so its tokens survive reloads.
 */
export function applyAuthOwner(uid: string | null): void {
  let tabOwner: string | null = null;
  try {
    tabOwner = window.sessionStorage.getItem(TAB_OAUTH_OWNER_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  const accountsOwner = getAccountsOwner();
  const tabChanged = Boolean(tabOwner) && tabOwner !== uid;
  // Stored accounts are shared by all tabs: keep them if the current user already owns them.
  const storedIsStale = Boolean(accountsOwner) && accountsOwner !== uid && (tabChanged || Boolean(uid));
  if (tabChanged) clearAccountTokenEntries();
  if (storedIsStale) {
    clearStoredAccounts();
    removeDefaultAccountId();
  }
  writeTabOwner(uid);
  if (uid) setAccountsOwner(uid);
  if (tabChanged || storedIsStale) {
    notifyTokenExpiry(false);
    notifyAccountsChanged();
  }
}

export function hydrateTabSessionTokensForTests(): number {
  return hydrateTabSessionTokens();
}

export function setAccountTokenForTests(accountId: string, token: string, ttlMs = WORKSPACE_TOKEN_TTL_MS): void {
  setAccountTokenEntry(accountId, token, ttlMs);
}

export function resetTabSessionTokensForTests(): void {
  if (silentRefreshTimer) clearTimeout(silentRefreshTimer);
  silentRefreshTimer = null;
  clearAccountTokenEntries();
}

function scheduleNextSilentRefresh(): void {
  if (typeof window === 'undefined') return;
  if (silentRefreshTimer) {
    clearTimeout(silentRefreshTimer);
    silentRefreshTimer = null;
  }
  if (accountTokenMap.size === 0) return;

  let earliestExpiry = Number.MAX_SAFE_INTEGER;
  for (const entry of accountTokenMap.values()) {
    if (entry.expiresAt < earliestExpiry) earliestExpiry = entry.expiresAt;
  }
  if (earliestExpiry === Number.MAX_SAFE_INTEGER) return;

  const delayMs = Math.max(60_000, earliestExpiry - Date.now() - SILENT_REFRESH_LEAD_MS);
  silentRefreshTimer = setTimeout(() => {
    void runSilentRefresh();
  }, delayMs);
}

async function runSilentRefresh(): Promise<void> {
  try {
    if (auth.currentUser && getServerOAuthAvailability() !== 'unavailable') {
      await hydratePersistentGoogleTokens().catch(() => 0);
    }
    if (!hasActiveByokGoogleClientId()) return;
    const cfg = loadByokGoogleOAuthConfig();
    for (const [accId, entry] of Array.from(accountTokenMap.entries())) {
      if (entry.expiresAt - Date.now() > SILENT_REFRESH_LEAD_MS + 60_000) continue;
      try {
        const refreshed = await requestByokGoogleAccessToken({
          clientId: cfg.clientId,
          scopes: WORKSPACE_SCOPES,
          loginHint: accId,
          prompt: 'none',
        });
        // Google may answer with another signed-in account; the entry may also be gone (removed or signed out).
        if (normalizeAccountId(refreshed.email) !== accId || !accountTokenMap.has(accId)) continue;
        const ttl = Math.max(5 * 60_000, Math.min(WORKSPACE_TOKEN_TTL_MS, (refreshed.expiresIn || 3300) * 1000 - 60_000));
        setAccountTokenEntry(accId, refreshed.accessToken, ttl);
        notifyTokenExpiry(false);
        notifyAccountsChanged();
      } catch {
        // keep the current token until it expires
      }
    }
  } finally {
    scheduleNextSilentRefresh();
  }
}

function hasValidToken(accountId: string, marginMs = 0): boolean {
  const entry = accountTokenMap.get(normalizeAccountId(accountId));
  return Boolean(entry && Date.now() + marginMs < entry.expiresAt);
}

export function needsPersistentHydration(): boolean {
  if (!auth.currentUser) return false;
  const availability = getServerOAuthAvailability();
  if (availability === 'unknown') return true;
  if (availability === 'unavailable') return false;
  return loadStoredAccounts({ provider: 'google' }).some((a) => !hasValidToken(a.id));
}

let lastWakeHydrateAt = 0;

function hydrateOnWake(): void {
  if (getServerOAuthAvailability() === 'unavailable' || !auth.currentUser) return;
  const now = Date.now();
  if (now - lastWakeHydrateAt < 60_000) return;
  const stale = loadStoredAccounts({ provider: 'google' }).some((a) => !hasValidToken(a.id, SILENT_REFRESH_LEAD_MS));
  if (!stale) return;
  lastWakeHydrateAt = now;
  void hydratePersistentGoogleTokens().catch(() => 0);
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && typeof document !== 'undefined') {
  window.addEventListener('online', hydrateOnWake);
  document.addEventListener?.('visibilitychange', () => {
    if (document.visibilityState === 'visible') hydrateOnWake();
  });
}

export function getDefaultGoogleAccountId(): string | null {
  try {
    if (typeof window !== 'undefined') {
      const saved = normalizeAccountId(window.localStorage.getItem(DEFAULT_ACCOUNT_STORAGE_KEY) || '');
      if (saved) return saved;
    }
  } catch {
    // ignore storage errors
  }
  if (primaryAccountId) return primaryAccountId;
  const connected = getConnectedAccountIds();
  if (connected.length > 0) return connected[0];
  const stored = loadStoredAccounts({ provider: 'google' });
  return stored[0]?.id ?? null;
}

export function setDefaultGoogleAccountId(accountId: string): void {
  const norm = normalizeAccountId(accountId);
  if (!norm) return;
  primaryAccountId = norm;
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(DEFAULT_ACCOUNT_STORAGE_KEY, norm);
    }
  } catch {
    // ignore storage errors
  }
  notifyAccountsChanged();
}

function pruneExpiredTokens(): void {
  const now = Date.now();
  let removedAny = false;
  for (const [accId, entry] of Array.from(accountTokenMap.entries())) {
    if (now < entry.expiresAt) continue;
    accountTokenMap.delete(accId);
    if (primaryAccountId === accId) primaryAccountId = null;
    removedAny = true;
  }
  if (!removedAny) return;
  persistTabSessionTokens();
  queueMicrotask(() => {
    notifyAccountsChanged();
    if (accountTokenMap.size === 0) notifyTokenExpiry(true);
  });
}

export function getAllConnectedGoogleTokens(): Array<{ accountId: string; email: string; token: string }> {
  pruneExpiredTokens();
  const storedById = new Map(loadStoredAccounts({ provider: 'google' }).map((a) => [a.id, a]));
  return Array.from(accountTokenMap.entries(), ([accId, entry]) => ({
    accountId: accId,
    email: storedById.get(accId)?.email || accId,
    token: entry.token,
  }));
}

/**
 * Restores short-lived Google OAuth access tokens for ALL accounts persisted in the server vault
 * (Neon `oauth_connections`), keeping multi-account sessions alive across page reloads (F5).
 */
export async function hydratePersistentGoogleTokens(accountId?: string): Promise<number> {
  const ownerUid = auth.currentUser?.uid;
  if (!ownerUid) return 0;
  if (!accountId && persistentHydrateInFlight) {
    return persistentHydrateInFlight;
  }

  const run = (async (): Promise<number> => {
    try {
      const res = await fetchPersistentGoogleTokens(accountId);
      if (!res.configured || res.accounts.length === 0 || auth.currentUser?.uid !== ownerUid) return 0;

      let updatedAccounts = loadStoredAccounts();
      let restoredCount = 0;

      for (const acc of res.accounts) {
        const norm = normalizeAccountId(acc.accountId || acc.email);
        if (!norm) continue;
        if (isAccountRemoved(norm)) {
          // A confirmed removal must not be retried: the account may have been reconnected on another device.
          if (!isAccountRemovalConfirmed(norm)) void disconnectRemovedAccount(norm);
          continue;
        }
        if (acc.status === 'connected' && acc.accessToken) {
          const ttlMs = Math.max(5 * 60_000, Math.min(WORKSPACE_TOKEN_TTL_MS, (acc.expiresIn || 3300) * 1000 - 60_000));
          setAccountTokenEntry(norm, acc.accessToken, ttlMs);
          restoredCount += 1;
        }

        updatedAccounts = upsertAccountRecord(updatedAccounts, {
          provider: 'google',
          identifier: acc.email || norm,
          email: acc.email || norm,
          name: acc.name || acc.email || norm,
          avatar: acc.avatar,
          capabilities: [...DEFAULT_GOOGLE_CAPABILITIES],
          status: hasValidToken(norm) ? 'connected' : 'disconnected',
        });
      }

      saveStoredAccounts(updatedAccounts);
      notifyAccountsChanged();
      if (restoredCount > 0) notifyTokenExpiry(false);
      return restoredCount;
    } finally {
      scheduleNextSilentRefresh();
    }
  })();

  if (!accountId) {
    persistentHydrateInFlight = run;
    try {
      return await run;
    } finally {
      if (persistentHydrateInFlight === run) persistentHydrateInFlight = null;
    }
  }
  return run;
}

function notifyTokenExpiry(expired: boolean): void {
  tokenExpiryListeners.forEach((cb) => {
    try {
      cb(expired);
    } catch {
      // ignore listener errors
    }
  });
}

function getGoogleAccountStatusById(accountId: string, now = Date.now()): 'connected' | 'disconnected' {
  const entry = accountTokenMap.get(normalizeAccountId(accountId));
  return entry && now < entry.expiresAt ? 'connected' : 'disconnected';
}

export function getConnectedAccountsWithStatus(
  filter?: AccountFilter,
  now = Date.now(),
): ConnectedAccountRecord[] {
  const stored = loadStoredAccounts(filter);
  return stored.map((acc) => ({
    ...acc,
    status: resolveAccountStatus(acc, now),
  }));
}

export function getGoogleAccountsWithStatus(now = Date.now()): GoogleAccountRecord[] {
  return getConnectedAccountsWithStatus({ provider: 'google' }, now);
}

function notifyAccountsChanged(): void {
  const snapshot = getConnectedAccountsWithStatus();
  accountsListeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribeConnectedAccounts(
  cb: (accounts: ConnectedAccountRecord[]) => void,
  filter?: AccountFilter,
): () => void {
  const wrapped = (allAccounts: ConnectedAccountRecord[]) => {
    cb(filterAccounts(allAccounts, filter));
  };
  accountsListeners.add(wrapped);
  return () => {
    accountsListeners.delete(wrapped);
  };
}

export function subscribeGoogleAccounts(cb: (accounts: GoogleAccountRecord[]) => void): () => void {
  return subscribeConnectedAccounts(cb, { provider: 'google' });
}

export function invalidateWorkspaceAccessToken(accountId?: string): void {
  if (accountId) {
    const removed = deleteAccountTokenEntry(accountId);
    if (removed) {
      notifyAccountsChanged();
      if (accountTokenMap.size === 0) notifyTokenExpiry(true);
    }
    return;
  }
  const hadAny = clearAccountTokenEntries();
  if (hadAny) {
    notifyAccountsChanged();
    notifyTokenExpiry(true);
  }
}

export function invalidateWorkspaceAccessTokenByToken(failedToken?: string): void {
  if (failedToken) {
    for (const [accId, entry] of Array.from(accountTokenMap.entries())) {
      if (entry.token === failedToken) {
        invalidateWorkspaceAccessToken(accId);
        return;
      }
    }
    return;
  }
  invalidateWorkspaceAccessToken();
}

const lastUnauthorizedRefreshAt = new Map<string, number>();

setOnWorkspaceUnauthorized((failedToken) => {
  const failedAccountId = Array.from(accountTokenMap.entries()).find(([, entry]) => entry.token === failedToken)?.[0];
  invalidateWorkspaceAccessTokenByToken(failedToken);
  if (!failedAccountId || !isServerOAuthAvailable()) return;
  if (Date.now() - (lastUnauthorizedRefreshAt.get(failedAccountId) ?? 0) < 60_000) return;
  lastUnauthorizedRefreshAt.set(failedAccountId, Date.now());
  void hydratePersistentGoogleTokens(failedAccountId).catch(() => 0);
});

export function subscribeTokenExpiry(cb: (expired: boolean) => void): () => void {
  tokenExpiryListeners.add(cb);
  return () => {
    tokenExpiryListeners.delete(cb);
  };
}

export function isWorkspaceTokenExpired(now = Date.now(), accountId?: string): boolean {
  if (accountId) {
    const entry = accountTokenMap.get(normalizeAccountId(accountId));
    if (!entry) return false;
    return now >= entry.expiresAt;
  }
  if (accountTokenMap.size === 0) return false;
  for (const entry of accountTokenMap.values()) {
    if (now < entry.expiresAt) return false;
  }
  return true;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

function maskEmailForLog(email?: string | null): string | null {
  if (!email) return null;
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  return `${local.slice(0, 1)}***@${domain}`;
}

function maskUidForLog(uid?: string | null): string | null {
  if (!uid) return null;
  if (uid.length <= 6) return '***';
  return `${uid.slice(0, 3)}…${uid.slice(-3)}`;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: maskUidForLog(auth.currentUser?.uid),
      email: maskEmailForLog(auth.currentUser?.email),
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: maskEmailForLog(provider.email),
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const MAX_ID_LEN = 128;
const MAX_FIRESTORE_TEXT_BYTES = 190_000;

export function sanitizeFirestoreId(rawKey: string): string {
  const cleaned = rawKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, MAX_ID_LEN);
  return cleaned && VALID_ID_REGEX.test(cleaned) ? cleaned : 'store_default';
}

export function getWorkspaceAccessToken(accountId?: string): string | null {
  const now = Date.now();
  if (accountId) {
    const norm = normalizeAccountId(accountId);
    const entry = accountTokenMap.get(norm);
    if (!entry) return null;
    if (now >= entry.expiresAt) {
      invalidateWorkspaceAccessToken(norm);
      return null;
    }
    return entry.token;
  }

  // Prefer explicit default/primary account token, otherwise first valid connected account token
  const preferredId = getDefaultGoogleAccountId() || primaryAccountId;
  if (preferredId) {
    const primary = accountTokenMap.get(preferredId);
    if (primary) {
      if (now < primary.expiresAt) {
        return primary.token;
      }
      invalidateWorkspaceAccessToken(preferredId);
    }
  }
  for (const [accId, entry] of Array.from(accountTokenMap.entries())) {
    if (now < entry.expiresAt) {
      primaryAccountId = accId;
      return entry.token;
    }
    invalidateWorkspaceAccessToken(accId);
  }
  return null;
}

export function getConnectedAccountIds(): string[] {
  pruneExpiredTokens();
  return Array.from(accountTokenMap.keys());
}

export function hasWorkspaceAccessToken(accountId?: string): boolean {
  return Boolean(getWorkspaceAccessToken(accountId));
}

function storeConnectedAccount(input: {
  email: string;
  name: string;
  avatar?: string;
  externalId?: string;
  accessToken: string | null;
  ttlMs?: number;
}): ConnectedAccountRecord | null {
  const accountId = normalizeAccountId(input.email);
  if (!accountId) return null;
  unmarkAccountRemoved(accountId);
  if (input.accessToken) {
    setAccountTokenEntry(accountId, input.accessToken, input.ttlMs);
    notifyTokenExpiry(false);
    scheduleNextSilentRefresh();
  }
  const updated = upsertAccountRecord(loadStoredAccounts(), {
    provider: 'google',
    identifier: input.email,
    email: input.email,
    name: input.name || input.email.split('@')[0] || 'Usuário',
    avatar: input.avatar,
    externalId: input.externalId,
    capabilities: [...DEFAULT_GOOGLE_CAPABILITIES],
    status: input.accessToken ? 'connected' : 'disconnected',
  });
  saveStoredAccounts(updated);
  notifyAccountsChanged();
  if (auth.currentUser?.uid) {
    void persistWorkspaceStore(
      auth.currentUser.uid,
      CONNECTED_ACCOUNTS_STORAGE_KEY,
      serializeAccountsForStorage(updated),
    );
  }
  return updated.find((a) => a.id === accountId) || null;
}

async function connectWithByokGoogleClientId(options?: {
  loginHint?: string;
  forceAccountPicker?: boolean;
  forceConsent?: boolean;
}): Promise<{ user: GoogleSignInUserLike; accessToken: string | null; account: ConnectedAccountRecord | null }> {
  const byokCfg = loadByokGoogleOAuthConfig();
  const prompt: '' | 'select_account' | 'consent' | 'select_account consent' =
    options?.forceAccountPicker && options?.forceConsent
      ? 'select_account consent'
      : options?.forceConsent
        ? 'consent'
        : options?.forceAccountPicker
          ? 'select_account'
          : options?.loginHint
            ? ''
            : 'select_account';

  const authRes = await requestByokGoogleAccessToken({
    clientId: byokCfg.clientId,
    scopes: WORKSPACE_SCOPES,
    loginHint: options?.loginHint,
    prompt,
  });

  const accountId = normalizeAccountId(authRes.email);
  const savedAccount = storeConnectedAccount({
    email: authRes.email,
    name: authRes.name,
    avatar: authRes.avatar,
    externalId: `byok:${accountId}`,
    accessToken: authRes.accessToken,
    ttlMs: Math.max(5 * 60_000, Math.min(WORKSPACE_TOKEN_TTL_MS, (authRes.expiresIn || 3300) * 1000 - 60_000)),
  });

  const userLike: GoogleSignInUserLike = {
    uid: auth.currentUser?.uid || `byok:${accountId}`,
    email: authRes.email,
    displayName: authRes.name,
    photoURL: authRes.avatar ?? null,
    providerData: auth.currentUser?.providerData ?? [],
  };

  return { user: userLike, accessToken: authRes.accessToken, account: savedAccount };
}

export async function signInWithGoogle(options?: {
  loginHint?: string;
  forceAccountPicker?: boolean;
  forceConsent?: boolean;
}): Promise<{ user: GoogleSignInUserLike; accessToken: string | null; account: ConnectedAccountRecord | null }> {
  if (hasActiveByokGoogleClientId()) {
    try {
      isSigningIn = true;
      return await connectWithByokGoogleClientId({
        ...options,
        forceAccountPicker: options?.forceAccountPicker ?? true,
      });
    } finally {
      isSigningIn = false;
    }
  }
  if (auth.currentUser) {
    return addGoogleAccountWithPopup(options?.loginHint, {
      forceConsent: options?.forceConsent,
    });
  }
  try {
    isSigningIn = true;
    const provider = buildGoogleProvider({
      ...options,
      forceAccountPicker: options?.forceAccountPicker ?? true,
    });
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken ?? null;
    const email = (result.user.email || '').trim();
    const accountId = normalizeAccountId(email);
    let resolvedPhoto = extractFirebaseUserPhotoUrl(result.user);
    if (!resolvedPhoto && accessToken) {
      resolvedPhoto = (await fetchGoogleProfilePhoto(accessToken)) ?? undefined;
    }

    applyAuthOwner(result.user.uid);
    if (accountId && accessToken) primaryAccountId = accountId;
    const account = storeConnectedAccount({
      email,
      name: result.user.displayName || '',
      avatar: resolvedPhoto,
      externalId: result.user.uid,
      accessToken,
    });

    void ensureUserProfileDocument(result.user, resolvedPhoto);
    return { user: result.user, accessToken, account };
  } catch (err) {
    const friendly = formatGoogleAuthError(err);
    if (!friendly) throw err;
    throw new Error(friendly);
  } finally {
    isSigningIn = false;
  }
}

export async function addGoogleAccountWithPopup(
  loginHint?: string,
  options?: { forceConsent?: boolean },
): Promise<{
  user: GoogleSignInUserLike;
  accessToken: string | null;
  account: ConnectedAccountRecord | null;
}> {
  if (hasActiveByokGoogleClientId()) {
    try {
      isSigningIn = true;
      return await connectWithByokGoogleClientId({
        loginHint,
        forceAccountPicker: !loginHint,
        forceConsent: options?.forceConsent,
      });
    } finally {
      isSigningIn = false;
    }
  }

  // If no primary Firebase user is signed in yet, establish the primary session directly.
  if (!auth.currentUser) {
    return signInWithGoogle({
      forceAccountPicker: true,
      forceConsent: options?.forceConsent,
      loginHint,
    });
  }

  // Prefer server-side offline OAuth (encrypted refresh token in Neon) ONLY when confirmed active,
  // avoiding async network delays before signInWithPopup that trigger browser popup blockers.
  if (isServerOAuthAvailable()) {
    try {
      isSigningIn = true;
      const serverOAuth = await startServerGoogleOAuthPopup(loginHint);
      if (serverOAuth.configured) {
        if (serverOAuth.ok && serverOAuth.account) {
          const acc = serverOAuth.account;
          const savedAccount = storeConnectedAccount({
            email: acc.email,
            name: acc.name,
            avatar: acc.avatar,
            externalId: auth.currentUser.uid,
            accessToken: acc.accessToken,
            ttlMs: Math.max(5 * 60_000, Math.min(WORKSPACE_TOKEN_TTL_MS, (acc.expiresIn || 3300) * 1000 - 60_000)),
          });
          return { user: auth.currentUser, accessToken: acc.accessToken, account: savedAccount };
        }
        if (serverOAuth.cancelled) {
          throw new Error('Autenticação cancelada.');
        }
        if (serverOAuth.error) {
          throw new Error(serverOAuth.error);
        }
      }
    } finally {
      isSigningIn = false;
    }
  }

  // Use an isolated in-memory secondary Auth instance so adding 2nd/3rd/corporate Google accounts
  // NEVER signs out or replaces auth.currentUser or wipes existing accounts' tokens & calendars.
  const secondaryAuth = getSecondaryGoogleAuth();
  try {
    isSigningIn = true;
    const provider = buildGoogleProvider({
      forceAccountPicker: true,
      forceConsent: options?.forceConsent ?? false,
      loginHint,
    });
    const result = await signInWithPopup(secondaryAuth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken ?? null;
    const email = (result.user.email || '').trim();
    let resolvedPhoto = extractFirebaseUserPhotoUrl(result.user);
    if (!resolvedPhoto && accessToken) {
      resolvedPhoto = (await fetchGoogleProfilePhoto(accessToken)) ?? undefined;
    }

    const account = storeConnectedAccount({
      email,
      name: result.user.displayName || '',
      avatar: resolvedPhoto,
      externalId: result.user.uid,
      accessToken,
    });

    // Clear the ephemeral secondary auth session immediately so the next "+ Adicionar conta" starts fresh.
    await signOut(secondaryAuth).catch(() => {});
    return { user: result.user, accessToken, account };
  } catch (err) {
    if (secondaryAuth.currentUser) {
      await signOut(secondaryAuth).catch(() => {});
    }
    const friendly = formatGoogleAuthError(err);
    if (!friendly) throw err;
    throw new Error(friendly);
  } finally {
    isSigningIn = false;
  }
}

const pendingAccountRemovals = new Set<Promise<unknown>>();

async function disconnectRemovedAccount(accountId: string): Promise<void> {
  const ownerUid = auth.currentUser?.uid ?? null;
  if (await disconnectServerGoogleOAuth(accountId)) confirmAccountRemoval(accountId, undefined, ownerUid);
}

export async function waitForPendingAccountRemovals(timeoutMs = 4_000): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.allSettled(Array.from(pendingAccountRemovals)),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs);
    }),
  ]);
  clearTimeout(timer);
}

export function removeConnectedAccountSession(accountId: string): ConnectedAccountRecord[] {
  const norm = normalizeAccountId(accountId);
  const existingToken = accountTokenMap.get(norm)?.token;
  if (existingToken && hasActiveByokGoogleClientId()) {
    revokeByokGoogleToken(existingToken);
  }
  deleteAccountTokenEntry(norm);
  markAccountRemoved(norm);
  try {
    if (normalizeAccountId(window.localStorage.getItem(DEFAULT_ACCOUNT_STORAGE_KEY)) === norm) {
      window.localStorage.removeItem(DEFAULT_ACCOUNT_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
  const updated = removeAccountRecord(loadStoredAccounts(), norm);
  saveStoredAccounts(updated);
  if (auth.currentUser?.uid) {
    const removal = Promise.allSettled([
      persistWorkspaceStore(
        auth.currentUser.uid,
        CONNECTED_ACCOUNTS_STORAGE_KEY,
        serializeAccountsForStorage(updated),
      ),
      disconnectRemovedAccount(norm),
    ]).finally(() => pendingAccountRemovals.delete(removal));
    pendingAccountRemovals.add(removal);
  }
  notifyAccountsChanged();
  if (accountTokenMap.size === 0) {
    notifyTokenExpiry(false);
  }
  return getConnectedAccountsWithStatus();
}

export function removeGoogleAccountSession(accountId: string): GoogleAccountRecord[] {
  removeConnectedAccountSession(accountId);
  return getGoogleAccountsWithStatus();
}

registerConnector({
  id: 'google',
  label: 'Google Workspace',
  shortLabel: 'Google',
  capabilities: DEFAULT_GOOGLE_CAPABILITIES,
  async connect(hint?: string, options?: { forceConsent?: boolean }) {
    const { account, accessToken } = await addGoogleAccountWithPopup(hint, options);
    return { account, accessToken };
  },
  disconnect(accountId: string) {
    removeConnectedAccountSession(accountId);
  },
  getAccountStatus(accountId: string, now?: number) {
    return getGoogleAccountStatusById(accountId, now);
  },
  getAccessToken(accountId?: string) {
    return getWorkspaceAccessToken(accountId);
  },
});

export async function signOutGoogle(): Promise<void> {
  if (silentRefreshTimer) {
    clearTimeout(silentRefreshTimer);
    silentRefreshTimer = null;
  }
  if (hasActiveByokGoogleClientId()) {
    for (const entry of accountTokenMap.values()) {
      revokeByokGoogleToken(entry.token);
    }
  }
  clearAccountTokenEntries();
  clearStoredAccounts();
  removeDefaultAccountId();
  writeTabOwner(null);
  notifyTokenExpiry(false);
  notifyAccountsChanged();
  if (auth.currentUser) {
    await signOut(auth);
  }
}

export function subscribeAuth(cb: (user: User | null, accessToken: string | null) => void): () => void {
  return onAuthStateChanged(auth, (user) => {
    const byok = hasActiveByokGoogleClientId();
    if (byok) preloadGoogleIdentityScript();
    applyAuthOwner(user?.uid ?? null);
    if (!user) {
      // Without a BYOK session, tokens must not outlive the Firebase session (e.g. sign-out in another tab).
      if (!byok && clearAccountTokenEntries()) notifyAccountsChanged();
      const byokToken = byok ? getWorkspaceAccessToken() : null;
      if (byokToken) {
        scheduleNextSilentRefresh();
      } else {
        primaryAccountId = null;
        notifyTokenExpiry(false);
      }
      cb(null, byokToken);
      return;
    }
    if (user?.email) {
      const existing = loadStoredAccounts();
      const norm = normalizeAccountId(user.email);
      const userPhoto = extractFirebaseUserPhotoUrl(user);
      const existingRecord = existing.find((a) => a.id === norm);
      const shouldUpsert =
        Boolean(norm) &&
        !isAccountRemoved(norm) &&
        (!existingRecord || (Boolean(userPhoto) && !isPhotoUrl(existingRecord.avatar)));
      if (shouldUpsert) {
        const updated = upsertAccountRecord(existing, {
          provider: 'google',
          identifier: user.email,
          email: user.email,
          name: user.displayName || user.email.split('@')[0] || 'Usuário',
          avatar: userPhoto,
          externalId: user.uid,
          capabilities: [...DEFAULT_GOOGLE_CAPABILITIES],
          status: hasWorkspaceAccessToken(norm) ? 'connected' : 'disconnected',
        });
        saveStoredAccounts(updated);
        notifyAccountsChanged();
      }
    }
    const token = getWorkspaceAccessToken();
    if (!isSigningIn && !token && user) {
      void hydratePersistentGoogleTokens().catch(() => 0).then((restored) => {
        const refreshedToken = getWorkspaceAccessToken();
        if (restored > 0 && refreshedToken) {
          cb(user, refreshedToken);
        } else {
          cb(user, null);
        }
      });
      return;
    }
    if (token) scheduleNextSilentRefresh();
    cb(user, token);
  });
}

export async function fetchGoogleProfilePhoto(accessToken?: string | null): Promise<string | null> {
  if (!accessToken) return null;
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as { picture?: unknown };
    return typeof payload.picture === 'string' && isPhotoUrl(payload.picture)
      ? payload.picture.trim()
      : null;
  } catch {
    return null;
  }
}

const ensuredProfiles = new Set<string>();
const profilesInFlight = new Map<string, Promise<boolean>>();

/** No primeiro acesso várias gravações pedem o perfil juntas: só uma pode criar o documento. */
function ensureUserProfileDocument(user: User | null, overridePhotoUrl?: string): Promise<boolean> {
  const uid = user?.uid || '';
  const running = profilesInFlight.get(uid);
  if (running && !overridePhotoUrl) return running;
  // A foto escolhida no login não pode se perder: grava depois da que já corre.
  const write = running
    ? running.then(() => {
        ensuredProfiles.delete(uid);
        return writeUserProfileDocument(user, overridePhotoUrl);
      })
    : writeUserProfileDocument(user, overridePhotoUrl);
  const run: Promise<boolean> = write.finally(() => {
    if (profilesInFlight.get(uid) === run) profilesInFlight.delete(uid);
  });
  profilesInFlight.set(uid, run);
  return run;
}

async function writeUserProfileDocument(user: User | null, overridePhotoUrl?: string): Promise<boolean> {
  if (!user || !user.emailVerified || !isOnline()) return false;
  const uid = sanitizeFirestoreId(user.uid);
  if (uid !== user.uid) return false;
  if (ensuredProfiles.has(uid)) return true;

  const profilePath = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Usuário').slice(0, 120);
    const email = (user.email || '').slice(0, 254);
    const rawPhoto = overridePhotoUrl || extractFirebaseUserPhotoUrl(user);
    const photoURL = rawPhoto ? rawPhoto.slice(0, 1000) : undefined;
    if (email.length < 3) return false;

    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        displayName,
        email,
        ...(photoURL ? { photoURL } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        email,
        ...(photoURL ? { photoURL } : {}),
        updatedAt: serverTimestamp(),
      });
    }
    ensuredProfiles.add(uid);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
      try {
        handleFirestoreError(err, OperationType.WRITE, profilePath);
      } catch {
        // Logged structured error; keep app functional offline
      }
    }
    return false;
  }
}

function serializeStoreForFirestore(value: unknown): string | null {
  try {
    const json = JSON.stringify(value);
    if (json.length <= MAX_FIRESTORE_TEXT_BYTES) return json;
    // Strip oversized inline base64 images/blobs before persisting to Firestore (1MB doc cap / 200KB rule cap)
    const stripped = JSON.stringify(value, (_key, val) => {
      if (typeof val === 'string' && val.startsWith('data:') && val.length > 8000) {
        return '';
      }
      return val;
    });
    return stripped.length <= MAX_FIRESTORE_TEXT_BYTES ? stripped : null;
  } catch {
    return null;
  }
}

export async function persistWorkspaceStore(userId: string, rawStoreKey: string, value: unknown): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isOnline() || !currentUser || !currentUser.emailVerified || currentUser.uid !== userId) {
    return;
  }
  const safeUid = sanitizeFirestoreId(userId);
  const storeKey = sanitizeFirestoreId(rawStoreKey);
  if (safeUid !== userId) return;

  const serialized = serializeStoreForFirestore(value);
  if (serialized === null) return;

  const hasProfile = await ensureUserProfileDocument(currentUser);
  if (!hasProfile) return;

  const docPath = `users/${safeUid}/workspace/${storeKey}`;
  const ref = doc(db, 'users', safeUid, 'workspace', storeKey);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: safeUid,
        storeKey,
        textValue: serialized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        textValue: serialized,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, docPath);
    } catch {
      // Structured error logged; keep local cache intact
    }
  }
}

export async function loadUserWorkspaceStores(userId: string): Promise<Record<string, unknown>> {
  const currentUser = auth.currentUser;
  if (!isOnline() || !currentUser || currentUser.uid !== userId) {
    return {};
  }
  const safeUid = sanitizeFirestoreId(userId);
  if (safeUid !== userId) return {};

  const colPath = `users/${safeUid}/workspace`;
  try {
    const q = query(collection(db, 'users', safeUid, 'workspace'), where('ownerId', '==', safeUid));
    const snap = await getDocs(q);
    const out: Record<string, unknown> = {};
    snap.forEach((docSnap) => {
      const data = docSnap.data() as { storeKey?: string; textValue?: string; items?: unknown[]; record?: Record<string, unknown> };
      const key = data.storeKey || docSnap.id;
      if (typeof data.textValue === 'string') {
        try {
          out[key] = JSON.parse(data.textValue);
        } catch {
          out[key] = data.textValue;
        }
      } else if (Array.isArray(data.items)) {
        out[key] = data.items;
      } else if (data.record && typeof data.record === 'object') {
        out[key] = data.record;
      }
    });
    return out;
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.LIST, colPath);
    } catch {
      // Structured error logged
    }
    return {};
  }
}

export function subscribeWorkspaceStore<T>(
  userId: string,
  rawStoreKey: string,
  onData: (value: T) => void,
): () => void {
  const currentUser = auth.currentUser;
  if (!isOnline() || !currentUser || currentUser.uid !== userId) {
    return () => {};
  }
  const safeUid = sanitizeFirestoreId(userId);
  const storeKey = sanitizeFirestoreId(rawStoreKey);
  const docPath = `users/${safeUid}/workspace/${storeKey}`;
  const ref = doc(db, 'users', safeUid, 'workspace', storeKey);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as { textValue?: string };
      if (typeof data.textValue === 'string') {
        try {
          onData(JSON.parse(data.textValue) as T);
        } catch {
          // ignore malformed payload
        }
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, docPath);
      } catch {
        // Logged structured error
      }
    },
  );
}
