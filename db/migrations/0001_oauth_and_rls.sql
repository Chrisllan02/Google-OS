-- Migration 0001: Encrypted OAuth refresh token vault + PostgreSQL Row-Level Security (RLS)
-- Keeps refresh tokens strictly encrypted at rest (AES-256-GCM) with key rotation metadata,
-- and enables tenant-scoped RLS policies across all workspace tables.

CREATE TABLE IF NOT EXISTS "oauth_connections" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_uid" text NOT NULL REFERENCES "workspace_users"("uid") ON DELETE CASCADE,
  "account_id" text NOT NULL REFERENCES "connected_accounts"("id") ON DELETE CASCADE,
  "provider" text DEFAULT 'google' NOT NULL,
  "email" text NOT NULL,
  "scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "refresh_token_ciphertext" text NOT NULL,
  "iv" text NOT NULL,
  "auth_tag" text NOT NULL,
  "key_version" integer DEFAULT 1 NOT NULL,
  "access_token_expires_at_ms" bigint,
  "status" text DEFAULT 'connected' NOT NULL,
  "last_refreshed_at" timestamp with time zone,
  "last_error" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "oauth_connections_owner_account_idx"
  ON "oauth_connections" ("owner_uid", "account_id");
CREATE INDEX IF NOT EXISTS "oauth_connections_owner_provider_idx"
  ON "oauth_connections" ("owner_uid", "provider");

-- Enable Row-Level Security on all multi-tenant tables.
-- Application roles (non-owner) must set `app.current_uid` via `set_config('app.current_uid', uid, true)`
-- within the transaction/batch to read or mutate rows belonging to that tenant.

ALTER TABLE "workspace_users" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "workspace_users_owner_isolation" ON "workspace_users";
CREATE POLICY "workspace_users_owner_isolation" ON "workspace_users"
  USING ("uid" = NULLIF(current_setting('app.current_uid', true), ''))
  WITH CHECK ("uid" = NULLIF(current_setting('app.current_uid', true), ''));

ALTER TABLE "connected_accounts" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "connected_accounts_owner_isolation" ON "connected_accounts";
CREATE POLICY "connected_accounts_owner_isolation" ON "connected_accounts"
  USING ("owner_uid" = NULLIF(current_setting('app.current_uid', true), ''))
  WITH CHECK ("owner_uid" = NULLIF(current_setting('app.current_uid', true), ''));

ALTER TABLE "oauth_connections" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "oauth_connections_owner_isolation" ON "oauth_connections";
CREATE POLICY "oauth_connections_owner_isolation" ON "oauth_connections"
  USING ("owner_uid" = NULLIF(current_setting('app.current_uid', true), ''))
  WITH CHECK ("owner_uid" = NULLIF(current_setting('app.current_uid', true), ''));

ALTER TABLE "mail_labels" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mail_labels_owner_isolation" ON "mail_labels";
CREATE POLICY "mail_labels_owner_isolation" ON "mail_labels"
  USING ("owner_uid" = NULLIF(current_setting('app.current_uid', true), ''))
  WITH CHECK ("owner_uid" = NULLIF(current_setting('app.current_uid', true), ''));

ALTER TABLE "mail_threads" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mail_threads_owner_isolation" ON "mail_threads";
CREATE POLICY "mail_threads_owner_isolation" ON "mail_threads"
  USING ("owner_uid" = NULLIF(current_setting('app.current_uid', true), ''))
  WITH CHECK ("owner_uid" = NULLIF(current_setting('app.current_uid', true), ''));

ALTER TABLE "mail_messages" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mail_messages_owner_isolation" ON "mail_messages";
CREATE POLICY "mail_messages_owner_isolation" ON "mail_messages"
  USING ("owner_uid" = NULLIF(current_setting('app.current_uid', true), ''))
  WITH CHECK ("owner_uid" = NULLIF(current_setting('app.current_uid', true), ''));

ALTER TABLE "mail_sync_states" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mail_sync_states_owner_isolation" ON "mail_sync_states";
CREATE POLICY "mail_sync_states_owner_isolation" ON "mail_sync_states"
  USING ("owner_uid" = NULLIF(current_setting('app.current_uid', true), ''))
  WITH CHECK ("owner_uid" = NULLIF(current_setting('app.current_uid', true), ''));

ALTER TABLE "semantic_index" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "semantic_index_owner_isolation" ON "semantic_index";
CREATE POLICY "semantic_index_owner_isolation" ON "semantic_index"
  USING ("owner_uid" = NULLIF(current_setting('app.current_uid', true), ''))
  WITH CHECK ("owner_uid" = NULLIF(current_setting('app.current_uid', true), ''));
