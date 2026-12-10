import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { WorkspaceNeonDb } from '../client.ts';
import {
  connectedAccounts,
  mailLabels,
  mailMessages,
  mailSyncStates,
  mailThreads,
  workspaceUsers,
} from '../schema.ts';

export interface NeonAccountInput {
  id: string;
  provider: string;
  identifier: string;
  email?: string;
  name?: string;
  avatar?: string;
  color?: string;
  capabilities?: string[];
  metadata?: Record<string, unknown>;
  lastSyncAt?: number;
}

export interface NeonLabelInput {
  id: string;
  accountId: string;
  name: string;
  color?: string;
  isSystem?: boolean;
}

export interface NeonThreadMessageInput {
  id: string;
  messageIdHeader?: string;
  referencesHeader?: string;
  from: string;
  fromEmail?: string;
  to?: string;
  cc?: string;
  timestampMs?: number;
  body?: string;
  plainBody?: string;
  labelIds?: string[];
  attachments?: Array<Record<string, unknown>>;
}

export interface NeonThreadInput {
  id: string;
  threadId: string;
  accountId: string;
  provider?: string;
  threadHistoryId?: string;
  subject: string;
  preview: string;
  sender: string;
  senderEmail?: string;
  to?: string;
  cc?: string;
  folder: string;
  category?: string;
  read: boolean;
  isStarred?: boolean;
  isImportant?: boolean;
  isPinned?: boolean;
  isMuted?: boolean;
  hasAttachment?: boolean;
  bodyLoaded?: boolean;
  messageCount?: number;
  timestampMs?: number;
  rawLabelIds?: string[];
  labels?: string[];
  attachments?: Array<Record<string, unknown>>;
  snoozedUntilMs?: number;
  scheduledFor?: string;
  draftId?: string;
  messages?: NeonThreadMessageInput[];
  payload?: Record<string, unknown>;
}

export interface NeonSyncStateInput {
  accountId: string;
  historyId?: string;
  lastSyncAt?: number | null;
  lastFullSyncAt?: number | null;
  folderCounts?: Record<string, number | undefined> | null;
}

export interface MailWorkspaceSnapshot {
  accounts: Array<{
    id: string;
    provider: string;
    identifier: string;
    email: string;
    name: string;
    avatar?: string;
    color: string;
    capabilities: string[];
    metadata: Record<string, unknown>;
    lastSyncAt?: number;
  }>;
  labels: Array<{
    id: string;
    accountId: string;
    name: string;
    color: string;
  }>;
  threads: Array<Record<string, unknown>>;
  syncStates: Record<
    string,
    {
      historyId: string;
      lastSyncAt: number | null;
      lastFullSyncAt: number | null;
      folderCounts: Record<string, number | undefined>;
    }
  >;
}

const DEFAULT_THREAD_LIMIT = 100;
const MAX_THREAD_LIMIT = 250;
const MESSAGE_BATCH_SIZE = 100;

export function parseProviderAndIdentifier(
  rawAccountId: string,
  fallbackProvider = 'google',
): { normKey: string; provider: string; identifier: string } {
  const norm = (rawAccountId || 'local').trim().toLowerCase();
  const colonIdx = norm.indexOf(':');
  if (colonIdx > 0 && !norm.includes('@') && colonIdx < 32) {
    const prov = norm.slice(0, colonIdx).trim();
    const ident = norm.slice(colonIdx + 1).trim();
    if (prov && ident) {
      return { normKey: norm, provider: prov, identifier: ident };
    }
  }
  const colonBeforeAt = norm.indexOf(':');
  if (colonBeforeAt > 0 && norm.includes('@') && colonBeforeAt < norm.indexOf('@')) {
    const prov = norm.slice(0, colonBeforeAt).trim();
    const ident = norm.slice(colonBeforeAt + 1).trim();
    if (/^[a-z0-9_-]{2,24}$/.test(prov) && ident) {
      return { normKey: prov === 'google' ? ident : `${prov}:${ident}`, provider: prov, identifier: ident };
    }
  }
  const cleanProvider = (fallbackProvider || 'google').trim().toLowerCase() || 'google';
  return {
    normKey: cleanProvider === 'google' ? norm : `${cleanProvider}:${norm}`,
    provider: cleanProvider,
    identifier: norm,
  };
}

