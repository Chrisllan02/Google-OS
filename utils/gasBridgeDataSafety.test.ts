import test from 'node:test';
import assert from 'node:assert/strict';

const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, String(v)),
    removeItem: (k: string) => void storage.delete(k),
    key: (i: number) => Array.from(storage.keys())[i] ?? null,
    clear: () => storage.clear(),
    get length() {
      return storage.size;
    },
  },
});

const A = 'ana@empresa.com';
const B = 'bia@cliente.com';

interface Call {
  url: string;
  method: string;
  token: string;
  body: string;
}
let calls: Call[] = [];
let respond: (call: Call) => { status?: number; json?: unknown } = () => ({ json: {} });
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const headers = new Headers(init?.headers);
  const call: Call = {
    url: String(input),
    method: init?.method || 'GET',
    token: (headers.get('Authorization') || '').replace('Bearer ', ''),
    body: typeof init?.body === 'string' ? init.body : '',
  };
  calls.push(call);
  const res = respond(call);
  return new Response(JSON.stringify(res.json ?? {}), {
    status: res.status ?? 200,
    headers: { 'Content-Type': 'application/json' },
  });
}) as typeof fetch;

const firebase = await import('./firebase');
const accountsStore = await import('./accountsStore');
const { registerWorkspaceConfirmHandler } = await import('./workspaceConfirm');
const { bridge } = await import('./GASBridge');
const { getOfflineFile, saveOfflineFile } = await import('./offlineCache');
const { draftAttachmentsKey, draftFilesTooBig, draftOpensAsCopy, draftReplyThread, keepKnownDraftIds } = await import('./mailLogic');
registerWorkspaceConfirmHandler(async () => true);

for (const email of [A, B]) {
  accountsStore.saveStoredAccounts(
    accountsStore.upsertAccountRecord(accountsStore.loadStoredAccounts(), {
      provider: 'google',
      identifier: email,
      email,
      name: email.split('@')[0],
      capabilities: ['mail', 'drive', 'calendar', 'tasks', 'chat'],
    }),
  );
}
firebase.setAccountTokenForTests(A, 'token-a');
storage.set('workspace_default_account_id_v1', A);

function reset(data: Record<string, unknown> = {}) {
  calls = [];
  respond = () => ({ json: {} });
  firebase.setAccountTokenForTests(B, 'token-b');
  for (const [key, value] of Object.entries(data)) {
    storage.set(key, JSON.stringify(value));
    (bridge as unknown as { storeCache: Map<string, unknown> }).storeCache.delete(key);
  }
}
const dropTokenB = () => firebase.setAccountTokenForTests(B, 'expired', -1000);
const stored = <T>(key: string): T => JSON.parse(storage.get(key) || 'null') as T;

test('a failed account keeps its cached Drive files and tasks, with local task fields', async () => {
  reset({
    workspace_drive_items_v2: [
      { id: 'remote-file-of-a', name: 'velho', type: 'doc', accountId: A },
      { id: 'remote-file-of-b', name: 'de B', type: 'doc', accountId: B },
    ],
    workspace_tasks_v2: [
      { id: 'task-of-a', title: 'A', completed: false, accountId: A, listId: `${A}::list-a`, starred: true },
      { id: 'task-of-b', title: 'B', completed: false, accountId: B, listId: `${B}::list-b` },
    ],
  });
  respond = ({ url, token }) => {
    if (token === 'token-b') return { status: 500, json: { error: { message: 'boom' } } };
    if (url.includes('/users/@me/lists')) return { json: { items: [{ id: 'list-a', title: 'Lista' }] } };
    if (url.includes('/lists/list-a/tasks')) return { json: { items: [{ id: 'task-of-a', title: 'A novo' }] } };
    if (url.includes('/drive/v3/files?')) return { json: { files: [{ id: 'fresh-file-of-a', name: 'novo', mimeType: 'text/plain' }] } };
    return { json: {} };
  };

  const drive = await bridge.syncDriveNow();
  assert.deepEqual(drive.items.map((i) => i.id).sort(), ['fresh-file-of-a', 'remote-file-of-b']);

  const { tasks } = await bridge.syncTasksNow();
  assert.deepEqual(tasks.map((t) => t.id).sort(), ['task-of-a', 'task-of-b']);
  const taskA = tasks.find((t) => t.id === 'task-of-a')!;
  assert.equal(taskA.title, 'A novo');
  assert.equal(taskA.starred, true);
});

