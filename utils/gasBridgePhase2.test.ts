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
let confirms: string[] = [];
registerWorkspaceConfirmHandler(async (req) => {
  confirms.push(req.description || '');
  return true;
});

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
  confirms = [];
  respond = () => ({ json: {} });
  firebase.setAccountTokenForTests(B, 'token-b');
  for (const [key, value] of Object.entries(data)) {
    storage.set(key, JSON.stringify(value));
    (bridge as unknown as { storeCache: Map<string, unknown> }).storeCache.delete(key);
  }
}

const stored = <T>(key: string): T => JSON.parse(storage.get(key) || 'null') as T;
const inDays = (days: number, hour = 10) => {
  const d = new Date(Date.now() + days * 86400000);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
};
const meeting = (account: string) => ({
  id: 'shared1',
  title: 'Reunião',
  start: inDays(2),
  end: inDays(2, 11),
  calendarId: `${account}::primary`,
  rawCalendarId: 'primary',
  accountId: account,
  accountEmail: account,
  guests: [
    { email: A, responseStatus: 'needsAction' as const },
    { email: B, responseStatus: 'needsAction' as const },
  ],
});
const googleGuests = [
  { email: A, responseStatus: 'accepted', optional: true },
  { email: B, responseStatus: 'tentative' },
];
const writes = () => calls.filter((c) => c.method !== 'GET');

test('the same event id in two accounts: update, rsvp and delete use the chosen account', async () => {
  reset({ workspace_events_v2: [meeting(A), meeting(B)] });
  respond = ({ url, method }) =>
    method === 'GET' && url.includes('/events/shared1') ? { json: { id: 'shared1', attendees: googleGuests } } : { json: {} };

  await bridge.updateCalendarEvent({ id: 'shared1', accountId: B, title: 'Novo título', guests: meeting(B).guests });
  assert.ok(writes().length === 1 && writes()[0].token === 'token-b');
  // Same guest list: PATCH must not resend it and drop statuses or the optional flag.
  assert.equal(JSON.parse(writes()[0].body).attendees, undefined);
  assert.match(confirms[0], /convites/);
  let events = stored<Array<{ accountId: string; title: string }>>('workspace_events_v2');
  assert.equal(events.find((e) => e.accountId === A)!.title, 'Reunião');
  assert.equal(events.find((e) => e.accountId === B)!.title, 'Novo título');

  calls = [];
  await bridge.rsvpEvent('shared1', 'accepted', { accountId: B });
  assert.deepEqual(writes().map((c) => c.token), ['token-b']);
  assert.equal(JSON.parse(writes()[0].body).attendees[0].optional, true);

  calls = [];
  await bridge.rsvpEvent('shared1', 'declined', { allAccounts: true });
  assert.deepEqual(writes().map((c) => c.token).sort(), ['token-a', 'token-b']);

  calls = [];
  await bridge.deleteCalendarEvent('shared1', 'primary', { accountId: B });
  assert.deepEqual(writes().map((c) => [c.method, c.token]), [['DELETE', 'token-b']]);
  events = stored('workspace_events_v2');
  assert.deepEqual(events.map((e) => e.accountId), [A]);
});

test("scope 'all' patches the series without taking the occurrence's date", async () => {
  const occurrence = { ...meeting(A), id: 'serie_2', recurringEventId: 'serie', guests: [] };
  reset({ workspace_events_v2: [occurrence] });
  respond = ({ url, method }) =>
    method === 'GET' && url.endsWith('/events/serie')
      ? { json: { id: 'serie', summary: 'Semanal', start: { dateTime: inDays(-20) }, end: { dateTime: inDays(-20, 11) } } }
      : { json: {} };

  await bridge.updateCalendarEvent({ id: 'serie_2', accountId: A, title: 'Outro', guests: [] }, { scope: 'all' });
  const patch = writes()[0];
  assert.ok(patch.url.endsWith('/events/serie'));
  // Only the title changed: neither the occurrence's date nor any date is sent.
  assert.deepEqual(JSON.parse(patch.body), { summary: 'Outro' });
  assert.equal(confirms.length, 0);
});

