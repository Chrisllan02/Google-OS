import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronUp,
  CornerDownRight,
  ExternalLink,
  HardDrive,
  Hash,
  Loader2,
  MessageSquare,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Smile,
  Users,
  X,
} from 'lucide-react';
import { GoogleIcons } from '../GoogleIcons';
import AccountSwitcherBar from '../AccountSwitcherBar';
import {
  bridge,
  type ChatSpace,
  type ChatSpaceMember,
  type ChatSyncMeta,
  type DashboardData,
  type GoogleChatMessage,
} from '../../utils/GASBridge';
import { formatShortAccountTag, pickAccountColor, type ConnectedAccountRecord } from '../../utils/accountsStore';
import {
  filterChatSpaces,
  formatChatTimeShort,
  isConsumerGmailAddress,
} from '../../utils/chatLogic';
import { extractAccountOrganization } from '../../utils/multiAccountLogic';
import { GOOGLE_CHAT_CONSOLE_CONFIG_URL } from '../../utils/googleWorkspaceApi';

interface ChatAppProps {
  onClose: () => void;
  data: DashboardData;
  onUpdateChatSpaces?: (spaces: ChatSpace[]) => void;
  onRefreshDashboard?: () => Promise<void> | void;
  showToast?: (msg: string) => void;
  isDarkMode?: boolean;
}

type SpaceTab = 'all' | 'spaces' | 'direct';

