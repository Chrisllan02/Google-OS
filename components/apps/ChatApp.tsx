import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MessageSquare, Plus, RefreshCw, Search, Settings, X } from 'lucide-react';
import { GoogleIcons } from '../GoogleIcons';
import AccountSwitcherBar from '../AccountSwitcherBar';
import {
  bridge,
  type ChatSpace,
  type ChatSyncMeta,
  type DashboardData,
  type GoogleChatMessage,
} from '../../utils/GASBridge';
import {
  formatShortAccountTag,
  normalizeAccountId,
  type ConnectedAccountRecord,
} from '../../utils/accountsStore';
import { isPhotoUrl } from '../../utils/avatars';
import AccountAlerts, { listAccountProblems, type AccountProblem } from '../chat/AccountAlerts';
import ConversationRow, { type RowHandlers } from '../chat/ConversationRow';
import ConversationPane, { type PaneHandlers } from '../chat/ConversationPane';
import {
  AddPeopleDialog,
  ForwardDialog,
  NewConversationDialog,
  SearchDialog,
  TaskEventDialog,
  type SearchHit,
} from '../chat/dialogs';
import type { JumpTarget } from '../chat/MessageList';
import {
  buildConversations,
  chatMessageLink,
  conversationKey,
  countUnread,
  keepMessageRefs,
  keepRefs,
  matchesFilter,
  type SpaceFilter,
} from '../chat/model';
import { chatTheme, focusRing, IconButton, primaryButton } from '../chat/shared';
import { onSent, useOutbox } from '../chat/store';

interface ChatAppProps {
  onClose: () => void;
  data: DashboardData;
  onUpdateChatSpaces?: (spaces: ChatSpace[]) => void;
  onRefreshDashboard?: () => Promise<void> | void;
  showToast?: (msg: string) => void;
  isDarkMode?: boolean;
  /** Conversa a abrir direto (vindo do hub). */
  initialTarget?: { kind: 'chat' | 'event'; id: string; accountId?: string };
}

interface ChatSpacePrefs {
  pinnedIds: string[];
  mutedIds: string[];
}

type Dialog =
  | { type: 'new' }
  | { type: 'search' }
  | { type: 'people'; spaceId: string }
  | { type: 'forward'; message: GoogleChatMessage }
  | { type: 'task'; message: GoogleChatMessage }
  | null;

const CHAT_SPACE_PREFS_STORAGE_KEY = 'workspace_chat_space_prefs_v1';
const EMPTY_MESSAGES: GoogleChatMessage[] = [];

const FILTERS: Array<[SpaceFilter, string, string]> = [
  ['all', 'Todas', 'chat-filter-all'],
  ['unread', 'Não lidas', 'chat-filter-unread'],
  ['direct', 'Diretas', 'chat-filter-direct'],
  ['spaces', 'Espaços', 'chat-filter-spaces'],
  ['pinned', 'Fixadas', 'chat-filter-pinned'],
];

function loadChatSpacePrefs(): ChatSpacePrefs {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(CHAT_SPACE_PREFS_STORAGE_KEY) || '{}') as Partial<ChatSpacePrefs>;
    const clean = (v: unknown) => (Array.isArray(v) ? v.filter((id): id is string => typeof id === 'string') : []);
    return { pinnedIds: clean(parsed.pinnedIds), mutedIds: clean(parsed.mutedIds) };
  } catch {
    return { pinnedIds: [], mutedIds: [] };
  }
}

const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