test('a far period loads on demand, stays out of storage and survives the next sync', async () => {
  reset({ workspace_events_v2: [], workspace_calendars_v2: [] });
  const far = inDays(200);
  respond = ({ url, token }) => {
    const who = token === 'token-a' ? 'a' : 'b';
    if (url.includes('/calendarList')) return { json: { items: [{ id: `${who}@cal`, primary: true, accessRole: 'owner' }] } };
    if (!url.includes('/events?')) return { json: {} };
    const isFar = Date.parse(new URL(url).searchParams.get('timeMin')!) > Date.now() + 100 * 86400000;
    const id = `${isFar ? 'far' : 'near'}-${who}`;
    const at = isFar ? far : inDays(1);
    return { json: { items: [{ id, start: { dateTime: at }, end: { dateTime: at } }] } };
  };

  await bridge.syncCalendarNow();
  const loaded = await bridge.ensureCalendarRange(inDays(195), inDays(205));
  assert.deepEqual(loaded.map((e) => e.id).sort(), ['far-a', 'far-b']);
  calls = [];
  await bridge.ensureCalendarRange(inDays(196), inDays(204));
  assert.equal(calls.length, 0);

  const { events } = await bridge.syncCalendarNow();
  assert.deepEqual(events.map((e) => e.id).sort(), ['far-a', 'far-b', 'near-a', 'near-b']);
  assert.deepEqual(stored<Array<{ id: string }>>('workspace_events_v2').map((e) => e.id).sort(), ['near-a', 'near-b']);
});

test('free/busy merges accounts and reports unreadable agendas as unknown', async () => {
  reset();
  const busy = { start: inDays(2, 13), end: inDays(2, 14) };
  respond = () => ({
    json: { calendars: { 'guest@x.com': { busy: [busy] }, 'hidden@x.com': { errors: [{ reason: 'notFound' }] } } },
  });
  const res = await bridge.checkFreeBusy(inDays(2, 0), inDays(2, 23), ['guest@x.com', 'hidden@x.com']);
  assert.deepEqual(res.busyByEmail['guest@x.com'], [busy]);
  assert.equal(res.busyByEmail['hidden@x.com'], undefined);
  assert.deepEqual(res.unknown, ['hidden@x.com']);
});

let lastActive = inDays(-1);
let ownReaction = false;
function chatGoogle({ url, method, token }: Call): { status?: number; json?: unknown } {
  const who = token === 'token-a' ? '111' : '333';
  if (url.includes('/userinfo')) return { json: { sub: who } };
  if (url.includes('people:batchGet')) {
    return { json: { responses: [{ requestedResourceName: 'people/222', person: { names: [{ displayName: 'Caio' }] } }] } };
  }
  if (url.includes('/v1/spaces?')) {
    return { json: { spaces: [{ name: 'spaces/S1', displayName: 'Time', spaceType: 'SPACE', lastActiveTime: lastActive }] } };
  }
  if (url.includes('/reactions')) {
    if (method === 'GET') return { json: { reactions: ownReaction ? [{ name: 'spaces/S1/messages/m1/reactions/r1' }] : [] } };
    ownReaction = method === 'POST';
    return { json: {} };
  }
  if (url.includes('/messages?')) {
    const at = (min: number) => new Date(Date.parse(inDays(-1)) + min * 60000).toISOString();
    return {
      json: {
        messages: [
          { name: 'spaces/S1/messages/m1', text: 'oi', createTime: at(0), sender: { name: `users/${who}` } },
          { name: 'spaces/S1/messages/m2', text: 'olá', createTime: at(1), sender: { name: 'users/222' } },
          { name: 'spaces/S1/messages/m3', text: '?', createTime: at(2), sender: { name: 'users/999' } },
        ],
      },
    };
  }
  if (method === 'POST') return { json: { name: 'spaces/S1/messages/m4', text: 'feito', createTime: inDays(0), sender: { name: `users/${who}` } } };
  return { json: {} };
}