test('writes on an account without a token throw, mutate nothing and never borrow another token', async () => {
  reset({
    workspace_drive_items_v2: [{ id: 'remote-file-of-b', name: 'de B', type: 'doc', accountId: B }],
    workspace_emails_v2: [
      { id: '18abcdef01', threadId: '18abcdef01', accountId: B, folder: 'inbox', read: false, subject: 's' },
    ],
  });
  dropTokenB();
  const before = [storage.get('workspace_drive_items_v2'), storage.get('workspace_emails_v2')];
  const reconnect = new RegExp(`Reconecte a conta ${B}`);

  await assert.rejects(bridge.renameDriveItem('remote-file-of-b', 'novo'), reconnect);
  await assert.rejects(bridge.batchManageEmails(['18abcdef01'], 'archive'), reconnect);
  await assert.rejects(bridge.snoozeEmail('18abcdef01', 'tomorrow'), reconnect);

  assert.equal(calls.length, 0);
  assert.deepEqual([storage.get('workspace_drive_items_v2'), storage.get('workspace_emails_v2')], before);
});

test('a scheduled e-mail is sent once, only when due, with its own account token', async () => {
  reset({ workspace_emails_v2: [], workspace_mail_scheduled_queue_v1: [] });
  respond = ({ url }) => ({ json: url.includes('/messages/send') ? { id: 'sent-1', threadId: 'thread-1' } : {} });
  const sends = () => calls.filter((c) => c.url.includes('/messages/send'));

  await bridge.scheduleSend('x@y.com', 'Oi', 'corpo', '2099-01-01T08:00', [], { accountId: B });
  assert.equal(await bridge.flushScheduledEmails(), 0);
  await bridge.scheduleSend('x@y.com', 'Vencido', 'corpo', '2020-01-01T08:00', [], { accountId: B });

  dropTokenB();
  assert.equal(await bridge.flushScheduledEmails(), 0);
  assert.equal(sends().length, 0);

  firebase.setAccountTokenForTests(B, 'token-b');
  const results = await Promise.all([bridge.flushScheduledEmails(), bridge.flushScheduledEmails()]);
  assert.equal(results[0] + results[1], 1);
  assert.equal(await bridge.flushScheduledEmails(), 0);
  assert.deepEqual(sends().map((c) => c.token), ['token-b']);
  const folders = (await bridge.getEmails()).map((e) => `${e.subject}:${e.folder}`).sort();
  assert.deepEqual(folders, ['Oi:scheduled', 'Vencido:sent']);
});

test('a failed scheduled send is flagged and not retried on its own', async () => {
  reset({ workspace_emails_v2: [], workspace_mail_scheduled_queue_v1: [] });
  respond = ({ url }) => (url.includes('/messages/send') ? { status: 500, json: {} } : { json: {} });
  await bridge.scheduleSend('x@y.com', 'Falha', 'corpo', '2020-01-01T08:00', [], { accountId: A });
  await bridge.flushScheduledEmails();
  await bridge.flushScheduledEmails();
  assert.equal(calls.filter((c) => c.url.includes('/messages/send')).length, 1);
  const item = (await bridge.getEmails())[0];
  assert.equal(item.folder, 'scheduled');
  assert.equal(item.scheduledFor, 'Falha no envio. Reagende.');
});

