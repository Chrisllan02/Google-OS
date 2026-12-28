import { normalizeAccountId, type ConnectedAccountRecord } from './accountsStore';

export type ChatSpaceType = 'SPACE' | 'GROUP_CHAT' | 'DIRECT_MESSAGE';

export type ChatAccountStatusKind =
  | 'connected'
  | 'needs_chat_config'
  | 'needs_chat_permission'
  | 'needs_readstate_permission'
  | 'consumer_account_unsupported'
  | 'network_error'
  | 'disconnected';

export interface ChatSpace {
  id: string; // namespaced `${accountId}::${spaceName}` or demo id
  spaceName: string; // Google Chat resource name e.g. "spaces/AAAABBBB"
  displayName: string;
  spaceType: ChatSpaceType;
  accountId: string;
  accountEmail: string;
  accountColor: string;
  avatar?: string;
  memberCount?: number;
  lastMessageText?: string;
  lastMessageSender?: string;
  lastMessageTimeMs: number;
  /** Google's lastActiveTime at the last message fetch: unchanged means nothing new to load. */
  lastActiveTime?: string;
  lastReadTimeMs?: number;
  unreadCount: number;
  isDemo?: boolean;
}

export interface ChatAttachmentItem {
  name: string;
  contentType?: string;
  driveFileId?: string;
  thumbnailUri?: string;
  downloadUri?: string;
  resourceName?: string;
  mediaResourceName?: string;
}

export interface ChatReactionSummary {
  emoji: string;
  count: number;
}

export interface ChatSpaceMember {
  id: string;
  displayName: string;
  avatar?: string;
  type?: string;
  role?: string;
  email?: string;
}

export interface ChatMessage {
  id: string;
  spaceId: string; // matches ChatSpace.id
  spaceName: string;
  accountId: string;
  accountEmail: string;
  accountColor: string;
  senderName: string;
  senderEmail?: string;
  senderUserId?: string;
  senderAvatar?: string;
  senderInit: string;
  isFromMe: boolean;
  text: string;
  threadName?: string;
  reactions?: ChatReactionSummary[];
  myReactions?: string[];
  edited?: boolean;
  attachments?: ChatAttachmentItem[];
  /** GIFs escolhidos no botão de GIF do próprio Google Chat. */
  gifUrls?: string[];
  createTimeIso: string;
  timestampMs: number;
  isDemo?: boolean;
}

export interface ChatAccountDiagnostics {
  accountId: string;
  accountEmail: string;
  status: ChatAccountStatusKind;
  message?: string;
  setupUrl?: string;
  /** Features that need "Autorize novamente"; the rest of the Chat keeps working. */
  missingFeatures?: string[];
}

export interface ChatSyncMeta {
  connected: boolean;
  connectedAccounts: number;
  totalAccounts: number;
  lastSyncAt: number | null;
  isDemoMode: boolean;
  accountDiagnostics: ChatAccountDiagnostics[];
}

export interface RawGoogleChatSpace {
  name?: string;
  displayName?: string;
  spaceType?: string;
  type?: string;
  singleUserBotDm?: boolean;
  lastActiveTime?: string;
  membershipCount?: {
    joinedDirectHumanUserCount?: number;
    joinedGroupCount?: number;
  };
}

export interface RawGoogleChatMessage {
  name?: string;
  text?: string;
  formattedText?: string;
  createTime?: string;
  lastUpdateTime?: string;
  deleteTime?: string;
  thread?: {
    name?: string;
  };
  attachedGifs?: Array<{ uri?: string }>;
  emojiReactionSummaries?: Array<{
    emoji?: { unicode?: string };
    reactionCount?: number;
  }>;
  attachment?: Array<{
    name?: string;
    contentName?: string;
    contentType?: string;
    thumbnailUri?: string;
    downloadUri?: string;
    driveDataRef?: { driveFileId?: string };
    attachmentDataRef?: { resourceName?: string };
  }>;
  sender?: {
    name?: string;
    displayName?: string;
    type?: string;
  };
}