test('chat: identity by user id, incremental polls, reaction removal and sending without a dialog', async () => {
  reset({ workspace_chat_spaces_v1: [], workspace_chat_messages_v1: {} });
  respond = chatGoogle;
  const spaceId = `${A}::spaces/S1`;

  const first = await bridge.syncChatNow();
  const messages = first.messagesBySpace[spaceId];
  assert.deepEqual(messages.map((m) => m.isFromMe), [true, false, false]);
  assert.deepEqual(messages.map((m) => m.senderName).slice(1), ['Caio', 'Pessoa sem nome visível']);
  assert.equal(bridge.getSpaceIdentities(spaceId).length, 2);

  calls = [];
  await bridge.syncChatNow();
  assert.equal(calls.filter((c) => c.url.includes('/messages') || c.url.includes('/members')).length, 0);

  lastActive = inDays(0);
  calls = [];
  await bridge.syncChatNow(A);
  assert.ok(calls.some((c) => new URL(c.url).searchParams.get('filter')?.startsWith('createTime > ')));

  let list = await bridge.toggleChatReaction(spaceId, 'spaces/S1/messages/m1', '👍');
  assert.deepEqual(list.find((m) => m.id.endsWith('m1'))!.myReactions, ['👍']);
  calls = [];
  list = await bridge.toggleChatReaction(spaceId, 'spaces/S1/messages/m1', '👍');
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/reactions/r1') && c.token === 'token-a'));
  assert.equal(list.find((m) => m.id.endsWith('m1'))!.reactions?.length || 0, 0);

  const sent = await bridge.sendChatMessage(spaceId, 'feito');
  assert.equal(sent.success, true);
  assert.equal(confirms.length, 0);
});

test('a @gmail.com account is asked to Google, and a network failure is not a disconnection', async () => {
  // accountsStore only persists in a browser.
  Object.defineProperty(globalThis, 'window', { configurable: true, value: globalThis });
  const gmail = 'carla@gmail.com';
  accountsStore.saveStoredAccounts(
    accountsStore.upsertAccountRecord(accountsStore.loadStoredAccounts(), {
      provider: 'google',
      identifier: gmail,
      email: gmail,
      name: 'carla',
      capabilities: ['chat'],
    }),
  );
  firebase.setAccountTokenForTests(gmail, 'token-c');
  reset();
  respond = () => ({ json: {} });
  let meta = (await bridge.syncChatNow(gmail)).meta;
  assert.ok(calls.some((c) => c.token === 'token-c' && c.url.includes('/v1/spaces?')));
  assert.equal(meta.accountDiagnostics.find((d) => d.accountId === gmail)!.status, 'connected');

  respond = () => ({ status: 403, json: { error: { message: 'Google Chat API is not supported for consumer accounts.' } } });
  meta = (await bridge.syncChatNow(gmail)).meta;
  const refused = meta.accountDiagnostics.find((d) => d.accountId === gmail)!;
  assert.equal(refused.status, 'consumer_account_unsupported');
  assert.match(refused.message!, /consumer accounts/);

  respond = () => {
    throw new TypeError('fetch failed');
  };
  meta = (await bridge.syncChatNow(gmail)).meta;
  assert.equal(meta.accountDiagnostics.find((d) => d.accountId === gmail)!.status, 'network_error');
  delete (globalThis as { window?: unknown }).window;
  firebase.setAccountTokenForTests(gmail, 'expired', -1000);
});

test('the own Chat id comes from the e-mail alias, and an unproven sub is not trusted', async () => {
  reset({ workspace_chat_spaces_v1: [], workspace_chat_messages_v1: {} });
  const dora = 'dora@empresa.com';
  firebase.setAccountTokenForTests(dora, 'token-d');
  let memberKnown = false;
  respond = ({ url }) => {
    if (url.includes('/userinfo')) return { json: { sub: 'wrong' } };
    if (url.includes('/members/')) return memberKnown ? { json: { member: { name: 'users/555' } } } : { status: 404 };
    if (url.includes('/v1/spaces?')) {
      return { json: { spaces: [{ name: 'spaces/D', displayName: 'D', lastActiveTime: inDays(memberKnown ? 0 : -1) }] } };
    }
    if (url.includes('/messages?')) {
      return { json: { messages: [{ name: 'spaces/D/messages/1', text: 'x', createTime: inDays(-1), sender: { name: 'users/555', displayName: 'Outro nome' } }] } };
    }
    return { json: {} };
  };
  const spaceId = `${dora}::spaces/D`;
  const first = await bridge.syncChatNow(dora);
  assert.equal(first.messagesBySpace[spaceId][0].isFromMe, false);
  const internals = bridge as unknown as { chatUserIds: Map<string, string>; chatIdentityRetryAt: Map<string, number> };
  assert.equal(internals.chatUserIds.get(dora), undefined);

  memberKnown = true;
  internals.chatIdentityRetryAt.clear();
  const second = await bridge.syncChatNow(dora);
  assert.ok(calls.some((c) => c.url.endsWith(`/members/${encodeURIComponent(dora)}`)));
  assert.equal(second.messagesBySpace[spaceId][0].isFromMe, true);
  firebase.setAccountTokenForTests(dora, 'expired', -1000);
});

