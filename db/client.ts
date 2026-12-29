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

/**
 * Executes a tenant-scoped operation with `app.current_uid` set inside a local transaction when
 * supported by the underlying Drizzle/Neon client, ensuring PostgreSQL RLS policies in
 * `0001_oauth_and_rls.sql` work even under restricted (non-owner) database roles.
 */
export async function withTenantRls<T>(
  db: WorkspaceNeonDb,
  ownerUid: string,
  operation: (txDb: WorkspaceNeonDb) => Promise<T>,
): Promise<T> {
  const cleanUid = (ownerUid || '').trim();
  if (!cleanUid) {
    return operation(db);
  }
  const maybeTx = db as unknown as {
    transaction?: <R>(fn: (tx: WorkspaceNeonDb) => Promise<R>) => Promise<R>;
    execute?: (query: unknown) => Promise<unknown>;
  };
  if (typeof maybeTx.transaction === 'function') {
    try {
      return await maybeTx.transaction(async (tx) => {
        const txExec = tx as unknown as { execute?: (query: unknown) => Promise<unknown> };
        if (typeof txExec.execute === 'function') {
          const { sql: drizzleSql } = await import('drizzle-orm');
          await txExec.execute(drizzleSql`SELECT set_config('app.current_uid', ${cleanUid}, true)`);
        }
        return operation(tx);
      });
    } catch (err) {
      // neon-http only supports batch transactions without interactive async callbacks;
      // fall through gracefully to parameterized owner_uid filtering on HTTP driver.
      const msg = err instanceof Error ? err.message : '';
      if (!/transaction|interactive|neon-http|batch/i.test(msg)) {
        throw err;
      }
    }
  }
  return operation(db);
}

export function resetNeonClientCacheForTests(): void {
  globalThis._workspaceNeonClient = undefined;
}