export function buildNamespacedChatSpaceId(accountId: string, spaceName: string): string {
  const normAcc = normalizeAccountId(accountId) || 'local';
  const cleanSpace = (spaceName || '').trim();
  if (!cleanSpace) return `${normAcc}::space_unknown`;
  if (cleanSpace.includes('::')) return cleanSpace;
  return `${normAcc}::${cleanSpace}`;
}

export function parseNamespacedChatSpaceId(spaceId: string): {
  accountId: string;
  spaceName: string;
} {
  const idx = (spaceId || '').indexOf('::');
  if (idx === -1) {
    return { accountId: '', spaceName: spaceId };
  }
  return {
    accountId: normalizeAccountId(spaceId.slice(0, idx)),
    spaceName: spaceId.slice(idx + 2),
  };
}

export const UNNAMED_CHAT_PERSON = 'Pessoa sem nome visível';

export function isConsumerGmailAddress(email?: string | null): boolean {
  const norm = normalizeAccountId(email);
  return norm.endsWith('@gmail.com') || norm.endsWith('@googlemail.com');
}

function computeInitials(name: string): string {
  return (
    (name || 'CH')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase() || 'CH'
  );
}

export function resolveChatSpaceType(raw: RawGoogleChatSpace): ChatSpaceType {
  const st = (raw.spaceType || raw.type || '').toUpperCase();
  if (st === 'DIRECT_MESSAGE' || st === 'DM') return 'DIRECT_MESSAGE';
  if (st === 'GROUP_CHAT') return 'GROUP_CHAT';
  return 'SPACE';
}

export function normalizeGoogleChatSpace(
  raw: RawGoogleChatSpace,
  account: { accountId: string; accountEmail: string; accountColor: string },
  fallbackDisplayName?: string,
): ChatSpace {
  const spaceName = (raw.name || '').trim() || `spaces/local_${Date.now()}`;
  const spaceType = resolveChatSpaceType(raw);
  const parsedTime = raw.lastActiveTime ? Date.parse(raw.lastActiveTime) : NaN;
  const lastMessageTimeMs = Number.isFinite(parsedTime) ? parsedTime : Date.now();
  const displayName =
    raw.displayName?.trim() ||
    fallbackDisplayName?.trim() ||
    (spaceType === 'DIRECT_MESSAGE'
      ? 'Mensagem direta'
      : spaceType === 'GROUP_CHAT'
      ? 'Grupo de chat'
      : 'Espaço Google Chat');

  const humanCount = raw.membershipCount?.joinedDirectHumanUserCount;

  return {
    id: buildNamespacedChatSpaceId(account.accountId, spaceName),
    spaceName,
    displayName,
    spaceType,
    accountId: normalizeAccountId(account.accountId),
    accountEmail: account.accountEmail,
    accountColor: account.accountColor,
    memberCount: typeof humanCount === 'number' && humanCount > 0 ? humanCount : undefined,
    lastMessageTimeMs,
    unreadCount: 0,
    isDemo: false,
  };
}