test('moving to another account creates, then deletes, and says so when a step fails', async () => {
  const source = { ...meeting(A), id: 'mv', guests: [] };
  const run = async (createStatus: number, deleteStatus: number) => {
    reset({ workspace_events_v2: [source] });
    respond = ({ method }) =>
      method === 'POST'
        ? { status: createStatus, json: { id: 'copy', start: { dateTime: source.start }, end: { dateTime: source.end } } }
        : { status: method === 'DELETE' ? deleteStatus : 200 };
    return bridge.moveEvent(source, { accountId: B, calendarId: 'primary' });
  };
  const ids = () => stored<Array<{ id: string; accountId: string }>>('workspace_events_v2').map((e) => `${e.accountId}/${e.id}`).sort();

  await run(200, 200);
  assert.deepEqual(writes().map((c) => [c.method, c.token]), [['POST', 'token-b'], ['DELETE', 'token-a']]);
  assert.deepEqual(ids(), [`${B}/copy`]);

  await assert.rejects(() => run(500, 200));
  assert.deepEqual(writes().map((c) => c.method), ['POST']);
  assert.deepEqual(ids(), [`${A}/mv`]);

  await assert.rejects(() => run(200, 500), /original continua/);
  assert.deepEqual(ids(), [`${A}/mv`, `${B}/copy`]);
});

test('adding people reports who failed', async () => {
  reset();
  respond = ({ body }) => (body.includes('nao@x.com') ? { status: 403, json: { error: { message: 'negado' } } } : { json: {} });
  const res = await bridge.addChatMembers(`${A}::spaces/S1`, ['sim@x.com', 'nao@x.com']);
  assert.deepEqual(res.added, ['sim@x.com']);
  assert.deepEqual(res.failed.map((f) => f.email), ['nao@x.com']);
});

test('meeting suggestions avoid the busy time of every own account and honour hours and weekends', async () => {
  reset();
  const day = new Date(Date.now() + 7 * 86400000);
  while (day.getDay() !== 6) day.setDate(day.getDate() + 1);
  const at = (hour: number) => new Date(new Date(day).setHours(hour, 0, 0, 0)).toISOString();
  respond = ({ token }) => ({
    json: {
      calendars:
        token === 'token-a'
          ? { [A]: { busy: [{ start: at(9), end: at(10) }] }, [B]: { errors: [{}] } }
          : { [B]: { busy: [{ start: at(10), end: at(11) }] } },
    },
  });
  const input = { emails: [], durationMin: 60, fromIso: at(0), toIso: at(23), workHours: { start: 9, end: 12 } };
  assert.deepEqual((await bridge.suggestMeetingTimes(input)).slots, []);
  const res = await bridge.suggestMeetingTimes({ ...input, includeWeekends: true });
  assert.deepEqual(res.slots, [{ start: at(11), end: at(12) }]);
  assert.deepEqual(res.unknown, []);
});

test('a calendar range that fails for one account is reported', async () => {
  reset({ workspace_events_v2: [], workspace_calendars_v2: [] });
  respond = ({ token }) => (token === 'token-b' ? { status: 500 } : { json: { items: [] } });
  await bridge.ensureCalendarRange(inDays(300), inDays(310));
  assert.deepEqual(bridge.getCalendarSyncMeta().rangeErrors.map((e) => e.accountId), [B]);
});

test('a chat retry after a timeout repeats the same requestId', async () => {
  const spaceId = `${A}::spaces/RQ`;
  reset({
    workspace_chat_spaces_v1: [
      { id: spaceId, spaceName: 'spaces/RQ', displayName: 'RQ', spaceType: 'SPACE', accountId: A, accountEmail: A, accountColor: '#000000', lastMessageTimeMs: 1, unreadCount: 0 },
    ],
    workspace_chat_messages_v1: {},
  });
  const posts = () => calls.filter((c) => c.method === 'POST' && c.url.includes('/messages'));
  respond = () => {
    throw new DOMException('timeout', 'TimeoutError');
  };
  await assert.rejects(bridge.sendChatMessage(spaceId, 'oi', { requestId: 'gos-1' }));
  respond = () => ({ json: { name: 'spaces/RQ/messages/1', text: 'oi', createTime: new Date().toISOString() } });
  await bridge.sendChatMessage(spaceId, 'oi', { requestId: 'gos-1' });
  assert.deepEqual(
    posts().map((c) => new URL(c.url).searchParams.get('requestId')),
    ['gos-1', 'gos-1'],
  );
});

