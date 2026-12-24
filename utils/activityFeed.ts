import type { CalendarEvent, ChatSpace, EmailItem, TaskItem } from './GASBridge';
import { normalizeAccountId } from './accountsStore';
import { deduplicateUnifiedCalendarEvents, getBaseCalendarEventId } from './calendarLogic';
import { emailBelongsToFolder, resolveReplyRecipients, type EmailThreadMessage } from './mailLogic';
import { parseNamespacedCalendarId } from './multiAccountLogic';
import { flattenTasks, isTaskDueToday, isTaskOverdue } from './tasksLogic';
import { conversationKey } from '../components/chat/model';

export type FeedKind = 'mail' | 'chat' | 'invite' | 'event' | 'task';

export const FEED_KIND_LABELS: Record<FeedKind, string> = {
  mail: 'E-mails',
  chat: 'Chat',
  invite: 'Convites',
  event: 'Eventos',
  task: 'Tarefas',
};

export interface FeedItem {
  key: string;
  notifyKey: string;
  kind: FeedKind;
  accountId: string;
  accountIds: string[];
  refId: string;
  /** Invitation copies: each account may know the same meeting by its own event id. */
  copies?: Array<{ accountId: string; refId: string }>;
  title: string;
  from: string;
  preview: string;
  timeMs: number;
  meetLink?: string;
  listId?: string;
  isAllDay?: boolean;
  /** Mail with more people than the sender and the own account. */
  canReplyAll?: boolean;
  recurring?: boolean;
}

export interface FeedAccount {
  id: string;
  email: string;
}

export interface FeedSources {
  emails?: EmailItem[];
  chatSpaces?: ChatSpace[];
  mutedChatIds?: ReadonlySet<string>;
  events?: CalendarEvent[];
  tasks?: TaskItem[];
}

const EVENT_WINDOW_MS = 48 * 3600_000;
export const REMINDER_WINDOW_MS = 15 * 60_000;

export function eventAccountId(ev: CalendarEvent): string {
  return normalizeAccountId(ev.accountId || ev.accountEmail || parseNamespacedCalendarId(ev.calendarId).accountId);
}

export function findPendingInviteAccounts(ev: CalendarEvent, accounts: FeedAccount[]): string[] {
  const pending = new Set(
    (ev.guests || [])
      .filter((g) => g.responseStatus === 'needsAction' && !g.organizer)
      .map((g) => normalizeAccountId(g.email)),
  );
  if (pending.size === 0) return [];
  return accounts.filter((a) => pending.has(normalizeAccountId(a.email))).map((a) => normalizeAccountId(a.id || a.email));
}

const hasOtherRecipients = (e: EmailItem, self?: string): boolean => {
  const all = resolveReplyRecipients({ senderEmail: e.senderEmail, sender: e.sender, to: e.to, cc: e.cc, selfEmails: [self], replyAll: true });
  return `${all.to},${all.cc}`.split(',').filter((part) => part.trim()).length > 1;
};

/** Headers of a reply inside the thread, as the mail app builds them. */
export function buildFeedReply(
  email: EmailItem,
  last: EmailThreadMessage | undefined,
  selfEmails: (string | undefined)[],
  replyAll = false,
) {
  const self = new Set(selfEmails.filter(Boolean).map((e) => e!.toLowerCase()));
  const sender = last?.fromEmail || email.senderEmail || email.sender;
  const ownMessage = self.has((sender || '').toLowerCase());
  const { to, cc } = resolveReplyRecipients({
    senderEmail: (!ownMessage && last?.replyTo) || sender,
    sender: email.sender,
    to: last?.to || email.to,
    cc: last?.cc || email.cc,
    // With a Reply-To the answer goes to its address, never to the own one.
    selfEmails,
    replyAll,
  });
  const messageId = last?.messageIdHeader || email.messageIdHeader;
  const references = [last?.referencesHeader || email.referencesHeader, messageId].filter(Boolean).join(' ').trim();
  return {
    to,
    cc: cc || undefined,
    subject: /^re:/i.test(email.subject) ? email.subject : `Re: ${email.subject}`,
    threadId: email.threadId || String(email.id),
    inReplyTo: messageId,
    references: references || undefined,
  };
}

