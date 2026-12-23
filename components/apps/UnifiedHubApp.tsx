import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  Check,
  Clock,
  ExternalLink,
  Layers,
  Mail,
  MapPin,
  MessageSquare,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  Star,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { GoogleIcons } from '../GoogleIcons';
import {
  bridge,
  type AppOpenPayload,
  type CalendarEvent,
  type CalendarListEntry,
  type ChatSpace,
  type ChatSyncMeta,
  type DashboardData,
  type EmailItem,
  type GoogleChatMessage,
} from '../../utils/GASBridge';
import {
  normalizeAccountId,
  type ConnectedAccountRecord,
} from '../../utils/accountsStore';
import {
  buildUnifiedSearchFilter,
  computeAccountSummaryMetrics,
  computeUnifiedHubTotals,
  filterAccountsByOrganization,
  filterCalendarsByAccount,
  filterChatSpacesByOrganization,
  filterEmailsByOrganization,
  filterEventsByAccount,
  filterEventsByOrganization,
  groupAccountsByOrganization,
  parseNamespacedCalendarId,
} from '../../utils/multiAccountLogic';
import { getCalendarEventKey } from '../../utils/calendarLogic';
import { buildOfficialMeetUrl, formatLocalDateInput } from '../../utils/meetLogic';
import { emailBelongsToFolder, type EmailThreadMessage } from '../../utils/mailLogic';
import { formatChatTimeShort } from '../../utils/chatLogic';
import { GOOGLE_CHAT_CONSOLE_CONFIG_URL } from '../../utils/googleWorkspaceApi';
import { isPhotoUrl, makeInitialsAvatar } from '../../utils/avatars';
import { EmailHtmlFrame } from '../EmailHtmlFrame';
import { escapeHtml } from '../../utils/sanitize';
import OrganizationSelectorDropdown from '../OrganizationSelectorDropdown';
import UnifiedFeed from '../hub/UnifiedFeed';
import AccountHealth, { accountNeedsReconnect } from '../hub/AccountHealth';
import { parseMutedChatIds, readChatPrefsRaw, setHubFilter, useHubFilter } from '../hub/hubStore';
import { openTarget, type OpenApp } from '../hub/openTarget';
import { buildActivityFeed } from '../../utils/activityFeed';

interface UnifiedHubAppProps {
  onClose: () => void;
  data: DashboardData;
  onOpenApp?: OpenApp;
  onAddGoogleAccount?: (loginHint?: string) => void | Promise<void>;
  onUpdateEmails?: (emails: EmailItem[]) => void;
  onUpdateEvents?: (events: CalendarEvent[]) => void;
  onUpdateChatSpaces?: (spaces: ChatSpace[]) => void;
  onRefreshDashboard?: () => Promise<void> | void;
  showToast?: (msg: string) => void;
  isDarkMode?: boolean;
  selectedOrgId?: 'all' | string;
  onSelectOrg?: (orgId: 'all' | string) => void;
}

type ChannelTab = 'mail' | 'calendar' | 'chat';

function formatEventDateShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const isToday = date.toDateString() === today.toDateString();
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (isToday) return `Hoje, ${time}`;
  const day = date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
  return `${day} · ${time}`;
}

function getAccountStatusText(account: ConnectedAccountRecord): string {
  if (account.provider === 'local') return 'Demo';
  if (account.status === 'connected') return 'Conectada';
  if (account.status === 'permission_needed') return 'Reconectar';
  if (account.status === 'paused') return 'Pausada';
  return 'Desconectada';
}