test('unsent chat text is cleared with its account and on sign-out', async () => {
  storage.set(`workspace_chat_drafts_v1::${B}`, '{}');
  storage.set(`workspace_chat_drafts_v1::${A}`, '{}');
  const saved = accountsStore.loadStoredAccounts();
  await bridge.disconnectAccount(B);
  assert.equal(storage.has(`workspace_chat_drafts_v1::${B}`), false);
  assert.equal(storage.has(`workspace_chat_drafts_v1::${A}`), true);
  Object.assign(globalThis, { window: globalThis });
  try {
    bridge.clearWorkspaceSessionData();
  } finally {
    delete (globalThis as { window?: unknown }).window;
  }
  assert.equal(storage.has(`workspace_chat_drafts_v1::${A}`), false);
  accountsStore.saveStoredAccounts(saved);
});

const internals = bridge as unknown as {
  farCalendarEvents: unknown[];
  chatBackoffUntil: Map<string, number>;
  chatReadStateCheckedAt: Map<string, number>;
};
const cachedEvents = () => stored<Array<{ id: string; accountId: string; title: string }>>('workspace_events_v2');
const occurrences = [1, 8].map((day, i) => ({
  id: `ser_${i + 1}`,
  recurringEventId: 'ser',
  summary: 'Semanal',
  start: { dateTime: inDays(day) },
  end: { dateTime: inDays(day, 11) },
}));
const master = () => ({
  ...meeting(A),
  id: 'ser',
  guests: [],
  recurrence: ['RRULE:FREQ=WEEKLY'],
  start: occurrences[0].start.dateTime,
  end: occurrences[0].end.dateTime,
});

test('creating a repeating event caches its occurrences, never the series as one event', async () => {
  reset({ workspace_events_v2: [] });
  respond = ({ url, method }) => {
    if (url.includes('/events/ser/instances')) return { json: { items: occurrences } };
    if (method === 'POST') {
      return { json: { id: 'ser', recurrence: ['RRULE:FREQ=WEEKLY'], start: occurrences[0].start, end: occurrences[0].end } };
    }
    return { json: {} };
  };
  const { id: _id, ...draft } = master();
  await bridge.createCalendarEvent({ ...draft, id: undefined });
  assert.deepEqual(cachedEvents().map((e) => e.id).sort(), ['ser_1', 'ser_2']);
  assert.ok(JSON.parse(writes()[0].body).start.timeZone);
});

test('a series held as one event respects the scope on delete and survives a move', async () => {
  reset({ workspace_events_v2: [master()] });
  respond = ({ url }) => (url.includes('/events/ser/instances') ? { json: { items: occurrences.slice(0, 1) } } : { json: {} });
  await bridge.deleteCalendarEvent('ser', 'primary', { accountId: A });
  assert.ok(writes()[0].url.endsWith('/events/ser_1'));

  reset({ workspace_events_v2: [master()] });
  respond = ({ url, method }) => {
    if (method === 'GET' && url.endsWith('/events/ser')) {
      return { json: { id: 'ser', recurrence: ['RRULE:FREQ=WEEKLY'], start: occurrences[0].start, end: occurrences[0].end } };
    }
    return method === 'POST' ? { json: { id: 'new', start: occurrences[0].start, end: occurrences[0].end } } : { json: {} };
  };
  await bridge.moveEvent(master(), { accountId: B, calendarId: 'primary' });
  assert.deepEqual(JSON.parse(writes()[0].body).recurrence, ['RRULE:FREQ=WEEKLY']);
});

test('a stale far copy never wins over what the sync just fetched', async () => {
  reset({ workspace_events_v2: [], workspace_calendars_v2: [] });
  const stale = { ...meeting(A), title: 'velho', guests: [] };
  internals.farCalendarEvents = [stale, { ...stale, id: 'gone' }];
  respond = ({ url, token }) => {
    if (url.includes('/calendarList')) return { json: { items: [{ id: 'p', primary: true, accessRole: 'owner' }] } };
    if (url.includes('/events?') && token === 'token-a') {
      return { json: { items: [{ id: 'shared1', summary: 'novo', start: { dateTime: stale.start }, end: { dateTime: stale.end } }] } };
    }
    return { json: { items: [] } };
  };
  const { events } = await bridge.syncCalendarNow(A);
  assert.deepEqual(events.filter((e) => e.accountId === A).map((e) => [e.id, e.title]), [['shared1', 'novo']]);
});

