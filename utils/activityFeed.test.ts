import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_NOTIFICATION_PREFS,
  EMPTY_NOTIFICATIONS,
  alertText,
  buildActivityFeed,
  countBadges,
  filterFeed,
  groupFeed,
  ingestNotifications,
  resolveNotifications,
  isSilentTime,
  nextSyncDelay,
  pickDueChannel,
  pickBackgroundChannel,
  pruneNotifications,
  resolveAccountFilter,
  buildFeedReply,
  HIDDEN_SYNC_INTERVAL,
  type FeedItem,
} from './activityFeed';
import type { CalendarEvent, ChatSpace, EmailItem, TaskItem } from './GASBridge';

const now = new Date(2026, 11, 23, 12, 0, 0);
const at = (h: number) => new Date(now.getTime() + h * 3600_000).toISOString();
const accounts = [
  { id: 'a@x.com', email: 'a@x.com' },
  { id: 'b@y.com', email: 'b@y.com' },
];

const mail = (over: Partial<EmailItem>): EmailItem =>
  ({ id: 'm1', sender: 'Ana', senderInit: 'AN', subject: 'Oi', preview: '', time: '', folder: 'inbox', read: false, accountId: 'a@x.com', timestampMs: now.getTime() - 1000, ...over }) as EmailItem;

const event = (over: Partial<CalendarEvent>): CalendarEvent => ({
  id: 'e1',
  title: 'Reunião',
  start: at(1),
  end: at(2),
  calendarId: 'a@x.com::primary',
  accountId: 'a@x.com',
  accountEmail: 'a@x.com',
  ...over,
});

const sources = {
  emails: [mail({}), mail({ id: 'read', read: true }), mail({ id: 'spam', folder: 'spam' })],
  chatSpaces: [
    { id: 'b@y.com::spaces/1', spaceName: 'spaces/1', displayName: 'Time', accountId: 'b@y.com', accountEmail: 'b@y.com', unreadCount: 2, lastMessageTimeMs: now.getTime() - 30 * 3600_000 } as ChatSpace,
  ],
  events: [
    event({}),
    event({
      id: 'inv',
      title: 'Planejamento',
      start: at(72),
      end: at(73),
      guests: [
        { email: 'a@x.com', responseStatus: 'needsAction' },
        { email: 'B@y.com', responseStatus: 'needsAction' },
        { email: 'c@z.com', responseStatus: 'needsAction' },
      ],
    }),
    event({ id: 'inv', title: 'Planejamento', start: at(72), end: at(73), accountId: 'b@y.com', accountEmail: 'b@y.com', calendarId: 'b@y.com::primary', guests: [{ email: 'B@y.com', responseStatus: 'needsAction' }] }),
    event({ id: 'past', title: 'Passado', start: at(-3), end: at(-2) }),
    event({ id: 'far', title: 'Longe', start: at(100), end: at(101) }),
  ],
  tasks: [
    { id: 't1', title: 'Pagar', completed: false, date: '2026-12-22', accountId: 'a@x.com' },
    { id: 't2', title: 'Depois', completed: false, date: '2026-12-30', accountId: 'a@x.com' },
    { id: 'p', title: 'Pai', completed: false, subtasks: [{ id: 's', title: 'Sub', completed: false, date: '2026-12-23' }] },
  ] as TaskItem[],
};

test('feed merges only what needs attention', () => {
  const feed = buildActivityFeed(sources, accounts, now);
  assert.deepEqual(
    feed.map((i) => `${i.kind}:${i.refId}`).sort(),
    ['chat:b@y.com::spaces/1', 'event:e1', 'invite:inv', 'mail:m1', 'task:s', 'task:t1'],
  );
  assert.deepEqual(feed.find((i) => i.kind === 'invite')!.accountIds, ['a@x.com', 'b@y.com']);
});

test('copies of one invitation in two accounts become one item', () => {
  const copy = (acc: string) =>
    event({ id: `inv-${acc}`, iCalUID: 'uid', start: at(72), end: at(73), accountId: acc, accountEmail: acc, calendarId: `${acc}::primary`, guests: [{ email: acc, responseStatus: 'needsAction' }] });
  const feed = buildActivityFeed({ events: [copy('a@x.com'), copy('b@y.com')] }, accounts, now);
  assert.equal(feed.length, 1);
  assert.deepEqual(feed[0].accountIds, ['a@x.com', 'b@y.com']);
});

test('copies with different event ids keep the id of each account', () => {
  const copy = (acc: string, id: string) =>
    event({ id, iCalUID: 'same', start: at(72), end: at(73), accountId: acc, accountEmail: acc, calendarId: `${acc}::primary`, guests: [{ email: acc, responseStatus: 'needsAction' }] });
  const feed = buildActivityFeed({ events: [copy('a@x.com', 'one'), copy('b@y.com', 'two')] }, accounts, now);
  assert.equal(feed.length, 1);
  assert.deepEqual(feed[0].copies, [{ accountId: 'a@x.com', refId: 'one' }, { accountId: 'b@y.com', refId: 'two' }]);
});