export function normalizeGoogleChatMessage(
  raw: RawGoogleChatMessage,
  spaceId: string,
  spaceName: string,
  account: {
    accountId: string;
    accountEmail: string;
    accountColor: string;
    currentUserName?: string;
    /** Google account id: the same number Chat uses in users/{id}. */
    currentUserId?: string;
    currentUserAvatar?: string;
    memberNameByUserId?: Map<string, string>;
    avatarLookup?: (nameOrId?: string) => string | undefined;
  },
): ChatMessage {
  const senderUserId = raw.sender?.name?.trim() || undefined;
  const senderName =
    raw.sender?.displayName?.trim() ||
    (senderUserId ? account.memberNameByUserId?.get(senderUserId)?.trim() : undefined) ||
    UNNAMED_CHAT_PERSON;
  const createTimeIso = raw.createTime || new Date().toISOString();
  const parsedMs = Date.parse(createTimeIso);
  const timestampMs = Number.isFinite(parsedMs) ? parsedMs : Date.now();
  const text = (raw.text || raw.formattedText || '').trim();
  const lowerSender = senderName.toLowerCase();
  const lowerMe = (account.currentUserName || '').trim().toLowerCase();
  const isFromMe =
    account.currentUserId && senderUserId
      ? senderUserId === `users/${account.currentUserId}`
      : Boolean(lowerMe && lowerSender === lowerMe);
  const senderAvatar = isFromMe
    ? account.currentUserAvatar ||
      account.avatarLookup?.(senderUserId) ||
      account.avatarLookup?.(senderName) ||
      account.avatarLookup?.(account.accountEmail)
    : account.avatarLookup?.(senderName) || account.avatarLookup?.(senderUserId);
  const threadName = raw.thread?.name?.trim() || undefined;
  const reactions: ChatReactionSummary[] | undefined =
    raw.emojiReactionSummaries && raw.emojiReactionSummaries.length > 0
      ? raw.emojiReactionSummaries
          .map((r) => ({
            emoji: r.emoji?.unicode?.trim() || '',
            count: Number(r.reactionCount) || 1,
          }))
          .filter((r) => Boolean(r.emoji))
      : undefined;
  const attachments: ChatAttachmentItem[] | undefined =
    raw.attachment && raw.attachment.length > 0
      ? raw.attachment
          .map((att) => ({
            name: att.contentName?.trim() || att.name?.trim() || 'Anexo',
            contentType: att.contentType?.trim() || undefined,
            driveFileId: att.driveDataRef?.driveFileId?.trim() || undefined,
            thumbnailUri: att.thumbnailUri?.trim() || undefined,
            downloadUri: att.downloadUri?.trim() || undefined,
            resourceName: att.name?.trim() || undefined,
            mediaResourceName: att.attachmentDataRef?.resourceName?.trim() || undefined,
          }))
      : undefined;

  const gifUrls = (raw.attachedGifs || []).map((g) => g.uri?.trim() || '').filter(Boolean);

  return {
    id: raw.name?.trim() || `msg_${timestampMs}_${Math.random().toString(36).slice(2, 7)}`,
    spaceId,
    spaceName,
    accountId: normalizeAccountId(account.accountId),
    accountEmail: account.accountEmail,
    accountColor: account.accountColor,
    senderName,
    ...(senderUserId ? { senderUserId } : {}),
    ...(senderAvatar ? { senderAvatar } : {}),
    senderInit: computeInitials(senderName),
    isFromMe,
    text,
    ...(threadName ? { threadName } : {}),
    ...(reactions && reactions.length > 0 ? { reactions } : {}),
    ...(attachments && attachments.length > 0 ? { attachments } : {}),
    ...(gifUrls.length > 0 ? { gifUrls } : {}),
    ...(raw.lastUpdateTime && raw.lastUpdateTime !== createTimeIso ? { edited: true } : {}),
    createTimeIso,
    timestampMs,
    isDemo: false,
  };
}

export function computeChatSpaceUnreadCount(params: {
  messages: ChatMessage[];
  spaceLastActiveMs: number;
  remoteLastReadTimeIso?: string | null;
  hasRemoteReadState: boolean;
  existingUnreadCount?: number;
  existingLastMessageMs?: number;
}): { unreadCount: number; lastReadTimeMs?: number } {
  const {
    messages,
    spaceLastActiveMs,
    remoteLastReadTimeIso,
    hasRemoteReadState,
    existingUnreadCount = 0,
    existingLastMessageMs = 0,
  } = params;

  if (hasRemoteReadState) {
    const parsedLastReadMs = remoteLastReadTimeIso ? Date.parse(remoteLastReadTimeIso) : NaN;
    if (Number.isFinite(parsedLastReadMs)) {
      const incomingUnread = messages.filter(
        (m) => m.timestampMs > parsedLastReadMs && !m.isFromMe,
      ).length;
      if (messages.length > 0) {
        if (incomingUnread > 0) {
          return { unreadCount: incomingUnread, lastReadTimeMs: parsedLastReadMs };
        }
        const latest = messages[messages.length - 1];
        if (!latest.isFromMe && latest.timestampMs > parsedLastReadMs) {
          return { unreadCount: 1, lastReadTimeMs: parsedLastReadMs };
        }
        return { unreadCount: 0, lastReadTimeMs: parsedLastReadMs };
      }
      if (spaceLastActiveMs > parsedLastReadMs + 1000) {
        return { unreadCount: 1, lastReadTimeMs: parsedLastReadMs };
      }
      return { unreadCount: 0, lastReadTimeMs: parsedLastReadMs };
    }

    // Space has never been read by this user yet
    if (messages.length > 0) {
      const incoming = messages.filter((m) => !m.isFromMe).length;
      return { unreadCount: incoming };
    }
    return { unreadCount: spaceLastActiveMs > 0 ? 1 : 0 };
  }

  // Fallback when readState scope isn't granted: preserve local unread count and add newly arrived incoming messages
  if (existingLastMessageMs > 0 && messages.length > 0) {
    const newIncoming = messages.filter(
      (m) => m.timestampMs > existingLastMessageMs && !m.isFromMe,
    ).length;
    return { unreadCount: Math.max(0, existingUnreadCount) + newIncoming };
  }
  return { unreadCount: Math.max(0, existingUnreadCount) };
}