export function scopedAccountRecordId(ownerUid: string, accountId: string): string {
  const { normKey } = parseProviderAndIdentifier(accountId);
  return `${ownerUid}::${normKey}`;
}

function scopedThreadRecordId(ownerUid: string, accountId: string, remoteThreadId: string): string {
  const { normKey } = parseProviderAndIdentifier(accountId);
  return `${ownerUid}::${normKey}::${remoteThreadId.trim()}`;
}

function scopedLabelRecordId(ownerUid: string, accountId: string, remoteLabelId: string): string {
  const { normKey } = parseProviderAndIdentifier(accountId);
  return `${ownerUid}::${normKey}::${remoteLabelId.trim()}`;
}

function scopedMessageRecordId(ownerUid: string, accountId: string, remoteMessageId: string): string {
  const { normKey } = parseProviderAndIdentifier(accountId);
  return `${ownerUid}::${normKey}::${remoteMessageId.trim()}`;
}

function scopedSyncStateRecordId(ownerUid: string, accountId: string): string {
  const { normKey } = parseProviderAndIdentifier(accountId);
  return `${ownerUid}::${normKey}`;
}

function sanitizeDbError(context: string, err: unknown): Error {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  console.error(`[neon-db] ${context} failed${code ? ` (code=${code})` : ''}`);
  return new Error('Não foi possível acessar a camada de dados agora. O modo local continua ativo.', {
    cause: err,
  });
}

function dedupeByKey<T>(items: T[], getKey: (item: T) => string): T[] {
  const map = new Map<string, T>();
  for (const item of items) {
    map.set(getKey(item), item);
  }
  return Array.from(map.values());
}

/**
 * Ensures the authenticated user exists in `workspace_users` via atomic upsert.
 */
export async function ensureWorkspaceUser(
  db: WorkspaceNeonDb,
  ownerUid: string,
  email: string,
  displayName?: string,
): Promise<void> {
  if (!ownerUid) throw new Error('Usuário não autenticado.');
  try {
    await db
      .insert(workspaceUsers)
      .values({
        uid: ownerUid,
        email: email || `${ownerUid}@workspace.local`,
        displayName: displayName || null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: workspaceUsers.uid,
        set: {
          email: email || `${ownerUid}@workspace.local`,
          displayName: displayName || null,
          updatedAt: new Date(),
        },
      });
  } catch (err) {
    throw sanitizeDbError('ensureWorkspaceUser', err);
  }
}

/**
 * Batch-upserts accounts, labels, threads (with messages), and sync states strictly scoped to `ownerUid`.
 * Uses set-based SQL upserts instead of per-row loops to eliminate N+1 round-trips over Neon HTTP.
 */
