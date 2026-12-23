import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GOOGLE_CAPABILITIES,
  clearStoredAccounts,
  isAccountRemoved,
  isAccountRemovalConfirmed,
  loadStoredAccounts,
  markAccountRemoved,
  saveStoredAccounts,
  setAccountsOwner,
  confirmAccountRemoval,
  ensureDistinctAccountColors,
  mergeConnectedAccounts,
  serializeAccountsForStorage,
  upsertAccountRecord,
  type ConnectedAccountRecord,
} from './accountsStore';

test('serializeAccountsForStorage strips transient status and preserves non-sensitive account metadata only', () => {
  const accounts: ConnectedAccountRecord[] = upsertAccountRecord([], {
    provider: 'google',
    email: 'Alice@Empresa.com',
    name: 'Alice',
    externalId: 'uid_alice_123',
    status: 'connected',
    capabilities: [...DEFAULT_GOOGLE_CAPABILITIES],
  });

  const serialized = serializeAccountsForStorage(accounts);
  assert.equal(serialized.length, 1);
  assert.equal(serialized[0].id, 'alice@empresa.com');
  assert.equal(serialized[0].email, 'Alice@Empresa.com');
  assert.equal(serialized[0].externalId, 'uid_alice_123');
  assert.equal('status' in serialized[0], false);
  assert.equal('backoffUntilMs' in serialized[0], false);
  assert.equal('accessToken' in serialized[0], false);
});

test('mergeConnectedAccounts merges Firestore remote accounts while preserving active local sessions', () => {
  const local = upsertAccountRecord([], {
    provider: 'google',
    email: 'principal@gmail.com',
    name: 'Conta Principal',
    externalId: 'uid_1',
    status: 'connected',
    lastSyncAt: 2000,
    capabilities: ['mail', 'calendar'],
  });

  const remoteRaw = [
    {
      id: 'principal@gmail.com',
      provider: 'google',
      identifier: 'principal@gmail.com',
      email: 'principal@gmail.com',
      name: 'Conta Principal Antiga',
      color: '#2563EB',
      addedAt: 1000,
      lastSyncAt: 1500,
      capabilities: ['mail', 'calendar', 'chat', 'drive'],
      externalId: 'uid_1',
    },
    {
      id: 'trabalho@empresa.com',
      provider: 'google',
      identifier: 'trabalho@empresa.com',
      email: 'trabalho@empresa.com',
      name: 'Trabalho',
      color: '#059669',
      addedAt: 1200,
      lastSyncAt: 1800,
      capabilities: ['mail', 'calendar', 'chat'],
      externalId: 'uid_2',
    },
  ];

  const merged = mergeConnectedAccounts(local, remoteRaw);
  assert.equal(merged.length, 2);

  const primary = merged.find((a) => a.id === 'principal@gmail.com');
  const work = merged.find((a) => a.id === 'trabalho@empresa.com');

  assert.ok(primary);
  assert.equal(primary.status, 'connected');
  assert.equal(primary.lastSyncAt, 2000);
  assert.ok(primary.capabilities.includes('chat'));
  assert.ok(primary.capabilities.includes('drive'));

  assert.ok(work);
  assert.equal(work.status, 'disconnected');
  assert.equal(work.name, 'Trabalho');
});

test('ensureDistinctAccountColors reassigns colliding colors across accounts/projects', () => {
  const raw = [
    ...upsertAccountRecord([], {
      provider: 'google',
      email: 'chris@gmail.com',
      name: 'Pessoal',
      capabilities: ['mail', 'chat'],
    }),
  ];
  const colliding: ConnectedAccountRecord[] = [
    { ...raw[0], color: '#059669' },
    {
      ...raw[0],
      id: 'chris@gobots.com.br',
      identifier: 'chris@gobots.com.br',
      email: 'chris@gobots.com.br',
      name: 'GoBots',
      color: '#059669',
    },
    {
      ...raw[0],
      id: 'site@diaestudio.com',
      identifier: 'site@diaestudio.com',
      email: 'site@diaestudio.com',
      name: 'Dia',
      color: '#059669',
    },
  ];

  const distinct = ensureDistinctAccountColors(colliding);
  const colors = distinct.map((a) => a.color.toLowerCase());
  assert.equal(new Set(colors).size, 3);
});

test('clearStoredAccounts wipes accounts, legacy data and removal tombstones for the next user', () => {
  const data = new Map<string, string>([
    ['workspace_google_accounts_v1', JSON.stringify([{ email: 'antigo@gmail.com' }])],
  ]);
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
  saveStoredAccounts(upsertAccountRecord([], { email: 'a@gmail.com' }), storage);
  markAccountRemoved(' B@gmail.com ', storage);
  assert.equal(isAccountRemoved('b@gmail.com', storage), true);

  clearStoredAccounts(storage);

  assert.deepEqual(loadStoredAccounts(undefined, storage), []);
  assert.equal(isAccountRemoved('b@gmail.com', storage), false);
});

test('an unconfirmed removal survives sign-out for its owner only, without readable account data', () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
  setAccountsOwner('uid-a', storage);
  markAccountRemoved('pendente@gmail.com', storage);
  markAccountRemoved('confirmada@gmail.com', storage);
  confirmAccountRemoval('confirmada@gmail.com', storage);

  clearStoredAccounts(storage);
  assert.equal(JSON.stringify([...data]).includes('@'), false);
  assert.equal(JSON.stringify([...data]).includes('uid-a'), false);

  setAccountsOwner('uid-b', storage);
  assert.equal(isAccountRemoved('pendente@gmail.com', storage), false);

  setAccountsOwner('uid-a', storage);
  assert.equal(isAccountRemoved('pendente@gmail.com', storage), true);
  assert.equal(isAccountRemoved('confirmada@gmail.com', storage), false);
  confirmAccountRemoval('pendente@gmail.com', storage);
  assert.equal(isAccountRemovalConfirmed('pendente@gmail.com', storage), true);
});