/** A filter left on an account that is gone falls back to every account. */
export function resolveAccountFilter(selected: string, accountIds: string[]): string {
  return selected === 'all' || accountIds.includes(selected) ? selected : 'all';
}

export { flattenTasks };

export function buildActivityFeed(sources: FeedSources, accounts: FeedAccount[], now = new Date()): FeedItem[] {
  const nowMs = now.getTime();
  const items: FeedItem[] = [];

  for (const e of sources.emails || []) {
    if (e.read || e.isMuted || !emailBelongsToFolder(e, 'inbox')) continue;
    const accountId = normalizeAccountId(e.accountId || e.accountEmail);
    const timeMs = e.timestampMs || 0;
    items.push({
      key: `mail:${accountId}:${e.id}`,
      notifyKey: `mail:${accountId}:${e.id}:${timeMs}`,
      kind: 'mail',
      accountId,
      accountIds: [accountId],
      refId: String(e.id),
      title: e.subject || '(Sem assunto)',
      from: e.sender,
      preview: e.preview || '',
      timeMs,
      canReplyAll: hasOtherRecipients(e, accounts.find((a) => normalizeAccountId(a.id || a.email) === accountId)?.email || e.accountEmail),
    });
  }

  // A room shared by two accounts is muted in both.
  const muted = new Set(
    (sources.chatSpaces || []).filter((sp) => sources.mutedChatIds?.has(sp.id)).map(conversationKey),
  );
  for (const sp of sources.chatSpaces || []) {
    if (!(sp.unreadCount > 0) || muted.has(conversationKey(sp))) continue;
    const accountId = normalizeAccountId(sp.accountId || sp.accountEmail);
    items.push({
      key: `chat:${sp.id}`,
      notifyKey: `chat:${sp.id}:${sp.lastMessageTimeMs}`,
      kind: 'chat',
      accountId,
      accountIds: [accountId],
      refId: sp.id,
      title: sp.displayName,
      from: sp.lastMessageSender || '',
      preview: sp.lastMessageText || '',
      timeMs: sp.lastMessageTimeMs || 0,
    });
  }

  const invites = new Map<string, FeedItem>();
  const inviteId = (ev: CalendarEvent, start: number) =>
    ev.recurringEventId ? ev.iCalUID || ev.recurringEventId : `${ev.iCalUID || ev.title}|${start}`;
  const upcoming: FeedItem[] = [];
  // Every copy is read here: merging events first could drop an invited account.
  // Earliest first, so "only this one" means the next occurrence in every account.
  const byStart = [...(sources.events || [])].sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
  for (const ev of byStart) {
    const start = new Date(ev.start).getTime();
    if (!Number.isFinite(start) || !(new Date(ev.end).getTime() > nowMs)) continue;
    const invited = findPendingInviteAccounts(ev, accounts);
    if (invited.length === 0) continue;
    const groupId = inviteId(ev, start);
    const own = eventAccountId(ev);
    const base = getBaseCalendarEventId(ev.id);
    const copy = invited.includes(own) ? [{ accountId: own, refId: base }] : [];
    const existing = invites.get(groupId);
    if (existing) {
      const copies = existing.copies || [];
      if (copy.length && !copies.some((x) => x.accountId === own)) {
        // The first account with its own copy is the one the item acts as.
        if (copies.length === 0) Object.assign(existing, { accountId: own, refId: base, accountIds: [] });
        existing.copies = [...copies, ...copy];
        existing.accountIds = [...existing.accountIds, own];
      } else if (copies.length === 0) {
        existing.accountIds = Array.from(new Set([...existing.accountIds, ...invited]));
      }
      continue;
    }
    invites.set(groupId, {
      key: `invite:${own}:${base}`,
      notifyKey: `invite:${groupId}`,
      kind: 'invite',
      accountId: own || invited[0],
      // Only accounts that hold the event can answer it.
      accountIds: copy.length ? [own] : invited,
      refId: base,
      copies: copy,
      recurring: Boolean(ev.recurringEventId || ev.recurrence?.length),
      title: ev.title,
      from: ev.guests?.find((g) => g.organizer)?.email || '',
      preview: ev.location || '',
      timeMs: start,
      meetLink: ev.meetLink,
      isAllDay: ev.isAllDay,
    });
  }
  for (const ev of deduplicateUnifiedCalendarEvents(sources.events || [])) {
    const start = new Date(ev.start).getTime();
    const end = new Date(ev.end).getTime();
    if (!Number.isFinite(start) || !(end > nowMs) || invites.has(inviteId(ev, start))) continue;
    const own = eventAccountId(ev);
    if (start - nowMs > EVENT_WINDOW_MS) continue;
    const declined = accounts.some(
      (a) =>
        normalizeAccountId(a.id || a.email) === own &&
        ev.guests?.some((g) => normalizeAccountId(g.email) === normalizeAccountId(a.email) && g.responseStatus === 'declined'),
    );
    if (declined) continue;
    upcoming.push({
      key: `event:${own}:${ev.id}`,
      notifyKey: `event:${own}:${ev.id}:${start}`,
      kind: 'event',
      accountId: own,
      accountIds: [own],
      refId: ev.id,
      title: ev.title,
      from: '',
      preview: ev.location || '',
      timeMs: start,
      meetLink: ev.meetLink,
      isAllDay: ev.isAllDay,
    });
  }
  items.push(...invites.values(), ...upcoming);

  for (const t of flattenTasks(sources.tasks || [])) {
    if (t.completed || !(isTaskDueToday(t.date, now) || isTaskOverdue(t.date, t.completed, now))) continue;
    const accountId = normalizeAccountId(t.accountId || t.accountEmail);
    const due = /^(\d{4})-(\d{2})-(\d{2})/.exec(t.date || '');
    items.push({
      key: `task:${accountId}:${t.id}`,
      notifyKey: `task:${t.id}:${t.date}`,
      kind: 'task',
      accountId,
      accountIds: [accountId],
      refId: String(t.id),
      title: t.title,
      from: '',
      preview: t.details || '',
      timeMs: due ? new Date(+due[1], +due[2] - 1, +due[3]).getTime() : nowMs,
      listId: t.listId,
    });
  }

  return items;
}

