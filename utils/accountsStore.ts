import { makeInitialsAvatar, resolvePreferredAvatar } from './avatars';

export type AccountProviderId =
  | 'google'
  | 'microsoft'
  | 'openai'
  | 'anthropic'
  | 'local'
  | (string & {});

export type AccountCapability =
  | 'mail'
  | 'calendar'
  | 'chat'
  | 'drive'
  | 'tasks'
  | 'notes'
  | 'contacts'
  | 'ai'
  | 'billing'
  | (string & {});

export type AccountConnectionStatus =
  | 'connected'
  | 'disconnected'
  | 'paused'
  | 'permission_needed';

export interface ConnectedAccountRecord {
  id: string; // normalized identifier (lowercase email for google/email accounts, or provider:identifier)
  provider: AccountProviderId;
  identifier: string; // email, username, org handle, or workspace slug
  email: string; // email address when applicable (kept for mail UI compatibility)
  name: string;
  avatar: string;
  color: string;
  addedAt: number;
  lastSyncAt?: number | null;
  status: AccountConnectionStatus;
  backoffUntilMs?: number | null;
  capabilities: AccountCapability[];
  externalId?: string; // provider-side account/user/org id (e.g., Firebase uid)
  uid?: string; // backwards-compatible mirror of externalId
}

export interface AccountFilter {
  provider?: AccountProviderId;
  capability?: AccountCapability;
}

