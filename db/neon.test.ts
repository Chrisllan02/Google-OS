import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  detectNeonRuntimeEnv,
  getNeonConfigSummary,
  isValidPostgresConnectionUrl,
  resolveNeonBranchName,
  resolveNeonConnectionUrl,
  resolveNeonMigrationUrl,
} from './env.ts';
import { getNeonDb, isNeonConfigured, resetNeonClientCacheForTests } from './client.ts';
import * as schema from './schema.ts';

const SAMPLE_POOLED = 'postgresql://neondb_owner:secretpass@ep-main-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require';
const SAMPLE_DIRECT = 'postgresql://neondb_owner:secretpass@ep-main.us-east-2.aws.neon.tech/neondb?sslmode=require';
const SAMPLE_PREVIEW = 'postgresql://neondb_owner:secretpass@ep-preview-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require';
const SAMPLE_TEST = 'postgresql://neondb_owner:secretpass@ep-test-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require';

test('isValidPostgresConnectionUrl validates postgres/postgresql URLs and rejects invalid values', () => {
  assert.equal(isValidPostgresConnectionUrl(SAMPLE_POOLED), true);
  assert.equal(isValidPostgresConnectionUrl('postgres://user:pass@host.neon.tech/mydb'), true);
  assert.equal(isValidPostgresConnectionUrl(''), false);
  assert.equal(isValidPostgresConnectionUrl(undefined), false);
  assert.equal(isValidPostgresConnectionUrl('https://example.com/db'), false);
  assert.equal(isValidPostgresConnectionUrl('postgresql://onlyhost/'), false);
});

test('detectNeonRuntimeEnv and resolveNeonBranchName map production, preview, dev, and test branches', () => {
  assert.equal(detectNeonRuntimeEnv({ NODE_ENV: 'test' }), 'test');
  assert.equal(resolveNeonBranchName({ NODE_ENV: 'test' }), 'test');

  assert.equal(detectNeonRuntimeEnv({ VERCEL_ENV: 'preview' }), 'preview');
  assert.equal(resolveNeonBranchName({ VERCEL_ENV: 'preview' }), 'preview');

  assert.equal(detectNeonRuntimeEnv({ VERCEL_ENV: 'production' }), 'production');
  assert.equal(resolveNeonBranchName({ VERCEL_ENV: 'production' }), 'main');

  assert.equal(detectNeonRuntimeEnv({}), 'development');
  assert.equal(resolveNeonBranchName({}), 'dev');

  assert.equal(resolveNeonBranchName({ NEON_BRANCH: 'feature/gmail-sync' }), 'feature/gmail-sync');
});

test('resolveNeonConnectionUrl isolates test branch and prefers preview/pooled per environment', () => {
  // Test environment NEVER falls back to production DATABASE_URL
  assert.deepEqual(
    resolveNeonConnectionUrl({ NODE_ENV: 'test', DATABASE_URL: SAMPLE_POOLED }),
    { url: null, sourceVar: null },
  );
  assert.deepEqual(
    resolveNeonConnectionUrl({ NODE_ENV: 'test', DATABASE_URL: SAMPLE_POOLED, DATABASE_URL_TEST: SAMPLE_TEST }),
    { url: SAMPLE_TEST, sourceVar: 'DATABASE_URL_TEST' },
  );

  // Preview prefers DATABASE_URL_PREVIEW
  assert.deepEqual(
    resolveNeonConnectionUrl({ VERCEL_ENV: 'preview', DATABASE_URL: SAMPLE_POOLED, DATABASE_URL_PREVIEW: SAMPLE_PREVIEW }),
    { url: SAMPLE_PREVIEW, sourceVar: 'DATABASE_URL_PREVIEW' },
  );

  // Production uses pooled DATABASE_URL
  assert.deepEqual(
    resolveNeonConnectionUrl({ VERCEL_ENV: 'production', DATABASE_URL: SAMPLE_POOLED, DATABASE_URL_UNPOOLED: SAMPLE_DIRECT }),
    { url: SAMPLE_POOLED, sourceVar: 'DATABASE_URL' },
  );
});

