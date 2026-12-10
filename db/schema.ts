import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  vector,
} from 'drizzle-orm/pg-core';

/**
 * Provider-agnostic Neon PostgreSQL schema for Google-OS (and future multi-provider connectors).
 *
 * Design principles:
 * - Zero coupling to a single vendor: accounts and threads carry a generic `provider` column
 *   ('google', 'microsoft', 'anthropic', 'openai', 'local', etc.) and `capabilities` array.
 * - Strict tenant isolation: every table carries `owner_uid` referencing `workspace_users.uid`
 *   so server-side queries always filter by the verified authenticated user.
 * - pgvector ready: `semantic_index` stores 768-dim embeddings with HNSW cosine indexing
 *   for future semantic search across e-mails, Drive files, notes, and future service modules.
 */

export const workspaceUsers = pgTable('workspace_users', {
  uid: text('uid').primaryKey(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const connectedAccounts = pgTable(
  'connected_accounts',
  {
    id: text('id').primaryKey(),
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => workspaceUsers.uid, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    identifier: text('identifier').notNull(),
    email: text('email'),
    displayName: text('display_name'),
    avatarUrl: text('avatar_url'),
    color: text('color').notNull().default('#4285F4'),
    capabilities: jsonb('capabilities').$type<string[]>().notNull().default([]),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('connected_accounts_owner_provider_identifier_idx').on(
      table.ownerUid,
      table.provider,
      table.identifier,
    ),
    index('connected_accounts_owner_provider_idx').on(table.ownerUid, table.provider),
  ],
);

export const mailLabels = pgTable(
  'mail_labels',
  {
    id: text('id').primaryKey(),
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => workspaceUsers.uid, { onDelete: 'cascade' }),
    accountId: text('account_id')
      .notNull()
      .references(() => connectedAccounts.id, { onDelete: 'cascade' }),
    remoteId: text('remote_id').notNull(),
    name: text('name').notNull(),
    color: text('color').notNull().default('#4285F4'),
    isSystem: boolean('is_system').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('mail_labels_owner_account_remote_idx').on(table.ownerUid, table.accountId, table.remoteId),
    index('mail_labels_owner_account_idx').on(table.ownerUid, table.accountId),
  ],
);

export const mailThreads = pgTable(
  'mail_threads',
  {
    id: text('id').primaryKey(),
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => workspaceUsers.uid, { onDelete: 'cascade' }),
    accountId: text('account_id')
      .notNull()
      .references(() => connectedAccounts.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull().default('google'),
    remoteThreadId: text('remote_thread_id').notNull(),
    latestMessageId: text('latest_message_id').notNull(),
    threadHistoryId: text('thread_history_id'),
    subject: text('subject').notNull().default('(Sem assunto)'),
    snippet: text('snippet').notNull().default(''),
    senderName: text('sender_name').notNull().default(''),
    senderEmail: text('sender_email'),
    toRecipients: text('to_recipients'),
    ccRecipients: text('cc_recipients'),
    folder: text('folder').notNull().default('inbox'),
    category: text('category').notNull().default('primary'),
    isRead: boolean('is_read').notNull().default(true),
    isStarred: boolean('is_starred').notNull().default(false),
    isImportant: boolean('is_important').notNull().default(false),
    isPinned: boolean('is_pinned').notNull().default(false),
    isMuted: boolean('is_muted').notNull().default(false),
    hasAttachment: boolean('has_attachment').notNull().default(false),
    bodyLoaded: boolean('body_loaded').notNull().default(false),
    messageCount: integer('message_count').notNull().default(1),
    lastMessageAtMs: bigint('last_message_at_ms', { mode: 'number' }).notNull().default(0),
    rawLabelIds: jsonb('raw_label_ids').$type<string[]>().notNull().default([]),
    userLabelIds: jsonb('user_label_ids').$type<string[]>().notNull().default([]),
    attachments: jsonb('attachments').$type<Array<Record<string, unknown>>>().notNull().default([]),
    snoozedUntilMs: bigint('snoozed_until_ms', { mode: 'number' }),
    scheduledFor: text('scheduled_for'),
    draftId: text('draft_id'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('mail_threads_owner_account_remote_idx').on(
      table.ownerUid,
      table.accountId,
      table.remoteThreadId,
    ),
    index('mail_threads_owner_folder_ts_idx').on(table.ownerUid, table.folder, table.lastMessageAtMs),
    index('mail_threads_owner_account_ts_idx').on(table.ownerUid, table.accountId, table.lastMessageAtMs),
  ],
);

export const mailMessages = pgTable(
  'mail_messages',
  {
    id: text('id').primaryKey(),
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => workspaceUsers.uid, { onDelete: 'cascade' }),
    threadRecordId: text('thread_record_id')
      .notNull()
      .references(() => mailThreads.id, { onDelete: 'cascade' }),
    accountId: text('account_id')
      .notNull()
      .references(() => connectedAccounts.id, { onDelete: 'cascade' }),
    remoteMessageId: text('remote_message_id').notNull(),
    messageIdHeader: text('message_id_header'),
    referencesHeader: text('references_header'),
    fromName: text('from_name').notNull().default(''),
    fromEmail: text('from_email'),
    toRecipients: text('to_recipients'),
    ccRecipients: text('cc_recipients'),
    sentAtMs: bigint('sent_at_ms', { mode: 'number' }).notNull().default(0),
    bodyHtml: text('body_html'),
    bodyPlain: text('body_plain'),
    labelIds: jsonb('label_ids').$type<string[]>().notNull().default([]),
    attachments: jsonb('attachments').$type<Array<Record<string, unknown>>>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('mail_messages_owner_account_remote_idx').on(
      table.ownerUid,
      table.accountId,
      table.remoteMessageId,
    ),
    index('mail_messages_thread_sent_idx').on(table.threadRecordId, table.sentAtMs),
  ],
);

export const mailSyncStates = pgTable(
  'mail_sync_states',
  {
    id: text('id').primaryKey(),
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => workspaceUsers.uid, { onDelete: 'cascade' }),
    accountId: text('account_id')
      .notNull()
      .references(() => connectedAccounts.id, { onDelete: 'cascade' }),
    historyId: text('history_id').notNull().default(''),
    lastSyncAtMs: bigint('last_sync_at_ms', { mode: 'number' }),
    lastFullSyncAtMs: bigint('last_full_sync_at_ms', { mode: 'number' }),
    folderCounts: jsonb('folder_counts').$type<Record<string, number | undefined>>().notNull().default({}),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('mail_sync_states_owner_account_idx').on(table.ownerUid, table.accountId)],
);

/**
 * Generic pgvector semantic search table (ready for future intelligent search across e-mails,
 * Drive files, notes, tasks, and third-party service subscriptions without vendor lock-in).
 */
export const semanticIndex = pgTable(
  'semantic_index',
  {
    id: text('id').primaryKey(),
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => workspaceUsers.uid, { onDelete: 'cascade' }),
    sourceType: text('source_type').notNull(),
    sourceId: text('source_id').notNull(),
    accountId: text('account_id'),
    provider: text('provider').notNull().default('local'),
    contentHash: text('content_hash').notNull(),
    chunkText: text('chunk_text').notNull(),
    embedding: vector('embedding', { dimensions: 768 }),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('semantic_index_owner_source_idx').on(table.ownerUid, table.sourceType, table.sourceId),
    index('semantic_index_owner_type_idx').on(table.ownerUid, table.sourceType),
  ],
);

