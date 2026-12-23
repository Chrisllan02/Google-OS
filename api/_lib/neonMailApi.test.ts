import test from 'node:test';
import assert from 'node:assert/strict';
import {
  handleNeonMailApiRequest,
  type NeonMailRepositoryAdapter,
} from './neonMailApi.ts';

const VALID_HEADERS = {
  host: 'localhost:3000',
  origin: 'http://localhost:3000',
  'x-requested-with': 'GoogleOS',
  authorization: 'Bearer valid-jwt-token',
};

const mockVerifyOk = async () => ({ uid: 'user-verified-123', email: 'real@example.com' });
const mockVerifyFail = async () => null;

function createSpyRepo() {
  const calls: Array<{ op: string; args: unknown[] }> = [];
  const repo: NeonMailRepositoryAdapter = {
    async loadSnapshot(ownerUid, options) {
      calls.push({ op: 'loadSnapshot', args: [ownerUid, options] });
      return {
        accounts: [],
        labels: [],
        threads: [],
        syncStates: {},
      };
    },
    async upsertSnapshot(ownerUid, userEmail, input) {
      calls.push({ op: 'upsertSnapshot', args: [ownerUid, userEmail, input] });
      return {
        accountsUpserted: input.accounts?.length ?? 0,
        labelsUpserted: input.labels?.length ?? 0,
        threadsUpserted: input.threads?.length ?? 0,
        syncStatesUpserted: input.syncStates?.length ?? 0,
      };
    },
    async deleteAccount(ownerUid, accountId) {
      calls.push({ op: 'deleteAccount', args: [ownerUid, accountId] });
      return true;
    },
  };
  return { repo, calls };
}

test('rejects unsupported HTTP methods with 405', async () => {
  const res = await handleNeonMailApiRequest(
    { method: 'PUT', headers: VALID_HEADERS, ip: '10.0.0.1' },
    { verifyToken: mockVerifyOk, repo: null },
  );
  assert.equal(res.status, 405);
});

test('enforces same-origin / X-Requested-With check with 403', async () => {
  const resMissingHeader = await handleNeonMailApiRequest(
    {
      method: 'GET',
      headers: { host: 'localhost:3000', origin: 'https://evil.example', authorization: 'Bearer tok' },
      ip: '10.0.0.2',
    },
    { verifyToken: mockVerifyOk, repo: null },
  );
  assert.equal(resMissingHeader.status, 403);
});

test('requires valid Firebase Bearer token (401 when missing or invalid)', async () => {
  const resNoAuth = await handleNeonMailApiRequest(
    {
      method: 'GET',
      headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'x-requested-with': 'GoogleOS' },
      ip: '10.0.0.3',
    },
    { verifyToken: mockVerifyOk, repo: null },
  );
  assert.equal(resNoAuth.status, 401);

  const resBadToken = await handleNeonMailApiRequest(
    { method: 'GET', headers: VALID_HEADERS, ip: '10.0.0.4' },
    { verifyToken: mockVerifyFail, repo: null },
  );
  assert.equal(resBadToken.status, 401);
});

test('degrades gracefully with 503 local-cache mode when Neon is unconfigured', async () => {
  const res = await handleNeonMailApiRequest(
    { method: 'GET', headers: VALID_HEADERS, ip: '10.0.0.5' },
    { verifyToken: mockVerifyOk, env: {}, repo: null },
  );
  assert.equal(res.status, 503);
  assert.equal(res.body.configured, false);
  assert.equal(res.body.mode, 'local-cache');
});

test('validates POST payload and rejects oversized batches with 400', async () => {
  const { repo } = createSpyRepo();

  const resInvalid = await handleNeonMailApiRequest(
    { method: 'POST', headers: VALID_HEADERS, body: 'not-an-object', ip: '10.0.0.6' },
    { verifyToken: mockVerifyOk, repo },
  );
  assert.equal(resInvalid.status, 400);

  const oversizedThreads = Array.from({ length: 55 }, (_, i) => ({
    id: `m-${i}`,
    threadId: `t-${i}`,
    accountId: 'acc@example.com',
    subject: 'Test',
    preview: '',
    sender: 'Sender',
    folder: 'inbox',
    read: true,
  }));
  const resTooLarge = await handleNeonMailApiRequest(
    { method: 'POST', headers: VALID_HEADERS, body: { threads: oversizedThreads }, ip: '10.0.0.7' },
    { verifyToken: mockVerifyOk, repo },
  );
  assert.equal(resTooLarge.status, 400);
});