export default function UnifiedHubApp({
  onClose,
  data,
  onOpenApp,
  onAddGoogleAccount,
  onUpdateEmails,
  onUpdateEvents,
  onUpdateChatSpaces,
  onRefreshDashboard,
  showToast,
  isDarkMode = false,
  selectedOrgId: controlledOrgId,
  onSelectOrg,
}: UnifiedHubAppProps) {
  const [accounts, setAccounts] = useState<ConnectedAccountRecord[]>(() =>
    bridge.getConnectedAccounts({ provider: 'google' }),
  );
  const [localOrgId, setLocalOrgId] = useState<'all' | string>(controlledOrgId || 'all');
  const activeOrgId = controlledOrgId ?? localOrgId;
  const handleSelectOrg = (orgId: 'all' | string) => {
    setLocalOrgId(orgId);
    onSelectOrg?.(orgId);
  };
  const selectedAccountId = useHubFilter().accountId;
  const setSelectedAccountId = (accountId: string) => setHubFilter({ accountId });
  const [view, setView] = useState<'feed' | 'channels' | 'health'>('feed');
  const [activeTab, setActiveTab] = useState<ChannelTab>('mail');
  const [mobileAccountsOpen, setMobileAccountsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyUnreadMail, setOnlyUnreadMail] = useState(false);

  const [emails, setEmails] = useState<EmailItem[]>(() => data.emails || []);
  const [events, setEvents] = useState<CalendarEvent[]>(() => data.events || []);
  const [calendars, setCalendars] = useState<CalendarListEntry[]>(() => data.calendars || []);
  const [chatSpaces, setChatSpaces] = useState<ChatSpace[]>(() => data.chatSpaces || []);
  const [chatMessagesMap, setChatMessagesMap] = useState<Record<string, GoogleChatMessage[]>>(
    () => data.chatMessages || {},
  );
  const [chatMeta, setChatMeta] = useState<ChatSyncMeta>(() => bridge.getChatSyncMeta());

  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);
  const [selectedEmailMessages, setSelectedEmailMessages] = useState<EmailThreadMessage[]>([]);
  const [loadingEmailBody, setLoadingEmailBody] = useState(false);
  const emailThreadReqSeqRef = useRef(0);
  const [emailReplyText, setEmailReplyText] = useState('');
  const [sendingEmailReply, setSendingEmailReply] = useState(false);

  const [selectedSpaceId, setSelectedSpaceId] = useState<string | null>(null);
  const [chatReplyText, setChatReplyText] = useState('');
  const [sendingChatReply, setSendingChatReply] = useState(false);

  const [showNewEventForm, setShowNewEventForm] = useState(false);
  const [newEventTitle, setNewEventTitle] = useState('');
  const [newEventDate, setNewEventDate] = useState(() => formatLocalDateInput());
  const [newEventStart, setNewEventStart] = useState('10:00');
  const [newEventEnd, setNewEventEnd] = useState('11:00');
  const [newEventCalendarId, setNewEventCalendarId] = useState('');
  const [newEventLocation, setNewEventLocation] = useState('');
  const [savingEvent, setSavingEvent] = useState(false);

  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [isAddingAccount, setIsAddingAccount] = useState(false);

  useEffect(() => {
    setEmails(data.emails || []);
  }, [data.emails]);

  useEffect(() => {
    setEvents(data.events || []);
  }, [data.events]);

  useEffect(() => {
    setCalendars(data.calendars || []);
  }, [data.calendars]);

  useEffect(() => {
    setChatSpaces(data.chatSpaces || []);
  }, [data.chatSpaces]);

  useEffect(() => {
    if (data.chatMessages) setChatMessagesMap(data.chatMessages);
  }, [data.chatMessages]);

  useEffect(() => {
    const unsub = bridge.subscribeConnectedAccounts((all) => {
      setAccounts(all.filter((a) => a.provider === 'google'));
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!selectedSpaceId) return;
    let cancelled = false;
    bridge.getChatMessages(selectedSpaceId).then((msgs) => {
      if (!cancelled) {
        setChatMessagesMap((prev) => ({ ...prev, [selectedSpaceId]: msgs }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedSpaceId]);

  // Build effective account list (real Google accounts, or inferred demo accounts when none connected)
  const effectiveAccounts = useMemo<ConnectedAccountRecord[]>(() => {
    if (accounts.length > 0) return accounts;
    const map = new Map<string, ConnectedAccountRecord>();
    const addCandidate = (id?: string, email?: string, color?: string) => {
      const cleanEmail = (email || id || '').trim();
      const norm = normalizeAccountId(id || cleanEmail);
      if (!norm || map.has(norm)) return;
      map.set(norm, {
        id: norm,
        provider: 'local',
        identifier: cleanEmail || norm,
        email: cleanEmail || norm,
        name: (cleanEmail || norm).split('@')[0],
        avatar: '',
        color: color || '#1a73e8',
        addedAt: 0,
        status: 'connected',
        capabilities: ['mail', 'calendar', 'chat'],
      });
    };
    emails.forEach((e) => addCandidate(e.accountId, e.accountEmail, '#1a73e8'));
    events.forEach((ev) => addCandidate(ev.accountId, ev.accountEmail, ev.accountColor));
    chatSpaces.forEach((sp) => addCandidate(sp.accountId, sp.accountEmail, sp.accountColor));
    return Array.from(map.values());
  }, [accounts, emails, events, chatSpaces]);

  const organizations = useMemo(
    () => groupAccountsByOrganization(effectiveAccounts),
    [effectiveAccounts],
  );

  const orgScopedAccounts = useMemo(
    () => filterAccountsByOrganization(effectiveAccounts, activeOrgId),
    [effectiveAccounts, activeOrgId],
  );

  useEffect(() => {
    if (selectedAccountId === 'all' || orgScopedAccounts.length === 0) return;
    const normSelected = normalizeAccountId(selectedAccountId);
    const stillInOrg = orgScopedAccounts.some(
      (a) => normalizeAccountId(a.id || a.email) === normSelected,
    );
    if (!stillInOrg) {
      setSelectedAccountId('all');
    }
  }, [orgScopedAccounts, selectedAccountId]);

  const orgScopedEmails = useMemo(
    () => filterEmailsByOrganization(emails, activeOrgId),
    [emails, activeOrgId],
  );

  const orgScopedEvents = useMemo(
    () => filterEventsByOrganization(events, activeOrgId),
    [events, activeOrgId],
  );

  const orgScopedChatSpaces = useMemo(
    () => filterChatSpacesByOrganization(chatSpaces, activeOrgId),
    [chatSpaces, activeOrgId],
  );

  const orgScopedCalendars = useMemo(() => {
    if (activeOrgId === 'all') return calendars;
    const allowedIds = new Set(
      orgScopedAccounts.map((a) => normalizeAccountId(a.id || a.email)),
    );
    const matched = calendars.filter((cal) => {
      const id = normalizeAccountId(cal.accountId || cal.accountEmail || '');
      return id ? allowedIds.has(id) : false;
    });
    return matched.length > 0 ? matched : calendars;
  }, [calendars, activeOrgId, orgScopedAccounts]);

  const accountColorById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const acc of effectiveAccounts) {
      map[normalizeAccountId(acc.id || acc.email)] = acc.color || '#1a73e8';
    }
    return map;
  }, [effectiveAccounts]);

  const chatPrefsRaw = readChatPrefsRaw();
  const feedItems = useMemo(
    () => buildActivityFeed({ emails, events, chatSpaces, tasks: data.tasks, mutedChatIds: parseMutedChatIds(chatPrefsRaw) }, effectiveAccounts),
    [emails, events, chatSpaces, data.tasks, chatPrefsRaw, effectiveAccounts],
  );

  const feedScope = useMemo(() => {
    if (selectedAccountId !== 'all') return new Set([normalizeAccountId(selectedAccountId)]);
    if (activeOrgId === 'all') return null;
    return new Set(orgScopedAccounts.map((a) => normalizeAccountId(a.id || a.email)));
  }, [selectedAccountId, activeOrgId, orgScopedAccounts]);

  const brokenAccounts = accounts.filter(accountNeedsReconnect).length;

  const metricsByAccount = useMemo(
    () =>
      computeAccountSummaryMetrics(orgScopedAccounts, {
        emails: orgScopedEmails,
        events: orgScopedEvents,
        chatSpaces: orgScopedChatSpaces,
      }),
    [orgScopedAccounts, orgScopedEmails, orgScopedEvents, orgScopedChatSpaces],
  );

  const totals = useMemo(
    () =>
      computeUnifiedHubTotals(
        {
          emails: orgScopedEmails,
          events: orgScopedEvents,
          chatSpaces: orgScopedChatSpaces,
        },
        selectedAccountId,
      ),
    [orgScopedEmails, orgScopedEvents, orgScopedChatSpaces, selectedAccountId],
  );

  // Scoped + searched emails
  const visibleEmails = useMemo(() => {
    const normAcc = selectedAccountId !== 'all' ? normalizeAccountId(selectedAccountId) : '';
    const inbox = orgScopedEmails.filter((e) => {
      if (!emailBelongsToFolder(e, 'inbox') || e.isMuted) return false;
      if (onlyUnreadMail && e.read) return false;
      if (!normAcc) return true;
      return normalizeAccountId(e.accountId || e.accountEmail || '') === normAcc;
    });
    return buildUnifiedSearchFilter(
      inbox,
      searchQuery,
      (e) => `${e.sender} ${e.senderEmail || ''} ${e.subject} ${e.preview} ${e.accountEmail || ''}`,
    ).sort((a, b) => (b.timestampMs || 0) - (a.timestampMs || 0));
  }, [orgScopedEmails, selectedAccountId, onlyUnreadMail, searchQuery]);

  // Scoped + searched events
  const visibleEvents = useMemo(() => {
    const scoped = filterEventsByAccount(orgScopedEvents, selectedAccountId);
    const searched = buildUnifiedSearchFilter(
      scoped,
      searchQuery,
      (ev) => `${ev.title} ${ev.location || ''} ${ev.description || ''} ${ev.accountEmail || ''}`,
    );
    return [...searched].sort(
      (a, b) => new Date(a.start).getTime() - new Date(b.start).getTime(),
    );
  }, [orgScopedEvents, selectedAccountId, searchQuery]);

  // Scoped + searched chat spaces
  const visibleChatSpaces = useMemo(() => {
    const normAcc = selectedAccountId !== 'all' ? normalizeAccountId(selectedAccountId) : '';
    const scoped = normAcc
      ? orgScopedChatSpaces.filter(
          (sp) => normalizeAccountId(sp.accountId || sp.accountEmail || '') === normAcc,
        )
      : orgScopedChatSpaces;
    return buildUnifiedSearchFilter(
      scoped,
      searchQuery,
      (sp) =>
        `${sp.displayName} ${sp.lastMessageText || ''} ${sp.lastMessageSender || ''} ${sp.accountEmail}`,
    ).sort((a, b) => b.lastMessageTimeMs - a.lastMessageTimeMs);
  }, [orgScopedChatSpaces, selectedAccountId, searchQuery]);

  const availableCalendarsForCreate = useMemo(() => {
    const scoped = filterCalendarsByAccount(orgScopedCalendars, selectedAccountId);
    return scoped.length > 0 ? scoped : orgScopedCalendars;
  }, [orgScopedCalendars, selectedAccountId]);

  useEffect(() => {
    if (!showNewEventForm) return;
    if (
      !newEventCalendarId ||
      !availableCalendarsForCreate.some((c) => c.id === newEventCalendarId)
    ) {
      const firstPrimary =
        availableCalendarsForCreate.find((c) => c.id === 'primary' || c.rawCalendarId === 'primary') ||
        availableCalendarsForCreate[0];
      setNewEventCalendarId(firstPrimary?.id || 'primary');
    }
  }, [showNewEventForm, availableCalendarsForCreate, newEventCalendarId]);

  const selectedEmail = useMemo(
    () =>
      visibleEmails.find((e) => e.id === selectedEmailId) ??
      orgScopedEmails.find((e) => e.id === selectedEmailId) ??
      null,
    [visibleEmails, orgScopedEmails, selectedEmailId],
  );

  const selectedSpace = useMemo(
    () => visibleChatSpaces.find((sp) => sp.id === selectedSpaceId) ?? null,
    [visibleChatSpaces, selectedSpaceId],
  );

  const chatAlerts = useMemo(
    () =>
      chatMeta.accountDiagnostics.filter(
        (d) =>
          (selectedAccountId === 'all' || d.accountId === selectedAccountId) &&
          (d.status === 'needs_chat_config' ||
            d.status === 'needs_chat_permission' ||
            d.status === 'consumer_account_unsupported'),
      ),
    [chatMeta.accountDiagnostics, selectedAccountId],
  );

  const handleAddGoogleAccount = async (loginHint?: string) => {
    setIsAddingAccount(true);
    try {
      const res = await bridge.addGoogleAccount(loginHint);
      const fresh = await bridge.syncAllConnectedChannels();
      setEmails(fresh.emails || []);
      setEvents(fresh.events || []);
      setCalendars(fresh.calendars || []);
      setChatSpaces(fresh.chatSpaces || []);
      setChatMessagesMap(fresh.chatMessages || {});
      setChatMeta(bridge.getChatSyncMeta());
      onUpdateEmails?.(fresh.emails || []);
      onUpdateEvents?.(fresh.events || []);
      onUpdateChatSpaces?.(fresh.chatSpaces || []);
      await onRefreshDashboard?.();
      showToast?.(
        res.account?.email
          ? `Conta ${res.account.email} adicionada à Central Unificada.`
          : 'Conta Google adicionada.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const code = (err as { code?: string })?.code || msg;
      if (msg && !code.includes('popup-closed-by-user')) {
        showToast?.(msg);
      }
    } finally {
      setIsAddingAccount(false);
    }
  };

  const handleRemoveAccount = async (accountId: string) => {
    try {
      await bridge.disconnectAccount(accountId);
      if (selectedAccountId === accountId) setSelectedAccountId('all');
      const fresh = await bridge.getInitialData();
      setEmails(fresh.emails || []);
      setEvents(fresh.events || []);
      setCalendars(fresh.calendars || []);
      setChatSpaces(fresh.chatSpaces || []);
      setChatMessagesMap(fresh.chatMessages || {});
      setChatMeta(bridge.getChatSyncMeta());
      onUpdateEmails?.(fresh.emails || []);
      onUpdateEvents?.(fresh.events || []);
      onUpdateChatSpaces?.(fresh.chatSpaces || []);
      await onRefreshDashboard?.();
      showToast?.('Conta removida da visão unificada.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Não foi possível remover a conta.');
    }
  };

  const handleSyncAll = async () => {
    setIsSyncingAll(true);
    try {
      const fresh = await bridge.syncAllConnectedChannels();
      setEmails(fresh.emails || []);
      setEvents(fresh.events || []);
      setCalendars(fresh.calendars || []);
      setChatSpaces(fresh.chatSpaces || []);
      setChatMessagesMap(fresh.chatMessages || {});
      setChatMeta(bridge.getChatSyncMeta());
      onUpdateEmails?.(fresh.emails || []);
      onUpdateEvents?.(fresh.events || []);
      onUpdateChatSpaces?.(fresh.chatSpaces || []);
      await onRefreshDashboard?.();
      showToast?.('E-mails, Agenda e Chat sincronizados.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Erro ao sincronizar canais.');
    } finally {
      setIsSyncingAll(false);
    }
  };

  const handleSelectEmail = async (email: EmailItem) => {
    const reqSeq = ++emailThreadReqSeqRef.current;
    setSelectedEmailId(email.id);
    setEmailReplyText('');

    if (email.messages && email.messages.length > 0) {
      setSelectedEmailMessages(email.messages);
    } else if (email.body) {
      setSelectedEmailMessages([
        {
          id: String(email.id),
          threadId: email.threadId || String(email.id),
          from: email.sender,
          fromEmail: email.senderEmail,
          to: email.to || email.accountEmail || '',
          date: email.time,
          body: email.body,
          plainBody: email.preview,
        },
      ]);
    } else {
      setSelectedEmailMessages([]);
    }

    const needsBodyLoad = email.bodyLoaded !== true && !email.body;
    setLoadingEmailBody(needsBodyLoad);

    if (!email.read) {
      try {
        const updated = await bridge.markEmailReadSilent(email);
        setEmails(updated);
        onUpdateEmails?.(updated);
      } catch (err) {
        showToast?.(err instanceof Error ? err.message : 'Não foi possível marcar como lido.');
      }
    }

    try {
      const details = await bridge.getThreadDetails(email.threadId || email.id, email.accountId);
      if (reqSeq !== emailThreadReqSeqRef.current) return;
      if (details.success && details.messages && details.messages.length > 0) {
        setSelectedEmailMessages(details.messages);
      }
    } catch {
      // keep preview fallback when offline
    } finally {
      if (reqSeq === emailThreadReqSeqRef.current) {
        setLoadingEmailBody(false);
      }
    }
  };

  const handleQuickReplyEmail = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedEmail || !emailReplyText.trim() || sendingEmailReply) return;
    setSendingEmailReply(true);
    try {
      const subject = selectedEmail.subject.startsWith('Re:')
        ? selectedEmail.subject
        : `Re: ${selectedEmail.subject}`;
      const res = await bridge.sendEmail(
        selectedEmail.senderEmail || selectedEmail.sender,
        subject,
        escapeHtml(emailReplyText.trim()).replace(/\n/g, '<br/>'),
        [],
        {
          threadId: selectedEmail.threadId,
          accountId: selectedEmail.accountId,
        },
      );
      if (res.success) {
        setEmailReplyText('');
        const freshEmails = await bridge.getEmails();
        setEmails(freshEmails);
        onUpdateEmails?.(freshEmails);
        showToast?.(`Resposta enviada via ${selectedEmail.accountEmail || 'conta selecionada'}.`);
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Falha ao enviar resposta.');
    } finally {
      setSendingEmailReply(false);
    }
  };

  const handleCreateQuickEvent = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!newEventTitle.trim() || savingEvent) return;
    setSavingEvent(true);
    try {
      const chosenCal = calendars.find((c) => c.id === newEventCalendarId);
      const parsed = parseNamespacedCalendarId(chosenCal?.id || newEventCalendarId);
      const startIso = new Date(`${newEventDate}T${newEventStart}:00`).toISOString();
      const endIso = new Date(`${newEventDate}T${newEventEnd}:00`).toISOString();

      const created = await bridge.createCalendarEvent({
        title: newEventTitle.trim(),
        start: startIso,
        end: endIso,
        calendarId: chosenCal?.id || newEventCalendarId || 'primary',
        rawCalendarId: chosenCal?.rawCalendarId || parsed.rawCalendarId,
        accountId: chosenCal?.accountId || parsed.accountId || undefined,
        accountEmail: chosenCal?.accountEmail,
        accountColor: chosenCal?.accountColor || chosenCal?.color,
        color: chosenCal?.color || '#1a73e8',
        location: newEventLocation.trim() || undefined,
      });

      if (created.success && created.event) {
        const nextEvents = [created.event, ...events];
        setEvents(nextEvents);
        onUpdateEvents?.(nextEvents);
        setShowNewEventForm(false);
        setNewEventTitle('');
        setNewEventLocation('');
        showToast?.(
          chosenCal?.accountEmail
            ? `Evento criado na agenda de ${chosenCal.accountEmail}.`
            : 'Evento adicionado à agenda.',
        );
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Erro ao criar evento.');
    } finally {
      setSavingEvent(false);
    }
  };

  const handleSelectSpace = async (space: ChatSpace) => {
    setSelectedSpaceId(space.id);
    setChatReplyText('');
    if (space.unreadCount > 0) {
      try {
        const updated = await bridge.markChatSpaceRead(space.id);
        setChatSpaces(updated);
        onUpdateChatSpaces?.(updated);
      } catch (err) {
        showToast?.(err instanceof Error ? err.message : 'Não foi possível marcar como lido.');
      }
    }
  };

  const handleQuickChatReply = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedSpace || !chatReplyText.trim() || sendingChatReply) return;
    setSendingChatReply(true);
    try {
      const res = await bridge.sendChatMessage(selectedSpace.id, chatReplyText);
      if (res.success) {
        setChatReplyText('');
        setChatSpaces(res.spaces);
        setChatMessagesMap((prev) => ({ ...prev, [selectedSpace.id]: res.messages }));
        onUpdateChatSpaces?.(res.spaces);
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Erro ao enviar mensagem.');
    } finally {
      setSendingChatReply(false);
    }
  };

  const surfaceBg = isDarkMode ? 'bg-[#10141c] text-[#e8eaed]' : 'bg-[#f6f8fc] text-[#1f1f1f]';
  const cardBg = isDarkMode ? 'bg-[#171d27] border-white/10' : 'bg-white border-black/10';
  const subtleBg = isDarkMode ? 'bg-white/[0.04]' : 'bg-[#f8fafd]';
  const borderClass = isDarkMode ? 'border-white/10' : 'border-black/10';
  const mutedText = isDarkMode ? 'text-[#9aa0a6]' : 'text-[#5f6368]';

  const renderAccountsSidebarContent = (isDrawer: boolean) => (
    <div className="flex flex-col h-full">
      <div className="px-3 py-3 border-b border-inherit space-y-2.5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xs font-semibold opacity-75">
              Contas Google
            </h2>
            <p className={`text-xs tabular-nums ${mutedText}`}>
              {orgScopedAccounts.length}{' '}
              {orgScopedAccounts.length === 1 ? 'conta ativa' : 'contas ativas'}
            </p>
          </div>
          {isDrawer && (
            <button
              type="button"
              onClick={() => setMobileAccountsOpen(false)}
              aria-label="Fechar painel de contas"
              className="p-1.5 min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <OrganizationSelectorDropdown
          organizations={organizations}
          selectedOrgId={activeOrgId}
          onSelectOrg={handleSelectOrg}
          onAddAccount={() => handleAddGoogleAccount()}
          isDarkMode={isDarkMode}
          compact
          fullWidth
          context="widgets"
          busy={isAddingAccount}
        />
      </div>

      <div className="p-2.5 flex-1 overflow-y-auto space-y-2">
        {/* All accounts button */}
        <button
          type="button"
          onClick={() => {
            setSelectedAccountId('all');
            setMobileAccountsOpen(false);
          }}
          data-testid="hub-account-all"
          className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${
            selectedAccountId === 'all'
              ? isDarkMode
                ? 'bg-[#8ab4f8]/15 border-[#8ab4f8]/40 text-white'
                : 'bg-[#e8f0fe] border-[#1a73e8]/30 text-[#1f1f1f]'
              : `${cardBg} hover:border-[#1a73e8]/40`
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-sm font-semibold">
              <Layers className="w-4 h-4 text-[#1a73e8] dark:text-[#8ab4f8]" aria-hidden="true" />
              Todas as contas
            </span>
            {selectedAccountId === 'all' && (
              <Check className="w-4 h-4 text-[#1a73e8] dark:text-[#8ab4f8]" aria-hidden="true" />
            )}
          </div>
          <div className={`grid grid-cols-3 gap-1.5 mt-2.5 text-[11px] tabular-nums ${mutedText}`}>
            <div>
              <div className="font-semibold text-xs text-inherit">{totals.unreadEmails}</div>
              <div>E-mails</div>
            </div>
            <div>
              <div className="font-semibold text-xs text-inherit">{totals.todayEvents}</div>
              <div>Hoje</div>
            </div>
            <div>
              <div className="font-semibold text-xs text-inherit">{totals.unreadChats}</div>
              <div>Chat</div>
            </div>
          </div>
        </button>

        {/* Per-account cards */}
        <div className="space-y-1.5 pt-1">
          {orgScopedAccounts.map((acc) => {
            const norm = normalizeAccountId(acc.id || acc.email);
            const isSelected = selectedAccountId === acc.id || selectedAccountId === norm;
            const m = metricsByAccount[norm] || { unreadEmails: 0, todayEvents: 0, unreadChats: 0 };
            const statusText = getAccountStatusText(acc);
            const needsReconnect =
              acc.provider === 'google' &&
              (acc.status === 'disconnected' || acc.status === 'permission_needed');

            return (
              <div
                key={acc.id}
                className={`rounded-xl border transition-colors ${
                  isSelected
                    ? isDarkMode
                      ? 'bg-[#8ab4f8]/15 border-[#8ab4f8]/40'
                      : 'bg-[#e8f0fe] border-[#1a73e8]/30'
                    : `${cardBg}`
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAccountId(acc.id);
                    setMobileAccountsOpen(false);
                  }}
                  data-testid={`hub-account-${acc.id}`}
                  className="w-full text-left p-2.5 cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    {isPhotoUrl(acc.avatar) ? (
                      <img
                        src={acc.avatar}
                        alt=""
                        className="w-8 h-8 rounded-full object-cover shrink-0 border border-black/10"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = makeInitialsAvatar(acc.name || acc.email || 'G', acc.color || '#1a73e8');
                        }}
                      />
                    ) : (
                      <span
                        className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold text-white shrink-0"
                        style={{ backgroundColor: acc.color || '#1a73e8' }}
                        aria-hidden="true"
                      >
                        {(acc.name || acc.email).charAt(0).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">{acc.name || acc.email}</div>
                      <div className={`text-xs truncate flex items-center gap-1 ${mutedText}`}>
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: acc.color || '#1a73e8' }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{acc.email}</span>
                      </div>
                    </div>
                  </div>

                  <div className={`flex items-center justify-between gap-2 mt-2 text-[11px] tabular-nums ${mutedText}`}>
                    <span>{m.unreadEmails} e-mails</span>
                    <span>{m.todayEvents} hoje</span>
                    <span>{m.unreadChats} chat</span>
                  </div>
                </button>

                <div
                  className={`px-2.5 py-1.5 border-t flex items-center justify-between gap-2 text-[11px] ${borderClass}`}
                >
                  <span
                    className={
                      needsReconnect
                        ? 'text-amber-600 dark:text-amber-400 font-medium'
                        : mutedText
                    }
                  >
                    {statusText}
                  </span>
                  <div className="flex items-center gap-1">
                    {needsReconnect && (
                      <button
                        type="button"
                        onClick={() => handleAddGoogleAccount(acc.email)}
                        className="px-2 py-1 min-h-[28px] rounded-md text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 font-medium cursor-pointer"
                      >
                        Reconectar
                      </button>
                    )}
                    {acc.provider !== 'local' && (
                      <button
                        type="button"
                        onClick={() => handleRemoveAccount(acc.id)}
                        aria-label={`Remover conta ${acc.email}`}
                        title={`Remover ${acc.email}`}
                        className={`p-1 min-w-[28px] min-h-[28px] rounded-md flex items-center justify-center cursor-pointer ${
                          isDarkMode
                            ? 'text-[#9aa0a6] hover:text-red-400 hover:bg-red-500/10'
                            : 'text-[#5f6368] hover:text-red-600 hover:bg-red-500/10'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className={`p-3 border-t ${borderClass}`}>
        <button
          type="button"
          disabled={isAddingAccount}
          onClick={() => handleAddGoogleAccount()}
          data-testid="hub-add-account-sidebar"
          className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 min-h-[42px] rounded-xl text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 ${
            isDarkMode
              ? 'bg-[#8ab4f8] text-[#0b1220] hover:bg-[#a8c7fa]'
              : 'bg-[#1a73e8] text-white hover:bg-[#1765cc]'
          }`}
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Adicionar conta Google
        </button>
      </div>
    </div>
  );

  return (
    <div className={`flex flex-col h-full w-full overflow-hidden ${surfaceBg}`}>
      {/* Top Bar */}
      <header
        className={`flex flex-wrap items-center justify-between gap-2.5 px-3 sm:px-5 py-3 border-b shrink-0 ${borderClass} ${
          isDarkMode ? 'bg-[#151a24]' : 'bg-white'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <GoogleIcons.UnifiedHub className="w-7 h-7 shrink-0" />
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-semibold leading-tight truncate">
              Central Multi-Contas
            </h1>
            <p className={`text-xs truncate ${mutedText}`}>
              E-mails, Agenda e Chat unificados em um só lugar
            </p>
          </div>
        </div>

        {/* Unified search (inline on lg+, full-width second row on tablet/mobile) */}
        <div className="order-3 lg:order-2 w-full lg:w-auto lg:flex-1 lg:max-w-md relative">
          <Search
            className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${mutedText}`}
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar em e-mails, agenda e chat..."
            aria-label="Buscar em e-mails, agenda e chat"
            data-testid="hub-unified-search"
            className={`w-full pl-9 pr-3 py-2 min-h-[40px] text-sm rounded-xl border outline-none transition-colors ${
              isDarkMode
                ? 'bg-white/[0.06] border-white/10 text-white placeholder:text-[#9aa0a6] focus:border-[#8ab4f8]'
                : 'bg-[#f1f3f4] border-transparent text-[#1f1f1f] placeholder:text-[#5f6368] focus:bg-white focus:border-[#1a73e8]'
            }`}
          />
        </div>

        {/* Right actions — always anchored top-right */}
        <div className="order-2 lg:order-3 flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto lg:ml-0">
          <button
            type="button"
            onClick={() => setMobileAccountsOpen(true)}
            data-testid="hub-mobile-accounts-btn"
            className={`lg:hidden inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 min-h-[38px] rounded-xl border text-xs font-medium cursor-pointer ${
              isDarkMode
                ? 'border-white/15 bg-white/[0.06] text-white'
                : 'border-black/10 bg-white text-[#1f1f1f]'
            }`}
          >
            <Layers className="w-4 h-4 text-[#1a73e8] dark:text-[#8ab4f8]" aria-hidden="true" />
            <span className="tabular-nums">Contas ({orgScopedAccounts.length})</span>
          </button>

          <button
            type="button"
            onClick={handleSyncAll}
            disabled={isSyncingAll}
            aria-label="Sincronizar todas as contas"
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 min-h-[38px] rounded-xl border text-xs sm:text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 ${
              isDarkMode
                ? 'border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-white'
                : 'border-black/10 bg-white hover:bg-black/[0.04] text-[#1f1f1f]'
            }`}
          >
            <RefreshCw className={`w-4 h-4 ${isSyncingAll ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span className="hidden md:inline">Sincronizar</span>
          </button>

          <button
            type="button"
            onClick={() => handleAddGoogleAccount()}
            disabled={isAddingAccount}
            className={`hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl text-xs sm:text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 ${
              isDarkMode
                ? 'bg-[#8ab4f8] text-[#0b1220] hover:bg-[#a8c7fa]'
                : 'bg-[#1a73e8] text-white hover:bg-[#1765cc]'
            }`}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Conta Google</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar Central Multi-Contas"
            className={`p-2 min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center cursor-pointer ${
              isDarkMode ? 'hover:bg-white/10 text-white/80' : 'hover:bg-black/5 text-[#5f6368]'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* Desktop Accounts Sidebar */}
        <aside
          className={`hidden lg:flex w-64 xl:w-72 shrink-0 flex-col border-r ${borderClass} ${
            isDarkMode ? 'bg-[#131822]' : 'bg-white'
          }`}
        >
          {renderAccountsSidebarContent(false)}
        </aside>

        {/* Mobile/Tablet Accounts Drawer */}
        {mobileAccountsOpen && (
          <div className="lg:hidden absolute inset-0 z-50 flex">
            <div
              className="absolute inset-0 bg-black/50"
              onClick={() => setMobileAccountsOpen(false)}
              aria-hidden="true"
            />
            <div
              className={`relative w-[300px] max-w-[85vw] h-full border-r shadow-2xl z-10 ${borderClass} ${
                isDarkMode ? 'bg-[#131822]' : 'bg-white'
              }`}
            >
              {renderAccountsSidebarContent(true)}
            </div>
          </div>
        )}

        {/* Right Unified Columns / Tabs */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <div role="tablist" aria-label="Visão da Central" className={`flex gap-1.5 px-3 py-2 border-b shrink-0 ${borderClass}`}>
            {(
              [
                ['feed', 'Tudo'],
                ['channels', 'Canais'],
                ['health', brokenAccounts > 0 ? `Contas (${brokenAccounts})` : 'Saúde'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={view === id}
                data-testid={`hub-view-${id}`}
                onClick={() => setView(id)}
                className={`px-3.5 min-h-[36px] rounded-xl text-sm font-medium cursor-pointer ${
                  view === id
                    ? isDarkMode
                      ? 'bg-[#8ab4f8]/20 text-[#8ab4f8]'
                      : 'bg-[#e8f0fe] text-[#1967d2]'
                    : mutedText
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {view === 'feed' && (
            <UnifiedFeed
              items={feedItems}
              accounts={effectiveAccounts}
              scope={feedScope}
              query={searchQuery}
              onOpen={(request) => {
                if (onOpenApp) void openTarget(request, onOpenApp);
              }}
              onChanged={async () => {
                await onRefreshDashboard?.();
              }}
              showToast={showToast}
            />
          )}

          {view === 'health' && (
            <AccountHealth
              accounts={accounts}
              onReconnect={onAddGoogleAccount ?? handleAddGoogleAccount}
            />
          )}

          {view === 'channels' && (
          <>
          {/* Mobile & Tablet Channel Switcher */}
          <div
            className={`xl:hidden px-3 py-2 border-b shrink-0 ${borderClass} ${
              isDarkMode ? 'bg-[#141923]' : 'bg-white/90'
            }`}
          >
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'mail', label: 'E-mails', count: totals.unreadEmails, icon: Mail },
                  { id: 'calendar', label: 'Agenda', count: totals.todayEvents, icon: CalendarIcon },
                  { id: 'chat', label: 'Chat', count: totals.unreadChats, icon: MessageSquare },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    data-testid={`hub-tab-${item.id}`}
                    className={`flex items-center justify-center gap-1.5 px-2.5 py-2 min-h-[40px] rounded-xl text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? isDarkMode
                          ? 'bg-[#8ab4f8]/20 text-[#8ab4f8]'
                          : 'bg-[#e8f0fe] text-[#1967d2]'
                        : `${mutedText} hover:bg-black/[0.04] dark:hover:bg-white/[0.05]`
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                    <span className="text-xs tabular-nums opacity-85">({item.count})</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3-Column Desktop Grid / Single Active Column below xl */}
          <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-3 overflow-hidden">
            {/* COLUMN 1: UNIFIED EMAILS */}
            <section
              className={`${
                activeTab === 'mail' ? 'flex' : 'hidden xl:flex'
              } flex-col min-h-0 border-r ${borderClass}`}
              aria-label="E-mails unificados"
            >
              <div className={`px-4 py-3 border-b flex items-center justify-between gap-2 shrink-0 ${borderClass}`}>
                <div className="flex items-center gap-2 min-w-0">
                  <GoogleIcons.Gmail className="w-5 h-5 shrink-0" />
                  <h2 className="text-sm font-semibold truncate">E-mails</h2>
                  <span className={`text-xs tabular-nums ${mutedText}`}>
                    {totals.unreadEmails === 1 ? '1 não lido' : `${totals.unreadEmails} não lidos`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setOnlyUnreadMail((v) => !v)}
                    className={`px-2 py-1 min-h-[30px] rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                      onlyUnreadMail
                        ? isDarkMode
                          ? 'bg-[#8ab4f8]/20 text-[#8ab4f8]'
                          : 'bg-[#e8f0fe] text-[#1967d2]'
                        : `${mutedText} hover:bg-black/5 dark:hover:bg-white/5`
                    }`}
                  >
                    Não lidos
                  </button>
                  {onOpenApp && (
                    <button
                      type="button"
                      onClick={() => onOpenApp('mail')}
                      className="px-2 py-1 min-h-[30px] rounded-lg text-xs font-medium text-[#1a73e8] dark:text-[#8ab4f8] hover:underline cursor-pointer"
                    >
                      Abrir Gmail
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {selectedEmail ? (
                  <div className={`rounded-2xl border p-3.5 space-y-3 ${cardBg}`}>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          emailThreadReqSeqRef.current += 1;
                          setSelectedEmailId(null);
                          setSelectedEmailMessages([]);
                          setLoadingEmailBody(false);
                        }}
                        className="text-xs font-medium text-[#1a73e8] dark:text-[#8ab4f8] hover:underline min-h-[32px] cursor-pointer"
                      >
                        ← Voltar para lista
                      </button>
                      {selectedEmail.accountEmail && (
                        <span className={`inline-flex items-center gap-1.5 text-xs ${mutedText}`}>
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{
                              backgroundColor:
                                accountColorById[
                                  normalizeAccountId(selectedEmail.accountId || selectedEmail.accountEmail)
                                ] || '#1a73e8',
                            }}
                          />
                          {selectedEmail.accountEmail}
                        </span>
                      )}
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold leading-snug">{selectedEmail.subject}</h3>
                      <p className={`text-xs mt-0.5 ${mutedText}`}>
                        De: {selectedEmail.sender}
                        {selectedEmail.senderEmail ? ` (${selectedEmail.senderEmail})` : ''} · {selectedEmail.time}
                      </p>
                    </div>
                    {loadingEmailBody && (
                      <p className={`text-xs ${mutedText}`}>Carregando conteúdo completo...</p>
                    )}
                    {selectedEmailMessages.length > 0 ? (
                      <div className="space-y-3">
                        {selectedEmailMessages.map((msg, idx) => (
                          <div
                            key={`${msg.id}_${idx}`}
                            className={selectedEmailMessages.length > 1 && idx > 0 ? 'pt-3 border-t border-inherit' : ''}
                          >
                            {selectedEmailMessages.length > 1 && (
                              <p className={`text-[11px] mb-1.5 ${mutedText}`}>
                                <strong className="font-medium">{msg.from}</strong> · {msg.date}
                              </p>
                            )}
                            <EmailHtmlFrame
                              html={msg.body || msg.plainBody || selectedEmail.preview || ''}
                              isDarkMode={isDarkMode}
                              title={selectedEmail.subject}
                            />
                          </div>
                        ))}
                      </div>
                    ) : selectedEmail.body ? (
                      <EmailHtmlFrame
                        html={selectedEmail.body}
                        isDarkMode={isDarkMode}
                        title={selectedEmail.subject}
                      />
                    ) : (
                      <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                        {selectedEmail.preview || 'Sem prévia disponível.'}
                      </p>
                    )}
                    <form onSubmit={handleQuickReplyEmail} className="space-y-2 pt-2 border-t border-inherit">
                      <textarea
                        rows={2}
                        value={emailReplyText}
                        onChange={(e) => setEmailReplyText(e.target.value)}
                        placeholder={`Responder pela conta ${selectedEmail.accountEmail || 'ativa'}...`}
                        className={`w-full px-3 py-2 text-sm rounded-xl border outline-none resize-none ${
                          isDarkMode
                            ? 'bg-white/[0.05] border-white/15 text-white'
                            : 'bg-[#f8fafd] border-black/15 text-[#1f1f1f]'
                        }`}
                      />
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={!emailReplyText.trim() || sendingEmailReply}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl bg-[#1a73e8] hover:bg-[#1765cc] text-white text-xs font-medium cursor-pointer disabled:opacity-45"
                        >
                          <Reply className="w-3.5 h-3.5" aria-hidden="true" />
                          Responder
                        </button>
                      </div>
                    </form>
                  </div>
                ) : (
                  visibleEmails.slice(0, 20).map((email) => (
                    <button
                      key={email.id}
                      type="button"
                      onClick={() => handleSelectEmail(email)}
                      className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${cardBg} hover:border-[#1a73e8]/45`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-xs truncate ${
                            email.read ? mutedText : 'font-semibold'
                          }`}
                        >
                          {email.sender}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {email.isStarred && (
                            <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" aria-hidden="true" />
                          )}
                          <span className={`text-[11px] tabular-nums ${mutedText}`}>{email.time}</span>
                        </div>
                      </div>

                      <div
                        className={`text-sm truncate mt-0.5 ${
                          email.read ? 'font-normal' : 'font-semibold'
                        }`}
                      >
                        {email.subject}
                      </div>
                      <p className={`text-xs truncate mt-0.5 ${mutedText}`}>{email.preview}</p>

                      {email.accountEmail && (
                        <div className={`inline-flex items-center gap-1.5 text-[11px] mt-1.5 ${mutedText}`}>
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{
                              backgroundColor:
                                accountColorById[
                                  normalizeAccountId(email.accountId || email.accountEmail)
                                ] || '#1a73e8',
                            }}
                            aria-hidden="true"
                          />
                          <span className="truncate">{email.accountEmail}</span>
                        </div>
                      )}
                    </button>
                  ))
                )}

                {!selectedEmail && visibleEmails.length === 0 && (
                  <div className={`py-10 text-center text-sm ${mutedText}`}>
                    Nenhum e-mail encontrado para este filtro.
                  </div>
                )}
              </div>
            </section>

            {/* COLUMN 2: UNIFIED CALENDAR */}
            <section
              className={`${
                activeTab === 'calendar' ? 'flex' : 'hidden xl:flex'
              } flex-col min-h-0 border-r ${borderClass}`}
              aria-label="Agenda unificada"
            >
              <div className={`px-3.5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 shrink-0 ${borderClass}`}>
                <div className="flex items-center gap-2 shrink-0">
                  <GoogleIcons.Calendar className="w-5 h-5 shrink-0" />
                  <h2 className="text-sm font-semibold whitespace-nowrap">Agenda</h2>
                  <span className={`text-xs tabular-nums whitespace-nowrap ${mutedText}`}>
                    {totals.todayEvents} hoje
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowNewEventForm((v) => !v)}
                    data-testid="hub-new-event-toggle"
                    className={`inline-flex items-center gap-1 px-2.5 py-1 min-h-[30px] rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                      isDarkMode
                        ? 'bg-[#8ab4f8]/20 text-[#8ab4f8] hover:bg-[#8ab4f8]/30'
                        : 'bg-[#e8f0fe] text-[#1967d2] hover:bg-[#d2e3fc]'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    Novo evento
                  </button>
                  {onOpenApp && (
                    <button
                      type="button"
                      onClick={() => onOpenApp('calendar')}
                      className="px-2 py-1 min-h-[30px] rounded-lg text-xs font-medium whitespace-nowrap text-[#1a73e8] dark:text-[#8ab4f8] hover:underline cursor-pointer"
                    >
                      Abrir Agenda
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                {showNewEventForm && (
                  <form
                    onSubmit={handleCreateQuickEvent}
                    className={`rounded-2xl border p-3.5 space-y-2.5 ${cardBg}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold opacity-80">
                        Novo compromisso
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowNewEventForm(false)}
                        aria-label="Cancelar novo evento"
                        className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <input
                      type="text"
                      required
                      value={newEventTitle}
                      onChange={(e) => setNewEventTitle(e.target.value)}
                      placeholder="Título do evento"
                      data-testid="hub-new-event-title"
                      className={`w-full px-3 py-2 min-h-[40px] text-sm rounded-xl border outline-none ${
                        isDarkMode
                          ? 'bg-white/[0.05] border-white/15 text-white'
                          : 'bg-[#f8fafd] border-black/15 text-[#1f1f1f]'
                      }`}
                    />

                    <div>
                      <label className={`block text-[11px] mb-1 ${mutedText}`}>
                        Conta / Agenda de destino
                      </label>
                      <select
                        value={newEventCalendarId}
                        onChange={(e) => setNewEventCalendarId(e.target.value)}
                        className={`w-full px-3 py-2 min-h-[40px] text-sm rounded-xl border outline-none ${
                          isDarkMode
                            ? 'bg-[#1b2230] border-white/15 text-white'
                            : 'bg-white border-black/15 text-[#1f1f1f]'
                        }`}
                      >
                        {availableCalendarsForCreate.map((cal) => (
                          <option key={cal.id} value={cal.id}>
                            {cal.name}
                            {cal.accountEmail ? ` (${cal.accountEmail})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="date"
                        value={newEventDate}
                        onChange={(e) => setNewEventDate(e.target.value)}
                        aria-label="Data"
                        className={`col-span-3 sm:col-span-1 px-2.5 py-2 min-h-[38px] text-xs rounded-xl border outline-none ${
                          isDarkMode
                            ? 'bg-white/[0.05] border-white/15 text-white'
                            : 'bg-[#f8fafd] border-black/15 text-[#1f1f1f]'
                        }`}
                      />
                      <input
                        type="time"
                        value={newEventStart}
                        onChange={(e) => setNewEventStart(e.target.value)}
                        aria-label="Início"
                        className={`px-2.5 py-2 min-h-[38px] text-xs rounded-xl border outline-none ${
                          isDarkMode
                            ? 'bg-white/[0.05] border-white/15 text-white'
                            : 'bg-[#f8fafd] border-black/15 text-[#1f1f1f]'
                        }`}
                      />
                      <input
                        type="time"
                        value={newEventEnd}
                        onChange={(e) => setNewEventEnd(e.target.value)}
                        aria-label="Fim"
                        className={`px-2.5 py-2 min-h-[38px] text-xs rounded-xl border outline-none ${
                          isDarkMode
                            ? 'bg-white/[0.05] border-white/15 text-white'
                            : 'bg-[#f8fafd] border-black/15 text-[#1f1f1f]'
                        }`}
                      />
                    </div>

                    <input
                      type="text"
                      value={newEventLocation}
                      onChange={(e) => setNewEventLocation(e.target.value)}
                      placeholder="Local ou link (opcional)"
                      className={`w-full px-3 py-2 min-h-[38px] text-sm rounded-xl border outline-none ${
                        isDarkMode
                          ? 'bg-white/[0.05] border-white/15 text-white'
                          : 'bg-[#f8fafd] border-black/15 text-[#1f1f1f]'
                      }`}
                    />

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setShowNewEventForm(false)}
                        className={`px-3 py-2 min-h-[36px] rounded-xl text-xs font-medium cursor-pointer ${mutedText}`}
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={!newEventTitle.trim() || savingEvent}
                        data-testid="hub-new-event-save"
                        className="px-4 py-2 min-h-[36px] rounded-xl bg-[#1a73e8] hover:bg-[#1765cc] text-white text-xs font-medium cursor-pointer disabled:opacity-45"
                      >
                        Salvar evento
                      </button>
                    </div>
                  </form>
                )}

                {visibleEvents.slice(0, 20).map((ev) => (
                  <div
                    key={getCalendarEventKey(ev)}
                    className={`p-3 rounded-xl border ${cardBg}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold leading-snug break-words">
                          {ev.title}
                        </div>
                        <div className={`flex items-center gap-1.5 text-xs mt-1 tabular-nums ${mutedText}`}>
                          <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{formatEventDateShort(ev.start)}</span>
                        </div>
                      </div>
                      {(() => {
                        const safeMeetUrl = ev.meetLink ? buildOfficialMeetUrl(ev.meetLink) : null;
                        if (!safeMeetUrl) return null;
                        return (
                          <a
                            href={safeMeetUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] rounded-lg bg-[#1a73e8]/10 text-[#1a73e8] dark:text-[#8ab4f8] text-xs font-medium shrink-0"
                          >
                            <Video className="w-3.5 h-3.5" aria-hidden="true" />
                            Meet
                          </a>
                        );
                      })()}
                    </div>

                    {ev.location && (
                      <div className={`flex items-center gap-1.5 text-xs mt-1.5 ${mutedText}`}>
                        <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{ev.location}</span>
                      </div>
                    )}

                    {ev.accountEmail && (
                      <div className={`inline-flex items-center gap-1.5 text-[11px] mt-2 ${mutedText}`}>
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: ev.accountColor || ev.color || '#1a73e8' }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{ev.accountEmail}</span>
                      </div>
                    )}
                  </div>
                ))}

                {visibleEvents.length === 0 && (
                  <div className={`py-10 text-center text-sm ${mutedText}`}>
                    Nenhum evento encontrado para este filtro.
                  </div>
                )}
              </div>
            </section>

            {/* COLUMN 3: UNIFIED CHAT */}
            <section
              className={`${
                activeTab === 'chat' ? 'flex' : 'hidden xl:flex'
              } flex-col min-h-0`}
              aria-label="Chat unificado"
            >
              <div className={`px-4 py-3 border-b flex items-center justify-between gap-2 shrink-0 ${borderClass}`}>
                <div className="flex items-center gap-2 min-w-0">
                  <GoogleIcons.Chat className="w-5 h-5 shrink-0" />
                  <h2 className="text-sm font-semibold truncate">Google Chat</h2>
                  <span className={`text-xs tabular-nums ${mutedText}`}>
                    {totals.unreadChats === 1 ? '1 não lida' : `${totals.unreadChats} não lidas`}
                  </span>
                </div>
                {onOpenApp && (
                  <button
                    type="button"
                    onClick={() => onOpenApp('chat')}
                    className="px-2 py-1 min-h-[32px] rounded-lg text-xs font-medium text-[#00ac47] hover:underline cursor-pointer"
                  >
                    Abrir Chat
                  </button>
                )}
              </div>

              {chatAlerts.length > 0 && (
                <div
                  className={`px-3 py-2 border-b text-xs space-y-1.5 ${borderClass} ${
                    isDarkMode ? 'bg-amber-500/10' : 'bg-amber-50'
                  }`}
                >
                  {chatAlerts.map((alert) => (
                    <div key={alert.accountId} className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-start gap-1.5 min-w-0 flex-1">
                        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
                        <span className="min-w-0">
                          <strong>{alert.accountEmail}:</strong>{' '}
                          {alert.status === 'needs_chat_config'
                            ? 'Ative o app de Chat uma vez no Google Cloud Console.'
                            : alert.status === 'needs_chat_permission'
                              ? 'Reconecte esta conta corporativa autorizando o Google Chat.'
                              : 'Contas @gmail.com pessoais não têm acesso à API do Google Chat. Adicione uma conta corporativa Workspace.'}
                        </span>
                      </div>
                      {alert.status === 'consumer_account_unsupported' && (
                        <button
                          type="button"
                          disabled={isAddingAccount}
                          onClick={() => handleAddGoogleAccount()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[28px] rounded-lg bg-[#00ac47] hover:bg-[#00943d] text-white font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <Plus className="w-3 h-3" />
                          Conectar Workspace
                        </button>
                      )}
                      {alert.status === 'needs_chat_permission' && (
                        <button
                          type="button"
                          disabled={isAddingAccount}
                          onClick={() => handleAddGoogleAccount(alert.accountEmail)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[28px] rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Reconectar
                        </button>
                      )}
                      {alert.status === 'needs_chat_config' && (
                        <a
                          href={alert.setupUrl || GOOGLE_CHAT_CONSOLE_CONFIG_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-semibold shrink-0 hover:underline"
                        >
                          Configurar
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {selectedSpace ? (
                  <div className={`rounded-2xl border flex flex-col overflow-hidden ${cardBg}`}>
                    <div className={`px-3.5 py-2.5 border-b flex items-center justify-between gap-2 ${borderClass}`}>
                      <button
                        type="button"
                        onClick={() => setSelectedSpaceId(null)}
                        className="text-xs font-medium text-[#00ac47] hover:underline min-h-[30px] cursor-pointer"
                      >
                        ← Conversas
                      </button>
                      <span className={`text-[11px] truncate ${mutedText}`}>
                        {selectedSpace.accountEmail}
                      </span>
                    </div>

                    <div className="px-3.5 py-2 border-b border-inherit">
                      <div className="text-sm font-semibold truncate">{selectedSpace.displayName}</div>
                    </div>

                    <div className={`p-3 space-y-2 max-h-[280px] overflow-y-auto ${subtleBg}`}>
                      {(chatMessagesMap[selectedSpace.id] || []).slice(-8).map((msg) => (
                        <div
                          key={msg.id}
                          className={`rounded-xl px-3 py-2 text-xs border ${
                            msg.isFromMe
                              ? isDarkMode
                                ? 'bg-[#1e3a5f] border-[#8ab4f8]/30 ml-6'
                                : 'bg-[#e8f0fe] border-[#c2d8fc] ml-6'
                              : `${cardBg} mr-6`
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-0.5">
                            <span className="font-semibold">{msg.senderName}</span>
                            <span className={`text-[10px] tabular-nums ${mutedText}`}>
                              {formatChatTimeShort(msg.timestampMs)}
                            </span>
                          </div>
                          <p className="text-sm whitespace-pre-wrap break-words">{msg.text}</p>
                        </div>
                      ))}
                    </div>

                    <form
                      onSubmit={handleQuickChatReply}
                      className={`p-2.5 border-t flex items-center gap-2 ${borderClass}`}
                    >
                      <input
                        type="text"
                        value={chatReplyText}
                        onChange={(e) => setChatReplyText(e.target.value)}
                        placeholder={`Mensagem via ${selectedSpace.accountEmail}...`}
                        data-testid="hub-chat-reply-input"
                        className={`flex-1 px-3 py-2 min-h-[38px] text-xs sm:text-sm rounded-xl border outline-none ${
                          isDarkMode
                            ? 'bg-white/[0.05] border-white/15 text-white'
                            : 'bg-[#f8fafd] border-black/15 text-[#1f1f1f]'
                        }`}
                      />
                      <button
                        type="submit"
                        disabled={!chatReplyText.trim() || sendingChatReply}
                        data-testid="hub-chat-reply-send"
                        aria-label="Enviar resposta no Chat"
                        className="p-2.5 min-w-[38px] min-h-[38px] rounded-xl bg-[#00ac47] hover:bg-[#00943d] text-white flex items-center justify-center cursor-pointer disabled:opacity-45 shrink-0"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    </form>
                  </div>
                ) : (
                  visibleChatSpaces.map((space) => (
                    <button
                      key={space.id}
                      type="button"
                      onClick={() => handleSelectSpace(space)}
                      className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${cardBg} hover:border-[#00ac47]/50`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold truncate">{space.displayName}</span>
                        <span className={`text-[11px] tabular-nums shrink-0 ${mutedText}`}>
                          {formatChatTimeShort(space.lastMessageTimeMs)}
                        </span>
                      </div>
                      <p className={`text-xs truncate mt-0.5 ${mutedText}`}>
                        {space.lastMessageSender ? `${space.lastMessageSender}: ` : ''}
                        {space.lastMessageText || 'Sem mensagens recentes'}
                      </p>
                      <div className="flex items-center justify-between gap-2 mt-1.5">
                        <span className={`inline-flex items-center gap-1.5 text-[11px] truncate ${mutedText}`}>
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: space.accountColor || '#00ac47' }}
                            aria-hidden="true"
                          />
                          <span className="truncate">{space.accountEmail}</span>
                        </span>
                        {space.unreadCount > 0 && (
                          <span className="px-1.5 py-0.5 text-[11px] font-semibold tabular-nums rounded-md bg-[#00ac47] text-white shrink-0">
                            {space.unreadCount}
                          </span>
                        )}
                      </div>
                    </button>
                  ))
                )}

                {!selectedSpace && visibleChatSpaces.length === 0 && (
                  <div className={`py-10 px-4 text-center text-sm space-y-2 ${mutedText}`}>
                    <p>
                      {activeOrgId === 'personal'
                        ? 'Google Chat está disponível para contas corporativas do Google Workspace.'
                        : 'Nenhuma conversa do Google Chat encontrada para este filtro.'}
                    </p>
                    {activeOrgId === 'personal' && (
                      <button
                        type="button"
                        onClick={() => handleAddGoogleAccount()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-xl text-xs font-medium text-[#1a73e8] dark:text-[#8ab4f8] hover:underline cursor-pointer"
                      >
                        + Adicionar conta corporativa
                      </button>
                    )}
                  </div>
                )}
              </div>
            </section>
          </div>
          </>
          )}
        </div>
      </div>
    </div>
  );
}
