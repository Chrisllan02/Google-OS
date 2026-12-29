import { and, eq } from 'drizzle-orm';
import { withTenantRls, type WorkspaceNeonDb } from '../client.ts';
import { connectedAccounts, oauthConnections } from '../schema.ts';
import { ensureWorkspaceUser, scopedAccountRecordId } from './mailRepository.ts';

export interface StoredOAuthConnectionRecord {
  id: string;
  ownerUid: string;
  accountId: string;
  publicAccountId: string;
  provider: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  color: string;
  scopes: string[];
  refreshTokenCiphertext: string;
  iv: string;
  authTag: string;
  keyVersion: number;
  accessTokenExpiresAtMs: number | null;
  status: string;
  lastRefreshedAtMs: number | null;
  lastError: string | null;
}

export interface UpsertOAuthConnectionInput {
  ownerUid: string;
  ownerEmail: string;
  email: string;
  displayName?: string;
  avatarUrl?: string;
  color?: string;
  provider?: string;
  scopes: string[];
  refreshTokenCiphertext: string;
  iv: string;
  authTag: string;
  keyVersion?: number;
  accessTokenExpiresAtMs?: number | null;
}

function scopedOAuthRecordId(ownerUid: string, email: string): string {
  return `${ownerUid}::google::${email.trim().toLowerCase()}`;
}

export async function upsertOAuthConnection(
  db: WorkspaceNeonDb,
  input: UpsertOAuthConnectionInput,
): Promise<{ accountId: string; email: string }> {
  const normalizedEmail = input.email.trim().toLowerCase();
  if (!input.ownerUid || !normalizedEmail) {
    throw new Error('Dados inválidos para salvar conexão OAuth.');
  }

  const provider = (input.provider || 'google').trim().toLowerCase();
  const dbAccId = scopedAccountRecordId(input.ownerUid, normalizedEmail);
  const dbOAuthId = scopedOAuthRecordId(input.ownerUid, normalizedEmail);
  const now = new Date();

  return withTenantRls(db, input.ownerUid, async (scopedDb) => {
    await ensureWorkspaceUser(scopedDb, input.ownerUid, input.ownerEmail || normalizedEmail, input.displayName);

    await scopedDb
      .insert(connectedAccounts)
      .values({
        id: dbAccId,
        ownerUid: input.ownerUid,
        provider,
        identifier: normalizedEmail,
        email: normalizedEmail,
        displayName: input.displayName || normalizedEmail,
        avatarUrl: input.avatarUrl || null,
        color: input.color || '#4285F4',
        capabilities: ['mail', 'calendar', 'drive', 'tasks', 'chat', 'forms', 'meet'],
        metadata: { persistentOAuth: true },
        lastSyncAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: connectedAccounts.id,
        set: {
          email: normalizedEmail,
          displayName: input.displayName || normalizedEmail,
          avatarUrl: input.avatarUrl || null,
          capabilities: ['mail', 'calendar', 'drive', 'tasks', 'chat', 'forms', 'meet'],
          metadata: { persistentOAuth: true },
          lastSyncAt: now,
          updatedAt: now,
        },
      });

    await scopedDb
      .insert(oauthConnections)
      .values({
        id: dbOAuthId,
        ownerUid: input.ownerUid,
        accountId: dbAccId,
        provider,
        email: normalizedEmail,
        scopes: input.scopes,
        refreshTokenCiphertext: input.refreshTokenCiphertext,
        iv: input.iv,
        authTag: input.authTag,
        keyVersion: input.keyVersion ?? 1,
        accessTokenExpiresAtMs: input.accessTokenExpiresAtMs ?? null,
        status: 'connected',
        lastRefreshedAt: now,
        lastError: null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: oauthConnections.id,
        set: {
          scopes: input.scopes,
          refreshTokenCiphertext: input.refreshTokenCiphertext,
          iv: input.iv,
          authTag: input.authTag,
          keyVersion: input.keyVersion ?? 1,
          accessTokenExpiresAtMs: input.accessTokenExpiresAtMs ?? null,
          status: 'connected',
          lastRefreshedAt: now,
          lastError: null,
          updatedAt: now,
        },
      });

    return { accountId: normalizedEmail, email: normalizedEmail };
  });
}

