import { neon, type NeonQueryFunction } from '@neondatabase/serverless';
import { drizzle, type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import * as schema from './schema.ts';
import {
  getNeonConfigSummary,
  resolveNeonConnectionUrl,
  type NeonConfigSummary,
  type NeonEnvSource,
} from './env.ts';

export type WorkspaceNeonDb = NeonHttpDatabase<typeof schema>;

interface CachedNeonClient {
  url: string;
  sql: NeonQueryFunction<false, false>;
  db: WorkspaceNeonDb;
}

declare global {
  var _workspaceNeonClient: CachedNeonClient | undefined;
}

/**
 * Returns a lazy Neon HTTP Drizzle instance.
 *
 * - Uses @neondatabase/serverless over HTTP fetch (scale-to-zero & edge/serverless native).
 * - Never executes eager startup probes or reconnect loops.
 * - Returns null cleanly when no Neon DATABASE_URL is configured so the app degrades
 *   gracefully to local cache / offline mode.
 */
export function getNeonDb(env: NeonEnvSource = process.env): WorkspaceNeonDb | null {
  const { url } = resolveNeonConnectionUrl(env);
  if (!url) return null;

  if (globalThis._workspaceNeonClient && globalThis._workspaceNeonClient.url === url) {
    return globalThis._workspaceNeonClient.db;
  }

  const sql = neon(url);
  const db = drizzle(sql, { schema });
  globalThis._workspaceNeonClient = { url, sql, db };
  return db;
}

export function isNeonConfigured(env: NeonEnvSource = process.env): boolean {
  return Boolean(resolveNeonConnectionUrl(env).url);
}

export function getNeonStatus(env: NeonEnvSource = process.env): NeonConfigSummary {
  return getNeonConfigSummary(env);
}

export function resetNeonClientCacheForTests(): void {
  globalThis._workspaceNeonClient = undefined;
}
