import type { ChatSpace, GoogleChatMessage } from '../../utils/GASBridge';
import { normalizeAccountId } from '../../utils/accountsStore';

export type SpaceFilter = 'all' | 'unread' | 'direct' | 'spaces' | 'pinned';

/** Uma conversa na caixa unificada: a mesma sala vista por uma ou mais contas. */
export interface Conversation {
  key: string;
  space: ChatSpace;
  instances: ChatSpace[];
  unread: number;
  pinned: boolean;
  muted: boolean;
  lastTime: number;
}

export function conversationKey(space: Pick<ChatSpace, 'id' | 'spaceName' | 'isDemo'>): string {
  const name = space.spaceName || '';
  return !space.isDemo && name.startsWith('spaces/') && !name.includes('local_') ? name : space.id;
}

export function buildConversations(
  spaces: ChatSpace[],
  opts: { accountId: 'all' | string; pinned: Set<string>; muted: Set<string> },
): Conversation[] {
  const groups = new Map<string, ChatSpace[]>();
  for (const sp of spaces) {
    const key = conversationKey(sp);
    const list = groups.get(key);
    if (list) list.push(sp);
    else groups.set(key, [sp]);
  }
  const account = opts.accountId === 'all' ? '' : normalizeAccountId(opts.accountId);
  const result: Conversation[] = [];
  for (const [key, instances] of groups) {
    const visible = account
      ? instances.filter((s) => normalizeAccountId(s.accountId) === account)
      : instances;
    if (visible.length === 0) continue;
    const space = visible.reduce((best, s) =>
      (s.unreadCount || 0) > (best.unreadCount || 0) ||
      ((s.unreadCount || 0) === (best.unreadCount || 0) && s.lastMessageTimeMs > best.lastMessageTimeMs)
        ? s
        : best,
    );
    result.push({
      key,
      space,
      instances,
      unread: Math.max(0, ...visible.map((s) => s.unreadCount || 0)),
      pinned: instances.some((s) => opts.pinned.has(s.id)),
      muted: instances.some((s) => opts.muted.has(s.id)),
      lastTime: Math.max(...visible.map((s) => s.lastMessageTimeMs || 0)),
    });
  }
  return result.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.lastTime - a.lastTime);
}

export function matchesFilter(c: Conversation, filter: SpaceFilter, query: string): boolean {
  if (filter === 'unread' && c.unread === 0) return false;
  if (filter === 'pinned' && !c.pinned) return false;
  if (filter === 'direct' && c.space.spaceType !== 'DIRECT_MESSAGE') return false;
  if (filter === 'spaces' && c.space.spaceType === 'DIRECT_MESSAGE') return false;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const s = c.space;
  return `${s.displayName} ${s.lastMessageText || ''} ${s.lastMessageSender || ''} ${c.instances
    .map((i) => i.accountEmail)
    .join(' ')}`
    .toLowerCase()
    .includes(q);
}

/** Conversas com não lidas: total sem contar a mesma sala duas vezes, e por conta. */
export function countUnread(
  spaces: ChatSpace[],
  mutedIds: Set<string> = new Set(),
): { total: number; byAccount: Record<string, number> } {
  const muted = new Set(spaces.filter((s) => mutedIds.has(s.id)).map(conversationKey));
  const keys = new Set<string>();
  const byAccount: Record<string, number> = {};
  for (const sp of spaces) {
    if (!(sp.unreadCount > 0) || muted.has(conversationKey(sp))) continue;
    keys.add(conversationKey(sp));
    const acc = normalizeAccountId(sp.accountId || sp.accountEmail);
    if (acc) byAccount[acc] = (byAccount[acc] || 0) + 1;
  }
  return { total: keys.size, byAccount };
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const ak = Object.keys(a as object);
  if (ak.length !== Object.keys(b as object).length) return false;
  return ak.every((k) => sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Mantém as referências do que não mudou, para o polling não redesenhar tudo. */
export function keepRefs<T extends { id: string }>(prev: T[] | undefined, next: T[]): T[] {
  if (!prev) return next;
  const byId = new Map(prev.map((item) => [item.id, item]));
  const merged = next.map((item) => {
    const old = byId.get(item.id);
    return old && sameValue(old, item) ? old : item;
  });
  return merged.length === prev.length && merged.every((item, i) => item === prev[i]) ? prev : merged;
}

export function keepMessageRefs(
  prev: Record<string, GoogleChatMessage[]>,
  incoming: Record<string, GoogleChatMessage[]>,
): Record<string, GoogleChatMessage[]> {
  let changed = false;
  const next = { ...prev };
  for (const [spaceId, list] of Object.entries(incoming)) {
    const merged = keepRefs(prev[spaceId], list);
    if (merged !== prev[spaceId]) {
      next[spaceId] = merged;
      changed = true;
    }
  }
  return changed ? next : prev;
}

export function chatMessageLink(space: ChatSpace, message: GoogleChatMessage): string | null {
  const match = /^spaces\/([^/]+)\/messages\/([^/]+)$/.exec(message.id);
  if (!match) return null;
  const [, spaceId, rest] = match;
  const [thread, msg = thread] = rest.split('.');
  const kind = space.spaceType === 'DIRECT_MESSAGE' ? 'dm' : 'room';
  return `https://chat.google.com/${kind}/${spaceId}/${thread}/${msg}?authuser=${encodeURIComponent(message.accountEmail)}`;
}
