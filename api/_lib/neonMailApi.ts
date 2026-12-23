import {
  extractBearerToken,
  isSameOriginRequest,
  verifyFirebaseIdToken,
  type IdTokenVerifier,
  type RequestHeaders,
} from './gemini.ts';
import { createSlidingWindowRateLimiter } from '../../utils/perfUtils.ts';
import { getNeonDb, getNeonStatus } from '../../db/client.ts';
import type { NeonEnvSource } from '../../db/env.ts';
import {
  deleteConnectedAccountData,
  loadMailWorkspaceSnapshot,
  upsertMailWorkspaceSnapshot,
  type MailWorkspaceSnapshot,
  type NeonAccountInput,
  type NeonLabelInput,
  type NeonSyncStateInput,
  type NeonThreadInput,
} from '../../db/repositories/mailRepository.ts';

export interface NeonMailApiRequest {
  method: string;
  url?: string;
  body?: unknown;
  ip?: string;
  headers?: RequestHeaders;
}

export interface NeonMailApiResult {
  status: number;
  body: Record<string, unknown>;
}

export interface NeonMailRepositoryAdapter {
  loadSnapshot: (
    ownerUid: string,
    options?: { accountId?: string; folder?: string; limit?: number },
  ) => Promise<MailWorkspaceSnapshot>;
  upsertSnapshot: (
    ownerUid: string,
    userEmail: string,
    input: {
      accounts?: NeonAccountInput[];
      labels?: NeonLabelInput[];
      threads?: NeonThreadInput[];
      syncStates?: NeonSyncStateInput[];
    },
  ) => Promise<{
    accountsUpserted: number;
    labelsUpserted: number;
    threadsUpserted: number;
    syncStatesUpserted: number;
  }>;
  deleteAccount: (ownerUid: string, accountId: string) => Promise<boolean>;
}

export interface NeonMailApiDeps {
  verifyToken?: IdTokenVerifier;
  env?: NeonEnvSource;
  repo?: NeonMailRepositoryAdapter | null;
}

const MAX_ACCOUNTS_PER_BATCH = 20;
const MAX_LABELS_PER_BATCH = 100;
const MAX_THREADS_PER_BATCH = 50;
const MAX_SYNC_STATES_PER_BATCH = 20;

const userRateLimiter = createSlidingWindowRateLimiter(30, 60_000, 1000);
const ipRateLimiter = createSlidingWindowRateLimiter(60, 60_000, 1000);

function parseQueryParams(rawUrl?: string): URLSearchParams {
  if (!rawUrl) return new URLSearchParams();
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    return parsed.searchParams;
  } catch {
    return new URLSearchParams();
  }
}

function asTrimmedString(val: unknown, maxLen = 512): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
}

