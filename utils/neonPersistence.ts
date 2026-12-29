import { auth } from './firebase';
import type { ConnectedAccountRecord } from './accountsStore';
import type { EmailItem, GmailRemoteFolderCounts, MailLabel } from './mailLogic';

const NEON_MAIL_ENDPOINT = '/api/db/mail';
const UNCONFIGURED_COOLDOWN_MS = 5 * 60_000;
const REQUEST_TIMEOUT_MS = 8_000;

let unconfiguredUntilMs = 0;

function canAttemptNeonCall(): boolean {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (Date.now() < unconfiguredUntilMs) return false;
  return Boolean(auth.currentUser);
}

async function buildAuthHeaders(forceRefresh = false): Promise<Record<string, string> | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    const idToken = await user.getIdToken(forceRefresh);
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

async function fetchNeonWithTimeout(input: string, init: RequestInit): Promise<Response | null> {
  const attempt = async (headersOverride?: Record<string, string>): Promise<Response | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(input, {
        ...init,
        headers: headersOverride ?? init.headers,
        signal: controller.signal,
      });
      if (res.status === 503) {
        unconfiguredUntilMs = Date.now() + UNCONFIGURED_COOLDOWN_MS;
        return null;
      }
      return res;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  const first = await attempt();
  if (first && first.status === 401 && auth.currentUser) {
    const freshHeaders = await buildAuthHeaders(true);
    if (freshHeaders) {
      return attempt(freshHeaders);
    }
  }
  return first;
}

export interface NeonMailPushPayload {
  userEmail?: string;
  accounts: ConnectedAccountRecord[];
  labels: MailLabel[];
  threads: EmailItem[];
  syncStates: Array<{
    accountId: string;
    historyId?: string;
    lastSyncAt?: number | null;
    lastFullSyncAt?: number | null;
    folderCounts?: GmailRemoteFolderCounts | null;
  }>;
}

const THREADS_PER_PUSH_CHUNK = 12;

export interface NeonLightweightThreadPayload extends Omit<EmailItem, 'body' | 'messages' | 'attachments'> {
  bodyLoaded: false;
  attachments: Array<Omit<NonNullable<EmailItem['attachments']>[number], 'data'>>;
}

function toLightweightThreadPayload(thread: EmailItem): NeonLightweightThreadPayload {
  const { body: _body, messages: _messages, attachments, ...rest } = thread;
  return {
    ...rest,
    preview: typeof rest.preview === 'string' ? rest.preview.slice(0, 300) : '',
    bodyLoaded: false,
    attachments: Array.isArray(attachments)
      ? attachments.slice(0, 20).map(({ data: _data, ...att }) => att)
      : [],
  };
}

/**
 * Best-effort background sync of local mail metadata to Neon PostgreSQL via `/api/db/mail`.
 * Strips heavy HTML bodies, full message arrays, and inline attachment blobs so Neon free-tier
 * storage (0.5 GB) holds only lightweight metadata while full bodies stay in Gmail + local IndexedDB.
 */
/** Scheduled and queued sends live only on the device that will send them. */
export function isDeviceOnlyEmail(e: { id: string | number; folder?: string; queuedForSend?: boolean }): boolean {
  return e.folder === 'scheduled' || Boolean(e.queuedForSend) || String(e.id).startsWith('em_sched_');
}

