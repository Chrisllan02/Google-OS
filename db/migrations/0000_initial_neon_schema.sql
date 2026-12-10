-- Migration 0000: Initial Neon PostgreSQL serverless schema for Google-OS
-- Supports multi-provider connectors, Gmail threads/messages/labels/sync states,
-- strict owner_uid isolation, and pgvector semantic search indexing.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS "workspace_users" (
  "uid" text PRIMARY KEY NOT NULL,
  "email" text NOT NULL,
  "display_name" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "connected_accounts" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_uid" text NOT NULL REFERENCES "workspace_users"("uid") ON DELETE CASCADE,
  "provider" text NOT NULL,
  "identifier" text NOT NULL,
  "email" text,
  "display_name" text,
  "avatar_url" text,
  "color" text DEFAULT '#4285F4' NOT NULL,
  "capabilities" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "last_sync_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "connected_accounts_owner_provider_identifier_idx"
  ON "connected_accounts" ("owner_uid", "provider", "identifier");
CREATE INDEX IF NOT EXISTS "connected_accounts_owner_provider_idx"
  ON "connected_accounts" ("owner_uid", "provider");

CREATE TABLE IF NOT EXISTS "mail_labels" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_uid" text NOT NULL REFERENCES "workspace_users"("uid") ON DELETE CASCADE,
  "account_id" text NOT NULL REFERENCES "connected_accounts"("id") ON DELETE CASCADE,
  "remote_id" text NOT NULL,
  "name" text NOT NULL,
  "color" text DEFAULT '#4285F4' NOT NULL,
  "is_system" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "mail_labels_owner_account_remote_idx"
  ON "mail_labels" ("owner_uid", "account_id", "remote_id");
CREATE INDEX IF NOT EXISTS "mail_labels_owner_account_idx"
  ON "mail_labels" ("owner_uid", "account_id");

CREATE TABLE IF NOT EXISTS "mail_threads" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_uid" text NOT NULL REFERENCES "workspace_users"("uid") ON DELETE CASCADE,
  "account_id" text NOT NULL REFERENCES "connected_accounts"("id") ON DELETE CASCADE,
  "provider" text DEFAULT 'google' NOT NULL,
  "remote_thread_id" text NOT NULL,
  "latest_message_id" text NOT NULL,
  "thread_history_id" text,
  "subject" text DEFAULT '(Sem assunto)' NOT NULL,
  "snippet" text DEFAULT '' NOT NULL,
  "sender_name" text DEFAULT '' NOT NULL,
  "sender_email" text,
  "to_recipients" text,
  "cc_recipients" text,
  "folder" text DEFAULT 'inbox' NOT NULL,
  "category" text DEFAULT 'primary' NOT NULL,
  "is_read" boolean DEFAULT true NOT NULL,
  "is_starred" boolean DEFAULT false NOT NULL,
  "is_important" boolean DEFAULT false NOT NULL,
  "is_pinned" boolean DEFAULT false NOT NULL,
  "is_muted" boolean DEFAULT false NOT NULL,
  "has_attachment" boolean DEFAULT false NOT NULL,
  "body_loaded" boolean DEFAULT false NOT NULL,
  "message_count" integer DEFAULT 1 NOT NULL,
  "last_message_at_ms" bigint DEFAULT 0 NOT NULL,
  "raw_label_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "user_label_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "snoozed_until_ms" bigint,
  "scheduled_for" text,
  "draft_id" text,
  "payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "mail_threads_owner_account_remote_idx"
  ON "mail_threads" ("owner_uid", "account_id", "remote_thread_id");
CREATE INDEX IF NOT EXISTS "mail_threads_owner_folder_ts_idx"
  ON "mail_threads" ("owner_uid", "folder", "last_message_at_ms" DESC);
CREATE INDEX IF NOT EXISTS "mail_threads_owner_account_ts_idx"
  ON "mail_threads" ("owner_uid", "account_id", "last_message_at_ms" DESC);

CREATE TABLE IF NOT EXISTS "mail_messages" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_uid" text NOT NULL REFERENCES "workspace_users"("uid") ON DELETE CASCADE,
  "thread_record_id" text NOT NULL REFERENCES "mail_threads"("id") ON DELETE CASCADE,
  "account_id" text NOT NULL REFERENCES "connected_accounts"("id") ON DELETE CASCADE,
  "remote_message_id" text NOT NULL,
  "message_id_header" text,
  "references_header" text,
  "from_name" text DEFAULT '' NOT NULL,
  "from_email" text,
  "to_recipients" text,
  "cc_recipients" text,
  "sent_at_ms" bigint DEFAULT 0 NOT NULL,
  "body_html" text,
  "body_plain" text,
  "label_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "mail_messages_owner_account_remote_idx"
  ON "mail_messages" ("owner_uid", "account_id", "remote_message_id");
CREATE INDEX IF NOT EXISTS "mail_messages_thread_sent_idx"
  ON "mail_messages" ("thread_record_id", "sent_at_ms" ASC);

CREATE TABLE IF NOT EXISTS "mail_sync_states" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_uid" text NOT NULL REFERENCES "workspace_users"("uid") ON DELETE CASCADE,
  "account_id" text NOT NULL REFERENCES "connected_accounts"("id") ON DELETE CASCADE,
  "history_id" text DEFAULT '' NOT NULL,
  "last_sync_at_ms" bigint,
  "last_full_sync_at_ms" bigint,
  "folder_counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "mail_sync_states_owner_account_idx"
  ON "mail_sync_states" ("owner_uid", "account_id");

CREATE TABLE IF NOT EXISTS "semantic_index" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_uid" text NOT NULL REFERENCES "workspace_users"("uid") ON DELETE CASCADE,
  "source_type" text NOT NULL,
  "source_id" text NOT NULL,
  "account_id" text,
  "provider" text DEFAULT 'local' NOT NULL,
  "content_hash" text NOT NULL,
  "chunk_text" text NOT NULL,
  "embedding" vector(768),
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "semantic_index_owner_source_idx"
  ON "semantic_index" ("owner_uid", "source_type", "source_id");
CREATE INDEX IF NOT EXISTS "semantic_index_owner_type_idx"
  ON "semantic_index" ("owner_uid", "source_type");
CREATE INDEX IF NOT EXISTS "semantic_index_embedding_hnsw_idx"
  ON "semantic_index" USING hnsw ("embedding" vector_cosine_ops);