test("rsvp with scope 'all' answers on the series and refreshes its occurrences", async () => {
  const occurrence = { ...meeting(A), id: 'ser_1', recurringEventId: 'ser' };
  reset({ workspace_events_v2: [occurrence] });
  respond = ({ url, method }) => {
    if (url.includes('/instances')) {
      return { json: { items: [{ ...occurrences[0], attendees: [{ email: A, responseStatus: 'accepted' }] }] } };
    }
    return method === 'GET' ? { json: { id: 'ser', attendees: googleGuests } } : { json: {} };
  };
  await bridge.rsvpEvent('ser_1', 'accepted', { accountId: A, scope: 'all' });
  assert.ok(writes()[0].url.endsWith('/events/ser'));
  assert.ok(calls.some((c) => c.url.includes('/events/ser/instances')));
});

test('moving a whole series to another weekday rewrites its rule, or refuses when it has several days', async () => {
  const start = '2026-12-08T13:00:00.000Z';
  const occurrence = { ...meeting(A), id: 'ser_1', recurringEventId: 'ser', guests: [], start, end: '2026-12-08T14:00:00.000Z' };
  const series = (rule: string) => ({
    json: { id: 'ser', recurrence: [rule], start: { dateTime: start, timeZone: 'UTC' }, end: { dateTime: occurrence.end } },
  });
  const moveToWednesday = () =>
    bridge.updateCalendarEvent(
      { id: 'ser_1', accountId: A, start: '2026-12-09T13:00:00.000Z', end: '2026-12-09T14:00:00.000Z' },
      { scope: 'all' },
    );

  reset({ workspace_events_v2: [occurrence] });
  respond = ({ url, method }) =>
    method === 'GET' && url.endsWith('/events/ser') ? series('RRULE:FREQ=MONTHLY;BYDAY=2TU') : { json: {} };
  await moveToWednesday();
  assert.deepEqual(JSON.parse(writes()[0].body).recurrence, ['RRULE:FREQ=MONTHLY;BYDAY=2WE']);

  reset({ workspace_events_v2: [occurrence] });
  respond = ({ url }) => (url.endsWith('/events/ser') ? series('RRULE:FREQ=WEEKLY;BYDAY=TU,TH') : { json: {} });
  await assert.rejects(moveToWednesday, /vários dias/);
  assert.equal(writes().length, 0);
});

test('only changed fields are sent: a new colour goes through and other reminders stay', async () => {
  const event = { ...meeting(A), guests: [], color: '#33B679', colorId: '2', notificationMinutes: 30 };
  reset({ workspace_events_v2: [event] });
  await bridge.updateCalendarEvent({ ...event, color: '#D50000' });
  assert.deepEqual(JSON.parse(writes()[0].body), { colorId: '11' });

  reset({ workspace_events_v2: [event] });
  const reminders = { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }, { method: 'email', minutes: 1440 }] };
  respond = ({ method }) => (method === 'GET' ? { json: { id: 'shared1', reminders } } : { json: {} });
  await bridge.updateCalendarEvent({ ...event, notificationMinutes: 10 });
  assert.deepEqual(JSON.parse(writes()[0].body).reminders.overrides, [
    { method: 'popup', minutes: 10 },
    { method: 'email', minutes: 1440 },
  ]);

  reset({ workspace_events_v2: [{ ...event, notificationMinutes: undefined }] });
  respond = ({ method }) => (method === 'GET' ? { json: { id: 'shared1' } } : { json: {} });
  await bridge.updateCalendarEvent({ ...event, notificationMinutes: 15 });
  assert.deepEqual(JSON.parse(writes()[0].body).reminders.overrides, [{ method: 'popup', minutes: 15 }]);
});

const chatSpaces = (count: number, activity: string) =>
  Array.from({ length: count }, (_, i) => ({ name: `spaces/Q${i}`, displayName: `Q${i}`, lastActiveTime: activity }));