test('a muted conversation is left out, also in the other account that sees it', () => {
  const space = (id: string, accountId: string) => ({ id, spaceName: 'spaces/COM', displayName: 'Time', unreadCount: 2, accountId, lastMessageTimeMs: 1 }) as never;
  const sources = { chatSpaces: [space('one', 'a@x.com'), space('two', 'b@y.com')] };
  assert.equal(buildActivityFeed(sources, accounts, now).length, 2);
  assert.equal(buildActivityFeed({ ...sources, mutedChatIds: new Set(['one']) }, accounts, now).length, 0);
});

test('filters by account and kind and groups in order', () => {
  const feed = buildActivityFeed(sources, accounts, now);
  assert.deepEqual(
    filterFeed(feed, { scope: new Set(['b@y.com']) }).map((i) => i.kind).sort(),
    ['chat', 'invite'],
  );
  assert.equal(filterFeed(feed, { kinds: new Set(['mail']) }).length, 1);
  assert.equal(filterFeed(feed, { query: 'reuniao' }).length, 1);
  assert.deepEqual(groupFeed(feed, now).map((g) => g.id), ['invites', 'next', 'today', 'yesterday']);
});

test('badges count invitations for each invited account', () => {
  const badges = countBadges(buildActivityFeed(sources, accounts, now));
  assert.deepEqual(badges.apps, { mail: 1, chat: 1, calendar: 1, tasks: 2, unified: 3 });
  assert.deepEqual(badges.byAccount, { 'a@x.com': 2, 'b@y.com': 2 });
});

test('first sync is silent, new items alert once, also after reload', () => {
  const feed = buildActivityFeed(sources, accounts, now);
  const ids = accounts.map((a) => a.id);
  const ready = new Set(['a@x.com', 'b@y.com', ''].flatMap((id) => ['mail', 'chat', 'calendar', 'tasks'].map((c) => `${id}:${c}`)));
  const cold = ingestNotifications(EMPTY_NOTIFICATIONS, feed, ids, new Set(), now.getTime());
  assert.equal(cold.fresh.length, 0);
  assert.equal(cold.state.seen.length, 0);
  const first = ingestNotifications(cold.state, feed, ids, ready, now.getTime());
  assert.equal(first.fresh.length, 0);
  const next: FeedItem[] = buildActivityFeed({ ...sources, emails: [mail({ id: 'm2' })] }, accounts, now);
  const second = ingestNotifications(first.state, next, ids, ready, now.getTime());
  assert.deepEqual(second.fresh.map((n) => n.refId), ['m2']);
  const reloaded = JSON.parse(JSON.stringify(second.state));
  assert.equal(ingestNotifications(reloaded, next, ids, ready, now.getTime()).fresh.length, 0);
});

test('reminds once when an event is about to start', () => {
  const feed = buildActivityFeed({ events: [event({ start: at(0.2) })] }, accounts, now);
  const first = ingestNotifications(EMPTY_NOTIFICATIONS, feed, [], new Set(), now.getTime());
  assert.equal(first.fresh.length, 1);
  assert.equal(ingestNotifications(first.state, feed, [], new Set(), now.getTime()).fresh.length, 0);
});

test('silent hours cross midnight and hidden content leaks nothing', () => {
  const prefs = { silentFrom: '22:00', silentTo: '07:00' };
  assert.equal(isSilentTime(prefs, new Date(2026, 0, 1, 23, 0)), true);
  assert.equal(isSilentTime(prefs, new Date(2026, 0, 1, 6, 59)), true);
  assert.equal(isSilentTime(prefs, new Date(2026, 0, 1, 12, 0)), false);
  const text = alertText(
    { key: 'k', kind: 'mail', accountId: 'a@x.com', refId: '1', title: 'Segredo', from: 'Ana', timeMs: 0, read: false },
    { ...DEFAULT_NOTIFICATION_PREFS, hideContent: true },
  );
  assert.ok(!`${text.title} ${text.body}`.includes('Segredo'));
  assert.ok(!`${text.title} ${text.body}`.includes('Ana'));
});

test('sync scheduling backs off and skips owned channels', () => {
  assert.equal(nextSyncDelay(60_000, 0), 60_000);
  assert.equal(nextSyncDelay(60_000, 2), 240_000);
  assert.equal(nextSyncDelay(60_000, 20), 15 * 60_000);
  const nextAt = { mail: 10, chat: 0, calendar: 5, tasks: 999 };
  assert.equal(pickDueChannel(nextAt, 20, new Set(['chat'])), 'calendar');
  assert.equal(pickDueChannel(nextAt, 20, new Set()), 'chat');
});

test('a filter on a removed account falls back to every account', () => {
  assert.equal(resolveAccountFilter('gone@x.com', ['a@x.com']), 'all');
  assert.equal(resolveAccountFilter('a@x.com', ['a@x.com']), 'a@x.com');
  assert.equal(resolveAccountFilter('a@x.com', []), 'all');
});