export interface AccountUpsertInput {
  provider?: AccountProviderId;
  identifier?: string;
  email?: string;
  name?: string;
  avatar?: string;
  externalId?: string;
  uid?: string;
  capabilities?: AccountCapability[];
  status?: AccountConnectionStatus;
  lastSyncAt?: number | null;
  backoffUntilMs?: number | null;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const CONNECTED_ACCOUNTS_STORAGE_KEY = 'workspace_connected_accounts_v1';
export const LEGACY_GOOGLE_ACCOUNTS_STORAGE_KEY = 'workspace_google_accounts_v1';
export const REMOVED_ACCOUNTS_STORAGE_KEY = 'workspace_removed_accounts_v1';
export const PENDING_REMOVALS_STORAGE_KEY = 'workspace_pending_removals_v1';
export const ACCOUNTS_OWNER_STORAGE_KEY = 'workspace_accounts_owner_v1';

// Backwards-compatible aliases
export type GoogleAccountStatus = AccountConnectionStatus;
export type GoogleAccountRecord = ConnectedAccountRecord;
export const GOOGLE_ACCOUNTS_STORAGE_KEY = LEGACY_GOOGLE_ACCOUNTS_STORAGE_KEY;

export const DEFAULT_GOOGLE_CAPABILITIES: AccountCapability[] = [
  'mail',
  'calendar',
  'chat',
  'drive',
  'tasks',
  'contacts',
];

const PROVIDER_LABELS: Record<string, string> = {
  google: 'Google',
  microsoft: 'Microsoft',
  openai: 'OpenAI',
  anthropic: 'Claude',
  local: 'Local',
};

export const ACCOUNT_COLOR_PALETTE = [
  '#2563EB', // blue
  '#7C3AED', // violet
  '#EA580C', // orange
  '#059669', // emerald
  '#E11D48', // rose
  '#0891B2', // cyan
  '#D97706', // amber
  '#4F46E5', // indigo
];

const ACCOUNT_PALETTE = ACCOUNT_COLOR_PALETTE;

export function normalizeAccountId(identifier?: string | null): string {
  return (identifier || '').trim().toLowerCase();
}

export function buildAccountRecordId(provider: AccountProviderId, identifier?: string | null): string {
  const norm = normalizeAccountId(identifier);
  if (!norm) return '';
  // Preserve bare lowercase email for Google accounts so existing cached mail items match 1:1
  if (provider === 'google' || norm.includes(':')) {
    return norm;
  }
  return `${provider}:${norm}`;
}

export function getProviderLabel(provider?: AccountProviderId | null): string {
  if (!provider) return 'Serviço';
  const key = String(provider).trim().toLowerCase();
  return PROVIDER_LABELS[key] || `${key.charAt(0).toUpperCase()}${key.slice(1)}`;
}

export function getDefaultCapabilitiesForProvider(provider: AccountProviderId): AccountCapability[] {
  if (provider === 'google') return [...DEFAULT_GOOGLE_CAPABILITIES];
  if (provider === 'microsoft') return ['mail', 'calendar', 'drive', 'tasks'];
  if (provider === 'openai' || provider === 'anthropic') return ['ai', 'billing'];
  return ['mail'];
}

export function pickAccountColor(
  identifier: string,
  existingAccounts: ConnectedAccountRecord[] = [],
): string {
  const used = new Set(existingAccounts.map((a) => a.color));
  const unused = ACCOUNT_PALETTE.find((c) => !used.has(c));
  if (unused) return unused;
  let hash = 0;
  const norm = normalizeAccountId(identifier);
  for (let i = 0; i < norm.length; i++) {
    hash = (hash * 31 + norm.charCodeAt(i)) >>> 0;
  }
  return ACCOUNT_PALETTE[hash % ACCOUNT_PALETTE.length];
}

export function ensureDistinctAccountColors(
  accounts: ConnectedAccountRecord[],
): ConnectedAccountRecord[] {
  const used = new Set<string>();
  const resolved: ConnectedAccountRecord[] = [];
  for (const acc of accounts) {
    const currentColor = (acc.color || '').trim();
    const normalizedColor = currentColor.toLowerCase();
    const needsNewColor = !normalizedColor || used.has(normalizedColor);
    const assigned = needsNewColor
      ? ACCOUNT_COLOR_PALETTE.find((c) => !used.has(c.toLowerCase())) ||
        pickAccountColor(acc.id || acc.email || acc.identifier, resolved)
      : currentColor;
    used.add(assigned.toLowerCase());
    resolved.push(assigned === acc.color ? acc : { ...acc, color: assigned });
  }
  return resolved;
}

export function filterAccounts(
  accounts: ConnectedAccountRecord[],
  filter?: AccountFilter,
): ConnectedAccountRecord[] {
  if (!filter?.provider && !filter?.capability) return accounts;
  return accounts.filter((acc) => {
    if (filter.provider && acc.provider !== filter.provider) return false;
    if (filter.capability && !acc.capabilities.includes(filter.capability)) return false;
    return true;
  });
}

function resolveStorage(customStorage?: StorageLike | null): StorageLike | null {
  if (customStorage) return customStorage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function parseRawAccountsArray(raw: string | null, fallbackProvider: AccountProviderId): ConnectedAccountRecord[] {
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) return [];

  const seen = new Set<string>();
  const clean: ConnectedAccountRecord[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const provider: AccountProviderId =
      typeof rec.provider === 'string' && rec.provider.trim()
        ? (rec.provider.trim().toLowerCase() as AccountProviderId)
        : fallbackProvider;
    const rawIdentifier = String(rec.identifier || rec.email || rec.id || '').trim();
    const id =
      typeof rec.id === 'string' && rec.id.trim()
        ? normalizeAccountId(rec.id)
        : buildAccountRecordId(provider, rawIdentifier);
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const email = String(rec.email || (rawIdentifier.includes('@') ? rawIdentifier : '')).trim();
    const identifier = rawIdentifier || email || id;
    const fallbackName = identifier.includes('@')
      ? identifier.split('@')[0]
      : identifier || `Conta ${getProviderLabel(provider)}`;
    const name = String(rec.name || fallbackName).trim();
    const externalId =
      typeof rec.externalId === 'string'
        ? rec.externalId
        : typeof rec.uid === 'string'
        ? rec.uid
        : undefined;
    const rawCaps =
      Array.isArray(rec.capabilities) && rec.capabilities.length > 0
        ? Array.from(new Set(rec.capabilities.filter((c): c is AccountCapability => typeof c === 'string' && c.trim().length > 0)))
        : getDefaultCapabilitiesForProvider(provider);
    const capabilities =
      provider === 'google' && !rawCaps.includes('chat')
        ? [...rawCaps, 'chat']
        : rawCaps;

    clean.push({
      id,
      provider,
      identifier,
      email: email || identifier,
      name,
      avatar: typeof rec.avatar === 'string' && rec.avatar ? rec.avatar : makeInitialsAvatar(name || id),
      color: typeof rec.color === 'string' && rec.color ? rec.color : pickAccountColor(id, clean),
      addedAt: typeof rec.addedAt === 'number' ? rec.addedAt : Date.now(),
      lastSyncAt: typeof rec.lastSyncAt === 'number' ? rec.lastSyncAt : null,
      status: 'disconnected',
      backoffUntilMs: null,
      capabilities,
      externalId,
      uid: externalId,
    });
  }
  return ensureDistinctAccountColors(clean);
}

export function loadStoredAccounts(
  filter?: AccountFilter,
  storage?: StorageLike | null,
): ConnectedAccountRecord[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const rawUnified = store.getItem(CONNECTED_ACCOUNTS_STORAGE_KEY);
    if (rawUnified) {
      const parsed = parseRawAccountsArray(rawUnified, 'google');
      if (parsed.length > 0) {
        return filterAccounts(parsed, filter);
      }
    }
    // Seamless migration from legacy Google-only storage key without losing accounts
    const rawLegacy = store.getItem(LEGACY_GOOGLE_ACCOUNTS_STORAGE_KEY);
    if (rawLegacy) {
      const migrated = parseRawAccountsArray(rawLegacy, 'google');
      if (migrated.length > 0) {
        saveStoredAccounts(migrated, store);
        return filterAccounts(migrated, filter);
      }
    }
    return [];
  } catch {
    return [];
  }
}