test('labels with the same id in two accounts stay separate', async () => {
  reset({
    workspace_labels_v2: [
      { id: 'Label_1', name: 'Clientes', colorClass: 'text-blue-400', accountId: A },
      { id: 'Label_1', name: 'Clientes', colorClass: 'text-blue-400', accountId: B },
    ],
  });
  respond = () => ({ json: { id: 'Label_1', name: 'Parceiros' } });
  assert.equal((await bridge.getLabels()).length, 2);

  await bridge.updateLabel('Label_1', 'Parceiros', 'text-red-400', B);
  assert.ok(calls.every((c) => c.token === 'token-b'));
  await bridge.deleteLabel('Label_1', A);
  const left = stored<Array<{ accountId: string; name: string }>>('workspace_labels_v2');
  assert.deepEqual(left.map((l) => [l.accountId, l.name]), [[B, 'Parceiros']]);
});

test('deleting a nested Google subtask removes it remotely from its own account', async () => {
  reset({
    workspace_tasks_v2: [
      {
        id: 'parent',
        title: 'P',
        accountId: B,
        listId: `${B}::list-b`,
        subtasks: [{ id: 'child', title: 'C', accountId: B, listId: `${B}::list-b` }],
      },
    ],
  });
  assert.equal(await bridge.deleteTask('child'), true);
  assert.deepEqual(calls.map((c) => [c.method, c.token, c.url.endsWith('/lists/list-b/tasks/child')]), [
    ['DELETE', 'token-b', true],
  ]);
  assert.deepEqual((await bridge.getTasks('all'))[0].subtasks, []);
});

test('saving a shorter sheet writes first and clears only cells that were loaded', async () => {
  const { updateGoogleSheetValuesRemote } = await import('./googleWorkspaceApi');
  reset();
  await updateGoogleSheetValuesRemote('token-a', 'sheet', 'Base', [['a', '2']], { rows: 3, cols: 3 });
  assert.equal(calls[0].method, 'PUT');
  assert.deepEqual(JSON.parse(calls[1].body).ranges, ["'Base'!A2:C3", "'Base'!C1:C1"]);

  reset();
  respond = () => ({ status: 500 });
  await assert.rejects(updateGoogleSheetValuesRemote('token-a', 'sheet', 'Base', [['a']], { rows: 3, cols: 3 }));
  assert.equal(calls.length, 1);
});

const sends = () => calls.filter((c) => c.url.includes('/messages/send'));

/** Makes the next sends hang until fetchWithTimeout gives up, without waiting the real timeout. */
async function withSendTimeout(run: () => Promise<void>): Promise<void> {
  const realFetch = globalThis.fetch;
  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = ((fn: () => void, ms?: number) =>
    realSetTimeout(fn, (ms || 0) >= 10_000 ? 10 : ms)) as typeof setTimeout;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!String(input).includes('/messages/send')) return realFetch(input, init);
    calls.push({ url: String(input), method: 'POST', token: '', body: String(init?.body) });
    return new Promise<Response>((_resolve, reject) =>
      init!.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))),
    );
  }) as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = realFetch;
    globalThis.setTimeout = realSetTimeout;
  }
}

const emptyMail = { workspace_emails_v2: [], workspace_mail_scheduled_queue_v1: [], workspace_mail_outbox_v1: [] };

test('two scheduled e-mails with the same subject both stay and both go out', async () => {
  reset(emptyMail);
  respond = ({ url }) => ({ json: url.includes('/messages/send') ? { id: `18ab${calls.length}00` } : {} });
  for (const to of ['um@x.com', 'dois@x.com']) {
    await bridge.scheduleSend(to, 'Relatório semanal', 'corpo', '2020-01-01T08:00', [], { accountId: A });
  }
  assert.equal((await bridge.getEmails()).length, 2);
  assert.equal(bridge.countPendingSends(), 2);
  assert.equal(await bridge.flushScheduledEmails(), 2);
  assert.equal(sends().length, 2);
  assert.equal(bridge.countPendingSends(), 0);
});