export default function ChatApp({
  onClose,
  data,
  onUpdateChatSpaces,
  onRefreshDashboard,
  showToast,
  isDarkMode = false,
  initialTarget,
}: ChatAppProps) {
  const [accounts, setAccounts] = useState<ConnectedAccountRecord[]>(() => bridge.getConnectedAccounts({ provider: 'google' }));
  const [accountFilter, setAccountFilter] = useState<'all' | string>('all');
  const [spaces, setSpaces] = useState<ChatSpace[]>(() => data.chatSpaces || []);
  const [messages, setMessages] = useState<Record<string, GoogleChatMessage[]>>(() => data.chatMessages || {});
  const [meta, setMeta] = useState<ChatSyncMeta>(() => bridge.getChatSyncMeta());
  const [openIds, setOpenIds] = useState<string[]>([]);
  const [focusedId, setFocusedId] = useState('');
  const [engaged, setEngaged] = useState<Set<string>>(() => new Set());
  const [mobileOpen, setMobileOpen] = useState(false);
  const [filter, setFilter] = useState<SpaceFilter>('all');
  const [query, setQuery] = useState('');
  const [prefs, setPrefs] = useState<ChatSpacePrefs>(loadChatSpacePrefs);
  const [syncing, setSyncing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [firstLoad, setFirstLoad] = useState(() => !(data.chatSpaces || []).length);
  const [showAccounts, setShowAccounts] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [jump, setJump] = useState<(JumpTarget & { spaceId: string }) | null>(null);
  const [offline, setOffline] = useState(() => navigator.onLine === false);
  const [width, setWidth] = useState(() => window.innerWidth);
  const [listLimit, setListLimit] = useState(80);

  const rootRef = useRef<HTMLDivElement>(null);
  const spacesRef = useRef(spaces);
  const openRef = useRef(openIds);
  openRef.current = openIds;
  const focusedRef = useRef(focusedId);
  focusedRef.current = focusedId;
  const lastUpdateRef = useRef(Date.now());
  const manualUnreadRef = useRef(new Set<string>());
  /** Falhas ao marcar como lida automaticamente: por conversa (para não repetir logo) e por conta já avisada. */
  const readFailedRef = useRef(new Map<string, { message: number; at: number }>());
  const readWarnedRef = useRef(new Set<string>());
  const autoOpenedRef = useRef(false);
  const filterRef = useRef(accountFilter);
  filterRef.current = accountFilter;
  /** "Enviar como" escolhido por conversa. */
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const identityRef = useRef(new Map<string, string>());
  const outbox = useOutbox();
  const unsentKeys = useMemo(() => new Set(outbox.filter((o) => o.status === 'failed').map((o) => o.key)), [outbox]);
  const targetRef = useRef<ChatAppProps['initialTarget']>(undefined);
  const callbacks = useRef({ onUpdateChatSpaces, onRefreshDashboard, showToast });
  callbacks.current = { onUpdateChatSpaces, onRefreshDashboard, showToast };
  const toast = useCallback((msg: string) => callbacks.current.showToast?.(msg), []);

  const maxPanes = width >= 1500 ? 3 : width >= 1100 ? 2 : 1;
  const maxPanesRef = useRef(maxPanes);
  maxPanesRef.current = maxPanes;

  /** Atualiza a lista; `publish` avisa o resto do app sobre uma mudança feita aqui. */
  const applySpaces = useCallback((next: ChatSpace[], publish = true) => {
    spacesRef.current = keepRefs(spacesRef.current, next);
    setSpaces(spacesRef.current);
    if (publish) callbacks.current.onUpdateChatSpaces?.(next);
  }, []);

  const applySync = useCallback(
    (result: Awaited<ReturnType<typeof bridge.syncChatNow>>) => {
      lastUpdateRef.current = Date.now();
      applySpaces(result.spaces);
      setMessages((prev) => keepMessageRefs(prev, result.messagesBySpace));
      setMeta(result.meta);
    },
    [applySpaces],
  );

  useEffect(() => {
    const unsubscribeAccounts = bridge.subscribeConnectedAccounts((all) => {
      setAccounts(all.filter((a) => a.provider === 'google'));
    });
    const unsubscribeSent = onSent(({ spaceId, spaces: next, messages: list }) => {
      applySpaces(next);
      setMessages((prev) => keepMessageRefs(prev, { [spaceId]: list }));
    });
    const online = () => setOffline(false);
    const goOffline = () => setOffline(true);
    window.addEventListener('online', online);
    window.addEventListener('offline', goOffline);
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((entries) => setWidth(entries[0].contentRect.width));
    if (rootRef.current) observer?.observe(rootRef.current);
    return () => {
      unsubscribeAccounts();
      unsubscribeSent();
      window.removeEventListener('online', online);
      window.removeEventListener('offline', goOffline);
      observer?.disconnect();
    };
  }, [applySpaces]);

  // Dados que o App atualiza em segundo plano.
  useEffect(() => {
    if (!data.chatSpaces?.length) return;
    if (data.chatSpaces !== spacesRef.current) lastUpdateRef.current = Date.now();
    applySpaces(data.chatSpaces, false);
    setMeta(bridge.getChatSyncMeta());
    setFirstLoad(false);
  }, [data.chatSpaces, applySpaces]);

  useEffect(() => {
    if (data.chatMessages) setMessages((prev) => keepMessageRefs(prev, data.chatMessages!));
  }, [data.chatMessages]);

  useEffect(() => {
    if ((data.chatSpaces || []).length) return;
    let mounted = true;
    bridge
      .getChatSpaces()
      .then((loaded) => mounted && applySpaces(loaded, false))
      .catch((err) => mounted && toast(errorText(err, 'Não foi possível carregar as conversas.')))
      .finally(() => mounted && setFirstLoad(false));
    return () => {
      mounted = false;
    };
  }, []);

  const hasLiveAccount = accounts.some((a) => a.status === 'connected');

  useEffect(() => {
    if (!hasLiveAccount) return;
    let running = false;
    let cancelled = false;
    const timer = setInterval(async () => {
      if (running || document.visibilityState !== 'visible' || navigator.onLine === false) return;
      running = true;
      try {
        // Só sincroniza tudo se o App não trouxe dados recentes.
        if (Date.now() - lastUpdateRef.current > 45_000) {
          const result = await bridge.syncChatNow('all');
          if (!cancelled) applySync(result);
        }
        const ids = openRef.current;
        const lists = await Promise.all(ids.map((id) => bridge.getChatMessages(id)));
        if (!cancelled) setMessages((prev) => keepMessageRefs(prev, Object.fromEntries(ids.map((id, i) => [id, lists[i]]))));
      } catch {
        // as falhas de cada conta aparecem nos avisos; a próxima rodada tenta de novo
        if (!cancelled) setMeta(bridge.getChatSyncMeta());
      } finally {
        running = false;
      }
    }, 15_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [hasLiveAccount, applySync]);

  // A cor da conta é a mesma na lista, no painel e nos filtros.
  const colorCache = useRef(new WeakMap<ChatSpace, ChatSpace>());
  const colored = useMemo(() => {
    const colors = new Map(accounts.map((a) => [normalizeAccountId(a.id), a.color]));
    return spaces.map((sp) => {
      const color = colors.get(normalizeAccountId(sp.accountId || sp.accountEmail));
      if (!color || color === sp.accountColor) return sp;
      const cached = colorCache.current.get(sp);
      if (cached?.accountColor === color) return cached;
      const next = { ...sp, accountColor: color };
      colorCache.current.set(sp, next);
      return next;
    });
  }, [spaces, accounts]);

  const pinned = useMemo(() => new Set(prefs.pinnedIds), [prefs.pinnedIds]);
  const muted = useMemo(() => new Set(prefs.mutedIds), [prefs.mutedIds]);
  const conversations = useMemo(
    () => buildConversations(colored, { accountId: accountFilter, pinned, muted }),
    [colored, accountFilter, pinned, muted],
  );
  const allConversations = useMemo(
    () => buildConversations(colored, { accountId: 'all', pinned, muted }),
    [colored, pinned, muted],
  );
  const visible = useMemo(() => conversations.filter((c) => matchesFilter(c, filter, query)), [conversations, filter, query]);
  const unread = useMemo(() => countUnread(spaces, muted), [spaces, muted]);
  const shownUnread = accountFilter === 'all' ? unread.total : unread.byAccount[normalizeAccountId(accountFilter)] || 0;

  const avatarByName = useMemo(() => {
    const map = new Map<string, string>();
    for (const sp of spaces) if (sp.spaceType === 'DIRECT_MESSAGE' && sp.avatar) map.set(sp.displayName.toLowerCase(), sp.avatar);
    for (const a of accounts) if (a.avatar) map.set(a.email.toLowerCase(), a.avatar);
    return map;
  }, [spaces, accounts]);
  const avatarRef = useRef(avatarByName);
  avatarRef.current = avatarByName;
  const avatarFor = useCallback((...candidates: Array<string | undefined>) => {
    for (const c of candidates) {
      if (!c) continue;
      if (isPhotoUrl(c)) return c;
      const found = avatarRef.current.get(c.toLowerCase());
      if (found && isPhotoUrl(found)) return found;
    }
    return undefined;
  }, []);
  const userRef = useRef(data.user);
  userRef.current = data.user;
  const resolveMessageAvatar = useCallback(
    (m: GoogleChatMessage) => {
      if (!m.isFromMe) return avatarFor(m.senderAvatar, m.senderEmail, m.senderName);
      const user = userRef.current;
      const sameUser = user?.email && normalizeAccountId(user.email) === normalizeAccountId(m.accountEmail);
      return avatarFor(m.senderAvatar, m.accountEmail, sameUser ? user?.avatar : undefined);
    },
    [avatarFor],
  );

  /** Só as contas do filtro atual são marcadas como lidas. */
  const inFilter = useCallback(
    (s: ChatSpace) => filterRef.current === 'all' || normalizeAccountId(s.accountId) === normalizeAccountId(filterRef.current),
    [],
  );

  const open = useCallback((requested: string, aside = false, exact = false) => {
    let target = spacesRef.current.find((s) => s.id === requested);
    if (!target) return;
    const key = conversationKey(target);
    if (!exact) {
      // Clicar de novo na conversa não troca o "Enviar como" já escolhido.
      const chosen = spacesRef.current.find((s) => s.id === identityRef.current.get(key));
      if (chosen && inFilter(chosen)) target = chosen;
    }
    const spaceId = target.id;
    identityRef.current.set(key, spaceId);
    manualUnreadRef.current.delete(conversationKey(target));
    setOpenIds((current) => {
      const max = maxPanesRef.current;
      const keyOf = (id: string) => {
        const sp = spacesRef.current.find((s) => s.id === id);
        return sp ? conversationKey(sp) : id;
      };
      const same = current.findIndex((id) => keyOf(id) === conversationKey(target));
      if (same >= 0) return current.map((id, i) => (i === same ? spaceId : id));
      if (aside && max > 1) return [...current, spaceId].slice(-max);
      const at = current.indexOf(focusedRef.current);
      if (at < 0) return [spaceId, ...current].slice(0, max);
      return current.map((id, i) => (i === at ? spaceId : id));
    });
    setFocusedId(spaceId);
    setEngaged((prev) => new Set(prev).add(spaceId));
    setMobileOpen(true);
  }, [inFilter]);

  useEffect(() => {
    if (initialTarget?.kind !== 'chat' || targetRef.current === initialTarget) return;
    const account = normalizeAccountId(initialTarget.accountId || '');
    const found =
      spaces.find((s) => s.id === initialTarget.id) ||
      spaces.find((s) => s.spaceName === initialTarget.id && (!account || normalizeAccountId(s.accountId) === account));
    if (!found) return;
    targetRef.current = initialTarget;
    autoOpenedRef.current = true;
    open(found.id, false, true);
  }, [initialTarget, spaces, open]);

  // Em telas largas já abre a conversa mais recente, sem marcá-la como lida.
  useEffect(() => {
    if (autoOpenedRef.current || width < 768 || !conversations.length) return;
    autoOpenedRef.current = true;
    if (openRef.current.length === 0) {
      setOpenIds([conversations[0].space.id]);
      setFocusedId(conversations[0].space.id);
    }
  }, [conversations, width]);

  const siblings = useCallback((spaceId: string) => {
    const target = spacesRef.current.find((s) => s.id === spaceId);
    return target ? spacesRef.current.filter((s) => conversationKey(s) === conversationKey(target)) : [];
  }, []);

  const handlers = useMemo<PaneHandlers & RowHandlers>(() => {
    const toggleIn = (field: keyof ChatSpacePrefs, spaceId: string, on: string, off: string) => {
      const ids = siblings(spaceId).map((s) => s.id);
      const active = ids.some((id) => prefsRef.current[field].includes(id));
      setPrefs((p) => {
        const next = {
          ...p,
          [field]: active ? p[field].filter((id) => !ids.includes(id)) : [...p[field], spaceId],
        };
        try {
          window.localStorage.setItem(CHAT_SPACE_PREFS_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // armazenamento indisponível
        }
        return next;
      });
      toast(active ? off : on);
    };
    return {
      open,
      togglePin: (spaceId) => toggleIn('pinnedIds', spaceId, 'Conversa fixada no topo.', 'Conversa desafixada.'),
      toggleMute: (spaceId) => toggleIn('mutedIds', spaceId, 'Conversa silenciada.', 'Notificações da conversa ativadas.'),
      seen: async (spaceId) => {
        const group = siblings(spaceId);
        const pending = group.filter((s) => s.unreadCount > 0 && inFilter(s));
        if (!pending.length || manualUnreadRef.current.has(conversationKey(group[0]))) return;
        for (const sp of pending) {
          const failed = readFailedRef.current.get(sp.id);
          if (failed && failed.message === sp.lastMessageTimeMs && Date.now() - failed.at < 60_000) continue;
          const account = normalizeAccountId(sp.accountId);
          try {
            applySpaces(await bridge.markChatSpaceRead(sp.id));
            readFailedRef.current.delete(sp.id);
            readWarnedRef.current.delete(account);
          } catch (err) {
            readFailedRef.current.set(sp.id, { message: sp.lastMessageTimeMs, at: Date.now() });
            if (!readWarnedRef.current.has(account)) {
              readWarnedRef.current.add(account);
              toast(errorText(err, 'Não foi possível marcar como lida.'));
            }
          }
        }
      },
      toggleUnread: async (spaceId) => {
        const group = siblings(spaceId).filter(inFilter);
        if (!group.length) return;
        const unreadOnes = group.filter((s) => s.unreadCount > 0);
        try {
          if (unreadOnes.length) {
            manualUnreadRef.current.delete(conversationKey(group[0]));
            for (const sp of unreadOnes) applySpaces(await bridge.markChatSpaceRead(sp.id));
            toast('Marcada como lida.');
          } else {
            manualUnreadRef.current.add(conversationKey(group[0]));
            applySpaces(await bridge.toggleChatSpaceUnread(group.some((s) => s.id === spaceId) ? spaceId : group[0].id));
            toast('Marcada como não lida.');
          }
        } catch (err) {
          toast(errorText(err, 'Não foi possível alterar a conversa.'));
        }
      },
      messagesChanged: (spaceId, list, nextSpaces) => {
        setMessages((prev) => keepMessageRefs(prev, { [spaceId]: list }));
        if (nextSpaces) applySpaces(nextSpaces);
      },
      switchSpace: (from, to) => {
        if (!spacesRef.current.some((s) => s.id === to)) {
          toast('Sincronize para enviar por essa conta.');
          return;
        }
        identityRef.current.set(conversationKey(spacesRef.current.find((s) => s.id === to)!), to);
        setOpenIds((cur) => cur.map((id) => (id === from ? to : id)));
        setFocusedId(to);
        setEngaged((prev) => new Set(prev).add(to));
      },
      close: (spaceId) => {
        // No celular "voltar" só mostra a lista; a conversa segue aberta.
        if (window.innerWidth < 768) setMobileOpen(false);
        else setOpenIds((cur) => cur.filter((id) => id !== spaceId));
      },
      addPeople: (spaceId) => setDialog({ type: 'people', spaceId }),
      forward: (message) => setDialog({ type: 'forward', message }),
      toTask: (message) => setDialog({ type: 'task', message }),
      copyLink: (spaceId, message) => {
        const sp = spacesRef.current.find((s) => s.id === spaceId);
        const link = sp && chatMessageLink(sp, message);
        if (!link) return;
        navigator.clipboard?.writeText(link).then(
          () => toast('Link copiado.'),
          () => toast('Não foi possível copiar.'),
        );
      },
    };
  }, [open, siblings, inFilter, applySpaces, toast]);

  const sync = async (target: string = accountFilter) => {
    setSyncing(true);
    try {
      const result = await bridge.syncChatNow(target, { full: true });
      applySync(result);
      const failing = result.meta.accountDiagnostics.filter(
        (d) => d.status !== 'connected' && (target === 'all' || d.accountId === target),
      ).length;
      toast(failing ? `${failing} conta(s) com problema. Veja os avisos.` : 'Google Chat sincronizado.');
    } catch (err) {
      setMeta(bridge.getChatSyncMeta());
      toast(errorText(err, 'Falha ao sincronizar o Google Chat.'));
    } finally {
      setSyncing(false);
    }
  };

  const connect = async (email?: string, forceConsent?: boolean) => {
    setAdding(true);
    try {
      const res = await bridge.addGoogleAccount(email, forceConsent ? { forceConsent: true } : undefined);
      applySync(await bridge.syncChatNow('all'));
      await callbacks.current.onRefreshDashboard?.();
      toast(res.account?.email ? `Conta ${res.account.email} conectada.` : 'Conta Google conectada.');
    } catch (err) {
      const msg = errorText(err, '');
      const code = (err as { code?: string })?.code || msg;
      if (msg && !code.includes('popup-closed-by-user')) toast(msg);
    } finally {
      setAdding(false);
    }
  };

  const removeAccount = async (accountId: string) => {
    try {
      await bridge.disconnectAccount(accountId);
      const loaded = await bridge.getChatSpaces();
      applySpaces(loaded);
      setMeta(bridge.getChatSyncMeta());
      setOpenIds((cur) => cur.filter((id) => loaded.some((s) => s.id === id)));
      if (accountFilter === accountId) setAccountFilter('all');
      await callbacks.current.onRefreshDashboard?.();
      toast('Conta removida.');
    } catch (err) {
      toast(errorText(err, 'Não foi possível remover a conta.'));
    }
  };

  const markAllRead = async () => {
    try {
      manualUnreadRef.current.clear();
      applySpaces(await bridge.markAllChatSpacesRead(accountFilter));
      toast('Conversas marcadas como lidas.');
    } catch (err) {
      // A mensagem diz quantas falharam; essas voltam a ficar não lidas.
      applySpaces(await bridge.getChatSpaces());
      toast(errorText(err, 'Não foi possível marcar como lidas.'));
    }
  };

  const resolveProblem = (p: AccountProblem) => {
    if (p.action === 'retry') void sync(p.accountId);
    else void connect(p.email, p.action === 'authorize');
  };

  const openHit = (hit: SearchHit) => {
    setDialog(null);
    if (!spacesRef.current.some((s) => s.id === hit.space.id)) applySpaces([hit.space, ...spacesRef.current], false);
    setMessages((prev) => {
      const list = prev[hit.space.id] || [];
      if (list.some((m) => m.id === hit.message.id)) return prev;
      return { ...prev, [hit.space.id]: [...list, hit.message].sort((a, b) => a.timestampMs - b.timestampMs) };
    });
    open(hit.space.id, false, true);
    setJump({ spaceId: hit.space.id, messageId: hit.message.id, nonce: Date.now() });
  };

  const problems = useMemo(() => listAccountProblems(accounts, meta), [accounts, meta]);

  // Sem conta conectada, deriva das conversas (modo de demonstração).
  const accountList = useMemo<ConnectedAccountRecord[]>(() => {
    if (accounts.length) return accounts;
    const seen = new Map<string, ConnectedAccountRecord>();
    for (const sp of spaces) {
      const id = normalizeAccountId(sp.accountId || sp.accountEmail);
      if (!id || seen.has(id)) continue;
      seen.set(id, {
        id,
        provider: 'local',
        identifier: sp.accountEmail || id,
        email: sp.accountEmail || id,
        name: (sp.accountEmail || id).split('@')[0],
        avatar: '',
        color: sp.accountColor,
        addedAt: 0,
        status: 'connected',
        capabilities: ['mail', 'calendar', 'chat'],
      });
    }
    return Array.from(seen.values());
  }, [accounts, spaces]);

  const usableAccounts = useMemo(
    () => accounts.filter((a) => a.status === 'connected').map((a) => ({ id: a.id, email: a.email, color: a.color })),
    [accounts],
  );

  const panes = useMemo(() => {
    const found = openIds.map((id) => colored.find((s) => s.id === id)).filter((s): s is ChatSpace => Boolean(s));
    if (found.length <= maxPanes) return found;
    const focused = found.find((s) => s.id === focusedId) || found[0];
    const keep = new Set([focused, ...found.filter((s) => s !== focused)].slice(0, maxPanes));
    return found.filter((s) => keep.has(s));
  }, [openIds, colored, maxPanes, focusedId]);

  const openKeys = useMemo(() => new Set(panes.map(conversationKey)), [panes]);
  const t = chatTheme(isDarkMode);
  const peopleSpace = dialog?.type === 'people' ? colored.find((s) => s.id === dialog.spaceId) : undefined;
  const showThread = mobileOpen && panes.length > 0;

  return (
    <div ref={rootRef} className={`flex flex-col h-full w-full overflow-hidden ${t.surface}`}>
      <header
        className={`items-center justify-between gap-2 px-3 py-2 border-b shrink-0 relative z-40 ${t.border} ${t.panel} ${
          showThread ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <GoogleIcons.Chat className="w-7 h-7 shrink-0" />
          <h1 className="text-base sm:text-lg font-semibold truncate">Google Chat</h1>
          {shownUnread > 0 && (
            <span className={`hidden sm:inline px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap bg-[#1a73e8]/15 ${t.link}`}>
              {shownUnread} não {shownUnread === 1 ? 'lida' : 'lidas'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <IconButton label="Buscar em conversas e mensagens" onClick={() => setDialog({ type: 'search' })}>
            <Search className="w-4 h-4" />
          </IconButton>
          <IconButton label="Sincronizar conversas" disabled={syncing} onClick={() => void sync()}>
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
          </IconButton>
          <div className="relative" onKeyDown={(e) => e.key === 'Escape' && setShowAccounts(false)}>
            <IconButton label="Contas do Chat" active={showAccounts} aria-expanded={showAccounts} onClick={() => setShowAccounts((v) => !v)}>
              <Settings className="w-4 h-4" />
            </IconButton>
            {showAccounts && (
              <div className={`absolute right-0 top-full mt-2 w-72 rounded-2xl border shadow-2xl z-50 p-3 space-y-3 ${t.pop}`}>
                <AccountSwitcherBar
                  accounts={accountList}
                  selectedAccountId={accountFilter}
                  onSelectAccount={(id) => {
                    setAccountFilter(id);
                    setShowAccounts(false);
                  }}
                  onAddAccount={() => connect()}
                  onReconnectAccount={(acc) => connect(acc.email)}
                  onRemoveAccount={removeAccount}
                  countsByAccount={unread.byAccount}
                  isDarkMode={isDarkMode}
                  busy={adding}
                  compact
                  alignRight={false}
                />
                <button type="button" onClick={() => void connect()} disabled={adding} data-testid="chat-add-workspace-account-btn" className={`${primaryButton} w-full`}>
                  <Plus className="w-4 h-4" />
                  {adding ? 'Conectando...' : 'Conectar conta Google'}
                </button>
              </div>
            )}
          </div>
          <IconButton label="Fechar Google Chat" onClick={onClose}>
            <X className="w-4 h-4" />
          </IconButton>
        </div>
      </header>

      <AccountAlerts problems={problems} offline={offline} busy={adding || syncing} isDarkMode={isDarkMode} onAction={resolveProblem} />

      <div className="flex-1 min-h-0 flex overflow-hidden">
        <aside
          aria-label="Conversas"
          className={`${showThread ? 'hidden md:flex' : 'flex'} w-full md:w-[300px] lg:w-[340px] shrink-0 flex-col border-r ${t.border} ${t.panel}`}
        >
          <div className={`p-2.5 space-y-2 border-b ${t.border}`}>
            <div className="flex items-center gap-2">
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filtrar conversas"
                aria-label="Filtrar conversas"
                className={`flex-1 min-w-0 px-3.5 h-9 text-xs rounded-full border outline-none ${t.field}`}
              />
              <button
                type="button"
                data-testid="chat-new-conversation-btn"
                onClick={() => setDialog({ type: 'new' })}
                aria-label="Nova conversa"
                title="Nova conversa ou espaço"
                className={`w-9 h-9 rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white flex items-center justify-center shrink-0 cursor-pointer ${focusRing}`}
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1" role="group" aria-label="Filtro de conversas">
              {FILTERS.map(([id, label, testId]) => (
                <button
                  key={id}
                  type="button"
                  data-testid={testId}
                  aria-pressed={filter === id}
                  onClick={() => setFilter(id)}
                  className={`px-2.5 py-1 min-h-[28px] rounded-full text-[11px] font-medium cursor-pointer ${focusRing} ${
                    filter === id ? 'bg-[#1a73e8] text-white' : isDarkMode ? 'bg-white/10' : 'bg-black/5'
                  }`}
                >
                  {label}
                  {id === 'unread' && shownUnread > 0 ? ` ${shownUnread}` : ''}
                </button>
              ))}
            </div>

            {accountList.length > 1 && (
              <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto" data-testid="chat-account-pills" role="group" aria-label="Filtrar por conta">
                {[null, ...accountList].map((acc) => {
                  const id = acc ? normalizeAccountId(acc.id) : 'all';
                  const selected = normalizeAccountId(accountFilter) === id;
                  const count = acc ? unread.byAccount[id] || 0 : 0;
                  const broken = acc ? problems.some((p) => p.accountId === acc.id) : false;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={selected}
                      title={acc?.email}
                      onClick={() => setAccountFilter(selected ? 'all' : id)}
                      style={selected && acc ? { borderColor: acc.color, backgroundColor: `${acc.color}26` } : undefined}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium cursor-pointer ${focusRing} ${
                        selected && !acc ? 'border-[#1a73e8] bg-[#1a73e8]/15' : t.border
                      }`}
                    >
                      {acc && <span className="w-2 h-2 rounded-full" style={{ backgroundColor: acc.color }} />}
                      <span className="truncate max-w-[110px]">{acc ? formatShortAccountTag(acc.email) : 'Todas as contas'}</span>
                      {count > 0 && <strong className="tabular-nums">{count}</strong>}
                      {broken && (
                        <span aria-label="conta com problema" className="text-amber-600 font-bold">
                          !
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {spaces.some((s) => s.unreadCount > 0) && (
              <button type="button" data-testid="chat-mark-all-read" onClick={() => void markAllRead()} className={`block ml-auto text-[11px] font-medium hover:underline cursor-pointer ${t.link} ${focusRing}`}>
                Marcar todas como lidas
              </button>
            )}
          </div>

          <ul className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
            {visible.slice(0, listLimit).map((c) => (
              <ConversationRow
                key={c.key}
                conversation={c}
                active={openKeys.has(c.key)}
                canOpenAside={maxPanes > 1}
                avatar={avatarFor(c.space.avatar, c.space.displayName)}
                unsent={unsentKeys.has(c.key)}
                handlers={handlers}
                isDarkMode={isDarkMode}
              />
            ))}
            {visible.length > listLimit && (
              <li className="text-center py-2">
                <button type="button" onClick={() => setListLimit((v) => v + 80)} className={`text-xs font-medium cursor-pointer ${t.link} ${focusRing}`}>
                  Mostrar mais {visible.length - listLimit}
                </button>
              </li>
            )}
            {visible.length === 0 && (
              <li className={`px-4 py-10 text-center text-sm space-y-3 ${t.muted}`} role="status">
                <MessageSquare className="w-8 h-8 mx-auto opacity-50" />
                <p>
                  {firstLoad
                    ? 'Carregando conversas...'
                    : accounts.length === 0 && spaces.length === 0
                      ? 'Conecte uma conta Google para ver as conversas.'
                      : spaces.length === 0
                        ? 'Nenhuma conversa sincronizada.'
                        : 'Nenhuma conversa neste filtro.'}
                </p>
                {!firstLoad && spaces.length > 0 && (
                  <button
                    type="button"
                    className={primaryButton}
                    onClick={() => {
                      setFilter('all');
                      setAccountFilter('all');
                      setQuery('');
                    }}
                  >
                    Ver todas as conversas
                  </button>
                )}
                {!firstLoad && spaces.length === 0 && (
                  <button type="button" disabled={adding || syncing} className={primaryButton} onClick={() => void (accounts.length ? sync('all') : connect())}>
                    {accounts.length ? 'Sincronizar' : 'Conectar conta Google'}
                  </button>
                )}
              </li>
            )}
          </ul>
        </aside>

        <main className={`${showThread ? 'flex' : 'hidden md:flex'} flex-1 min-w-0 min-h-0`}>
          {panes.map((space) => (
            <div
              key={conversationKey(space)}
              className={`flex-1 min-w-0 min-h-0 border-r last:border-r-0 ${t.border} ${
                space.id === focusedId || panes.length === 1 ? 'flex' : 'hidden md:flex'
              }`}
              onPointerDownCapture={() => {
                setFocusedId(space.id);
                setEngaged((prev) => (prev.has(space.id) ? prev : new Set(prev).add(space.id)));
              }}
              onFocusCapture={() => setFocusedId(space.id)}
            >
              <ConversationPane
                space={space}
                messages={messages[space.id] || EMPTY_MESSAGES}
                jump={jump?.spaceId === space.id ? jump : null}
                engaged={engaged.has(space.id)}
                focused={space.id === focusedId || panes.length === 1}
                unread={siblings(space.id).reduce((n, s) => n + (inFilter(s) ? s.unreadCount || 0 : 0), 0)}
                pinned={siblings(space.id).some((s) => pinned.has(s.id))}
                muted={siblings(space.id).some((s) => muted.has(s.id))}
                canClose={panes.length > 1}
                avatar={avatarFor(space.avatar, space.displayName)}
                resolveAvatar={resolveMessageAvatar}
                handlers={handlers}
                isDarkMode={isDarkMode}
                showToast={toast}
              />
            </div>
          ))}
          {panes.length === 0 && (
            <div className={`flex-1 flex flex-col items-center justify-center p-6 text-center ${t.muted}`}>
              <GoogleIcons.Chat className="w-12 h-12 mb-3 opacity-80" />
              <p className="text-base font-medium">Selecione uma conversa</p>
              <p className="text-sm max-w-sm">As conversas de todas as contas conectadas ficam na mesma lista.</p>
            </div>
          )}
        </main>
      </div>

      {dialog?.type === 'new' && (
        <NewConversationDialog
          accounts={usableAccounts}
          initialAccountId={usableAccounts.find((a) => normalizeAccountId(a.id) === normalizeAccountId(accountFilter))?.id || ''}
          onCreated={(space, next) => {
            applySpaces(next);
            open(space.id);
          }}
          isDarkMode={isDarkMode}
          onClose={() => setDialog(null)}
          showToast={toast}
        />
      )}
      {dialog?.type === 'search' && (
        <SearchDialog
          accountId={accountFilter}
          conversations={conversations}
          onOpen={openHit}
          onOpenConversation={(spaceId) => {
            setDialog(null);
            open(spaceId);
          }}
          isDarkMode={isDarkMode}
          onClose={() => setDialog(null)}
        />
      )}
      {peopleSpace && <AddPeopleDialog space={peopleSpace} isDarkMode={isDarkMode} onClose={() => setDialog(null)} showToast={toast} />}
      {dialog?.type === 'forward' && (
        <ForwardDialog message={dialog.message} conversations={allConversations} isDarkMode={isDarkMode} onClose={() => setDialog(null)} showToast={toast} />
      )}
      {dialog?.type === 'task' && (
        <TaskEventDialog
          message={dialog.message}
          accounts={usableAccounts}
          onSaved={() => void callbacks.current.onRefreshDashboard?.()}
          isDarkMode={isDarkMode}
          onClose={() => setDialog(null)}
          showToast={toast}
        />
      )}
    </div>
  );
}