test('enforces strict tenant isolation: always uses verified JWT uid and ignores client ownerUid', async () => {
  const { repo, calls } = createSpyRepo();

  // POST with spoofed ownerUid in body
  const postRes = await handleNeonMailApiRequest(
    {
      method: 'POST',
      headers: VALID_HEADERS,
      ip: '10.0.0.8',
      body: {
        ownerUid: 'attacker-uid-999',
        userEmail: 'real@example.com',
        accounts: [{ id: 'real@example.com', provider: 'google', identifier: 'real@example.com' }],
        threads: [
          {
            id: 'msg-1',
            threadId: 'thr-1',
            accountId: 'real@example.com',
            subject: 'Olá',
            preview: 'Resumo',
            sender: 'Maria',
            folder: 'inbox',
            read: false,
            timestampMs: 1700000000000,
          },
        ],
      },
    },
    { verifyToken: mockVerifyOk, repo },
  );
  assert.equal(postRes.status, 200);
  assert.equal(postRes.body.threadsUpserted, 1);
  assert.equal(calls[0].op, 'upsertSnapshot');
  assert.equal(calls[0].args[0], 'user-verified-123');

  // GET with account/folder query params
  const getRes = await handleNeonMailApiRequest(
    {
      method: 'GET',
      url: '/api/db/mail?accountId=real@example.com&folder=inbox&limit=25',
      headers: VALID_HEADERS,
      ip: '10.0.0.9',
    },
    { verifyToken: mockVerifyOk, repo },
  );
  assert.equal(getRes.status, 200);
  assert.equal(calls[1].op, 'loadSnapshot');
  assert.equal(calls[1].args[0], 'user-verified-123');
  assert.deepEqual(calls[1].args[1], { accountId: 'real@example.com', folder: 'inbox', limit: 25 });

  // DELETE requires accountId and scopes to verified uid
  const delMissing = await handleNeonMailApiRequest(
    { method: 'DELETE', url: '/api/db/mail', headers: VALID_HEADERS, ip: '10.0.0.10' },
    { verifyToken: mockVerifyOk, repo },
  );
  assert.equal(delMissing.status, 400);

  const delOk = await handleNeonMailApiRequest(
    {
      method: 'DELETE',
      url: '/api/db/mail',
      body: { accountId: 'real@example.com' },
      headers: VALID_HEADERS,
      ip: '10.0.0.11',
    },
    { verifyToken: mockVerifyOk, repo },
  );
  assert.equal(delOk.status, 200);
  assert.equal(calls[2].op, 'deleteAccount');
  assert.equal(calls[2].args[0], 'user-verified-123');
  assert.equal(calls[2].args[1], 'real@example.com');
});

test('sanitizes unexpected repository errors and never leaks raw internal DB messages', async () => {
  const failingRepo: NeonMailRepositoryAdapter = {
    async loadSnapshot() {
      throw new Error('FATAL: password authentication failed for user neondb_owner at ep-xyz.neon.tech');
    },
    async upsertSnapshot() {
      throw new Error('internal');
    },
    async deleteAccount() {
      throw new Error('internal');
    },
  };

  const res = await handleNeonMailApiRequest(
    { method: 'GET', headers: VALID_HEADERS, ip: '10.0.0.99' },
    { verifyToken: mockVerifyOk, repo: failingRepo },
  );
  assert.equal(res.status, 500);
  const serialized = JSON.stringify(res.body);
  assert.equal(serialized.includes('neondb_owner'), false);
  assert.equal(serialized.includes('ep-xyz'), false);
});