test('a scheduled e-mail whose local copy vanished is flagged, not dropped or sent', async () => {
  reset(emptyMail);
  await bridge.scheduleSend('x@y.com', 'Sumiu', 'corpo', '2020-01-01T08:00', [], { accountId: A });
  reset({ workspace_emails_v2: [] });
  await bridge.flushScheduledEmails();
  assert.equal(sends().length, 0);
  const item = (await bridge.getEmails())[0];
  assert.equal(item.scheduledFor, 'Não enviado. Reagende.');
});

test('a send that times out is never repeated and is flagged as unconfirmed', async () => {
  reset(emptyMail);
  dropTokenB();
  await bridge.sendEmail('x@y.com', 'Da fila', 'corpo', [], { accountId: B });
  firebase.setAccountTokenForTests(B, 'token-b');
  const flush = () =>
    (bridge as unknown as { flushPendingGmailQueue(a: string, t: string): Promise<boolean> }).flushPendingGmailQueue(
      B,
      'token-b',
    );
  await withSendTimeout(async () => {
    await flush();
    await flush();
    await bridge.scheduleSend('x@y.com', 'Agendado', 'corpo', '2020-01-01T08:00', [], { accountId: A });
    await bridge.flushScheduledEmails();
    await bridge.flushScheduledEmails();
  });
  assert.equal(sends().length, 2);
  const emails = await bridge.getEmails();
  const queued = emails.find((e) => e.subject === '[Confira em Enviados] Da fila')!;
  assert.equal(queued.folder, 'drafts');
  assert.equal(queued.preview, 'Envio não confirmado. Confira em Enviados.');
  assert.equal(
    emails.find((e) => e.subject === 'Agendado')!.scheduledFor,
    'Envio não confirmado. Confira em Enviados.',
  );
});

test('a save is refused after someone else changed the file, but not after the lag of our own write', async () => {
  reset({ workspace_drive_items_v2: [{ id: 'remote-doc-1', name: 'd', accountId: A, mimeType: 'application/vnd.google-apps.document' }] });
  let version = { modifiedTime: '2026-01-01T10:00:00.000Z', lastModifyingUser: { me: true } };
  respond = ({ url }) => ({ json: url.includes('fields=modifiedTime') ? version : {} });
  bridge.setRemoteBase('remote-doc-1', { modifiedTime: version.modifiedTime, extents: {} });
  assert.equal(await bridge.syncDocToGoogle('remote-doc-1', '<p>um</p>'), true);

  version = { modifiedTime: '2026-01-01T10:00:05.000Z', lastModifyingUser: { me: true } };
  assert.equal(await bridge.syncDocToGoogle('remote-doc-1', '<p>dois</p>'), true);

  await bridge.getFileContent('remote-doc-1');
  version = { modifiedTime: '2026-01-01T10:00:20.000Z', lastModifyingUser: { me: false } };
  await bridge.getFileContent('remote-doc-1');
  await assert.rejects(bridge.syncDocToGoogle('remote-doc-1', '<p>três</p>'), /mudou no Google/);
});

test('saving a sheet sends only the changed cells, so an untouched 00123 keeps being text', async () => {
  reset({ workspace_drive_items_v2: [{ id: 'remote-sheet-1', name: 's', accountId: A, mimeType: 'application/vnd.google-apps.spreadsheet' }] });
  respond = ({ url }) => {
    if (url.includes('fields=sheets.properties')) {
      return { json: { sheets: [{ properties: { sheetId: 0, title: 'Base', gridProperties: { rowCount: 5000, columnCount: 26 } } }] } };
    }
    if (url.includes('values:batchGet')) return { json: { valueRanges: [{ values: [['00123', 'a']] }] } };
    return { json: {} };
  };
  await bridge.getFileContent('remote-sheet-1', { trackVersion: true });
  calls = [];
  await bridge.syncSheetToGoogle('remote-sheet-1', 'Base', { A1: '00123', B1: 'b' });
  const writes = calls.filter((c) => c.method !== 'GET');
  assert.equal(writes.length, 1);
  assert.deepEqual(JSON.parse(writes[0].body).data, [{ range: "'Base'!B1", values: [['b']] }]);
  assert.equal(bridge.getRemoteBase('remote-sheet-1'), null);

  await assert.rejects(bridge.syncSheetToGoogle('remote-sheet-1', 'Base', { A2001: 'x' }), /maior do que o app carrega/);
});