export async function upsertMailWorkspaceSnapshot(
  db: WorkspaceNeonDb,
  ownerUid: string,
  userEmail: string,
  input: {
    accounts?: NeonAccountInput[];
    labels?: NeonLabelInput[];
    threads?: NeonThreadInput[];
    syncStates?: NeonSyncStateInput[];
  },
): Promise<{
  accountsUpserted: number;
  labelsUpserted: number;
  threadsUpserted: number;
  syncStatesUpserted: number;
}> {
  if (!ownerUid) throw new Error('Usuário não autenticado.');
  try {
    await ensureWorkspaceUser(db, ownerUid, userEmail);

    const now = new Date();
    const accountIdMap = new Map<string, string>();
    const explicitAccountRows: Array<typeof connectedAccounts.$inferInsert> = [];
    const fallbackAccountRows: Array<typeof connectedAccounts.$inferInsert> = [];

    for (const acc of input.accounts || []) {
      if (!acc.id || !acc.provider || !acc.identifier) continue;
      const provider = acc.provider.trim().toLowerCase();
      const identifier = acc.identifier.trim().toLowerCase();
      const normKey = provider === 'google' ? identifier : `${provider}:${identifier}`;
      const dbAccId = `${ownerUid}::${normKey}`;
      accountIdMap.set(acc.id.trim().toLowerCase(), dbAccId);
      accountIdMap.set(normKey, dbAccId);
      accountIdMap.set(identifier, dbAccId);

      explicitAccountRows.push({
        id: dbAccId,
        ownerUid,
        provider,
        identifier,
        email: acc.email || identifier,
        displayName: acc.name || identifier,
        avatarUrl: acc.avatar || null,
        color: acc.color || '#4285F4',
        capabilities: Array.isArray(acc.capabilities) ? acc.capabilities : [],
        metadata: acc.metadata || {},
        lastSyncAt: typeof acc.lastSyncAt === 'number' && acc.lastSyncAt > 0 ? new Date(acc.lastSyncAt) : null,
        updatedAt: now,
      });
    }

    const registerReferencedAccount = (rawAccountId: string, fallbackProvider = 'google'): string => {
      const parsed = parseProviderAndIdentifier(rawAccountId, fallbackProvider);
      const rawNorm = (rawAccountId || 'local').trim().toLowerCase();
      const existing = accountIdMap.get(rawNorm) || accountIdMap.get(parsed.normKey);
      if (existing) return existing;

      const dbAccId = `${ownerUid}::${parsed.normKey}`;
      accountIdMap.set(rawNorm, dbAccId);
      accountIdMap.set(parsed.normKey, dbAccId);
      fallbackAccountRows.push({
        id: dbAccId,
        ownerUid,
        provider: parsed.provider,
        identifier: parsed.identifier,
        email: parsed.identifier.includes('@') ? parsed.identifier : null,
        displayName: parsed.identifier,
        color: '#4285F4',
        capabilities: ['mail'],
        metadata: {},
        updatedAt: now,
      });
      return dbAccId;
    };

    const labelRows: Array<typeof mailLabels.$inferInsert> = [];
    for (const lbl of input.labels || []) {
      if (!lbl.id || !lbl.name) continue;
      const dbAccId = registerReferencedAccount(lbl.accountId);
      labelRows.push({
        id: scopedLabelRecordId(ownerUid, lbl.accountId, lbl.id),
        ownerUid,
        accountId: dbAccId,
        remoteId: lbl.id,
        name: lbl.name,
        color: lbl.color || '#4285F4',
        isSystem: Boolean(lbl.isSystem),
        updatedAt: now,
      });
    }

    const threadRows: Array<typeof mailThreads.$inferInsert> = [];
    const messageRows: Array<typeof mailMessages.$inferInsert> = [];

    for (const thread of input.threads || []) {
      if (!thread.threadId && !thread.id) continue;
      const remoteThreadId = String(thread.threadId || thread.id);
      const provider = (thread.provider || 'google').trim().toLowerCase();
      const dbAccId = registerReferencedAccount(thread.accountId, provider);
      const dbThreadId = scopedThreadRecordId(ownerUid, thread.accountId, remoteThreadId);
      const lastMessageAtMs =
        typeof thread.timestampMs === 'number' && Number.isFinite(thread.timestampMs)
          ? Math.max(0, Math.trunc(thread.timestampMs))
          : 0;

      threadRows.push({
        id: dbThreadId,
        ownerUid,
        accountId: dbAccId,
        provider,
        remoteThreadId,
        latestMessageId: String(thread.id || remoteThreadId),
        threadHistoryId: thread.threadHistoryId || null,
        subject: thread.subject || '(Sem assunto)',
        snippet: thread.preview || '',
        senderName: thread.sender || '',
        senderEmail: thread.senderEmail || null,
        toRecipients: thread.to || null,
        ccRecipients: thread.cc || null,
        folder: thread.folder || 'inbox',
        category: thread.category || 'primary',
        isRead: Boolean(thread.read),
        isStarred: Boolean(thread.isStarred),
        isImportant: Boolean(thread.isImportant),
        isPinned: Boolean(thread.isPinned),
        isMuted: Boolean(thread.isMuted),
        hasAttachment: Boolean(thread.hasAttachment),
        bodyLoaded: Boolean(thread.bodyLoaded),
        messageCount: Math.max(1, Number(thread.messageCount) || 1),
        lastMessageAtMs,
        rawLabelIds: Array.isArray(thread.rawLabelIds) ? thread.rawLabelIds : [],
        userLabelIds: Array.isArray(thread.labels) ? thread.labels : [],
        attachments: Array.isArray(thread.attachments) ? thread.attachments : [],
        snoozedUntilMs:
          typeof thread.snoozedUntilMs === 'number' && Number.isFinite(thread.snoozedUntilMs)
            ? Math.trunc(thread.snoozedUntilMs)
            : null,
        scheduledFor: thread.scheduledFor || null,
        draftId: thread.draftId || null,
        payload: thread.payload || {},
        updatedAt: now,
      });

      for (const msg of (thread.messages || []).slice(0, 25)) {
        if (!msg.id) continue;
        messageRows.push({
          id: scopedMessageRecordId(ownerUid, thread.accountId, msg.id),
          ownerUid,
          threadRecordId: dbThreadId,
          accountId: dbAccId,
          remoteMessageId: String(msg.id),
          messageIdHeader: msg.messageIdHeader || null,
          referencesHeader: msg.referencesHeader || null,
          fromName: msg.from || '',
          fromEmail: msg.fromEmail || null,
          toRecipients: msg.to || null,
          ccRecipients: msg.cc || null,
          sentAtMs:
            typeof msg.timestampMs === 'number' && Number.isFinite(msg.timestampMs)
              ? Math.max(0, Math.trunc(msg.timestampMs))
              : lastMessageAtMs,
          bodyHtml: msg.body || null,
          bodyPlain: msg.plainBody || null,
          labelIds: Array.isArray(msg.labelIds) ? msg.labelIds : [],
          attachments: Array.isArray(msg.attachments) ? msg.attachments : [],
        });
      }
    }

    const syncStateRows: Array<typeof mailSyncStates.$inferInsert> = [];
    for (const st of input.syncStates || []) {
      if (!st.accountId) continue;
      const dbAccId = registerReferencedAccount(st.accountId);
      syncStateRows.push({
        id: scopedSyncStateRecordId(ownerUid, st.accountId),
        ownerUid,
        accountId: dbAccId,
        historyId: st.historyId || '',
        lastSyncAtMs: typeof st.lastSyncAt === 'number' ? Math.trunc(st.lastSyncAt) : null,
        lastFullSyncAtMs: typeof st.lastFullSyncAt === 'number' ? Math.trunc(st.lastFullSyncAt) : null,
        folderCounts: st.folderCounts || {},
        updatedAt: now,
      });
    }

    const dedupedExplicitAccounts = dedupeByKey(explicitAccountRows, (r) => r.id);
    if (dedupedExplicitAccounts.length > 0) {
      await db
        .insert(connectedAccounts)
        .values(dedupedExplicitAccounts)
        .onConflictDoUpdate({
          target: connectedAccounts.id,
          set: {
            email: sql`excluded.email`,
            displayName: sql`excluded.display_name`,
            avatarUrl: sql`excluded.avatar_url`,
            color: sql`excluded.color`,
            capabilities: sql`excluded.capabilities`,
            metadata: sql`excluded.metadata`,
            lastSyncAt: sql`excluded.last_sync_at`,
            updatedAt: sql`excluded.updated_at`,
          },
        });
    }

    const dedupedFallbackAccounts = dedupeByKey(fallbackAccountRows, (r) => r.id);
    if (dedupedFallbackAccounts.length > 0) {
      await db.insert(connectedAccounts).values(dedupedFallbackAccounts).onConflictDoNothing();
    }

    const dedupedLabels = dedupeByKey(labelRows, (r) => r.id);
    if (dedupedLabels.length > 0) {
      await db
        .insert(mailLabels)
        .values(dedupedLabels)
        .onConflictDoUpdate({
          target: mailLabels.id,
          set: {
            name: sql`excluded.name`,
            color: sql`excluded.color`,
            isSystem: sql`excluded.is_system`,
            updatedAt: sql`excluded.updated_at`,
          },
        });
    }

    const dedupedThreads = dedupeByKey(threadRows, (r) => r.id);
    if (dedupedThreads.length > 0) {
      await db
        .insert(mailThreads)
        .values(dedupedThreads)
        .onConflictDoUpdate({
          target: mailThreads.id,
          set: {
            latestMessageId: sql`excluded.latest_message_id`,
            threadHistoryId: sql`excluded.thread_history_id`,
            subject: sql`excluded.subject`,
            snippet: sql`excluded.snippet`,
            senderName: sql`excluded.sender_name`,
            senderEmail: sql`excluded.sender_email`,
            toRecipients: sql`excluded.to_recipients`,
            ccRecipients: sql`excluded.cc_recipients`,
            folder: sql`excluded.folder`,
            category: sql`excluded.category`,
            isRead: sql`excluded.is_read`,
            isStarred: sql`excluded.is_starred`,
            isImportant: sql`excluded.is_important`,
            isPinned: sql`excluded.is_pinned`,
            isMuted: sql`excluded.is_muted`,
            hasAttachment: sql`excluded.has_attachment`,
            bodyLoaded: sql`excluded.body_loaded`,
            messageCount: sql`excluded.message_count`,
            lastMessageAtMs: sql`excluded.last_message_at_ms`,
            rawLabelIds: sql`excluded.raw_label_ids`,
            userLabelIds: sql`excluded.user_label_ids`,
            attachments: sql`excluded.attachments`,
            snoozedUntilMs: sql`excluded.snoozed_until_ms`,
            scheduledFor: sql`excluded.scheduled_for`,
            draftId: sql`excluded.draft_id`,
            payload: sql`excluded.payload`,
            updatedAt: sql`excluded.updated_at`,
          },
        });
    }

    const dedupedMessages = dedupeByKey(messageRows, (r) => r.id);
    for (let i = 0; i < dedupedMessages.length; i += MESSAGE_BATCH_SIZE) {
      const chunk = dedupedMessages.slice(i, i + MESSAGE_BATCH_SIZE);
      await db
        .insert(mailMessages)
        .values(chunk)
        .onConflictDoUpdate({
          target: mailMessages.id,
          set: {
            messageIdHeader: sql`excluded.message_id_header`,
            referencesHeader: sql`excluded.references_header`,
            fromName: sql`excluded.from_name`,
            fromEmail: sql`excluded.from_email`,
            toRecipients: sql`excluded.to_recipients`,
            ccRecipients: sql`excluded.cc_recipients`,
            sentAtMs: sql`excluded.sent_at_ms`,
            bodyHtml: sql`excluded.body_html`,
            bodyPlain: sql`excluded.body_plain`,
            labelIds: sql`excluded.label_ids`,
            attachments: sql`excluded.attachments`,
          },
        });
    }

    const dedupedSyncStates = dedupeByKey(syncStateRows, (r) => r.id);
    if (dedupedSyncStates.length > 0) {
      await db
        .insert(mailSyncStates)
        .values(dedupedSyncStates)
        .onConflictDoUpdate({
          target: mailSyncStates.id,
          set: {
            historyId: sql`excluded.history_id`,
            lastSyncAtMs: sql`excluded.last_sync_at_ms`,
            lastFullSyncAtMs: sql`excluded.last_full_sync_at_ms`,
            folderCounts: sql`excluded.folder_counts`,
            updatedAt: sql`excluded.updated_at`,
          },
        });
    }

    return {
      accountsUpserted: dedupedExplicitAccounts.length,
      labelsUpserted: dedupedLabels.length,
      threadsUpserted: dedupedThreads.length,
      syncStatesUpserted: dedupedSyncStates.length,
    };
  } catch (err) {
    throw sanitizeDbError('upsertMailWorkspaceSnapshot', err);
  }
}