export default function ChatApp({
  onClose,
  data,
  onUpdateChatSpaces,
  onRefreshDashboard,
  showToast,
  isDarkMode = false,
}: ChatAppProps) {
  const [accounts, setAccounts] = useState<ConnectedAccountRecord[]>(() =>
    bridge.getConnectedAccounts({ capability: 'chat' }),
  );
  const [selectedAccountId, setSelectedAccountId] = useState<'all' | string>('all');
  const [spaces, setSpaces] = useState<ChatSpace[]>(() => data.chatSpaces || []);
  const [messagesBySpace, setMessagesBySpace] = useState<Record<string, GoogleChatMessage[]>>(
    () => data.chatMessages || {},
  );
  const [syncMeta, setSyncMeta] = useState<ChatSyncMeta>(() => bridge.getChatSyncMeta());
  const [activeSpaceId, setActiveSpaceId] = useState<string | null>(() => {
    const first = (data.chatSpaces || [])[0];
    return first ? first.id : null;
  });
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [spaceTab, setSpaceTab] = useState<SpaceTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [draftBySpaceId, setDraftBySpaceId] = useState<Record<string, string>>({});
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isAddingAccount, setIsAddingAccount] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [replyThread, setReplyThread] = useState<{ threadName: string; preview: string; senderName: string } | null>(null);
  const [showMembersPopover, setShowMembersPopover] = useState(false);
  const [spaceMembers, setSpaceMembers] = useState<ChatSpaceMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [showSettingsPopover, setShowSettingsPopover] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [openingDrivePicker, setOpeningDrivePicker] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const settingsPopoverRef = useRef<HTMLDivElement>(null);
  const membersPopoverRef = useRef<HTMLDivElement>(null);
  const emojiPopoverRef = useRef<HTMLDivElement>(null);
  const initialSpacesFetchedRef = useRef(false);
  const pollInFlightRef = useRef(false);
  const activeSpaceIdRef = useRef<string | null>(activeSpaceId);
  activeSpaceIdRef.current = activeSpaceId;
  const selectedAccountRef = useRef<'all' | string>(selectedAccountId);
  selectedAccountRef.current = selectedAccountId;
  const onUpdateChatSpacesRef = useRef(onUpdateChatSpaces);
  onUpdateChatSpacesRef.current = onUpdateChatSpaces;

  useEffect(() => {
    const unsubscribe = bridge.subscribeConnectedAccounts((all) => {
      setAccounts(all.filter((a) => a.capabilities.includes('chat')));
    });
    const onOutside = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (settingsPopoverRef.current && !settingsPopoverRef.current.contains(target)) {
        setShowSettingsPopover(false);
      }
      if (membersPopoverRef.current && !membersPopoverRef.current.contains(target)) {
        setShowMembersPopover(false);
      }
      if (emojiPopoverRef.current && !emojiPopoverRef.current.contains(target)) {
        setShowEmojiPicker(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => {
      unsubscribe();
      document.removeEventListener('mousedown', onOutside);
    };
  }, []);

  useEffect(() => {
    const incoming = data.chatSpaces || [];
    if (incoming.length > 0) {
      setSpaces(incoming);
      setSyncMeta(bridge.getChatSyncMeta());
      setActiveSpaceId((prev) => {
        if (prev && incoming.some((s) => s.id === prev)) return prev;
        return incoming[0]?.id ?? null;
      });
      return;
    }
    if (initialSpacesFetchedRef.current) return;
    initialSpacesFetchedRef.current = true;
    let mounted = true;
    bridge.getChatSpaces().then((loaded) => {
      if (!mounted) return;
      setSpaces(loaded);
      setSyncMeta(bridge.getChatSyncMeta());
      setActiveSpaceId((prev) => {
        if (prev && loaded.some((s) => s.id === prev)) return prev;
        return loaded[0]?.id ?? null;
      });
    });
    return () => {
      mounted = false;
    };
  }, [data.chatSpaces]);

  const hasConnectedChatAccount = useMemo(
    () => accounts.some((a) => a.provider !== 'local' && a.status === 'connected'),
    [accounts],
  );

  useEffect(() => {
    if (!hasConnectedChatAccount) return;
    let cancelled = false;
    const runPoll = async () => {
      if (cancelled || pollInFlightRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      pollInFlightRef.current = true;
      try {
        const result = await bridge.syncChatNow(selectedAccountRef.current);
        if (cancelled) return;
        setSpaces(result.spaces);
        setMessagesBySpace((prev) => ({ ...prev, ...result.messagesBySpace }));
        setSyncMeta(result.meta);
        onUpdateChatSpacesRef.current?.(result.spaces);
        const currentActiveId = activeSpaceIdRef.current;
        if (currentActiveId && !result.messagesBySpace[currentActiveId]) {
          const activeMsgs = await bridge.getChatMessages(currentActiveId);
          if (!cancelled) {
            setMessagesBySpace((prev) => ({ ...prev, [currentActiveId]: activeMsgs }));
          }
        }
      } catch {
        // silent background poll
      } finally {
        pollInFlightRef.current = false;
      }
    };
    const interval = setInterval(() => {
      void runPoll();
    }, 25_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [hasConnectedChatAccount]);

  useEffect(() => {
    if (!activeSpaceId) return;
    let cancelled = false;
    setLoadingMessages(true);
    setReplyThread(null);
    setShowMembersPopover(false);
    setSpaceMembers([]);
    bridge
      .getChatMessages(activeSpaceId)
      .then((msgs) => {
        if (cancelled) return;
        setMessagesBySpace((prev) => ({ ...prev, [activeSpaceId]: msgs }));
        setHasOlderMessages(bridge.hasOlderChatMessages(activeSpaceId));
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSpaceId]);

  const effectiveAccounts = useMemo<ConnectedAccountRecord[]>(() => {
    if (accounts.length > 0) return accounts;
    const seen = new Map<string, ConnectedAccountRecord>();
    for (const sp of spaces) {
      if (!sp.accountId || seen.has(sp.accountId)) continue;
      seen.set(sp.accountId, {
        id: sp.accountId,
        provider: 'local',
        identifier: sp.accountEmail,
        email: sp.accountEmail,
        name: sp.accountEmail.split('@')[0],
        avatar: '',
        color: sp.accountColor || '#1a73e8',
        addedAt: 0,
        status: 'connected',
        capabilities: ['mail', 'calendar', 'chat'],
      });
    }
    return Array.from(seen.values());
  }, [accounts, spaces]);

  const totalUnreadChats = useMemo(
    () => spaces.reduce((sum, sp) => sum + Math.max(0, sp.unreadCount || 0), 0),
    [spaces],
  );

  const accountById = useMemo(() => {
    const map = new Map<string, ConnectedAccountRecord>();
    for (const acc of effectiveAccounts) {
      map.set((acc.id || acc.email).toLowerCase(), acc);
    }
    return map;
  }, [effectiveAccounts]);

  const formatCorporateAccountLabel = (
    email: string,
    colorHint?: string,
  ): { orgLabel: string; email: string; color: string } => {
    const cleanEmail = (email || '').trim();
    const record = accountById.get(cleanEmail.toLowerCase());
    const identity = extractAccountOrganization(cleanEmail);
    const localPart = cleanEmail.split('@')[0] || cleanEmail;
    const orgLabel = identity.kind === 'workspace' ? `${identity.label} (${localPart})` : cleanEmail;
    const color = colorHint || record?.color || pickAccountColor(cleanEmail, effectiveAccounts);
    return { orgLabel, email: cleanEmail, color };
  };

  const unreadByAccount = useMemo(() => {
    const map: Record<string, number> = {};
    for (const sp of spaces) {
      map[sp.accountId] = (map[sp.accountId] || 0) + Math.max(0, sp.unreadCount || 0);
    }
    return map;
  }, [spaces]);

  const filteredSpaces = useMemo(
    () =>
      filterChatSpaces(spaces, {
        accountId: selectedAccountId,
        query: searchQuery,
        spaceType:
          spaceTab === 'all'
            ? 'all'
            : spaceTab === 'direct'
              ? 'DIRECT_MESSAGE'
              : 'SPACE',
      }),
    [spaces, selectedAccountId, searchQuery, spaceTab],
  );

  const activeSpace = useMemo(
    () =>
      filteredSpaces.find((s) => s.id === activeSpaceId) ??
      spaces.find((s) => s.id === activeSpaceId) ??
      filteredSpaces[0] ??
      null,
    [filteredSpaces, spaces, activeSpaceId],
  );

  const activeMessages = activeSpace ? messagesBySpace[activeSpace.id] || [] : [];
  const activeDraftText = activeSpace ? draftBySpaceId[activeSpace.id] || '' : '';

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeSpace?.id, activeMessages.length]);

  const handleSelectSpace = async (space: ChatSpace) => {
    setActiveSpaceId(space.id);
    setMobileShowThread(true);
    if (space.unreadCount > 0) {
      const updated = await bridge.markChatSpaceRead(space.id);
      setSpaces(updated);
      onUpdateChatSpaces?.(updated);
    }
  };

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      const result = await bridge.syncChatNow(selectedAccountId);
      setSpaces(result.spaces);
      setMessagesBySpace(result.messagesBySpace);
      setSyncMeta(result.meta);
      onUpdateChatSpaces?.(result.spaces);
      showToast?.('Google Chat sincronizado.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Falha ao sincronizar Google Chat.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleAddAccount = async (loginHint?: string) => {
    setIsAddingAccount(true);
    try {
      const res = await bridge.addGoogleAccount(loginHint);
      const chatResult = await bridge.syncChatNow();
      setSpaces(chatResult.spaces);
      setMessagesBySpace(chatResult.messagesBySpace);
      setSyncMeta(chatResult.meta);
      onUpdateChatSpaces?.(chatResult.spaces);
      await onRefreshDashboard?.();
      showToast?.(
        res.account?.email
          ? `Conta ${res.account.email} conectada e sincronizada.`
          : 'Conta Google conectada.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg && !msg.toLowerCase().includes('popup-closed')) {
        showToast?.(msg);
      }
    } finally {
      setIsAddingAccount(false);
    }
  };

  const handleRemoveAccount = async (accountId: string) => {
    await bridge.disconnectAccount(accountId);
    const loaded = await bridge.getChatSpaces();
    setSpaces(loaded);
    setSyncMeta(bridge.getChatSyncMeta());
    onUpdateChatSpaces?.(loaded);
    if (selectedAccountId === accountId) {
      setSelectedAccountId('all');
    }
    await onRefreshDashboard?.();
    showToast?.('Conta removida da visão unificada.');
  };

  const submitChatMessage = async () => {
    if (!activeSpace || !activeDraftText.trim() || isSending) return;
    const targetSpaceId = activeSpace.id;
    const textToSend = activeDraftText;
    const targetThreadName = replyThread?.threadName;
    setIsSending(true);
    try {
      const result = await bridge.sendChatMessage(targetSpaceId, textToSend, {
        threadName: targetThreadName,
      });
      if (result.success) {
        setDraftBySpaceId((prev) => {
          const next = { ...prev };
          delete next[targetSpaceId];
          return next;
        });
        setReplyThread(null);
        setSpaces(result.spaces);
        setMessagesBySpace((prev) => ({ ...prev, [targetSpaceId]: result.messages }));
        onUpdateChatSpaces?.(result.spaces);
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Não foi possível enviar a mensagem.');
    } finally {
      setIsSending(false);
    }
  };

  const handleSendMessage = async (event: React.FormEvent) => {
    event.preventDefault();
    await submitChatMessage();
  };

  const handleLoadOlderMessages = async () => {
    if (!activeSpace || loadingOlderMessages) return;
    setLoadingOlderMessages(true);
    try {
      const res = await bridge.loadOlderChatMessages(activeSpace.id);
      setMessagesBySpace((prev) => ({ ...prev, [activeSpace.id]: res.messages }));
      setHasOlderMessages(res.hasMore);
    } finally {
      setLoadingOlderMessages(false);
    }
  };

  const handleToggleMembersPopover = async () => {
    if (!activeSpace) return;
    const nextOpen = !showMembersPopover;
    setShowMembersPopover(nextOpen);
    if (nextOpen && spaceMembers.length === 0 && !loadingMembers) {
      setLoadingMembers(true);
      try {
        const list = await bridge.getChatSpaceMembers(activeSpace.id);
        setSpaceMembers(list);
      } finally {
        setLoadingMembers(false);
      }
    }
  };

  const handleInsertDriveLink = async () => {
    if (!activeSpace || openingDrivePicker) return;
    setOpeningDrivePicker(true);
    try {
      const picked = await bridge.openDrivePicker({
        accountId: activeSpace.accountId,
        multiSelect: true,
        title: 'Anexar link do Google Drive no Chat',
      });
      if (picked.requiresAuth) {
        showToast?.('Conecte uma conta Google para abrir o Google Picker.');
        return;
      }
      if (picked.cancelled || picked.pickedItems.length === 0) return;
      const snippet = picked.pickedItems
        .map((item) => {
          const url = item.webViewLink || item.url || `https://drive.google.com/file/d/${encodeURIComponent(item.id)}/view`;
          return `${item.name}: ${url}`;
        })
        .join('\n');
      setDraftBySpaceId((prev) => {
        const cur = prev[activeSpace.id] || '';
        return { ...prev, [activeSpace.id]: cur ? `${cur}\n${snippet}` : snippet };
      });
    } finally {
      setOpeningDrivePicker(false);
    }
  };

  const hasWorkspaceCorporateAccount = useMemo(
    () =>
      effectiveAccounts.some(
        (acc) => acc.provider === 'google' && !isConsumerGmailAddress(acc.email),
      ),
    [effectiveAccounts],
  );

  const chatConfigAlerts = useMemo(
    () =>
      syncMeta.accountDiagnostics.filter((d) => {
        if (selectedAccountId !== 'all' && d.accountId !== selectedAccountId) return false;
        if (d.status === 'needs_chat_config' || d.status === 'needs_chat_permission') return true;
        if (d.status === 'consumer_account_unsupported') {
          // If a corporate Workspace account is already connected, don't nag on the "Todas as contas" view.
          return !hasWorkspaceCorporateAccount || selectedAccountId === d.accountId;
        }
        return false;
      }),
    [syncMeta.accountDiagnostics, selectedAccountId, hasWorkspaceCorporateAccount],
  );

  const surfaceBg = isDarkMode ? 'bg-[#12161e] text-[#e8eaed]' : 'bg-[#f8fafd] text-[#1f1f1f]';
  const cardBg = isDarkMode ? 'bg-[#191f2a] border-white/10' : 'bg-white border-black/10';
  const mutedText = isDarkMode ? 'text-[#9aa0a6]' : 'text-[#5f6368]';
  const borderClass = isDarkMode ? 'border-white/10' : 'border-black/10';

  return (
    <div className={`flex flex-col h-full w-full overflow-hidden ${surfaceBg}`}>
      {/* Header */}
      <header
        className={`flex items-center justify-between gap-2 px-3 sm:px-5 py-2.5 border-b shrink-0 relative z-40 ${borderClass} ${
          isDarkMode ? 'bg-[#161b24]' : 'bg-white/95'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {mobileShowThread && (
            <button
              type="button"
              onClick={() => setMobileShowThread(false)}
              aria-label="Voltar para a lista de conversas"
              className={`md:hidden w-9 h-9 rounded-full flex items-center justify-center cursor-pointer ${
                isDarkMode ? 'hover:bg-white/10' : 'hover:bg-black/5'
              }`}
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <GoogleIcons.Chat className="w-7 h-7 shrink-0" />
          <h1 className="text-base sm:text-lg font-semibold leading-tight truncate">
            Google Chat
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSync}
            disabled={isSyncing}
            title="Sincronizar conversas"
            aria-label="Sincronizar conversas do Google Chat"
            className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 ${
              isDarkMode
                ? 'border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-white'
                : 'border-black/10 bg-gray-100 hover:bg-gray-200 text-[#1f1f1f]'
            }`}
          >
            <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>

          <div ref={settingsPopoverRef} className="relative">
            <button
              type="button"
              onClick={() => setShowSettingsPopover((v) => !v)}
              aria-label="Configurações e contas do Chat"
              title="Contas e configurações"
              className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                showSettingsPopover
                  ? isDarkMode
                    ? 'bg-[#00ac47]/20 border-[#00ac47]/50 text-[#6ee7a7]'
                    : 'bg-[#e6f4ea] border-[#00ac47]/40 text-[#0d652d]'
                  : isDarkMode
                  ? 'border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-white'
                  : 'border-black/10 bg-gray-100 hover:bg-gray-200 text-[#1f1f1f]'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>

            {showSettingsPopover && (
              <div
                className={`absolute right-0 top-full mt-2 w-72 sm:w-80 rounded-2xl border shadow-2xl z-50 p-3 space-y-3 ${
                  isDarkMode ? 'bg-[#191f2a] border-white/15 text-white' : 'bg-white border-black/10 text-[#1f1f1f]'
                }`}
              >
                <div className="space-y-2">
                  <div className={`text-xs font-semibold ${mutedText}`}>Contas corporativas</div>
                  <AccountSwitcherBar
                    accounts={effectiveAccounts}
                    selectedAccountId={selectedAccountId}
                    onSelectAccount={(accId) => {
                      setSelectedAccountId(accId);
                      setShowSettingsPopover(false);
                    }}
                    onAddAccount={() => handleAddAccount()}
                    onReconnectAccount={(acc) => handleAddAccount(acc.email)}
                    onRemoveAccount={handleRemoveAccount}
                    countsByAccount={unreadByAccount}
                    isDarkMode={isDarkMode}
                    busy={isAddingAccount}
                    compact
                    alignRight={false}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleAddAccount()}
                  disabled={isAddingAccount}
                  data-testid="chat-add-workspace-account-btn"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full bg-[#00ac47] hover:bg-[#00943d] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{isAddingAccount ? 'Conectando...' : 'Conectar conta Workspace'}</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar Google Chat"
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              isDarkMode ? 'hover:bg-white/10 text-white/80' : 'hover:bg-black/5 text-[#5f6368]'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Prerequisite & diagnostic alerts */}
      {chatConfigAlerts.length > 0 && (
        <div
          className={`px-3 sm:px-5 py-2.5 border-b space-y-2 shrink-0 ${borderClass} ${
            isDarkMode ? 'bg-amber-500/10' : 'bg-amber-50'
          }`}
        >
          {chatConfigAlerts.map((alert) => (
            <div
              key={alert.accountId}
              className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm"
            >
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertTriangle
                  className="w-4 h-4 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400"
                  aria-hidden="true"
                />
                <p className="min-w-0">
                  <span className="font-semibold">{alert.accountEmail}: </span>
                  {alert.status === 'needs_chat_config'
                    ? 'A API do Google Chat exige uma configuração única do app de Chat no Google Cloud Console.'
                    : alert.status === 'needs_chat_permission'
                      ? alert.message || 'Reconecte esta conta corporativa autorizando as permissões do Google Chat.'
                      : 'Contas pessoais @gmail.com não têm acesso à API do Google Chat. Sua conta pessoal continua conectada; adicione sua conta corporativa do Google Workspace para usar o Chat.'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0 ml-auto">
                {alert.status === 'consumer_account_unsupported' && (
                  <button
                    type="button"
                    disabled={isAddingAccount}
                    onClick={() => handleAddAccount()}
                    data-testid="chat-alert-add-workspace-btn"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg bg-[#00ac47] hover:bg-[#00943d] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Conectar conta Workspace
                  </button>
                )}
                {alert.status === 'needs_chat_permission' && (
                  <button
                    type="button"
                    disabled={isAddingAccount}
                    onClick={() => handleAddAccount(alert.accountEmail)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Reconectar permissões
                  </button>
                )}
                {alert.status === 'needs_chat_config' && (
                  <a
                    href={alert.setupUrl || GOOGLE_CHAT_CONSOLE_CONFIG_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium shrink-0"
                  >
                    Configurar no Google Cloud
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Body */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Spaces Sidebar */}
        <aside
          className={`${
            mobileShowThread ? 'hidden md:flex' : 'flex'
          } w-full md:w-[320px] lg:w-[350px] shrink-0 flex-col border-r ${borderClass} ${
            isDarkMode ? 'bg-[#151a23]' : 'bg-white'
          }`}
        >
          <div className="p-3 space-y-2.5 border-b border-inherit">
            <div className="relative">
              <Search
                className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${mutedText}`}
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar"
                aria-label="Buscar conversas no Chat"
                className={`w-full pl-9 pr-3 h-9 text-xs rounded-full border outline-none transition-colors ${
                  isDarkMode
                    ? 'bg-white/[0.06] border-white/10 text-white placeholder:text-[#9aa0a6] focus:border-[#8ab4f8]'
                    : 'bg-[#f1f3f4] border-transparent text-[#1f1f1f] placeholder:text-[#5f6368] focus:bg-white focus:border-[#1a73e8]'
                }`}
              />
            </div>

            <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-black/[0.04] dark:bg-white/[0.05]">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'spaces', label: 'Espaços' },
                  { id: 'direct', label: 'Diretas' },
                ] as const
              ).map((tab) => {
                const active = spaceTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSpaceTab(tab.id)}
                    className={`py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? isDarkMode
                          ? 'bg-white/15 text-white'
                          : 'bg-white text-[#1967d2] shadow-xs'
                        : mutedText
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Active Account Filter Dismissible Pill (filter controls live in Settings) */}
            {selectedAccountId !== 'all' && (() => {
              const selAcc = effectiveAccounts.find((a) => a.id === selectedAccountId);
              if (!selAcc) return null;
              const corp = formatCorporateAccountLabel(selAcc.email, selAcc.color);
              return (
                <div className="flex items-center">
                  <button
                    type="button"
                    onClick={() => setSelectedAccountId('all')}
                    title={`Filtrando: ${corp.email} (clique para ver todas)`}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                      isDarkMode
                        ? 'bg-white/10 hover:bg-white/15 border-white/20 text-white'
                        : 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-800'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: corp.color }} />
                    <span className="truncate max-w-[140px]">{formatShortAccountTag(corp.email)}</span>
                    <X className="w-3 h-3 opacity-70 shrink-0" />
                  </button>
                </div>
              );
            })()}
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
            {filteredSpaces.map((space) => {
              const isActive = activeSpace?.id === space.id;
              const corp = formatCorporateAccountLabel(space.accountEmail, space.accountColor);
              const unread = space.unreadCount > 0;
              return (
                <button
                  key={space.id}
                  type="button"
                  onClick={() => handleSelectSpace(space)}
                  className={`w-full text-left px-2.5 py-2.5 rounded-2xl transition-colors cursor-pointer flex items-center gap-3 ${
                    isActive
                      ? isDarkMode
                        ? 'bg-[#8ab4f8]/15 text-white'
                        : 'bg-[#e8f0fe] text-[#1f1f1f]'
                      : isDarkMode
                        ? 'hover:bg-white/[0.05]'
                        : 'hover:bg-black/[0.03]'
                  }`}
                >
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 font-semibold text-sm"
                    style={
                      space.spaceType === 'DIRECT_MESSAGE'
                        ? { backgroundColor: corp.color, color: '#ffffff' }
                        : { backgroundColor: `${corp.color}20`, color: corp.color }
                    }
                    aria-hidden="true"
                  >
                    {space.spaceType === 'DIRECT_MESSAGE' ? (
                      space.displayName.charAt(0).toUpperCase()
                    ) : (
                      <Hash className="w-4 h-4" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-[13px] truncate ${unread ? 'font-bold' : 'font-semibold'}`}>
                        {space.displayName}
                      </span>
                      <span className={`text-[11px] tabular-nums shrink-0 ${mutedText}`}>
                        {formatChatTimeShort(space.lastMessageTimeMs)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p className={`text-xs truncate flex-1 ${unread ? (isDarkMode ? 'text-white/90 font-medium' : 'text-[#1f1f1f] font-medium') : mutedText}`}>
                        {space.lastMessageSender ? `${space.lastMessageSender}: ` : ''}
                        {space.lastMessageText || 'Sem mensagens recentes'}
                      </p>

                      {unread && (
                        <span
                          className="w-5 h-5 flex items-center justify-center text-[10px] font-bold tabular-nums rounded-full bg-[#00ac47] text-white shrink-0"
                          aria-label={`${space.unreadCount} mensagens não lidas`}
                        >
                          {space.unreadCount}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: corp.color }}
                        aria-hidden="true"
                      />
                      <span className={`text-[10px] truncate ${mutedText}`}>{formatShortAccountTag(corp.email)}</span>
                    </div>
                  </div>
                </button>
              );
            })}

            {filteredSpaces.length === 0 && (
              <div className={`px-4 py-10 text-center text-sm space-y-3 ${mutedText}`}>
                <MessageSquare className="w-8 h-8 mx-auto opacity-50" />
                <p>
                  {hasWorkspaceCorporateAccount
                    ? 'Nenhuma conversa encontrada para o filtro atual.'
                    : 'Conecte uma conta corporativa do Google Workspace para sincronizar espaços e mensagens diretas.'}
                </p>
                {!hasWorkspaceCorporateAccount && (
                  <button
                    type="button"
                    disabled={isAddingAccount}
                    onClick={() => handleAddAccount()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[36px] rounded-xl bg-[#00ac47] hover:bg-[#00943d] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    {isAddingAccount ? 'Conectando…' : 'Adicionar conta Google Workspace'}
                  </button>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* Active Conversation Thread */}
        <section
          className={`${
            mobileShowThread ? 'flex' : 'hidden md:flex'
          } flex-1 min-w-0 flex-col overflow-hidden`}
        >
          {activeSpace ? (
            <>
              <div
                className={`px-4 py-3 border-b flex items-center justify-between gap-3 shrink-0 ${borderClass} ${
                  isDarkMode ? 'bg-[#161b24]' : 'bg-white'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 font-semibold text-xs"
                    style={
                      activeSpace.spaceType === 'DIRECT_MESSAGE'
                        ? { backgroundColor: activeSpace.accountColor || '#00ac47', color: '#ffffff' }
                        : {
                            backgroundColor: `${activeSpace.accountColor || '#00ac47'}20`,
                            color: activeSpace.accountColor || '#00ac47',
                          }
                    }
                    aria-hidden="true"
                  >
                    {activeSpace.spaceType === 'DIRECT_MESSAGE' ? (
                      activeSpace.displayName.charAt(0).toUpperCase()
                    ) : (
                      <Hash className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-semibold truncate">
                      {activeSpace.displayName}
                    </h2>
                    <div className="flex items-center gap-2 mt-0.5">
                      {(() => {
                        const corp = formatCorporateAccountLabel(activeSpace.accountEmail, activeSpace.accountColor);
                        return (
                          <span
                            title={corp.email}
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] font-medium ${
                              isDarkMode
                                ? 'bg-white/[0.06] border-white/10 text-white/85'
                                : 'bg-gray-100 border-gray-200 text-gray-700'
                            }`}
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: corp.color }}
                              aria-hidden="true"
                            />
                            <span className="truncate max-w-[160px]">{formatShortAccountTag(corp.email)}</span>
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                </div>

                <div ref={membersPopoverRef} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleToggleMembersPopover()}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                      isDarkMode
                        ? 'bg-white/[0.05] hover:bg-white/10 border-white/10 text-white/85'
                        : 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-700'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {typeof activeSpace.memberCount === 'number' && activeSpace.memberCount > 0
                        ? `${activeSpace.memberCount} participantes`
                        : 'Participantes'}
                    </span>
                  </button>

                  {showMembersPopover && (
                    <div
                      className={`absolute right-0 top-full mt-1.5 w-64 rounded-2xl border shadow-2xl z-40 p-2.5 space-y-1.5 ${
                        isDarkMode ? 'bg-[#191f2a] border-white/15 text-white' : 'bg-white border-black/10 text-[#1f1f1f]'
                      }`}
                    >
                      <div className="flex items-center justify-between px-1">
                        <span className={`text-[11px] font-semibold ${mutedText}`}>Participantes</span>
                        <button type="button" onClick={() => setShowMembersPopover(false)} className="opacity-60 hover:opacity-100">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {loadingMembers ? (
                        <div className="py-3 flex justify-center">
                          <Loader2 className="w-4 h-4 animate-spin opacity-60" />
                        </div>
                      ) : spaceMembers.length > 0 ? (
                        <div className="max-h-52 overflow-y-auto space-y-1">
                          {spaceMembers.map((m) => (
                            <div
                              key={m.id}
                              className="flex items-center gap-2 px-2 py-1 rounded-full text-xs"
                            >
                              <span className="w-6 h-6 rounded-full bg-[#00ac47]/20 text-[#00ac47] font-semibold flex items-center justify-center shrink-0 text-[10px]">
                                {m.displayName.charAt(0).toUpperCase()}
                              </span>
                              <span className="truncate flex-1">{m.displayName}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className={`text-[11px] px-1 py-2 ${mutedText}`}>
                          Nenhum detalhe extra disponível para este espaço.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className={`flex-1 overflow-y-auto px-4 sm:px-6 py-4 ${isDarkMode ? 'bg-[#0f131a]/60' : 'bg-[#f8f9fb]'}`}>
                {hasOlderMessages && (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      disabled={loadingOlderMessages}
                      onClick={() => void handleLoadOlderMessages()}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                        isDarkMode
                          ? 'bg-white/5 hover:bg-white/10 border-white/10 text-white/80'
                          : 'bg-white hover:bg-gray-100 border-gray-200 text-gray-700'
                      }`}
                    >
                      {loadingOlderMessages ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5" />
                      )}
                      <span>Carregar mensagens anteriores</span>
                    </button>
                  </div>
                )}

                {loadingMessages && activeMessages.length === 0 ? (
                  <p className={`text-sm text-center py-8 ${mutedText}`}>Carregando mensagens...</p>
                ) : activeMessages.length === 0 ? (
                  <p className={`text-sm text-center py-8 ${mutedText}`}>
                    Nenhuma mensagem neste espaço ainda. Envie a primeira abaixo.
                  </p>
                ) : (
                  activeMessages.map((msg, msgIdx) => {
                    const prevMsg = msgIdx > 0 ? activeMessages[msgIdx - 1] : null;
                    const isGroupedWithPrev = Boolean(
                      prevMsg &&
                      prevMsg.isFromMe === msg.isFromMe &&
                      prevMsg.senderName === msg.senderName,
                    );
                    return (
                    <div
                      key={msg.id}
                      className={`group flex items-end gap-2.5 ${msg.isFromMe ? 'justify-end' : 'justify-start'} ${
                        msgIdx === 0 ? '' : isGroupedWithPrev ? 'mt-1' : 'mt-3.5'
                      }`}
                    >
                      {!msg.isFromMe && (
                        isGroupedWithPrev ? (
                          <div className="w-8 shrink-0" aria-hidden="true" />
                        ) : (
                          <div
                            className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold text-white shrink-0"
                            style={{ backgroundColor: msg.accountColor || '#1a73e8' }}
                            aria-hidden="true"
                          >
                            {msg.senderInit}
                          </div>
                        )
                      )}

                      <div
                        className={`max-w-[82%] sm:max-w-[68%] px-4 py-2.5 border ${
                          msg.isFromMe
                            ? 'bg-[#1a73e8] border-[#1a73e8] text-white rounded-[20px] rounded-br-md shadow-xs'
                            : isDarkMode
                            ? 'bg-[#1e2532] border-white/10 text-white rounded-[20px] rounded-bl-md'
                            : 'bg-white border-black/[0.06] text-[#1f1f1f] rounded-[20px] rounded-bl-md shadow-xs'
                        }`}
                      >
                        {!isGroupedWithPrev && !msg.isFromMe && (
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-xs font-semibold truncate">{msg.senderName}</span>
                          </div>
                        )}

                        {msg.text && (
                          <p className="text-sm whitespace-pre-wrap break-words leading-relaxed">
                            {msg.text}
                          </p>
                        )}

                        {msg.attachments && msg.attachments.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mt-2">
                            {msg.attachments.map((att, attIdx) => {
                              const linkUrl =
                                att.downloadUri ||
                                (att.driveFileId
                                  ? `https://drive.google.com/file/d/${encodeURIComponent(att.driveFileId)}/view`
                                  : undefined);
                              return linkUrl ? (
                                <a
                                  key={`${msg.id}_att_${attIdx}`}
                                  href={linkUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium ${
                                    msg.isFromMe
                                      ? 'bg-white/15 border-white/25 text-white hover:bg-white/25'
                                      : isDarkMode
                                      ? 'bg-white/10 border-white/15 text-blue-300 hover:bg-white/15'
                                      : 'bg-gray-50 border-black/10 text-blue-700 hover:bg-gray-100'
                                  }`}
                                >
                                  <Paperclip className="w-3 h-3 shrink-0" />
                                  <span className="truncate max-w-[180px]">{att.name}</span>
                                  <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                </a>
                              ) : (
                                <span
                                  key={`${msg.id}_att_${attIdx}`}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] ${
                                    msg.isFromMe
                                      ? 'bg-white/15 border-white/25 text-white'
                                      : isDarkMode
                                      ? 'bg-white/5 border-white/10'
                                      : 'bg-gray-50 border-black/10'
                                  }`}
                                >
                                  <Paperclip className="w-3 h-3 shrink-0" />
                                  <span className="truncate max-w-[180px]">{att.name}</span>
                                </span>
                              );
                            })}
                          </div>
                        )}

                        {msg.reactions && msg.reactions.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {msg.reactions.map((rx, rxIdx) => (
                              <span
                                key={`${msg.id}_rx_${rxIdx}`}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border ${
                                  msg.isFromMe
                                    ? 'bg-white/15 border-white/25 text-white'
                                    : isDarkMode
                                    ? 'bg-white/10 border-white/15'
                                    : 'bg-gray-50 border-black/10'
                                }`}
                              >
                                <span>{rx.emoji}</span>
                                <span className="tabular-nums opacity-80">{rx.count}</span>
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="flex items-center justify-end gap-2 mt-1">
                          {msg.threadName && (
                            <button
                              type="button"
                              onClick={() =>
                                setReplyThread({
                                  threadName: msg.threadName!,
                                  senderName: msg.senderName,
                                  preview: msg.text.slice(0, 60),
                                })
                              }
                              title="Responder neste tópico"
                              className={`opacity-0 group-hover:opacity-100 focus:opacity-100 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium transition-opacity ${
                                msg.isFromMe
                                  ? 'bg-white/20 text-white hover:bg-white/30'
                                  : 'bg-black/10 dark:bg-white/10 hover:bg-black/20'
                              }`}
                            >
                              <CornerDownRight className="w-2.5 h-2.5" />
                              <span>Tópico</span>
                            </button>
                          )}
                          <span
                            className={`text-[10px] tabular-nums shrink-0 ${
                              msg.isFromMe ? 'text-white/75' : mutedText
                            }`}
                          >
                            {formatChatTimeShort(msg.timestampMs)}
                          </span>
                        </div>
                      </div>
                    </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              <form
                onSubmit={handleSendMessage}
                className={`px-4 py-3 border-t shrink-0 space-y-2 ${borderClass} ${
                  isDarkMode ? 'bg-[#161b24]' : 'bg-white'
                }`}
              >
                {replyThread && (
                  <div
                    className={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-full border text-xs ${
                      isDarkMode ? 'bg-white/5 border-white/10 text-white/85' : 'bg-gray-100 border-gray-200 text-gray-700'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <CornerDownRight className="w-3.5 h-3.5 text-[#00ac47] shrink-0" />
                      <span className="font-semibold shrink-0">{replyThread.senderName}:</span>
                      <span className="truncate opacity-75">{replyThread.preview}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setReplyThread(null)}
                      aria-label="Cancelar resposta no tópico"
                      className="opacity-65 hover:opacity-100 shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <div
                  className={`flex items-center gap-1.5 pl-2.5 pr-1.5 py-1.5 rounded-[26px] border shadow-xs transition-colors ${
                    isDarkMode
                      ? 'bg-white/[0.06] border-white/15 focus-within:border-[#8ab4f8]'
                      : 'bg-[#f8f9fb] border-black/10 focus-within:bg-white focus-within:border-[#1a73e8]'
                  }`}
                >
                  <div ref={emojiPopoverRef} className="relative">
                    <button
                      type="button"
                      onClick={() => setShowEmojiPicker((v) => !v)}
                      title="Inserir emoji"
                      aria-label="Inserir emoji"
                      className={`p-1.5 rounded-full transition-colors ${
                        isDarkMode ? 'hover:bg-white/10 text-white/70' : 'hover:bg-black/5 text-gray-600'
                      }`}
                    >
                      <Smile className="w-4 h-4" />
                    </button>
                    {showEmojiPicker && (
                      <div
                        className={`absolute left-0 bottom-full mb-2 p-1.5 rounded-2xl border shadow-xl z-40 flex items-center gap-1 ${
                          isDarkMode ? 'bg-[#191f2a] border-white/15' : 'bg-white border-black/10'
                        }`}
                      >
                        {['👍', '✅', '🙏', '🚀', '👏', '🎉'].map((emo) => (
                          <button
                            key={emo}
                            type="button"
                            onClick={() => {
                              const targetId = activeSpace.id;
                              setDraftBySpaceId((prev) => ({
                                ...prev,
                                [targetId]: `${prev[targetId] || ''}${emo} `,
                              }));
                              setShowEmojiPicker(false);
                            }}
                            className="p-1.5 rounded-full hover:bg-blue-500/15 text-sm"
                          >
                            {emo}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={openingDrivePicker}
                    onClick={() => void handleInsertDriveLink()}
                    title="Inserir do Google Drive"
                    aria-label="Inserir do Google Drive"
                    className={`p-1.5 rounded-full transition-colors disabled:opacity-50 ${
                      isDarkMode ? 'hover:bg-white/10 text-white/70' : 'hover:bg-black/5 text-gray-600'
                    }`}
                  >
                    <HardDrive className="w-4 h-4" />
                  </button>

                  <span
                    className="w-2 h-2 rounded-full shrink-0 ml-0.5"
                    style={{ backgroundColor: activeSpace.accountColor || '#00ac47' }}
                    title={`Enviando por ${activeSpace.accountEmail}`}
                  />

                  <textarea
                    rows={1}
                    value={activeDraftText}
                    onChange={(e) => {
                      const val = e.target.value;
                      const targetId = activeSpace.id;
                      setDraftBySpaceId((prev) => ({ ...prev, [targetId]: val }));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void submitChatMessage();
                      }
                    }}
                    placeholder={`Responder como ${formatShortAccountTag(activeSpace.accountEmail)}...`}
                    aria-label="Escrever mensagem no Google Chat"
                    data-testid="chat-message-input"
                    className={`flex-1 py-1.5 min-h-[34px] max-h-[120px] text-sm bg-transparent outline-none resize-none leading-snug ${
                      isDarkMode ? 'text-white placeholder:text-[#9aa0a6]' : 'text-[#1f1f1f] placeholder:text-[#5f6368]'
                    }`}
                  />

                  <button
                    type="submit"
                    disabled={!activeDraftText.trim() || isSending}
                    aria-label="Enviar mensagem"
                    title={`Enviar por ${activeSpace.accountEmail}`}
                    data-testid="chat-send-button"
                    className="w-9 h-9 rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 shrink-0 shadow-xs"
                  >
                    {isSending ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Send className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className={`flex-1 flex flex-col items-center justify-center p-6 text-center ${mutedText}`}>
              <GoogleIcons.Chat className="w-12 h-12 mb-3 opacity-80" />
              <p className="text-base font-medium mb-1">
                {hasWorkspaceCorporateAccount ? 'Selecione uma conversa' : 'Conecte sua conta corporativa'}
              </p>
              <p className="text-sm max-w-sm mb-4">
                {hasWorkspaceCorporateAccount
                  ? 'Todas as suas salas e mensagens diretas das contas Google conectadas aparecem aqui.'
                  : 'Você pode manter sua conta pessoal e adicionar uma ou mais contas Google Workspace corporativas para unificar e-mails, agenda e chat.'}
              </p>
              {!hasWorkspaceCorporateAccount && (
                <button
                  type="button"
                  disabled={isAddingAccount}
                  onClick={() => handleAddAccount()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[40px] rounded-xl bg-[#00ac47] hover:bg-[#00943d] text-white text-sm font-medium cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  {isAddingAccount ? 'Conectando…' : 'Conectar conta Google Workspace'}
                </button>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