function sanitizePostPayload(body: unknown): {
  ok: true;
  value: {
    userEmail: string;
    accounts: NeonAccountInput[];
    labels: NeonLabelInput[];
    threads: NeonThreadInput[];
    syncStates: NeonSyncStateInput[];
  };
} | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Corpo da requisição inválido.' };
  }
  const obj = body as Record<string, unknown>;

  if (obj.accounts !== undefined && !Array.isArray(obj.accounts)) {
    return { ok: false, error: 'Campo accounts deve ser uma lista.' };
  }
  if (obj.labels !== undefined && !Array.isArray(obj.labels)) {
    return { ok: false, error: 'Campo labels deve ser uma lista.' };
  }
  if (obj.threads !== undefined && !Array.isArray(obj.threads)) {
    return { ok: false, error: 'Campo threads deve ser uma lista.' };
  }
  if (obj.syncStates !== undefined && !Array.isArray(obj.syncStates)) {
    return { ok: false, error: 'Campo syncStates deve ser uma lista.' };
  }

  const rawAccounts = (obj.accounts as unknown[] | undefined) || [];
  const rawLabels = (obj.labels as unknown[] | undefined) || [];
  const rawThreads = (obj.threads as unknown[] | undefined) || [];
  const rawSyncStates = (obj.syncStates as unknown[] | undefined) || [];

  if (
    rawAccounts.length > MAX_ACCOUNTS_PER_BATCH ||
    rawLabels.length > MAX_LABELS_PER_BATCH ||
    rawThreads.length > MAX_THREADS_PER_BATCH ||
    rawSyncStates.length > MAX_SYNC_STATES_PER_BATCH
  ) {
    return { ok: false, error: 'Lote acima do limite permitido por sincronização.' };
  }

  const accounts: NeonAccountInput[] = [];
  for (const item of rawAccounts) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = asTrimmedString(rec.id, 256);
    const provider = asTrimmedString(rec.provider, 64) || 'google';
    const identifier = asTrimmedString(rec.identifier || rec.email || id, 256);
    if (!id || !identifier) continue;
    accounts.push({
      id,
      provider,
      identifier,
      email: asTrimmedString(rec.email, 256) || undefined,
      name: asTrimmedString(rec.name, 256) || undefined,
      avatar: asTrimmedString(rec.avatar, 1024) || undefined,
      color: asTrimmedString(rec.color, 32) || undefined,
      capabilities: Array.isArray(rec.capabilities)
        ? rec.capabilities.filter((c): c is string => typeof c === 'string').slice(0, 16)
        : undefined,
      metadata:
        rec.metadata && typeof rec.metadata === 'object' && !Array.isArray(rec.metadata)
          ? Object.fromEntries(
              Object.entries(rec.metadata as Record<string, unknown>)
                .slice(0, 16)
                .filter(([, v]) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'),
            )
          : undefined,
      lastSyncAt: typeof rec.lastSyncAt === 'number' && Number.isFinite(rec.lastSyncAt) ? rec.lastSyncAt : undefined,
    });
  }

  const labels: NeonLabelInput[] = [];
  for (const item of rawLabels) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = asTrimmedString(rec.id, 128);
    const name = asTrimmedString(rec.name, 128);
    const accountId = asTrimmedString(rec.accountId, 256) || 'local';
    if (!id || !name) continue;
    labels.push({
      id,
      accountId,
      name,
      color: asTrimmedString(rec.color, 32) || undefined,
      isSystem: Boolean(rec.isSystem),
    });
  }

  const threads: NeonThreadInput[] = [];
  for (const item of rawThreads) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = asTrimmedString(rec.id, 256);
    const threadId = asTrimmedString(rec.threadId || rec.id, 256);
    if (!id || !threadId) continue;
    const accountId = asTrimmedString(rec.accountId || rec.accountEmail, 256) || 'local';
    threads.push({
      id,
      threadId,
      accountId,
      provider: asTrimmedString(rec.provider, 64) || 'google',
      threadHistoryId: asTrimmedString(rec.threadHistoryId, 128) || undefined,
      subject: asTrimmedString(rec.subject, 512) || '(Sem assunto)',
      preview: asTrimmedString(rec.preview, 300),
      sender: asTrimmedString(rec.sender, 256),
      senderEmail: asTrimmedString(rec.senderEmail, 256) || undefined,
      to: asTrimmedString(rec.to, 512) || undefined,
      cc: asTrimmedString(rec.cc, 512) || undefined,
      folder: asTrimmedString(rec.folder, 64) || 'inbox',
      category: asTrimmedString(rec.category, 64) || 'primary',
      read: Boolean(rec.read),
      isStarred: Boolean(rec.isStarred),
      isImportant: Boolean(rec.isImportant),
      isPinned: Boolean(rec.isPinned),
      isMuted: Boolean(rec.isMuted),
      hasAttachment: Boolean(rec.hasAttachment),
      bodyLoaded: Boolean(rec.bodyLoaded),
      messageCount: typeof rec.messageCount === 'number' && Number.isFinite(rec.messageCount) ? rec.messageCount : 1,
      timestampMs: typeof rec.timestampMs === 'number' && Number.isFinite(rec.timestampMs) ? rec.timestampMs : 0,
      rawLabelIds: Array.isArray(rec.rawLabelIds)
        ? rec.rawLabelIds.filter((l): l is string => typeof l === 'string').slice(0, 40)
        : [],
      labels: Array.isArray(rec.labels)
        ? rec.labels.filter((l): l is string => typeof l === 'string').slice(0, 40)
        : [],
      attachments: Array.isArray(rec.attachments)
        ? rec.attachments.filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object')).slice(0, 20)
        : [],
      snoozedUntilMs:
        typeof rec.snoozedUntilMs === 'number' && Number.isFinite(rec.snoozedUntilMs)
          ? rec.snoozedUntilMs
          : undefined,
      scheduledFor: asTrimmedString(rec.scheduledFor, 128) || undefined,
      draftId: asTrimmedString(rec.draftId, 256) || undefined,
      payload: {
        ...(typeof rec.time === 'string' && rec.time.trim().length > 0 ? { time: rec.time.trim().slice(0, 64) } : {}),
        ...(typeof rec.dateIso === 'string' && rec.dateIso.trim().length > 0 ? { dateIso: rec.dateIso.trim().slice(0, 64) } : {}),
        ...(typeof rec.body === 'string' && rec.body.trim().length > 0
          ? { body: rec.body.trim().slice(0, 300) }
          : {}),
      },
      messages: Array.isArray(rec.messages)
        ? rec.messages
            .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
            .slice(0, 25)
            .map((m) => ({
              id: asTrimmedString(m.id, 256),
              messageIdHeader: asTrimmedString(m.messageIdHeader, 256) || undefined,
              referencesHeader: asTrimmedString(m.referencesHeader, 1024) || undefined,
              from: asTrimmedString(m.from, 256),
              fromEmail: asTrimmedString(m.fromEmail, 256) || undefined,
              to: asTrimmedString(m.to, 512) || undefined,
              cc: asTrimmedString(m.cc, 512) || undefined,
              timestampMs: typeof m.timestampMs === 'number' && Number.isFinite(m.timestampMs) ? m.timestampMs : undefined,
              body: typeof m.body === 'string' && m.body.trim().length > 0 ? m.body.trim().slice(0, 500) : undefined,
              plainBody:
                typeof m.plainBody === 'string' && m.plainBody.trim().length > 0
                  ? m.plainBody.trim().slice(0, 500)
                  : undefined,
              labelIds: Array.isArray(m.labelIds)
                ? m.labelIds.filter((l): l is string => typeof l === 'string').slice(0, 40)
                : [],
              attachments: Array.isArray(m.attachments)
                ? m.attachments
                    .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
                    .slice(0, 20)
                : [],
            }))
            .filter((m) => Boolean(m.id))
        : [],
    });
  }

  const syncStates: NeonSyncStateInput[] = [];
  for (const item of rawSyncStates) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const accountId = asTrimmedString(rec.accountId, 256);
    if (!accountId) continue;
    const folderCounts: Record<string, number | undefined> = {};
    if (rec.folderCounts && typeof rec.folderCounts === 'object' && !Array.isArray(rec.folderCounts)) {
      for (const [k, v] of Object.entries(rec.folderCounts as Record<string, unknown>)) {
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          folderCounts[k.slice(0, 32)] = Math.trunc(v);
        }
      }
    }
    syncStates.push({
      accountId,
      historyId: asTrimmedString(rec.historyId, 128),
      lastSyncAt: typeof rec.lastSyncAt === 'number' && Number.isFinite(rec.lastSyncAt) ? rec.lastSyncAt : null,
      lastFullSyncAt:
        typeof rec.lastFullSyncAt === 'number' && Number.isFinite(rec.lastFullSyncAt) ? rec.lastFullSyncAt : null,
      folderCounts,
    });
  }

  return {
    ok: true,
    value: {
      userEmail: asTrimmedString(obj.userEmail, 256),
      accounts,
      labels,
      threads,
      syncStates,
    },
  };
}