/**
 * Loads the authenticated user's persisted accounts, labels, sync states, and latest threads
 * sorted strictly descending by `lastMessageAtMs`.
 */
export async function loadMailWorkspaceSnapshot(
  db: WorkspaceNeonDb,
  ownerUid: string,
  options?: { accountId?: string; folder?: string; limit?: number },
): Promise<MailWorkspaceSnapshot> {
  if (!ownerUid) throw new Error('Usuário não autenticado.');
  const limit = Math.min(
    MAX_THREAD_LIMIT,
    Math.max(1, Number(options?.limit) || DEFAULT_THREAD_LIMIT),
  );

  try {
    const accountRows = await db
      .select()
      .from(connectedAccounts)
      .where(eq(connectedAccounts.ownerUid, ownerUid));

    const dbAccIdToIdentifier = new Map<string, string>();
    const dbAccIdToEmail = new Map<string, string>();
    for (const row of accountRows) {
      const publicId = row.provider === 'google' ? row.identifier : `${row.provider}:${row.identifier}`;
      dbAccIdToIdentifier.set(row.id, publicId);
      dbAccIdToEmail.set(row.id, row.email || row.identifier);
    }

    const threadConditions = [eq(mailThreads.ownerUid, ownerUid)];
    if (options?.accountId && options.accountId !== 'all') {
      threadConditions.push(eq(mailThreads.accountId, scopedAccountRecordId(ownerUid, options.accountId)));
    }
    if (options?.folder && options.folder !== 'all') {
      threadConditions.push(eq(mailThreads.folder, options.folder));
    }

    const [labelRows, syncRows, threadRows] = await Promise.all([
      db.select().from(mailLabels).where(eq(mailLabels.ownerUid, ownerUid)),
      db.select().from(mailSyncStates).where(eq(mailSyncStates.ownerUid, ownerUid)),
      db
        .select()
        .from(mailThreads)
        .where(and(...threadConditions))
        .orderBy(desc(mailThreads.lastMessageAtMs))
        .limit(limit),
    ]);

    const threadRecordIds = threadRows.map((t) => t.id);
    const messageRows =
      threadRecordIds.length > 0
        ? await db
            .select()
            .from(mailMessages)
            .where(and(eq(mailMessages.ownerUid, ownerUid), inArray(mailMessages.threadRecordId, threadRecordIds)))
        : [];

    const messagesByThread = new Map<string, typeof messageRows>();
    for (const msg of messageRows) {
      const bucket = messagesByThread.get(msg.threadRecordId);
      if (bucket) bucket.push(msg);
      else messagesByThread.set(msg.threadRecordId, [msg]);
    }

    const syncStates: MailWorkspaceSnapshot['syncStates'] = {};
    for (const row of syncRows) {
      const publicAccId = dbAccIdToIdentifier.get(row.accountId) || row.accountId;
      syncStates[publicAccId] = {
        historyId: row.historyId,
        lastSyncAt: row.lastSyncAtMs ?? null,
        lastFullSyncAt: row.lastFullSyncAtMs ?? null,
        folderCounts: (row.folderCounts as Record<string, number | undefined>) || {},
      };
    }

    return {
      accounts: accountRows.map((row) => ({
        id: dbAccIdToIdentifier.get(row.id) || row.identifier,
        provider: row.provider,
        identifier: row.identifier,
        email: row.email || row.identifier,
        name: row.displayName || row.identifier,
        avatar: row.avatarUrl || undefined,
        color: row.color,
        capabilities: Array.isArray(row.capabilities) ? row.capabilities : [],
        metadata: (row.metadata as Record<string, unknown>) || {},
        lastSyncAt: row.lastSyncAt ? row.lastSyncAt.getTime() : undefined,
      })),
      labels: labelRows.map((row) => ({
        id: row.remoteId,
        accountId: dbAccIdToIdentifier.get(row.accountId) || row.accountId,
        name: row.name,
        color: row.color,
      })),
      threads: threadRows.map((row) => {
        const publicAccId = dbAccIdToIdentifier.get(row.accountId) || row.accountId;
        const accEmail = dbAccIdToEmail.get(row.accountId) || publicAccId;
        const msgs = (messagesByThread.get(row.id) || []).sort((a, b) => a.sentAtMs - b.sentAtMs);
        const latestBodyHtml = msgs.length > 0 ? msgs[msgs.length - 1].bodyHtml || '' : '';
        return {
          ...(row.payload || {}),
          id: row.latestMessageId,
          threadId: row.remoteThreadId,
          threadHistoryId: row.threadHistoryId || undefined,
          provider: row.provider,
          accountId: publicAccId,
          accountEmail: accEmail,
          sender: row.senderName,
          senderInit: (row.senderName || '?').trim().slice(0, 1).toUpperCase() || '?',
          senderEmail: row.senderEmail || undefined,
          to: row.toRecipients || undefined,
          cc: row.ccRecipients || undefined,
          subject: row.subject,
          preview: row.snippet,
          body: (row.payload as Record<string, unknown> | null)?.body || latestBodyHtml || undefined,
          folder: row.folder,
          category: row.category,
          read: row.isRead,
          isStarred: row.isStarred,
          isImportant: row.isImportant,
          isPinned: row.isPinned,
          isMuted: row.isMuted,
          hasAttachment: row.hasAttachment,
          bodyLoaded: row.bodyLoaded,
          messageCount: row.messageCount,
          timestampMs: row.lastMessageAtMs,
          rawLabelIds: row.rawLabelIds,
          labels: row.userLabelIds,
          attachments: row.attachments.length > 0 ? row.attachments : undefined,
          snoozedUntilMs: row.snoozedUntilMs ?? undefined,
          scheduledFor: row.scheduledFor ?? undefined,
          draftId: row.draftId ?? undefined,
          messages: msgs.map((m) => ({
            id: m.remoteMessageId,
            threadId: row.remoteThreadId,
            messageIdHeader: m.messageIdHeader || undefined,
            referencesHeader: m.referencesHeader || undefined,
            from: m.fromName,
            fromEmail: m.fromEmail || '',
            to: m.toRecipients || '',
            cc: m.ccRecipients || undefined,
            timestampMs: m.sentAtMs,
            body: m.bodyHtml || '',
            plainBody: m.bodyPlain || '',
            labelIds: m.labelIds,
            attachments: m.attachments.length > 0 ? m.attachments : undefined,
          })),
        };
      }),
      syncStates,
    };
  } catch (err) {
    throw sanitizeDbError('loadMailWorkspaceSnapshot', err);
  }
}

/**
 * Removes a disconnected account and all its cascaded mail/oauth data strictly for `ownerUid`.
 * Returns true only when a matching account row existed and was deleted.
 */
export async function deleteConnectedAccountData(
  db: WorkspaceNeonDb,
  ownerUid: string,
  accountId: string,
): Promise<boolean> {
  if (!ownerUid || !accountId) return false;
  try {
    const dbAccId = scopedAccountRecordId(ownerUid, accountId);
    const deleted = await db
      .delete(connectedAccounts)
      .where(and(eq(connectedAccounts.ownerUid, ownerUid), eq(connectedAccounts.id, dbAccId)))
      .returning({ id: connectedAccounts.id });
    return deleted.length > 0;
  } catch (err) {
    throw sanitizeDbError('deleteConnectedAccountData', err);
  }
}