export function serializeAccountsForStorage(accounts: ConnectedAccountRecord[]): Array<Omit<ConnectedAccountRecord, 'status' | 'backoffUntilMs'>> {
  // Persist non-sensitive profile metadata only — OAuth tokens & API secrets stay strictly in memory
  return accounts.map((a) => {
    const externalId = a.externalId || a.uid;
    return {
      id: normalizeAccountId(a.id || buildAccountRecordId(a.provider, a.identifier || a.email)),
      provider: a.provider || 'google',
      identifier: a.identifier || a.email || a.id,
      email: a.email || a.identifier || a.id,
      name: a.name,
      avatar: a.avatar,
      color: a.color,
      addedAt: a.addedAt,
      lastSyncAt: a.lastSyncAt ?? null,
      capabilities:
        a.capabilities && a.capabilities.length > 0
          ? a.capabilities
          : getDefaultCapabilitiesForProvider(a.provider || 'google'),
      externalId,
      uid: externalId,
    };
  });
}

export function saveStoredAccounts(
  accounts: ConnectedAccountRecord[],
  storage?: StorageLike | null,
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    const safe = serializeAccountsForStorage(accounts);
    store.setItem(CONNECTED_ACCOUNTS_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // ignore storage errors
  }
}

interface RemovedAccount {
  id: string;
  confirmed: boolean;
}

function loadRemovedAccounts(storage?: StorageLike | null): RemovedAccount[] {
  try {
    const parsed: unknown = JSON.parse(resolveStorage(storage)?.getItem(REMOVED_ACCOUNTS_STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item): RemovedAccount[] => {
      if (typeof item === 'string') return [{ id: item, confirmed: false }];
      return typeof item?.id === 'string' ? [{ id: item.id, confirmed: item.confirmed === true }] : [];
    });
  } catch {
    return [];
  }
}