export interface FeedFilter {
  scope?: ReadonlySet<string> | null;
  kinds?: ReadonlySet<FeedKind> | null;
  query?: string;
}

export function foldText(value: string): string {
  return (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function filterFeed(items: FeedItem[], { scope, kinds, query }: FeedFilter): FeedItem[] {
  const q = foldText(query || '').trim();
  return items.filter((item) => {
    if (scope && !item.accountIds.some((id) => scope.has(id))) return false;
    if (kinds && kinds.size > 0 && !kinds.has(item.kind)) return false;
    return !q || foldText(`${item.title} ${item.from} ${item.preview} ${item.accountIds.join(' ')}`).includes(q);
  });
}

export interface FeedGroup {
  id: 'invites' | 'next' | 'today' | 'yesterday' | 'older';
  label: string;
  items: FeedItem[];
}

export function groupFeed(items: FeedItem[], now = new Date()): FeedGroup[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
  const groups: FeedGroup[] = [
    { id: 'invites', label: 'Convites para responder', items: [] },
    { id: 'next', label: 'Agenda e tarefas', items: [] },
    { id: 'today', label: 'Hoje', items: [] },
    { id: 'yesterday', label: 'Ontem', items: [] },
    { id: 'older', label: 'Antes', items: [] },
  ];
  const [invites, next, todayGroup, yesterdayGroup, older] = groups;
  for (const item of items) {
    if (item.kind === 'invite') invites.items.push(item);
    else if (item.kind === 'event' || item.kind === 'task') next.items.push(item);
    else if (item.timeMs >= today) todayGroup.items.push(item);
    else if (item.timeMs >= yesterday) yesterdayGroup.items.push(item);
    else older.items.push(item);
  }
  invites.items.sort((a, b) => a.timeMs - b.timeMs);
  next.items.sort((a, b) => a.timeMs - b.timeMs);
  for (const g of [todayGroup, yesterdayGroup, older]) g.items.sort((a, b) => b.timeMs - a.timeMs);
  return groups.filter((g) => g.items.length > 0);
}

export interface Badges {
  apps: Record<string, number>;
  byAccount: Record<string, number>;
  total: number;
}

export function countBadges(items: FeedItem[]): Badges {
  const apps: Record<string, number> = { mail: 0, chat: 0, calendar: 0, tasks: 0 };
  const byAccount: Record<string, number> = {};
  const appOf: Partial<Record<FeedKind, string>> = { mail: 'mail', chat: 'chat', invite: 'calendar', task: 'tasks' };
  let total = 0;
  for (const item of items) {
    const app = appOf[item.kind];
    if (!app) continue;
    apps[app] += 1;
    if (item.kind === 'task') continue;
    total += 1;
    for (const id of item.accountIds) if (id) byAccount[id] = (byAccount[id] || 0) + 1;
  }
  apps.unified = total;
  return { apps, byAccount, total };
}

export type SyncChannel = 'mail' | 'chat' | 'calendar' | 'tasks';

export const SYNC_INTERVALS: Record<SyncChannel, number> = {
  mail: 60_000,
  chat: 45_000,
  calendar: 180_000,
  tasks: 300_000,
};

export function nextSyncDelay(baseMs: number, failures: number): number {
  return Math.min(baseMs * 2 ** Math.max(0, Math.min(failures, 6)), 15 * 60_000);
}

export function pickDueChannel(
  nextAt: Record<SyncChannel, number>,
  now: number,
  skip: ReadonlySet<SyncChannel>,
): SyncChannel | null {
  const due = (Object.keys(nextAt) as SyncChannel[]).filter((c) => !skip.has(c) && nextAt[c] <= now);
  return due.sort((a, b) => nextAt[a] - nextAt[b])[0] ?? null;
}

export const HIDDEN_SYNC_INTERVAL = 4 * 60_000;

/** While the tab is hidden only the leader tab syncs, only for notices, and much less often. */
export function pickBackgroundChannel(input: {
  nextAt: Record<SyncChannel, number>;
  lastRunAt: Partial<Record<SyncChannel, number>>;
  now: number;
  skip: ReadonlySet<SyncChannel>;
  hidden: boolean;
  leader: boolean;
  notices: boolean;
}): SyncChannel | null {
  const { nextAt, lastRunAt, now, skip, hidden } = input;
  if (!hidden) return pickDueChannel(nextAt, now, skip);
  if (!input.leader || !input.notices) return null;
  const resting = (Object.keys(nextAt) as SyncChannel[]).filter(
    (c) => c === 'tasks' || now - (lastRunAt[c] || 0) < HIDDEN_SYNC_INTERVAL,
  );
  // An open app does not poll while hidden, so nothing is skipped on its behalf.
  return pickDueChannel(nextAt, now, new Set(resting));
}

/** Drops everything kept about accounts that were removed. */
export function pruneNotifications(state: NotificationState, accountIds: string[]): NotificationState {
  const keep = new Set([...accountIds, '']);
  const known = [...state.items.map((n) => n.accountId), ...state.primed.map((p) => p.slice(0, p.lastIndexOf(':')))];
  const gone = Array.from(new Set(known.filter((id) => !keep.has(id))));
  if (gone.length === 0) return state;
  return {
    items: state.items.filter((n) => keep.has(n.accountId)),
    seen: state.seen.filter((key) => !gone.some((id) => key.includes(id))),
    primed: state.primed.filter((p) => keep.has(p.slice(0, p.lastIndexOf(':')))),
  };
}

export interface NotificationEntry {
  key: string;
  /** Opaque: the only thing a notification click carries. */
  id?: string;
  kind: FeedKind;
  accountId: string;
  refId: string;
  title: string;
  from: string;
  timeMs: number;
  read: boolean;
}

export interface NotificationState {
  items: NotificationEntry[];
  seen: string[];
  primed: string[];
}

export const EMPTY_NOTIFICATIONS: NotificationState = { items: [], seen: [], primed: [] };

const kindChannel: Record<FeedKind, SyncChannel> = {
  mail: 'mail',
  chat: 'chat',
  invite: 'calendar',
  event: 'calendar',
  task: 'tasks',
};

/** The first sync of an account and kind only records what already exists, so old items never alert. */
export function ingestNotifications(
  state: NotificationState,
  feed: FeedItem[],
  accountIds: string[],
  /** `account:channel` pairs that have been read successfully. */
  ready: ReadonlySet<string>,
  now: number,
): { state: NotificationState; fresh: NotificationEntry[] } {
  const seen = new Set(state.seen);
  const primed = new Set(state.primed);
  const fresh: NotificationEntry[] = [];
  const added: string[] = [];
  const entry = (item: FeedItem, key: string, timeMs: number): NotificationEntry => ({
    key,
    id: Math.random().toString(36).slice(2, 12),
    kind: item.kind,
    accountId: item.accountId,
    refId: item.refId,
    title: item.title,
    from: item.from,
    timeMs,
    read: false,
  });

  for (const item of feed) {
    if (item.kind === 'event') {
      const startsIn = item.timeMs - now;
      const key = `reminder:${item.notifyKey}`;
      if (item.isAllDay || startsIn < 0 || startsIn > REMINDER_WINDOW_MS || seen.has(key)) continue;
      seen.add(key);
      added.push(key);
      fresh.push(entry(item, key, now));
      continue;
    }
    if (seen.has(item.notifyKey)) continue;
    const primeKey = `${item.accountId}:${item.kind}`;
    if (!ready.has(`${item.accountId}:${kindChannel[item.kind]}`)) continue;
    seen.add(item.notifyKey);
    added.push(item.notifyKey);
    if (primed.has(primeKey)) fresh.push(entry(item, item.notifyKey, now));
  }

  for (const id of [...accountIds, '']) {
    for (const kind of Object.keys(kindChannel) as FeedKind[]) {
      if (ready.has(`${id}:${kindChannel[kind]}`)) primed.add(`${id}:${kind}`);
    }
  }

  if (added.length === 0 && primed.size === state.primed.length) return { state, fresh };
  return {
    state: {
      items: [
        ...fresh,
        ...state.items.filter((old) => !fresh.some((n) => n.kind === old.kind && n.accountId === old.accountId && n.refId === old.refId)),
      ].slice(0, 100),
      seen: [...state.seen, ...added].slice(-3000),
      primed: Array.from(primed),
    },
    fresh,
  };
}

/** An item that left the feed was read, answered or finished somewhere, so its notice stops counting. */
export function resolveNotifications(state: NotificationState, before: FeedItem[], after: FeedItem[]): NotificationState {
  const idOf = (i: { kind: FeedKind; accountId: string; refId: string }) => `${i.kind}:${i.accountId}:${i.refId}`;
  const still = new Set(after.map(idOf));
  const gone = new Set(before.map(idOf).filter((id) => !still.has(id)));
  if (!state.items.some((n) => !n.read && gone.has(idOf(n)))) return state;
  return { ...state, items: state.items.map((n) => (!n.read && gone.has(idOf(n)) ? { ...n, read: true } : n)) };
}

export interface NotificationPrefs {
  browser: boolean;
  kinds: Record<FeedKind, boolean>;
  mutedAccounts: string[];
  hideContent: boolean;
  silentFrom: string;
  silentTo: string;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  browser: false,
  kinds: { mail: true, chat: true, invite: true, event: true, task: true },
  mutedAccounts: [],
  hideContent: false,
  silentFrom: '',
  silentTo: '',
};

export function isSilentTime(prefs: Pick<NotificationPrefs, 'silentFrom' | 'silentTo'>, now: Date): boolean {
  const minutes = (value: string) => {
    const m = /^(\d{2}):(\d{2})$/.exec(value);
    return m ? +m[1] * 60 + +m[2] : null;
  };
  const from = minutes(prefs.silentFrom);
  const to = minutes(prefs.silentTo);
  if (from === null || to === null || from === to) return false;
  const current = now.getHours() * 60 + now.getMinutes();
  return from < to ? current >= from && current < to : current >= from || current < to;
}

export function shouldAlert(n: NotificationEntry, prefs: NotificationPrefs, now: Date): boolean {
  return (
    prefs.browser && prefs.kinds[n.kind] && !prefs.mutedAccounts.includes(n.accountId) && !isSilentTime(prefs, now)
  );
}

export function alertText(n: NotificationEntry, prefs: NotificationPrefs): { title: string; body: string } {
  const what: Record<FeedKind, string> = {
    mail: 'Novo e-mail',
    chat: 'Nova mensagem',
    invite: 'Novo convite',
    event: 'Evento em breve',
    task: 'Tarefa para hoje',
  };
  const heading = `${what[n.kind]} · ${n.accountId || 'Google OS'}`;
  if (prefs.hideContent) return { title: heading, body: 'Abra o Google OS para ver.' };
  return { title: heading, body: n.from ? `${n.from}: ${n.title}` : n.title };
}