export async function listOAuthConnections(
  db: WorkspaceNeonDb,
  ownerUid: string,
  accountId?: string,
): Promise<StoredOAuthConnectionRecord[]> {
  if (!ownerUid) return [];

  return withTenantRls(db, ownerUid, async (scopedDb) => {
    const [connRows, accountRows] = await Promise.all([
      accountId && accountId !== 'all'
        ? scopedDb
            .select()
            .from(oauthConnections)
            .where(
              and(
                eq(oauthConnections.ownerUid, ownerUid),
                eq(oauthConnections.accountId, scopedAccountRecordId(ownerUid, accountId)),
              ),
            )
        : scopedDb.select().from(oauthConnections).where(eq(oauthConnections.ownerUid, ownerUid)),
      scopedDb.select().from(connectedAccounts).where(eq(connectedAccounts.ownerUid, ownerUid)),
    ]);

    const accountById = new Map(accountRows.map((row) => [row.id, row]));

    return connRows.map((row) => {
      const acc = accountById.get(row.accountId);
      const publicId = acc
        ? acc.provider === 'google'
          ? acc.identifier
          : `${acc.provider}:${acc.identifier}`
        : row.email;
      return {
        id: row.id,
        ownerUid: row.ownerUid,
        accountId: row.accountId,
        publicAccountId: publicId,
        provider: row.provider,
        email: row.email,
        displayName: acc?.displayName || row.email,
        avatarUrl: acc?.avatarUrl || undefined,
        color: acc?.color || '#4285F4',
        scopes: Array.isArray(row.scopes) ? row.scopes : [],
        refreshTokenCiphertext: row.refreshTokenCiphertext,
        iv: row.iv,
        authTag: row.authTag,
        keyVersion: row.keyVersion,
        accessTokenExpiresAtMs: row.accessTokenExpiresAtMs ?? null,
        status: row.status,
        lastRefreshedAtMs: row.lastRefreshedAt ? row.lastRefreshedAt.getTime() : null,
        lastError: row.lastError ?? null,
      };
    });
  });
}

export async function updateOAuthConnectionStatus(
  db: WorkspaceNeonDb,
  ownerUid: string,
  publicAccountId: string,
  patch: {
    status: 'connected' | 'needs_reconnect' | 'revoked';
    accessTokenExpiresAtMs?: number | null;
    lastError?: string | null;
  },
): Promise<void> {
  if (!ownerUid || !publicAccountId) return;
  const dbAccId = scopedAccountRecordId(ownerUid, publicAccountId);
  const now = new Date();
  await withTenantRls(db, ownerUid, async (scopedDb) => {
    await scopedDb
      .update(oauthConnections)
      .set({
        status: patch.status,
        accessTokenExpiresAtMs: patch.accessTokenExpiresAtMs ?? undefined,
        lastRefreshedAt: patch.status === 'connected' ? now : undefined,
        lastError: patch.lastError ?? null,
        updatedAt: now,
      })
      .where(and(eq(oauthConnections.ownerUid, ownerUid), eq(oauthConnections.accountId, dbAccId)));
  });
}

export async function deleteOAuthConnection(
  db: WorkspaceNeonDb,
  ownerUid: string,
  publicAccountId: string,
): Promise<boolean> {
  if (!ownerUid || !publicAccountId) return false;
  const dbAccId = scopedAccountRecordId(ownerUid, publicAccountId);
  return withTenantRls(db, ownerUid, async (scopedDb) => {
    const deleted = await scopedDb
      .delete(oauthConnections)
      .where(and(eq(oauthConnections.ownerUid, ownerUid), eq(oauthConnections.accountId, dbAccId)))
      .returning({ id: oauthConnections.id });
    return deleted.length > 0;
  });
}