test('resolveNeonMigrationUrl prefers direct DATABASE_URL_UNPOOLED over pooled endpoint', () => {
  assert.equal(
    resolveNeonMigrationUrl({ VERCEL_ENV: 'production', DATABASE_URL: SAMPLE_POOLED, DATABASE_URL_UNPOOLED: SAMPLE_DIRECT }),
    SAMPLE_DIRECT,
  );
  assert.equal(
    resolveNeonMigrationUrl({ VERCEL_ENV: 'preview', DATABASE_URL_PREVIEW: SAMPLE_PREVIEW, DATABASE_URL_UNPOOLED: SAMPLE_DIRECT }),
    SAMPLE_PREVIEW,
  );
  assert.equal(
    resolveNeonMigrationUrl({ NODE_ENV: 'test', DATABASE_URL_UNPOOLED: SAMPLE_DIRECT }),
    null,
  );
});

test('getNeonConfigSummary never leaks credentials or hostnames', () => {
  const summary = getNeonConfigSummary({ VERCEL_ENV: 'production', DATABASE_URL: SAMPLE_POOLED });
  const serialized = JSON.stringify(summary);
  assert.equal(summary.configured, true);
  assert.equal(summary.branchName, 'main');
  assert.equal(summary.transport, 'neon-http');
  assert.equal(summary.sourceVar, 'DATABASE_URL');
  assert.equal(serialized.includes('secretpass'), false);
  assert.equal(serialized.includes('neon.tech'), false);
});

test('getNeonDb returns null cleanly when unconfigured without throwing', () => {
  resetNeonClientCacheForTests();
  assert.equal(isNeonConfigured({}), false);
  assert.equal(getNeonDb({}), null);
});

test('Drizzle schema defines all 7 provider-agnostic tables including pgvector semantic_index', () => {
  assert.ok(schema.workspaceUsers);
  assert.ok(schema.connectedAccounts);
  assert.ok(schema.mailLabels);
  assert.ok(schema.mailThreads);
  assert.ok(schema.mailMessages);
  assert.ok(schema.mailSyncStates);
  assert.ok(schema.semanticIndex);
  assert.equal(schema.semanticIndex.embedding.columnType, 'PgVector');
});

test('Initial SQL migration enables pgvector, defines all 7 tables with CASCADE, and creates HNSW index', () => {
  const sqlPath = path.resolve(process.cwd(), 'db/migrations/0000_initial_neon_schema.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  assert.match(sql, /CREATE EXTENSION IF NOT EXISTS vector;/i);
  for (const table of [
    'workspace_users',
    'connected_accounts',
    'mail_labels',
    'mail_threads',
    'mail_messages',
    'mail_sync_states',
    'semantic_index',
  ]) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS "${table}"`, 'i'));
  }
  assert.match(sql, /ON DELETE CASCADE/i);
  assert.match(sql, /USING hnsw \("embedding" vector_cosine_ops\)/i);
});

test('Migration 0001 creates oauth_connections encrypted vault and enables RLS on all 8 tables', async () => {
  assert.ok(schema.oauthConnections);
  const sqlPath = path.resolve(process.cwd(), 'db/migrations/0001_oauth_and_rls.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  assert.match(sql, /CREATE TABLE IF NOT EXISTS "oauth_connections"/i);
  assert.match(sql, /"refresh_token_ciphertext" text NOT NULL/i);
  assert.match(sql, /"auth_tag" text NOT NULL/i);
  for (const table of [
    'workspace_users',
    'connected_accounts',
    'oauth_connections',
    'mail_labels',
    'mail_threads',
    'mail_messages',
    'mail_sync_states',
    'semantic_index',
  ]) {
    assert.match(sql, new RegExp(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;`, 'i'));
    assert.match(sql, new RegExp(`CREATE POLICY "${table}_owner_isolation"`, 'i'));
  }

  const { parseProviderAndIdentifier } = await import('./repositories/mailRepository.ts');
  assert.deepEqual(parseProviderAndIdentifier('microsoft:user@corp.com'), {
    normKey: 'microsoft:user@corp.com',
    provider: 'microsoft',
    identifier: 'user@corp.com',
  });
  assert.deepEqual(parseProviderAndIdentifier('chris@diaestudio.com'), {
    normKey: 'chris@diaestudio.com',
    provider: 'google',
    identifier: 'chris@diaestudio.com',
  });
});