function createDefaultRepositoryAdapter(env?: NeonEnvSource): NeonMailRepositoryAdapter | null {
  const db = getNeonDb(env);
  if (!db) return null;
  return {
    loadSnapshot: (ownerUid, options) => loadMailWorkspaceSnapshot(db, ownerUid, options),
    upsertSnapshot: (ownerUid, userEmail, input) => upsertMailWorkspaceSnapshot(db, ownerUid, userEmail, input),
    deleteAccount: (ownerUid, accountId) => deleteConnectedAccountData(db, ownerUid, accountId),
  };
}

export async function handleNeonMailApiRequest(
  req: NeonMailApiRequest,
  deps?: NeonMailApiDeps,
): Promise<NeonMailApiResult> {
  const method = (req.method || '').toUpperCase();
  if (method !== 'GET' && method !== 'POST' && method !== 'DELETE') {
    return { status: 405, body: { error: 'Método não permitido.' } };
  }

  if (!isSameOriginRequest(req.headers)) {
    return { status: 403, body: { error: 'Origem da requisição não autorizada.' } };
  }

  const clientIp = req.ip || 'unknown';
  if (ipRateLimiter.isLimited(clientIp)) {
    return { status: 429, body: { error: 'Muitas requisições deste endereço. Tente novamente em instantes.' } };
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

  if (userRateLimiter.isLimited(user.uid)) {
    return { status: 429, body: { error: 'Limite de sincronizações por minuto atingido.' } };
  }

  const statusInfo = getNeonStatus(deps?.env);
  const repo = deps?.repo !== undefined ? deps.repo : createDefaultRepositoryAdapter(deps?.env);
  if (!repo) {
    return {
      status: 503,
      body: {
        configured: false,
        mode: 'local-cache',
        branch: statusInfo.branchName,
        environment: statusInfo.environment,
        error: 'Banco Neon não configurado neste ambiente. O app segue operando em modo local.',
      },
    };
  }

  try {
    const query = parseQueryParams(req.url);

    if (method === 'GET') {
      const accountId = asTrimmedString(query.get('accountId'), 256) || undefined;
      const folder = asTrimmedString(query.get('folder'), 64) || undefined;
      const rawLimit = Number(query.get('limit'));
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(250, Math.trunc(rawLimit)) : 100;
      const snapshot = await repo.loadSnapshot(user.uid, { accountId, folder, limit });
      return {
        status: 200,
        body: {
          configured: true,
          branch: statusInfo.branchName,
          ...snapshot,
        },
      };
    }

    if (method === 'POST') {
      const parsed = sanitizePostPayload(req.body);
      if ('error' in parsed) {
        return { status: 400, body: { error: parsed.error } };
      }
      const counts = await repo.upsertSnapshot(
        user.uid,
        parsed.value.userEmail || `${user.uid}@workspace.local`,
        {
          accounts: parsed.value.accounts,
          labels: parsed.value.labels,
          threads: parsed.value.threads,
          syncStates: parsed.value.syncStates,
        },
      );
      return {
        status: 200,
        body: {
          configured: true,
          branch: statusInfo.branchName,
          ...counts,
        },
      };
    }

    // DELETE /api/db/mail { accountId }
    const bodyObj = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const accountId = asTrimmedString(bodyObj.accountId, 256);
    if (!accountId) {
      return { status: 400, body: { error: 'Informe o identificador da conta para remover.' } };
    }
    const deleted = await repo.deleteAccount(user.uid, accountId);
    return {
      status: 200,
      body: { configured: true, deleted },
    };
  } catch (err) {
    console.error('[api/db/mail] Unexpected error:', err instanceof Error ? err.name : 'unknown');
    return {
      status: 500,
      body: { error: 'Não foi possível concluir a operação no banco de dados agora. O modo local continua ativo.' },
    };
  }
}
