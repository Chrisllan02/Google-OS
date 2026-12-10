import { and, desc, eq, inArray } from 'drizzle-orm';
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

function scopedAccountRecordId(ownerUid: string, accountId: string): string {
  return `${ownerUid}::${accountId.trim().toLowerCase()}`;
}

function scopedThreadRecordId(ownerUid: string, accountId: string, remoteThreadId: string): string {
  return `${ownerUid}::${accountId.trim().toLowerCase()}::${remoteThreadId.trim()}`;
}

function scopedLabelRecordId(ownerUid: string, accountId: string, remoteLabelId: string): string {
  return `${ownerUid}::${accountId.trim().toLowerCase()}::${remoteLabelId.trim()}`;
}

function scopedMessageRecordId(ownerUid: string, accountId: string, remoteMessageId: string): string {
  return `${ownerUid}::${accountId.trim().toLowerCase()}::${remoteMessageId.trim()}`;
}

function scopedSyncStateRecordId(ownerUid: string, accountId: string): string {
  return `${ownerUid}::${accountId.trim().toLowerCase()}`;
}

function sanitizeDbError(context: string, err: unknown): Error {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  console.error(`[neon-db] ${context} failed${code ? ` (code=${code})` : ''}`);
  return new Error('Não foi possível acessar a camada de dados agora. O modo local continua ativo.', {
    cause: err,
  });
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
 * Upserts accounts, labels, threads (with messages), and sync states strictly scoped to `ownerUid`.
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
    const accountsToSave = input.accounts || [];

    for (const acc of accountsToSave) {
      if (!acc.id || !acc.provider || !acc.identifier) continue;
      const normKey = acc.id.trim().toLowerCase();
      const dbAccId = scopedAccountRecordId(ownerUid, normKey);
      accountIdMap.set(normKey, dbAccId);
      await db
        .insert(connectedAccounts)
        .values({
          id: dbAccId,
          ownerUid,
          provider: acc.provider.trim().toLowerCase(),
          identifier: acc.identifier.trim().toLowerCase(),
          email: acc.email || acc.identifier,
          displayName: acc.name || acc.identifier,
          avatarUrl: acc.avatar || null,
          color: acc.color || '#4285F4',
          capabilities: Array.isArray(acc.capabilities) ? acc.capabilities : [],
          metadata: acc.metadata || {},
          lastSyncAt: typeof acc.lastSyncAt === 'number' && acc.lastSyncAt > 0 ? new Date(acc.lastSyncAt) : null,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: connectedAccounts.id,
          set: {
            email: acc.email || acc.identifier,
            displayName: acc.name || acc.identifier,
            avatarUrl: acc.avatar || null,
            color: acc.color || '#4285F4',
            capabilities: Array.isArray(acc.capabilities) ? acc.capabilities : [],
            metadata: acc.metadata || {},
            lastSyncAt: typeof acc.lastSyncAt === 'number' && acc.lastSyncAt > 0 ? new Date(acc.lastSyncAt) : null,
            updatedAt: now,
          },
        });
    }

    const resolveScopedAccountId = async (rawAccountId: string, provider = 'google'): Promise<string> => {
      const norm = (rawAccountId || 'local').trim().toLowerCase();
      const existing = accountIdMap.get(norm);
      if (existing) return existing;
      const dbAccId = scopedAccountRecordId(ownerUid, norm);
      await db
        .insert(connectedAccounts)
        .values({
          id: dbAccId,
          ownerUid,
          provider,
          identifier: norm,
          email: norm.includes('@') ? norm : null,
          displayName: norm,
          color: '#4285F4',
          capabilities: ['mail'],
          metadata: {},
          updatedAt: now,
        })
        .onConflictDoNothing();
      accountIdMap.set(norm, dbAccId);
      return dbAccId;
    };

    let labelsUpserted = 0;
    for (const lbl of input.labels || []) {
      if (!lbl.id || !lbl.name) continue;
      const dbAccId = await resolveScopedAccountId(lbl.accountId);
      const dbLabelId = scopedLabelRecordId(ownerUid, lbl.accountId, lbl.id);
      await db
        .insert(mailLabels)
        .values({
          id: dbLabelId,
          ownerUid,
          accountId: dbAccId,
          remoteId: lbl.id,
          name: lbl.name,
          color: lbl.color || '#4285F4',
          isSystem: Boolean(lbl.isSystem),
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: mailLabels.id,
          set: {
            name: lbl.name,
            color: lbl.color || '#4285F4',
            isSystem: Boolean(lbl.isSystem),
            updatedAt: now,
          },
        });
      labelsUpserted += 1;
    }

    let threadsUpserted = 0;
    for (const thread of input.threads || []) {
      if (!thread.threadId && !thread.id) continue;
      const remoteThreadId = String(thread.threadId || thread.id);
      const provider = (thread.provider || 'google').trim().toLowerCase();
      const dbAccId = await resolveScopedAccountId(thread.accountId, provider);
      const dbThreadId = scopedThreadRecordId(ownerUid, thread.accountId, remoteThreadId);
      const lastMessageAtMs =
        typeof thread.timestampMs === 'number' && Number.isFinite(thread.timestampMs)
          ? Math.max(0, Math.trunc(thread.timestampMs))
          : 0;

      await db
        .insert(mailThreads)
        .values({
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
        })
        .onConflictDoUpdate({
          target: mailThreads.id,
          set: {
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
          },
        });

      for (const msg of (thread.messages || []).slice(0, 25)) {
        if (!msg.id) continue;
        const dbMsgId = scopedMessageRecordId(ownerUid, thread.accountId, msg.id);
        await db
          .insert(mailMessages)
          .values({
            id: dbMsgId,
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
          })
          .onConflictDoUpdate({
            target: mailMessages.id,
            set: {
              bodyHtml: msg.body || null,
              bodyPlain: msg.plainBody || null,
              labelIds: Array.isArray(msg.labelIds) ? msg.labelIds : [],
              attachments: Array.isArray(msg.attachments) ? msg.attachments : [],
            },
          });
      }

      threadsUpserted += 1;
    }

    let syncStatesUpserted = 0;
    for (const st of input.syncStates || []) {
      if (!st.accountId) continue;
      const dbAccId = await resolveScopedAccountId(st.accountId);
      const dbStateId = scopedSyncStateRecordId(ownerUid, st.accountId);
      await db
        .insert(mailSyncStates)
        .values({
          id: dbStateId,
          ownerUid,
          accountId: dbAccId,
          historyId: st.historyId || '',
          lastSyncAtMs: typeof st.lastSyncAt === 'number' ? Math.trunc(st.lastSyncAt) : null,
          lastFullSyncAtMs: typeof st.lastFullSyncAt === 'number' ? Math.trunc(st.lastFullSyncAt) : null,
          folderCounts: st.folderCounts || {},
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: mailSyncStates.id,
          set: {
            historyId: st.historyId || '',
            lastSyncAtMs: typeof st.lastSyncAt === 'number' ? Math.trunc(st.lastSyncAt) : null,
            lastFullSyncAtMs: typeof st.lastFullSyncAt === 'number' ? Math.trunc(st.lastFullSyncAt) : null,
            folderCounts: st.folderCounts || {},
            updatedAt: now,
          },
        });
      syncStatesUpserted += 1;
    }

    return {
      accountsUpserted: accountsToSave.length,
      labelsUpserted,
      threadsUpserted,
      syncStatesUpserted,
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
 * Removes a disconnected account and all its cascaded mail data strictly for `ownerUid`.
 */
export async function deleteConnectedAccountData(
  db: WorkspaceNeonDb,
  ownerUid: string,
  accountId: string,
): Promise<boolean> {
  if (!ownerUid || !accountId) return false;
  try {
    const dbAccId = scopedAccountRecordId(ownerUid, accountId);
    await db
      .delete(connectedAccounts)
      .where(and(eq(connectedAccounts.ownerUid, ownerUid), eq(connectedAccounts.id, dbAccId)));
    return true;
  } catch (err) {
    throw sanitizeDbError('deleteConnectedAccountData', err);
  }
}