test('a removed account is not brought back by a sync that was in flight', async () => {
  reset({ workspace_tasks_v2: [], workspace_task_lists_v2: [] });
  // accountsStore only persists removals when there is a window.
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage } });
  respond = ({ url, token }) => {
    if (token === 'token-b') accountsStore.markAccountRemoved(B);
    if (url.includes('/users/@me/lists')) return { json: { items: [{ id: `list-${token}`, title: 'L' }] } };
    if (url.includes('/tasks')) return { json: { items: [{ id: `task-${token}`, title: 'T' }] } };
    return { json: {} };
  };
  const { tasks } = await bridge.syncTasksNow();
  accountsStore.unmarkAccountRemoved(B);
  delete (globalThis as { window?: unknown }).window;
  assert.deepEqual(tasks.map((t) => t.id), ['task-token-a']);
});

test('a Gmail draft opens with the whole text and never with the list snippet', async () => {
  const draft = {
    id: '18dddddd01', threadId: '18dddddd01', draftId: 'r-1', accountId: B, folder: 'drafts', read: true,
    subject: 's', body: '<p>começo</p>', bodyLoaded: false,
  } as unknown as Parameters<typeof bridge.loadFullDraft>[0];
  reset({ workspace_emails_v2: [draft] });
  const payload = {
    mimeType: 'text/html',
    headers: [{ name: 'To', value: 'x@y.com' }, { name: 'Bcc', value: 'oculto@y.com' }],
    body: { data: Buffer.from('<p>começo e o resto inteiro da mensagem</p>').toString('base64url') },
  };
  respond = ({ url }) =>
    url.includes('/threads/18dddddd01')
      ? { json: { id: '18dddddd01', messages: [{ id: '18dddddd01', labelIds: ['DRAFT'], snippet: 'começo', payload }] } }
      : { json: url.includes('/drafts?') ? { drafts: [{ id: 'r-1', message: { id: '18dddddd01' } }] } : {} };

  // A prévia da conversa marca o item como completo, mas perde o Cco e o código do rascunho.
  await bridge.getThreadDetails('18dddddd01', B);
  const previewed = (await bridge.getEmails())[0];
  assert.equal(previewed.bodyLoaded, true);
  assert.equal((await bridge.loadFullDraft(previewed)).bcc, 'oculto@y.com');
  assert.equal((await bridge.loadFullDraft(previewed)).draftId, 'r-1');
  // A lista também aprende o código, e a prévia seguinte não o apaga.
  assert.equal((await bridge.getEmails())[0].draftId, 'r-1');
  const { deduplicateAndGroupEmailsByThread } = await import('./mailLogic');
  const known = (await bridge.getEmails())[0];
  assert.equal(deduplicateAndGroupEmailsByThread([{ ...known, draftId: undefined }, known])[0].draftId, 'r-1');

  const full = await bridge.loadFullDraft(draft);
  assert.match(full.body || '', /o resto inteiro da mensagem/);
  assert.equal(full.to, 'x@y.com');
  assert.equal(full.bcc, 'oculto@y.com');
  assert.equal(full.draftId, 'r-1');
  assert.ok(calls.every((c) => c.method === 'GET' && c.token === 'token-b'));

  const gmail = respond;
  respond = (call) => (call.url.includes('/drafts?') ? { status: 500, json: {} } : gmail(call));
  await assert.rejects(bridge.loadFullDraft(draft), /não respondeu/);

  // Mensagem recebida na mesma conversa nunca entra no lugar do rascunho.
  respond = () => ({ json: { id: '18dddddd01', messages: [{ id: '18dddddd01', labelIds: ['INBOX'], payload }] } });
  await assert.rejects(bridge.loadFullDraft(draft), /não foi encontrado no Gmail/);
  dropTokenB();
  await assert.rejects(bridge.loadFullDraft(draft), new RegExp(`Reconecte a conta ${B}`));
});