function saveRemovedAccounts(entries: RemovedAccount[], storage?: StorageLike | null): void {
  try {
    resolveStorage(storage)?.setItem(REMOVED_ACCOUNTS_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore storage errors
  }
}

export function getAccountsOwner(storage?: StorageLike | null): string | null {
  try {
    return resolveStorage(storage)?.getItem(ACCOUNTS_OWNER_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function setAccountsOwner(ownerUid: string, storage?: StorageLike | null): void {
  try {
    resolveStorage(storage)?.setItem(ACCOUNTS_OWNER_STORAGE_KEY, ownerUid);
  } catch {
    // ignore storage errors
  }
}

// Removals that outlive sign-out are stored only as hashes, so the next user cannot read them (FNV-1a 64).
function fingerprint(value: string): string {
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < value.length; i++) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(value.charCodeAt(i))) * 0x100000001b3n);
  }
  return hash.toString(16);
}

function loadPendingRemovals(storage?: StorageLike | null): Record<string, string[]> {
  try {
    const parsed: unknown = JSON.parse(resolveStorage(storage)?.getItem(PENDING_REMOVALS_STORAGE_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string[]>) : {};
  } catch {
    return {};
  }
}

function savePendingRemovals(map: Record<string, string[]>, storage?: StorageLike | null): void {
  try {
    resolveStorage(storage)?.setItem(PENDING_REMOVALS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

function hasPendingRemoval(norm: string, storage?: StorageLike | null): boolean {
  const owner = getAccountsOwner(storage);
  if (!owner) return false;
  return Boolean(loadPendingRemovals(storage)[fingerprint(owner)]?.includes(fingerprint(`${owner}:${norm}`)));
}

function dropPendingRemoval(norm: string, ownerUid: string | null, storage?: StorageLike | null): boolean {
  if (!ownerUid) return false;
  const map = loadPendingRemovals(storage);
  const key = fingerprint(ownerUid);
  const id = fingerprint(`${ownerUid}:${norm}`);
  if (!map[key]?.includes(id)) return false;
  map[key] = map[key].filter((x) => x !== id);
  if (map[key].length === 0) delete map[key];
  savePendingRemovals(map, storage);
  return true;
}

export function isAccountRemoved(accountId: string, storage?: StorageLike | null): boolean {
  const norm = normalizeAccountId(accountId);
  return loadRemovedAccounts(storage).some((e) => e.id === norm) || hasPendingRemoval(norm, storage);
}

export function isAccountRemovalConfirmed(accountId: string, storage?: StorageLike | null): boolean {
  const norm = normalizeAccountId(accountId);
  return loadRemovedAccounts(storage).some((e) => e.id === norm && e.confirmed);
}

export function markAccountRemoved(accountId: string, storage?: StorageLike | null): void {
  const norm = normalizeAccountId(accountId);
  if (!norm) return;
  const others = loadRemovedAccounts(storage).filter((e) => e.id !== norm);
  saveRemovedAccounts([...others, { id: norm, confirmed: false }], storage);
}

export function confirmAccountRemoval(
  accountId: string,
  storage?: StorageLike | null,
  ownerUid: string | null = getAccountsOwner(storage),
): void {
  const norm = normalizeAccountId(accountId);
  const wasPending = dropPendingRemoval(norm, ownerUid, storage) && getAccountsOwner(storage) === ownerUid;
  const entries = loadRemovedAccounts(storage);
  if (!wasPending && !entries.some((e) => e.id === norm)) return;
  // Keep a local tombstone: the cloud account list may still carry the removed account.
  saveRemovedAccounts([...entries.filter((e) => e.id !== norm), { id: norm, confirmed: true }], storage);
}

export function unmarkAccountRemoved(accountId: string, storage?: StorageLike | null): void {
  const norm = normalizeAccountId(accountId);
  dropPendingRemoval(norm, getAccountsOwner(storage), storage);
  const entries = loadRemovedAccounts(storage);
  if (entries.some((e) => e.id === norm)) saveRemovedAccounts(entries.filter((e) => e.id !== norm), storage);
}

export function withoutRemovedAccounts(
  accounts: ConnectedAccountRecord[],
  storage?: StorageLike | null,
): ConnectedAccountRecord[] {
  return accounts.filter((a) => !isAccountRemoved(a.id || a.email || a.identifier, storage));
}

export function clearStoredAccounts(storage?: StorageLike | null): void {
  const store = resolveStorage(storage);
  if (!store) return;
  const owner = getAccountsOwner(store);
  const unconfirmed = owner ? loadRemovedAccounts(store).filter((e) => !e.confirmed) : [];
  if (owner && unconfirmed.length > 0) {
    const map = loadPendingRemovals(store);
    const key = fingerprint(owner);
    map[key] = Array.from(new Set([...(map[key] ?? []), ...unconfirmed.map((e) => fingerprint(`${owner}:${e.id}`))]));
    savePendingRemovals(map, store);
  }
  for (const key of [
    ACCOUNTS_OWNER_STORAGE_KEY,
    CONNECTED_ACCOUNTS_STORAGE_KEY,
    LEGACY_GOOGLE_ACCOUNTS_STORAGE_KEY,
    REMOVED_ACCOUNTS_STORAGE_KEY,
  ]) {
    try {
      if (store.removeItem) store.removeItem(key);
      else store.setItem(key, '');
    } catch {
      // ignore storage errors
    }
  }
}

export function mergeConnectedAccounts(
  localAccounts: ConnectedAccountRecord[],
  remoteRaw: unknown,
): ConnectedAccountRecord[] {
  const remoteParsed = Array.isArray(remoteRaw)
    ? parseRawAccountsArray(JSON.stringify(remoteRaw), 'google')
    : [];
  if (remoteParsed.length === 0) return localAccounts;

  const mergedById = new Map<string, ConnectedAccountRecord>();
  for (const acc of localAccounts) {
    const id = normalizeAccountId(acc.id || buildAccountRecordId(acc.provider, acc.identifier || acc.email));
    if (id) mergedById.set(id, acc);
  }
  for (const remote of remoteParsed) {
    const existing = mergedById.get(remote.id);
    if (!existing) {
      mergedById.set(remote.id, {
        ...remote,
        color: remote.color || pickAccountColor(remote.id, Array.from(mergedById.values())),
        status: 'disconnected',
      });
    } else {
      mergedById.set(remote.id, {
        ...existing,
        name: existing.name || remote.name,
        avatar: resolvePreferredAvatar([existing.avatar, remote.avatar], existing.name || remote.name || existing.email),
        lastSyncAt: Math.max(existing.lastSyncAt || 0, remote.lastSyncAt || 0) || null,
        capabilities: Array.from(new Set([...existing.capabilities, ...remote.capabilities])),
      });
    }
  }
  return ensureDistinctAccountColors(Array.from(mergedById.values()));
}

export function upsertAccountRecord(
  accounts: ConnectedAccountRecord[],
  input: AccountUpsertInput,
): ConnectedAccountRecord[] {
  const provider: AccountProviderId = input.provider || 'google';
  const rawIdentifier = (input.identifier || input.email || '').trim();
  const id = buildAccountRecordId(provider, rawIdentifier);
  if (!id) return accounts;

  const idx = accounts.findIndex((a) => {
    const existingId = normalizeAccountId(a.id || buildAccountRecordId(a.provider, a.identifier || a.email));
    return existingId === id;
  });

  const resolvedEmail = (input.email || (rawIdentifier.includes('@') ? rawIdentifier : '')).trim();
  const resolvedExternalId = input.externalId || input.uid;

  if (idx >= 0) {
    const prev = accounts[idx];
    const nextExternalId = resolvedExternalId || prev.externalId || prev.uid;
    const nextCapabilities =
      input.capabilities && input.capabilities.length > 0
        ? Array.from(new Set(input.capabilities))
        : prev.capabilities.length > 0
        ? prev.capabilities
        : getDefaultCapabilitiesForProvider(provider);
    const next: ConnectedAccountRecord = {
      ...prev,
      id,
      provider,
      identifier: rawIdentifier || prev.identifier,
      email: resolvedEmail || prev.email || rawIdentifier,
      name: input.name?.trim() || prev.name,
      avatar: resolvePreferredAvatar([input.avatar, prev.avatar], input.name?.trim() || prev.name || resolvedEmail || rawIdentifier),
      externalId: nextExternalId,
      uid: nextExternalId,
      capabilities: nextCapabilities,
      status: input.status ?? prev.status,
      lastSyncAt: input.lastSyncAt !== undefined ? input.lastSyncAt : prev.lastSyncAt,
      backoffUntilMs: input.backoffUntilMs !== undefined ? input.backoffUntilMs : prev.backoffUntilMs,
    };
    const copy = [...accounts];
    copy[idx] = next;
    return ensureDistinctAccountColors(copy);
  }

  const fallbackName = rawIdentifier.includes('@')
    ? rawIdentifier.split('@')[0]
    : rawIdentifier || `Conta ${getProviderLabel(provider)}`;
  const displayName = input.name?.trim() || fallbackName;
  const capabilities =
    input.capabilities && input.capabilities.length > 0
      ? Array.from(new Set(input.capabilities))
      : getDefaultCapabilitiesForProvider(provider);

  const created: ConnectedAccountRecord = {
    id,
    provider,
    identifier: rawIdentifier,
    email: resolvedEmail || rawIdentifier,
    name: displayName,
    avatar: input.avatar || makeInitialsAvatar(displayName),
    color: pickAccountColor(id, accounts),
    addedAt: Date.now(),
    lastSyncAt: input.lastSyncAt ?? null,
    status: input.status ?? 'connected',
    backoffUntilMs: input.backoffUntilMs ?? null,
    capabilities,
    externalId: resolvedExternalId,
    uid: resolvedExternalId,
  };
  return ensureDistinctAccountColors([...accounts, created]);
}

export function removeAccountRecord(
  accounts: ConnectedAccountRecord[],
  accountId: string,
): ConnectedAccountRecord[] {
  const norm = normalizeAccountId(accountId);
  return accounts.filter((a) => normalizeAccountId(a.id || a.email || a.identifier) !== norm);
}

export function formatShortAccountTag(identifier?: string | null): string {
  const clean = (identifier || '').trim();
  if (!clean) return 'Local';
  const [local, domain] = clean.split('@');
  if (!domain) return clean.slice(0, 14);
  if (domain.toLowerCase() === 'gmail.com') {
    return local.length > 14 ? `${local.slice(0, 12)}…` : local;
  }
  const shortDomain = domain.split('.')[0] || domain;
  const combined = `${local.slice(0, 8)}@${shortDomain}`;
  return combined.length > 18 ? `${combined.slice(0, 16)}…` : combined;
}

// --- Compatibility wrappers for existing Google callers ---

export function loadStoredGoogleAccounts(storage?: StorageLike | null): ConnectedAccountRecord[] {
  return loadStoredAccounts({ provider: 'google' }, storage);
}

export function saveStoredGoogleAccounts(
  googleAccounts: ConnectedAccountRecord[],
  storage?: StorageLike | null,
): void {
  const existingOther = loadStoredAccounts(undefined, storage).filter((a) => a.provider !== 'google');
  const normalizedGoogle = googleAccounts.map((a) => ({
    ...a,
    provider: 'google' as AccountProviderId,
    capabilities:
      a.capabilities && a.capabilities.length > 0
        ? a.capabilities
        : [...DEFAULT_GOOGLE_CAPABILITIES],
  }));
  saveStoredAccounts([...normalizedGoogle, ...existingOther], storage);
}

export function upsertGoogleAccountRecord(
  accounts: ConnectedAccountRecord[],
  input: Omit<AccountUpsertInput, 'provider'> & { email: string },
): ConnectedAccountRecord[] {
  return upsertAccountRecord(accounts, {
    ...input,
    provider: 'google',
    identifier: input.email,
    capabilities: input.capabilities ?? [...DEFAULT_GOOGLE_CAPABILITIES],
  });
}

export function removeGoogleAccountRecord(
  accounts: ConnectedAccountRecord[],
  accountId: string,
): ConnectedAccountRecord[] {
  return removeAccountRecord(accounts, accountId);
}