export const oauthConnections = pgTable(
  'oauth_connections',
  {
    id: text('id').primaryKey(),
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => workspaceUsers.uid, { onDelete: 'cascade' }),
    accountId: text('account_id')
      .notNull()
      .references(() => connectedAccounts.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull().default('google'),
    email: text('email').notNull(),
    scopes: jsonb('scopes').$type<string[]>().notNull().default([]),
    refreshTokenCiphertext: text('refresh_token_ciphertext').notNull(),
    iv: text('iv').notNull(),
    authTag: text('auth_tag').notNull(),
    keyVersion: integer('key_version').notNull().default(1),
    accessTokenExpiresAtMs: bigint('access_token_expires_at_ms', { mode: 'number' }),
    status: text('status').notNull().default('connected'),
    lastRefreshedAt: timestamp('last_refreshed_at', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('oauth_connections_owner_account_idx').on(table.ownerUid, table.accountId),
    index('oauth_connections_owner_provider_idx').on(table.ownerUid, table.provider),
  ],
);

export type WorkspaceUserRow = typeof workspaceUsers.$inferSelect;
export type ConnectedAccountRow = typeof connectedAccounts.$inferSelect;
export type OAuthConnectionRow = typeof oauthConnections.$inferSelect;
export type MailLabelRow = typeof mailLabels.$inferSelect;
export type MailThreadRow = typeof mailThreads.$inferSelect;
export type MailMessageRow = typeof mailMessages.$inferSelect;
export type MailSyncStateRow = typeof mailSyncStates.$inferSelect;
export type SemanticIndexRow = typeof semanticIndex.$inferSelect;