test('a full chat sync reads from where the cache stopped', async () => {
  reset({ workspace_chat_spaces_v1: [], workspace_chat_messages_v1: {} });
  const activity = inDays(-2);
  respond = ({ url }) => {
    if (url.includes('/v1/spaces?')) return { json: { spaces: chatSpaces(1, activity) } };
    if (url.includes('/messages?')) return { json: { messages: [{ name: 'spaces/Q0/messages/1', createTime: activity }] } };
    return { json: {} };
  };
  await bridge.syncChatNow(A);
  calls = [];
  await bridge.syncChatNow(A, { full: true });
  const request = calls.find((c) => c.url.includes('/messages?'))!;
  assert.match(new URL(request.url).searchParams.get('filter') || '', /^createTime > /);
});

test('read states rotate, at most 10 a cycle, and a 429 backs the account off', async () => {
  reset({ workspace_chat_spaces_v1: [], workspace_chat_messages_v1: {} });
  internals.chatReadStateCheckedAt.clear();
  internals.chatBackoffUntil.clear();
  const activity = inDays(-2);
  let limited = false;
  respond = ({ url }) => {
    if (url.includes('/v1/spaces?')) return { json: { spaces: chatSpaces(30, activity) } };
    if (url.includes('spaceReadState')) return limited ? { status: 429 } : { json: { lastReadTime: inDays(-3) } };
    return { json: {} };
  };
  const reads = () => calls.filter((c) => c.url.includes('spaceReadState')).map((c) => c.url);
  await bridge.syncChatNow(A);
  const first = reads();
  calls = [];
  await bridge.syncChatNow(A);
  assert.equal(first.length, 10);
  assert.equal(reads().length, 10);
  assert.ok(reads().every((url) => !first.includes(url)));

  limited = true;
  await bridge.syncChatNow(A);
  calls = [];
  await bridge.syncChatNow(A);
  assert.equal(calls.length, 0);
  internals.chatBackoffUntil.clear();
});

test('when storage is full the newest messages are still saved', async () => {
  reset({ workspace_chat_spaces_v1: [], workspace_chat_messages_v1: {} });
  const activity = inDays(-2);
  respond = ({ url }) => {
    if (url.includes('/v1/spaces?')) return { json: { spaces: chatSpaces(1, activity) } };
    if (url.includes('/messages?')) {
      return {
        json: {
          messages: Array.from({ length: 30 }, (_, i) => ({
            name: `spaces/Q0/messages/${i}`,
            text: 'x'.repeat(200),
            createTime: new Date(Date.parse(activity) - i * 1000).toISOString(),
          })),
        },
      };
    }
    return { json: {} };
  };
  const setItem = localStorage.setItem;
  localStorage.setItem = (key: string, value: string) => {
    if (key === 'workspace_chat_messages_v1' && value.length > 5000) throw new Error('QuotaExceededError');
    setItem(key, value);
  };
  try {
    await bridge.syncChatNow(A);
  } finally {
    localStorage.setItem = setItem;
  }
  const saved = stored<Record<string, unknown[]>>('workspace_chat_messages_v1')[`${A}::spaces/Q0`];
  assert.equal(saved.length, 5);
});

test('messages arriving after the account was removed are not written', async () => {
  reset({ workspace_chat_messages_v1: {} });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: globalThis });
  respond = ({ url }) => {
    if (!url.includes('/messages?')) return { json: {} };
    accountsStore.markAccountRemoved(B);
    return { json: { messages: [{ name: 'spaces/Z/messages/1', createTime: inDays(-1) }] } };
  };
  try {
    await bridge.getChatMessages(`${B}::spaces/Z`);
    assert.deepEqual(stored('workspace_chat_messages_v1'), {});
  } finally {
    accountsStore.unmarkAccountRemoved(B);
    delete (globalThis as { window?: unknown }).window;
  }
});

test('marking everything read reverts and reports what Google refused', async () => {
  const space = (name: string) => ({
    id: `${A}::spaces/${name}`,
    spaceName: `spaces/${name}`,
    accountId: A,
    accountEmail: A,
    displayName: name,
    unreadCount: 3,
    lastMessageTimeMs: Date.now(),
  });
  reset({ workspace_chat_spaces_v1: [space('ok'), space('no')] });
  respond = ({ url }) => (url.includes('spaces/no/') ? { status: 500 } : { json: {} });
  await assert.rejects(() => bridge.markAllChatSpacesRead(A), /1 de 2/);
  const after = await bridge.getChatSpaces();
  assert.deepEqual(after.map((s) => [s.displayName, s.unreadCount]).sort(), [['no', 3], ['ok', 0]]);
});