export async function pushMailSnapshotToNeon(
  payload: NeonMailPushPayload,
): Promise<{ synced: boolean; configured: boolean }> {
  if (!canAttemptNeonCall()) {
    return { synced: false, configured: Date.now() >= unconfiguredUntilMs };
  }
  const headers = await buildAuthHeaders();
  if (!headers) return { synced: false, configured: true };

  const lightweightThreads = payload.threads
    .filter((e) => !e.isDemo && !isDeviceOnlyEmail(e))
    .slice(0, 40)
    .map(toLightweightThreadPayload);
  const chunks: NeonLightweightThreadPayload[][] = [];
  for (let i = 0; i < lightweightThreads.length; i += THREADS_PER_PUSH_CHUNK) {
    chunks.push(lightweightThreads.slice(i, i + THREADS_PER_PUSH_CHUNK));
  }
  if (chunks.length === 0) {
    chunks.push([]);
  }

  let allSynced = true;
  for (let idx = 0; idx < chunks.length; idx += 1) {
    const isFirst = idx === 0;
    const res = await fetchNeonWithTimeout(NEON_MAIL_ENDPOINT, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        userEmail: payload.userEmail || auth.currentUser?.email || '',
        accounts: isFirst ? payload.accounts.slice(0, 20) : [],
        labels: isFirst ? payload.labels.slice(0, 100).map((l) => ({ ...l, color: l.colorClass })) : [],
        threads: chunks[idx],
        syncStates: isFirst ? payload.syncStates.slice(0, 20) : [],
      }),
    });

    if (!res) {
      return { synced: false, configured: Date.now() >= unconfiguredUntilMs };
    }
    if (!res.ok) {
      allSynced = false;
    }
  }

  return { synced: allSynced, configured: true };
}

/**
 * Loads the latest persisted mail snapshot from Neon for cross-device warm cache recovery.
 * Returns null cleanly when offline or unconfigured so local cache / demo mode stays instant.
 */
export async function pullMailSnapshotFromNeon(options?: {
  accountId?: string;
  folder?: string;
  limit?: number;
}): Promise<{
  accounts: ConnectedAccountRecord[];
  labels: MailLabel[];
  threads: EmailItem[];
  syncStates: Record<
    string,
    {
      historyId: string;
      lastSyncAt: number | null;
      lastFullSyncAt: number | null;
      folderCounts: GmailRemoteFolderCounts;
    }
  >;
} | null> {
  if (!canAttemptNeonCall()) return null;
  const headers = await buildAuthHeaders();
  if (!headers) return null;

  const params = new URLSearchParams();
  if (options?.accountId) params.set('accountId', options.accountId);
  if (options?.folder) params.set('folder', options.folder);
  if (options?.limit) params.set('limit', String(options.limit));
  const qs = params.toString();

  const res = await fetchNeonWithTimeout(qs ? `${NEON_MAIL_ENDPOINT}?${qs}` : NEON_MAIL_ENDPOINT, {
    method: 'GET',
    headers,
  });
  if (!res || !res.ok) return null;

  try {
    const data = (await res.json()) as {
      configured?: boolean;
      accounts?: ConnectedAccountRecord[];
      labels?: MailLabel[];
      threads?: EmailItem[];
      syncStates?: Record<
        string,
        {
          historyId: string;
          lastSyncAt: number | null;
          lastFullSyncAt: number | null;
          folderCounts: GmailRemoteFolderCounts;
        }
      >;
    };
    if (!data?.configured) return null;
    return {
      accounts: Array.isArray(data.accounts) ? data.accounts : [],
      labels: Array.isArray(data.labels)
        ? (data.labels as Array<MailLabel & { color?: string }>).map(({ color, ...l }) => ({
            ...l,
            colorClass: l.colorClass || (color?.startsWith('text-') ? color : 'text-blue-400'),
          }))
        : [],
      threads: Array.isArray(data.threads) ? data.threads : [],
      syncStates: data.syncStates || {},
    };
  } catch {
    return null;
  }
}

export async function deleteAccountFromNeon(accountId: string): Promise<boolean> {
  if (!accountId || !canAttemptNeonCall()) return false;
  const headers = await buildAuthHeaders();
  if (!headers) return false;

  const res = await fetchNeonWithTimeout(NEON_MAIL_ENDPOINT, {
    method: 'DELETE',
    headers,
    body: JSON.stringify({ accountId }),
    keepalive: true,
  });
  return Boolean(res?.ok);
}

export function resetNeonClientCooldownForTests(): void {
  unconfiguredUntilMs = 0;
}