test('discarding a draft never touches the rest of its conversation', async () => {
  const inThread = { sender: 'Rascunho', subject: 'Re: Proposta', body: '<p>oi</p>', time: '10:00', timestampMs: 1, folder: 'drafts', accountId: B, accountEmail: B, threadId: '18cccccc01', rawLabelIds: ['DRAFT'] };
  const copy = { ...inThread, id: 'draft_1', draftId: 'draft_1', localPendingSync: true };
  const synced = { ...inThread, id: '18dddddd02', draftId: undefined };
  reset({ workspace_emails_v2: [copy, synced] });
  let known = [{ id: 'r-2', message: { id: '18dddddd02' } }];
  respond = ({ url }) => ({ json: url.includes('/drafts?') ? { drafts: known } : {} });
  const changes = () => calls.filter((c) => c.method !== 'GET' && c.url.includes('/me/')).map((c) => `${c.method} ${c.url.split('/me/')[1]}`);
  type Draft = Parameters<typeof bridge.discardDraft>[0];

  assert.equal(await bridge.discardDraft(copy as unknown as Draft), true);
  assert.deepEqual(changes(), []);

  assert.equal(await bridge.discardDraft(synced as unknown as Draft), true);
  assert.deepEqual(changes(), ['DELETE drafts/r-2']);

  known = [];
  await assert.rejects(bridge.discardDraft(synced as unknown as Draft), /não foi encontrado/);
  assert.equal(changes().length, 1);
});

test('a draft that is not whole on this device opens as a copy', () => {
  const draft = { id: '18dddddd01', draftId: 'r-1', bodyLoaded: true } as Parameters<typeof draftOpensAsCopy>[0];
  const withFiles = { ...draft, hasAttachment: true, attachments: [{ name: 'a.pdf' }, { name: 'b.pdf' }] } as typeof draft;
  assert.equal(draftOpensAsCopy(draft, null), false);
  assert.equal(draftOpensAsCopy({ ...draft, draftId: undefined }, null), true);
  assert.equal(draftOpensAsCopy(withFiles, null), true);
  assert.equal(draftOpensAsCopy(withFiles, [{ name: 'a.pdf' }]), true);
  assert.equal(draftOpensAsCopy(withFiles, [{ name: 'a.pdf' }, { name: 'b.pdf' }]), false);
  const renamed = { ...withFiles, attachments: [{ name: 'Plano _final_ a\u00e7\u00e3o.pdf' }] } as typeof draft;
  assert.equal(draftOpensAsCopy(renamed, [{ name: 'Plano "final" ac\u0327a\u0303o.pdf' }]), false);
  assert.equal(draftFilesTooBig([{ file: { size: 3_750_000 } }]), draftFilesTooBig([{ data: 'a'.repeat(5_000_000) }]));
  assert.equal(draftFilesTooBig([{ file: { size: 3_750_001 } }]), true);
  const twins = { ...withFiles, attachments: [{ name: 'image.png' }, { name: 'image.png' }] } as typeof draft;
  assert.equal(draftOpensAsCopy(twins, [{ name: 'image.png' }]), true);
});