export function deduplicateChatSpaces(spaces: ChatSpace[]): ChatSpace[] {
  const byKey = new Map<string, ChatSpace>();
  for (const sp of spaces) {
    if (!sp || !sp.id) continue;
    const key = `${normalizeAccountId(sp.accountId)}::${(sp.spaceName || sp.id).trim()}`;
    const existing = byKey.get(key);
    if (!existing || sp.lastMessageTimeMs >= existing.lastMessageTimeMs) {
      byKey.set(key, existing ? { ...existing, ...sp } : sp);
    }
  }
  return Array.from(byKey.values()).sort((a, b) => b.lastMessageTimeMs - a.lastMessageTimeMs);
}

export function mergeChatMessages(existing: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const msg of existing) {
    if (msg?.id) byId.set(msg.id, msg);
  }
  for (const msg of incoming) {
    if (!msg?.id) continue;
    const mine = msg.myReactions || byId.get(msg.id)?.myReactions;
    byId.set(msg.id, mine ? { ...msg, myReactions: mine } : msg);
  }
  return Array.from(byId.values()).sort((a, b) => a.timestampMs - b.timestampMs);
}

export function filterChatSpaces(
  spaces: ChatSpace[],
  options: {
    accountId?: 'all' | string;
    spaceType?: 'all' | ChatSpaceType;
    unreadOnly?: boolean;
    pinnedIds?: Set<string>;
    query?: string;
  },
): ChatSpace[] {
  const normAccount =
    options.accountId && options.accountId !== 'all'
      ? normalizeAccountId(options.accountId)
      : '';
  const q = (options.query || '').trim().toLowerCase();

  return spaces
    .filter((sp) => {
      if (normAccount && normalizeAccountId(sp.accountId) !== normAccount) return false;
      if (options.spaceType && options.spaceType !== 'all' && sp.spaceType !== options.spaceType) {
        return false;
      }
      if (options.unreadOnly && (sp.unreadCount || 0) <= 0) {
        return false;
      }
      if (q) {
        const hay = `${sp.displayName} ${sp.lastMessageText || ''} ${sp.lastMessageSender || ''} ${sp.accountEmail}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const aPinned = options.pinnedIds?.has(a.id) ? 1 : 0;
      const bPinned = options.pinnedIds?.has(b.id) ? 1 : 0;
      if (aPinned !== bPinned) return bPinned - aPinned;
      return b.lastMessageTimeMs - a.lastMessageTimeMs;
    });
}

export function isSameChatCalendarDay(aMs: number, bMs: number): boolean {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function formatChatDateDivider(timestampMs: number, now = Date.now()): string {
  if (isSameChatCalendarDay(timestampMs, now)) return 'Hoje';
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (isSameChatCalendarDay(timestampMs, yesterday.getTime())) return 'Ontem';

  const date = new Date(timestampMs);
  const nowDate = new Date(now);
  const sameYear = date.getFullYear() === nowDate.getFullYear();
  return date.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

export function formatChatTimeShort(timestampMs: number, now = Date.now()): string {
  const date = new Date(timestampMs);
  const nowDate = new Date(now);
  const sameDay =
    date.getFullYear() === nowDate.getFullYear() &&
    date.getMonth() === nowDate.getMonth() &&
    date.getDate() === nowDate.getDate();

  if (sameDay) {
    return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

export function createDemoChatBundle(
  accounts?: ConnectedAccountRecord[],
): {
  spaces: ChatSpace[];
  messagesBySpace: Record<string, ChatMessage[]>;
} {
  const now = Date.now();
  const workAccount = accounts?.[0] || {
    id: 'produto@empresa.com',
    email: 'produto@empresa.com',
    color: '#2563EB',
  };
  const consultAccount = accounts?.[1] || {
    id: 'consultoria@studio.dev',
    email: 'consultoria@studio.dev',
    color: '#059669',
  };

  const space1Id = buildNamespacedChatSpaceId(workAccount.id, 'spaces/demo_produto_q4');
  const space2Id = buildNamespacedChatSpaceId(workAccount.id, 'spaces/demo_dm_ana');
  const space3Id = buildNamespacedChatSpaceId(consultAccount.id, 'spaces/demo_cliente_design');
  const space4Id = buildNamespacedChatSpaceId(consultAccount.id, 'spaces/demo_dm_rafael');

  const messagesBySpace: Record<string, ChatMessage[]> = {
    [space1Id]: [
      {
        id: 'demo_msg_1',
        spaceId: space1Id,
        spaceName: 'spaces/demo_produto_q4',
        accountId: workAccount.id,
        accountEmail: workAccount.email,
        accountColor: workAccount.color,
        senderName: 'Ana Costa',
        senderEmail: 'ana.costa@empresa.com',
        senderInit: 'AC',
        isFromMe: false,
        text: 'Pessoal, subi a revisão do roadmap Q4 na pasta compartilhada. Podemos validar os prazos antes da reunião das 10:30?',
        createTimeIso: new Date(now - 42 * 60_000).toISOString(),
        timestampMs: now - 42 * 60_000,
        isDemo: true,
      },
      {
        id: 'demo_msg_2',
        spaceId: space1Id,
        spaceName: 'spaces/demo_produto_q4',
        accountId: workAccount.id,
        accountEmail: workAccount.email,
        accountColor: workAccount.color,
        senderName: 'Você',
        senderEmail: workAccount.email,
        senderInit: 'VC',
        isFromMe: true,
        text: 'Perfeito, Ana! Estou revisando os itens de integração multi-contas agora.',
        createTimeIso: new Date(now - 28 * 60_000).toISOString(),
        timestampMs: now - 28 * 60_000,
        isDemo: true,
      },
      {
        id: 'demo_msg_3',
        spaceId: space1Id,
        spaceName: 'spaces/demo_produto_q4',
        accountId: workAccount.id,
        accountEmail: workAccount.email,
        accountColor: workAccount.color,
        senderName: 'Marcos Silva',
        senderEmail: 'marcos.silva@empresa.com',
        senderInit: 'MS',
        isFromMe: false,
        text: 'Fechado! Já deixei o link do Google Meet atualizado no convite da agenda.',
        createTimeIso: new Date(now - 11 * 60_000).toISOString(),
        timestampMs: now - 11 * 60_000,
        isDemo: true,
      },
    ],
    [space2Id]: [
      {
        id: 'demo_msg_4',
        spaceId: space2Id,
        spaceName: 'spaces/demo_dm_ana',
        accountId: workAccount.id,
        accountEmail: workAccount.email,
        accountColor: workAccount.color,
        senderName: 'Ana Costa',
        senderEmail: 'ana.costa@empresa.com',
        senderInit: 'AC',
        isFromMe: false,
        text: 'Oi! Conseguiu confirmar o horário da nossa 1:1 de amanhã?',
        createTimeIso: new Date(now - 24 * 60_000).toISOString(),
        timestampMs: now - 24 * 60_000,
        isDemo: true,
      },
    ],
    [space3Id]: [
      {
        id: 'demo_msg_5',
        spaceId: space3Id,
        spaceName: 'spaces/demo_cliente_design',
        accountId: consultAccount.id,
        accountEmail: consultAccount.email,
        accountColor: consultAccount.color,
        senderName: 'Juliana Melo',
        senderEmail: 'juliana@studio.dev',
        senderInit: 'JM',
        isFromMe: false,
        text: 'Aprovaram o protótipo da nova navegação mobile! Enviei o resumo final por e-mail também.',
        createTimeIso: new Date(now - 6 * 60_000).toISOString(),
        timestampMs: now - 6 * 60_000,
        isDemo: true,
      },
    ],
    [space4Id]: [
      {
        id: 'demo_msg_6',
        spaceId: space4Id,
        spaceName: 'spaces/demo_dm_rafael',
        accountId: consultAccount.id,
        accountEmail: consultAccount.email,
        accountColor: consultAccount.color,
        senderName: 'Rafael Lima',
        senderEmail: 'rafael@studio.dev',
        senderInit: 'RL',
        isFromMe: false,
        text: 'Quando puder, me envia a proposta comercial pela conta de consultoria.',
        createTimeIso: new Date(now - 95 * 60_000).toISOString(),
        timestampMs: now - 95 * 60_000,
        isDemo: true,
      },
    ],
  };

  const spaces: ChatSpace[] = [
    {
      id: space3Id,
      spaceName: 'spaces/demo_cliente_design',
      displayName: 'Design System — Cliente',
      spaceType: 'SPACE',
      accountId: consultAccount.id,
      accountEmail: consultAccount.email,
      accountColor: consultAccount.color,
      memberCount: 6,
      lastMessageSender: 'Juliana Melo',
      lastMessageText: 'Aprovaram o protótipo da nova navegação mobile! Enviei o resumo final por e-mail também.',
      lastMessageTimeMs: now - 6 * 60_000,
      unreadCount: 2,
      isDemo: true,
    },
    {
      id: space1Id,
      spaceName: 'spaces/demo_produto_q4',
      displayName: 'Produto & Roadmap Q4',
      spaceType: 'SPACE',
      accountId: workAccount.id,
      accountEmail: workAccount.email,
      accountColor: workAccount.color,
      memberCount: 12,
      lastMessageSender: 'Marcos Silva',
      lastMessageText: 'Fechado! Já deixei o link do Google Meet atualizado no convite da agenda.',
      lastMessageTimeMs: now - 11 * 60_000,
      unreadCount: 1,
      isDemo: true,
    },
    {
      id: space2Id,
      spaceName: 'spaces/demo_dm_ana',
      displayName: 'Ana Costa',
      spaceType: 'DIRECT_MESSAGE',
      accountId: workAccount.id,
      accountEmail: workAccount.email,
      accountColor: workAccount.color,
      memberCount: 2,
      lastMessageSender: 'Ana Costa',
      lastMessageText: 'Oi! Conseguiu confirmar o horário da nossa 1:1 de amanhã?',
      lastMessageTimeMs: now - 24 * 60_000,
      unreadCount: 1,
      isDemo: true,
    },
    {
      id: space4Id,
      spaceName: 'spaces/demo_dm_rafael',
      displayName: 'Rafael Lima',
      spaceType: 'DIRECT_MESSAGE',
      accountId: consultAccount.id,
      accountEmail: consultAccount.email,
      accountColor: consultAccount.color,
      memberCount: 2,
      lastMessageSender: 'Rafael Lima',
      lastMessageText: 'Quando puder, me envia a proposta comercial pela conta de consultoria.',
      lastMessageTimeMs: now - 95 * 60_000,
      unreadCount: 0,
      isDemo: true,
    },
  ];

  return { spaces, messagesBySpace };
}

/** Applies what Google confirmed about the user's own reaction. */
export function setOwnChatReaction(messages: ChatMessage[], messageId: string, emoji: string, added: boolean): ChatMessage[] {
  return messages.map((msg) => {
    if (msg.id !== messageId) return msg;
    const reactions = [...(msg.reactions || [])];
    const idx = reactions.findIndex((r) => r.emoji === emoji);
    if (idx === -1) {
      if (added) reactions.push({ emoji, count: 1 });
    } else {
      reactions[idx] = { ...reactions[idx], count: reactions[idx].count + (added ? 1 : -1) };
    }
    const mine = (msg.myReactions || []).filter((e) => e !== emoji);
    return { ...msg, reactions: reactions.filter((r) => r.count > 0), myReactions: added ? [...mine, emoji] : mine };
  });
}

export function toggleChatMessageReaction(
  messages: ChatMessage[],
  messageId: string,
  emoji: string,
): ChatMessage[] {
  const cleanEmoji = (emoji || '').trim();
  if (!cleanEmoji) return messages;
  return messages.map((msg) => {
    if (msg.id !== messageId) return msg;
    const prevMine = new Set(msg.myReactions || []);
    const hasReacted = prevMine.has(cleanEmoji);
    if (hasReacted) {
      prevMine.delete(cleanEmoji);
    } else {
      prevMine.add(cleanEmoji);
    }
    const existing = [...(msg.reactions || [])];
    const idx = existing.findIndex((r) => r.emoji === cleanEmoji);
    if (hasReacted) {
      if (idx !== -1) {
        const nextCount = existing[idx].count - 1;
        if (nextCount <= 0) existing.splice(idx, 1);
        else existing[idx] = { ...existing[idx], count: nextCount };
      }
    } else if (idx !== -1) {
      existing[idx] = { ...existing[idx], count: existing[idx].count + 1 };
    } else {
      existing.push({ emoji: cleanEmoji, count: 1 });
    }
    const nextMine = Array.from(prevMine);
    return {
      ...msg,
      reactions: existing.length > 0 ? existing : undefined,
      myReactions: nextMine.length > 0 ? nextMine : undefined,
    };
  });
}

export function editChatMessageInList(
  messages: ChatMessage[],
  messageId: string,
  newText: string,
): ChatMessage[] {
  const clean = (newText || '').trim();
  if (!clean) return messages;
  return messages.map((msg) =>
    msg.id === messageId
      ? { ...msg, text: clean, edited: true }
      : msg,
  );
}

export function deleteChatMessageFromList(
  messages: ChatMessage[],
  messageId: string,
): ChatMessage[] {
  return messages.filter((msg) => msg.id !== messageId);
}

export function filterChatMessagesByQuery(
  messages: ChatMessage[],
  query: string,
): ChatMessage[] {
  const q = (query || '').trim().toLowerCase();
  if (!q) return messages;
  return messages.filter((msg) => {
    const hay = `${msg.text} ${msg.senderName} ${msg.senderEmail || ''}`.toLowerCase();
    return hay.includes(q);
  });
}

export function getDemoChatSpaceMembers(space: ChatSpace): ChatSpaceMember[] {
  const baseName = space.displayName || 'Participante';
  const domain = (space.accountEmail.split('@')[1] || 'empresa.com').trim();
  if (space.spaceType === 'DIRECT_MESSAGE') {
    return [
      { id: `${space.id}_me`, displayName: `Você (${space.accountEmail})`, role: 'OWNER' },
      { id: `${space.id}_peer`, displayName: baseName, role: 'MEMBER' },
    ];
  }
  const extraNames = [
    'Juliana Melo',
    `Marcos Silva · ${domain}`,
    `Ana Costa · ${domain}`,
    `Rafael Lima · ${domain}`,
    `Camila Teixeira · ${domain}`,
    `Bruno Almeida · ${domain}`,
    `Fernanda Souza · ${domain}`,
    `Lucas Pereira · ${domain}`,
  ];
  const targetCount = Math.max(2, Math.min(space.memberCount || 4, extraNames.length + 1));
  return [
    { id: `${space.id}_m1`, displayName: `Você (${space.accountEmail})`, role: 'OWNER' },
    ...extraNames.slice(0, targetCount - 1).map((name, idx) => ({
      id: `${space.id}_m${idx + 2}`,
      displayName: name,
      role: 'MEMBER',
    })),
  ];
}