test('removing an account drops its subjects and senders, keeping the others', () => {
  const item = (accountId: string) => ({ key: `mail:${accountId}:1`, kind: 'mail' as const, accountId, refId: '1', title: 'Segredo', from: 'X', timeMs: 1, read: false });
  const state = { items: [item('a@x.com'), item('b@y.com')], seen: ['mail:a@x.com:1', 'mail:b@y.com:1'], primed: ['a@x.com:mail', 'b@y.com:mail'] };
  const pruned = pruneNotifications(state, ['a@x.com']);
  assert.deepEqual(pruned, { items: [item('a@x.com')], seen: ['mail:a@x.com:1'], primed: ['a@x.com:mail'] });
  assert.equal(pruneNotifications(pruned, ['a@x.com']), pruned);
});

test('an account that failed to sync stays silent on its first success', () => {
  const items = buildActivityFeed({ emails: [mail({})] }, accounts, now);
  const onlyOther = new Set(['b@y.com:mail']);
  const first = ingestNotifications(EMPTY_NOTIFICATIONS, items, ['a@x.com', 'b@y.com'], onlyOther, now.getTime());
  assert.equal(first.state.primed.includes('a@x.com:mail'), false);
  const later = ingestNotifications(first.state, items, ['a@x.com', 'b@y.com'], new Set(['a@x.com:mail']), now.getTime());
  assert.equal(later.fresh.length, 0);
});

test('an account without its own copy cannot answer the invitation', () => {
  const guests = [{ email: 'b@y.com', responseStatus: 'needsAction' as const }];
  const [only] = buildActivityFeed({ events: [event({ id: 'x', start: at(72), end: at(73), guests })] }, accounts, now);
  assert.deepEqual(only.copies, []);
  const own = event({ id: 'x', start: at(72), end: at(73), guests, accountId: 'b@y.com', accountEmail: 'b@y.com', calendarId: 'b@y.com::primary', recurringEventId: 's', iCalUID: 'u' });
  const [item] = buildActivityFeed({ events: [event({ id: 'x', start: at(72), end: at(73), guests, recurringEventId: 's', iCalUID: 'u' }), own] }, accounts, now);
  assert.equal(item.accountId, 'b@y.com');
  assert.deepEqual(item.accountIds, ['b@y.com']);
  assert.equal(item.recurring, true);
});

test('reply stays in the thread, honours Reply-To and can include everyone', () => {
  const email = mail({ threadId: 't1', senderEmail: 'loja@x.test', subject: 'Pedido', to: 'a@x.com, carlos@x.test' });
  const last = { id: 'm2', fromEmail: 'loja@x.test', replyTo: 'sac@x.test', to: 'a@x.com, carlos@x.test', messageIdHeader: '<2@x>', referencesHeader: '<1@x>' } as never;
  assert.deepEqual(buildFeedReply(email, last, ['a@x.com']), { to: 'sac@x.test', cc: undefined, subject: 'Re: Pedido', threadId: 't1', inReplyTo: '<2@x>', references: '<1@x> <2@x>' });
  assert.equal(buildFeedReply(email, last, ['a@x.com'], true).cc, 'carlos@x.test');
  assert.equal(buildActivityFeed({ emails: [email] }, accounts, now)[0].canReplyAll, true);
  assert.equal(buildActivityFeed({ emails: [mail({ senderEmail: 'loja@x.test', to: 'a@x.com' })] }, accounts, now)[0].canReplyAll, false);
});

test('a hidden tab syncs only as leader, with notices on, and rarely', () => {
  const base = { nextAt: { mail: 0, chat: 0, calendar: 0, tasks: 0 }, lastRunAt: {}, now: 1e9, skip: new Set(['mail'] as const), hidden: true, leader: true, notices: true };
  assert.equal(pickBackgroundChannel(base), 'mail');
  assert.equal(pickBackgroundChannel({ ...base, leader: false }), null);
  assert.equal(pickBackgroundChannel({ ...base, notices: false }), null);
  const recent = 1e9 - HIDDEN_SYNC_INTERVAL + 1;
  assert.equal(pickBackgroundChannel({ ...base, lastRunAt: { mail: recent, chat: recent, calendar: recent } }), null);
  assert.equal(pickBackgroundChannel({ ...base, hidden: false }), 'chat');
});

test('a notice about something read elsewhere stops counting as new', () => {
  const before = buildActivityFeed({ emails: [mail({ id: 'm1' }), mail({ id: 'm2' })] }, accounts, now);
  const after = buildActivityFeed({ emails: [mail({ id: 'm1', read: true }), mail({ id: 'm2' })] }, accounts, now);
  const entry = (i: (typeof before)[number]) => ({ key: i.notifyKey, kind: i.kind, accountId: i.accountId, refId: i.refId, title: i.title, from: i.from, timeMs: i.timeMs, read: false });
  const state = { items: before.map(entry), seen: [], primed: [] };
  const next = resolveNotifications(state, before, after);
  assert.deepEqual(next.items.map((n) => [n.refId, n.read]).sort(), [['m1', true], ['m2', false]]);
  // A tab that never saw the item cannot mark it.
  assert.equal(resolveNotifications(state, [], after), state);
});