test('a copy synced to Gmail does not hide the original draft', async (t) => {
  const original = { id: '18dddddd03', draftId: 'r-3', threadId: '18dddddd03', folder: 'drafts', accountId: B, accountEmail: B, sender: 'Rascunho', subject: 'Proposta', body: '<p>oi</p>', time: '10:00', timestampMs: 1, rawLabelIds: ['DRAFT'] };
  reset({ workspace_emails_v2: [original] });
  respond = ({ method }) => ({ json: method === 'POST' ? { id: 'r-4', message: { id: '18eeeeee04', threadId: '18eeeeee04' } } : {} });
  await bridge.saveDraft('x@y.com', 'Proposta', '<p>oi, mudou</p>', [], {
    accountId: B,
    threadId: draftReplyThread(original as unknown as Parameters<typeof draftReplyThread>[0], true)?.threadId,
    silentLocal: true,
  });
  const realNow = Date.now;
  t.after(() => {
    Date.now = realNow;
  });
  Date.now = () => realNow() + 61_000;
  await (bridge as unknown as { flushPendingGmailQueue(a: string, t: string): Promise<boolean> }).flushPendingGmailQueue(B, 'token-b');
  assert.deepEqual((await bridge.getEmails()).map((e) => e.draftId).sort(), ['r-3', 'r-4']);
});

test('syncing keeps the known draft id, only for the same message while it is a draft', () => {
  const known = [{ id: 'm1', draftId: 'r-1' }] as Parameters<typeof keepKnownDraftIds>[1];
  const synced = [
    { id: 'm1', rawLabelIds: ['DRAFT'] },
    { id: 'm2', rawLabelIds: ['DRAFT'] },
  ] as typeof known;
  assert.deepEqual(keepKnownDraftIds(synced, known).map((e) => e.draftId), ['r-1', undefined]);
  assert.equal(keepKnownDraftIds([{ ...synced[0], rawLabelIds: ['SENT'] }], known)[0].draftId, undefined);
});

test('a draft being written goes to Gmail once, after the editor closes, with its attachments', async (t) => {
  reset({ workspace_emails_v2: [] });
  respond = ({ url, method }) =>
    method === 'POST' && url.includes('/drafts')
      ? { json: { id: `r-novo-${calls.length}`, message: { id: '18eeeeee01', threadId: '18eeeeee01' } } }
      : { json: {} };
  const flush = () =>
    (bridge as unknown as { flushPendingGmailQueue(a: string, t: string): Promise<boolean> }).flushPendingGmailQueue(
      B,
      'token-b',
    );
  const sent = () => calls.filter((c) => c.method === 'POST' && c.url.includes('/drafts'));
  const write = (body: string, draftId?: string) =>
    bridge.saveDraft('x@y.com', 'Proposta', body, [], { accountId: B, draftId, silentLocal: true });

  const localId = String((await write('<p>um</p>')).email.draftId);
  await saveOfflineFile({
    id: draftAttachmentsKey(localId),
    name: 'anexos',
    mimeType: 'application/json',
    content: JSON.stringify([{ name: 'contrato.txt', mimeType: 'text/plain', data: Buffer.from('oi').toString('base64') }]),
  });
  await flush();
  assert.equal(sent().length, 0, 'acabou de ser escrito');

  const realNow = Date.now;
  t.after(() => {
    Date.now = realNow;
    bridge.openDraftId = null;
  });
  Date.now = () => realNow() + 61_000;
  bridge.openDraftId = localId;
  await flush();
  assert.equal(sent().length, 0, 'aberto no editor');
  Date.now = realNow;
  await write('<p>um e dois</p>', localId);

  bridge.openDraftId = null;
  Date.now = () => realNow() + 61_000;
  await flush();
  await flush();
  assert.equal(sent().length, 1);
  const raw = Buffer.from(JSON.parse(sent()[0].body).message.raw, 'base64url').toString('utf8');
  assert.match(raw, /contrato\.txt/);

  const [saved] = await bridge.getEmails();
  assert.equal(saved.localPendingSync, false);
  assert.equal(saved.hasAttachment, true);
  assert.equal(await getOfflineFile(draftAttachmentsKey(localId)), null);
  assert.ok(await getOfflineFile(draftAttachmentsKey(String(saved.draftId))));
});
