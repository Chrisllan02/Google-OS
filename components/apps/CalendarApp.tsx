import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Check, ChevronDown, ChevronLeft, ChevronRight, Download, Globe, HelpCircle, Inbox, Layers,
  Menu, Plus, Printer, RefreshCw, RotateCcw, Search, Settings, Upload, Users, Video, X,
} from 'lucide-react';
import {
  AppOpenPayload,
  bridge,
  CalendarEvent,
  CalendarListEntry,
  ContactItem,
  DashboardData,
  TaskItem,
} from '../../utils/GASBridge';
import { GoogleIcons } from '../GoogleIcons';
import type { InitialTarget } from '../hub/openTarget';
import { escapeHtml } from '../../utils/sanitize';
import { buildOfficialMeetUrl } from '../../utils/meetLogic';
import {
  CalendarViewMode,
  CalendarEntryType,
  EnrichedCalendarEvent,
  isSameDay,
  expandEventsForDay,
  filterCalendarEvents,
  deduplicateCrossAccountCalendars,
  deduplicateUnifiedCalendarEvents,
  detectCrossAccountConflicts,
  exportEventsToICS,
  getBaseCalendarEventId,
  getCalendarEventKey,
  parseICSContent,
  isLocalCalendarId,
} from '../../utils/calendarLogic';
import AccountSwitcherBar from '../AccountSwitcherBar';
import { normalizeAccountId, pickAccountColor, type ConnectedAccountRecord } from '../../utils/accountsStore';
import AgendaView from '../calendar/AgendaView';
import CalendarSidebar from '../calendar/CalendarSidebar';
import Dialog from '../calendar/Dialog';
import EventCard from '../calendar/EventCard';
import EventForm, { type EventFormInit } from '../calendar/EventForm';
import ImportDialog from '../calendar/ImportDialog';
import InvitesDialog from '../calendar/InvitesDialog';
import MonthView from '../calendar/MonthView';
import QuickCreate, { type QuickDraft } from '../calendar/QuickCreate';
import ScopeDialog, { type EventScope } from '../calendar/ScopeDialog';
import TimeGrid from '../calendar/TimeGrid';
import YearView from '../calendar/YearView';
import { ENTRY_TYPE_META } from '../calendar/entryTypes';
import { useEventActions } from '../calendar/useEventActions';
import {
  LAST_CALENDAR_KEY,
  MONTH_NAMES,
  accountIdOf,
  calendarOf,
  currentOrNextMeeting,
  errorText,
  findSource,
  inputDate,
  isEventWritable,
  isNarrowScreen,
  pendingInvitations,
  isRecurringEvent,
  pickDefaultCalendar,
  readStored,
  searchAllEvents,
  themeTokens,
  visibleRange,
  writeStored,
} from '../calendar/calendarUi';

interface CalendarAppProps {
  onClose: () => void;
  data: DashboardData;
  onOpenApp?: (type: string, fileData?: AppOpenPayload) => void;
  onUpdateEvents?: (events: CalendarEvent[]) => void;
  onUpdateTasks?: (tasks: TaskItem[]) => void;
  onRefreshDashboard?: () => Promise<void> | void;
  showToast?: (msg: string) => void;
  isDarkMode?: boolean;
  initialTarget?: InitialTarget;
}

const WORLD_CLOCKS = [
  { city: 'São Paulo', tz: 'America/Sao_Paulo' },
  { city: 'Nova York', tz: 'America/New_York' },
  { city: 'Londres', tz: 'Europe/London' },
  { city: 'Tóquio', tz: 'Asia/Tokyo' },
];

const VIEW_MODE_OPTIONS: Array<{ id: CalendarViewMode; label: string; shortcut: string; num: string }> = [
  { id: 'day', label: 'Dia', shortcut: 'D', num: '1' },
  { id: 'fourDays', label: '4 dias', shortcut: 'X', num: '2' },
  { id: 'week', label: 'Semana', shortcut: 'W', num: '3' },
  { id: 'month', label: 'Mês', shortcut: 'M', num: '4' },
  { id: 'year', label: 'Ano', shortcut: 'Y', num: '5' },
  { id: 'schedule', label: 'Programação', shortcut: 'A', num: '6' },
];

const VIEW_KEY = 'workspace_calendar_view_v1';
const TZ_KEY = 'workspace_calendar_secondary_tz_v1';
const CLOCK_KEY = 'workspace_calendar_show_world_clock_v1';
const DEDUPE_KEY = 'workspace_calendar_dedupe_events_v1';
const LOCATIONS_KEY = 'workspace_working_locations_v1';

export default function CalendarApp({
  onClose,
  data,
  onOpenApp,
  onUpdateEvents,
  onUpdateTasks,
  onRefreshDashboard,
  showToast,
  isDarkMode = true,
  initialTarget,
}: CalendarAppProps) {
  const [viewMode, setViewMode] = useState<CalendarViewMode>(() => {
    const saved = readStored(VIEW_KEY) as CalendarViewMode | null;
    if (saved && VIEW_MODE_OPTIONS.some((v) => v.id === saved)) return saved;
    return isNarrowScreen() ? 'day' : 'week';
  });
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date());
  const [miniCalMonth, setMiniCalMonth] = useState<Date>(() => new Date());
  const [events, setEvents] = useState<EnrichedCalendarEvent[]>(() => data?.events || []);
  const [tasks, setTasks] = useState<TaskItem[]>(() => data?.tasks || []);
  const [calendars, setCalendars] = useState<CalendarListEntry[]>(
    () =>
      data?.calendars || [
        { id: 'primary', name: data?.user?.name || 'Minha Agenda', color: '#039BE5', checked: true, accessRole: 'owner' },
      ],
  );
  const [connectedAccounts, setConnectedAccounts] = useState<ConnectedAccountRecord[]>(() =>
    bridge.getConnectedAccounts({ capability: 'calendar' }),
  );
  const [selectedAccountId, setSelectedAccountId] = useState<'all' | string>('all');
  const [isAddingAccount, setIsAddingAccount] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [meetWithQuery, setMeetWithQuery] = useState('');
  const [contactSuggestions, setContactSuggestions] = useState<ContactItem[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<EnrichedCalendarEvent | null>(null);
  const [formInit, setFormInit] = useState<EventFormInit | null>(null);
  const [quickStart, setQuickStart] = useState<Date | null>(null);
  const [showInvites, setShowInvites] = useState(false);
  const [icsItems, setIcsItems] = useState<EnrichedCalendarEvent[] | null>(null);
  const [scopeRequest, setScopeRequest] = useState<{ action: string; resolve: (s: EventScope | null) => void } | null>(null);
  const [showCreateDropdown, setShowCreateDropdown] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [showMobileSidebar, setShowMobileSidebar] = useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [showViewMenu, setShowViewMenu] = useState(false);
  const [showWorldClock, setShowWorldClock] = useState(() => readStored(CLOCK_KEY) === 'true');
  const [dedupe, setDedupe] = useState(() => readStored(DEDUPE_KEY) !== 'false');
  const [secondaryTimeZone, setSecondaryTimeZone] = useState<string | null>(() => readStored(TZ_KEY));
  const [workingLocations, setWorkingLocations] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(readStored(LOCATIONS_KEY) || '{}');
    } catch {
      return {};
    }
  });
  const [nowTick, setNowTick] = useState<Date>(() => new Date());
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(() => bridge.getCalendarSyncMeta().lastSyncAt);
  const [rangeState, setRangeState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [rangeNonce, setRangeNonce] = useState(0);
  const [failedAccounts, setFailedAccounts] = useState<string[]>([]);

  const icsInputRef = useRef<HTMLInputElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const viewMenuRef = useRef<HTMLDivElement>(null);
  const notifiedRef = useRef<Set<string>>(new Set());
  const rangeSeqRef = useRef(0);

  const t = themeTokens(isDarkMode);
  const { bgMain, bgSidebar, borderSubtle, textMuted, hoverItem, cardSurface } = t;

  const effectiveAccounts = useMemo<ConnectedAccountRecord[]>(() => {
    if (connectedAccounts.length > 0) return connectedAccounts;
    const seen = new Map<string, ConnectedAccountRecord>();
    for (const item of [...calendars, ...events]) {
      const email = (item.accountEmail || item.accountId || '').trim();
      const norm = normalizeAccountId(email);
      if (!norm || !email.includes('@') || seen.has(norm)) continue;
      seen.set(norm, {
        id: norm,
        provider: 'local',
        identifier: email,
        email,
        name: email.split('@')[0],
        avatar: '',
        color: item.accountColor || pickAccountColor(norm, []),
        addedAt: 0,
        status: 'connected',
        capabilities: ['mail', 'calendar', 'chat'],
      });
    }
    return Array.from(seen.values());
  }, [connectedAccounts, calendars, events]);

  const askScope = useCallback(
    (action: string) => new Promise<EventScope | null>((resolve) => setScopeRequest({ action, resolve })),
    [],
  );

  const actions = useEventActions({
    events,
    setEvents,
    calendars,
    accounts: effectiveAccounts,
    tasks,
    setTasks,
    onUpdateEvents,
    onUpdateTasks,
    showToast,
    askScope,
    refreshRange: () => setRangeNonce((n) => n + 1),
  });

  useEffect(() => {
    if (data?.events) setEvents(data.events);
  }, [data?.events]);

  useEffect(() => {
    if (data?.calendars?.length) setCalendars(data.calendars);
  }, [data?.calendars]);

  useEffect(() => {
    if (data?.tasks) setTasks(data.tasks);
  }, [data?.tasks]);

  useEffect(() => {
    if (!data?.event?.start) return;
    const target = new Date(data.event.start);
    if (Number.isNaN(target.getTime())) return;
    setCurrentDate(target);
    setMiniCalMonth(target);
    setSelectedEvent(data.event);
  }, [data?.event]);

  // Waits for the event to be in the cache, then opens it once.
  const openedTargetRef = useRef<InitialTarget | null>(null);
  useEffect(() => {
    if (initialTarget?.kind !== 'event' || openedTargetRef.current === initialTarget) return;
    const account = initialTarget.accountId ? normalizeAccountId(initialTarget.accountId) : '';
    const found = events.find(
      (ev) => getBaseCalendarEventId(ev.id) === initialTarget.id && (!account || accountIdOf(ev) === account),
    );
    if (!found) return;
    openedTargetRef.current = initialTarget;
    setCurrentDate(new Date(found.start));
    setMiniCalMonth(new Date(found.start));
    setSelectedEvent(found);
  }, [initialTarget, events]);

  useEffect(() => {
    bridge.getCalendars().then((cals) => {
      if (cals?.length) setCalendars(cals);
    });
    bridge.getAllEvents().then((fresh) => {
      if (fresh?.length) setEvents(fresh);
    });
    const id = setInterval(() => setNowTick(new Date()), 30000);
    const unsubscribe = bridge.subscribeConnectedAccounts((all) => {
      setConnectedAccounts(all.filter((a) => a.capabilities.includes('calendar')));
    });
    return () => {
      clearInterval(id);
      unsubscribe();
    };
  }, []);

  // Load what is missing for the visible period (or a wide one while searching or listing invitations).
  const searching = searchQuery.trim().length > 0;
  const range = useMemo(() => {
    const visible = visibleRange(viewMode, currentDate);
    if (!searching && !showInvites) return visible;
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    if (searching) from.setMonth(from.getMonth() - 6);
    const to = new Date(from);
    to.setDate(from.getDate() + (searching ? 550 : 60));
    return { start: from, end: to };
  }, [viewMode, currentDate, searching, showInvites]);
  const rangeKey = `${range.start.getTime()}_${range.end.getTime()}`;
  const accountsKey = connectedAccounts.map((a) => `${a.id}:${a.status}`).join(',');

  useEffect(() => {
    const seq = ++rangeSeqRef.current;
    const timer = window.setTimeout(async () => {
      setRangeState('loading');
      try {
        await bridge.ensureCalendarRange(range.start.toISOString(), range.end.toISOString());
        const all = await bridge.getAllEvents();
        if (seq !== rangeSeqRef.current) return;
        setEvents(all);
        setRangeState('idle');
      } catch {
        if (seq === rangeSeqRef.current) setRangeState('error');
      }
      if (seq === rangeSeqRef.current) {
        setFailedAccounts((bridge.getCalendarSyncMeta().rangeErrors || []).map((e) => e.accountEmail));
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [rangeKey, accountsKey, rangeNonce]);

  useEffect(() => {
    const nowMs = nowTick.getTime();
    for (const ev of deduplicateUnifiedCalendarEvents(expandEventsForDay(events, nowTick, [], false))) {
      if (ev.isAllDay || typeof ev.notificationMinutes !== 'number' || ev.notificationMinutes < 0) continue;
      const startMs = new Date(ev.start).getTime();
      if (Number.isNaN(startMs)) continue;
      if (nowMs < startMs - ev.notificationMinutes * 60_000 || nowMs >= startMs + 60_000) continue;
      const key = `${getCalendarEventKey(ev)}::${ev.start}::${ev.notificationMinutes}`;
      if (notifiedRef.current.has(key)) continue;
      notifiedRef.current.add(key);
      const mins = Math.max(0, Math.round((startMs - nowMs) / 60_000));
      const msg = mins <= 0 ? `Lembrete: "${ev.title}" começa agora.` : `Lembrete: "${ev.title}" em ${mins} min.`;
      showToast?.(msg);
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification(ev.title || 'Lembrete da Agenda', { body: msg });
        } catch {
          /* notifications unavailable */
        }
      }
    }
  }, [nowTick, events]);

  useEffect(() => {
    writeStored(VIEW_KEY, viewMode);
  }, [viewMode]);
  useEffect(() => {
    writeStored(DEDUPE_KEY, String(dedupe));
  }, [dedupe]);
  useEffect(() => {
    writeStored(CLOCK_KEY, String(showWorldClock));
    if (!showWorldClock) {
      setSecondaryTimeZone(null);
      writeStored(TZ_KEY, null);
    }
  }, [showWorldClock]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!settingsRef.current?.contains(target)) setShowSettingsMenu(false);
      if (!viewMenuRef.current?.contains(target)) setShowViewMenu(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    if (meetWithQuery.trim().length < 2) {
      setContactSuggestions([]);
      return;
    }
    let stale = false;
    bridge.searchContacts(meetWithQuery).then((res) => {
      if (!stale) setContactSuggestions(res);
    });
    return () => {
      stale = true;
    };
  }, [meetWithQuery]);

  const allCalendars = useMemo(() => deduplicateCrossAccountCalendars(calendars), [calendars]);
  const visibleCalendarIds = useMemo(() => {
    const selected = selectedAccountId === 'all' ? '' : normalizeAccountId(selectedAccountId);
    return new Set(
      allCalendars.filter((c) => c.checked && (!selected || accountIdOf(c) === selected)).map((c) => c.id),
    );
  }, [allCalendars, selectedAccountId]);
  const includeTasks = selectedAccountId === 'all' && visibleCalendarIds.has('tasks');

  const getRawEventsForDay = (day: Date) =>
    filterCalendarEvents(expandEventsForDay(events, day, tasks, includeTasks), { visibleCalendarIds });
  const getEventsForDay = (day: Date) => {
    const raw = getRawEventsForDay(day);
    return dedupe ? deduplicateUnifiedCalendarEvents(raw) : raw;
  };

  const activeColumns = useMemo(() => {
    const count = viewMode === 'day' ? 1 : viewMode === 'fourDays' ? 4 : 7;
    const start = new Date(currentDate);
    start.setHours(0, 0, 0, 0);
    if (count === 7) start.setDate(start.getDate() - start.getDay());
    return Array.from({ length: count }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [currentDate, viewMode]);

  const miniCalendarDays = useMemo(() => monthCells(miniCalMonth), [miniCalMonth]);
  const monthGridDays = useMemo(() => monthCells(currentDate), [currentDate]);

  const scheduleDays = useMemo(() => {
    if (viewMode !== 'schedule' || searching) return [];
    const list: Array<{ date: Date; items: EnrichedCalendarEvent[] }> = [];
    const base = new Date(currentDate);
    base.setHours(0, 0, 0, 0);
    for (let i = -1; i < 21; i++) {
      const date = new Date(base);
      date.setDate(base.getDate() + i);
      const items = getEventsForDay(date).sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
      if (items.length > 0 || isSameDay(date, new Date())) list.push({ date, items });
    }
    return list;
  }, [viewMode, searching, currentDate, events, tasks, includeTasks, visibleCalendarIds, dedupe]);

  const searchDays = useMemo(() => {
    const byDay = new Map<string, { date: Date; items: EnrichedCalendarEvent[] }>();
    for (const ev of searchAllEvents(events, searchQuery)) {
      const date = new Date(ev.start);
      date.setHours(0, 0, 0, 0);
      const key = inputDate(date);
      const day = byDay.get(key) || { date, items: [] };
      day.items.push(ev);
      byDay.set(key, day);
    }
    return Array.from(byDay.values());
  }, [events, searchQuery]);

  const conflictsByKey = useMemo(() => {
    const map = new Map<string, EnrichedCalendarEvent[]>();
    const days =
      viewMode === 'month'
        ? monthGridDays.map((c) => c.date)
        : viewMode === 'schedule'
          ? scheduleDays.map((d) => d.date)
          : viewMode === 'year'
            ? []
            : activeColumns;
    for (const day of days) {
      // the same meeting in two own accounts is not a conflict with itself
      for (const [key, list] of detectCrossAccountConflicts(deduplicateUnifiedCalendarEvents(getRawEventsForDay(day)))) {
        if (!map.has(key)) map.set(key, list);
      }
    }
    return map;
  }, [viewMode, monthGridDays, scheduleDays, activeColumns, events, tasks, includeTasks, visibleCalendarIds]);

  const yearDayKeys = useMemo(() => {
    const keys = new Set<string>();
    if (viewMode !== 'year') return keys;
    const cursor = new Date(currentDate.getFullYear(), 0, 1);
    while (cursor.getFullYear() === currentDate.getFullYear()) {
      if (getRawEventsForDay(cursor).length > 0) keys.add(`${cursor.getMonth()}-${cursor.getDate()}`);
      cursor.setDate(cursor.getDate() + 1);
    }
    return keys;
  }, [viewMode, currentDate, events, tasks, includeTasks, visibleCalendarIds]);

  const invites = useMemo(() => pendingInvitations(events, nowTick.getTime()), [events, nowTick]);
  const liveMeeting = useMemo(
    () => currentOrNextMeeting(deduplicateUnifiedCalendarEvents(events), nowTick.getTime()),
    [events, nowTick],
  );
  const liveUrl = liveMeeting?.meetLink ? buildOfficialMeetUrl(liveMeeting.meetLink) : null;

  const handleToday = () => {
    setCurrentDate(new Date());
    setMiniCalMonth(new Date());
  };

  const handleNavigate = (dir: -1 | 1) => {
    const next = new Date(currentDate);
    if (viewMode === 'day') next.setDate(next.getDate() + dir);
    else if (viewMode === 'fourDays') next.setDate(next.getDate() + dir * 4);
    else if (viewMode === 'week' || viewMode === 'schedule') next.setDate(next.getDate() + dir * 7);
    else if (viewMode === 'month') next.setMonth(next.getMonth() + dir, 1);
    else next.setFullYear(next.getFullYear() + dir);
    setCurrentDate(next);
    setMiniCalMonth(next);
  };

  const openDay = (day: Date) => {
    setCurrentDate(new Date(day));
    setViewMode('day');
  };

  const defaultCalendarId = () =>
    pickDefaultCalendar(calendars, selectedAccountId, readStored(LAST_CALENDAR_KEY))?.id || 'primary';

  const openCreate = (type: CalendarEntryType = 'event', extra: Partial<EventFormInit> = {}) => {
    const start = new Date(currentDate);
    start.setHours(9, 0, 0, 0);
    setShowCreateDropdown(false);
    setShowMobileSidebar(false);
    setFormInit({
      type,
      start,
      end: new Date(start.getTime() + 60 * 60_000),
      calendarId: type === 'task' ? 'tasks' : defaultCalendarId(),
      ...extra,
    });
  };

  const openEdit = (ev: EnrichedCalendarEvent) => {
    const source = findSource(events, ev);
    setSelectedEvent(null);
    setFormInit({
      original: source,
      type: source.entryType || 'event',
      start: new Date(source.start),
      end: new Date(source.end),
      calendarId: source.calendarId || 'primary',
    });
  };

  const openQuick = (day: Date, hour: number) => {
    const start = new Date(day);
    start.setHours(hour, 0, 0, 0);
    setQuickStart(start);
  };

  const rememberCalendar = (calendarId: string) => writeStored(LAST_CALENDAR_KEY, calendarId);

  const quickPayload = (draft: QuickDraft): EnrichedCalendarEvent => {
    const cal = calendarOf(calendars, draft.calendarId);
    return {
      id: `ev_${Date.now()}`,
      title: draft.title || ENTRY_TYPE_META.event.label,
      start: draft.start.toISOString(),
      end: draft.end.toISOString(),
      calendarId: draft.calendarId,
      rawCalendarId: cal?.rawCalendarId,
      accountId: cal ? accountIdOf(cal) || undefined : undefined,
      accountEmail: cal?.accountEmail,
      accountColor: cal?.accountColor || cal?.color,
      color: ENTRY_TYPE_META.event.defaultColor,
      entryType: 'event',
      busyStatus: 'busy',
    };
  };

  const setChecked = async (ids: string[], checked: boolean) => {
    const wanted = new Set(ids);
    const next = calendars.map((c) => (wanted.has(c.id) ? { ...c, checked } : c));
    setCalendars(next);
    await bridge.saveCalendars(next);
  };

  const createCalendarEntry = async (name: string, color: string, accountId: string | null) => {
    try {
      if (accountId) {
        const created = await bridge.createCalendar({ name, accountId, color });
        const stored = await bridge.getCalendars();
        setCalendars(stored.some((c) => c.id === created.id) ? stored : [...stored, created]);
        showToast?.(`Agenda "${name}" criada no Google. A cor fica só neste dispositivo.`);
      } else {
        const next: CalendarListEntry[] = [
          ...calendars,
          { id: `cal_${Date.now()}`, name, color, checked: true, accessRole: 'owner' },
        ];
        await bridge.saveCalendars(next);
        setCalendars(next);
        showToast?.(`Agenda "${name}" criada somente neste dispositivo.`);
      }
      return true;
    } catch (err) {
      showToast?.(errorText(err, 'Não foi possível criar a agenda.'));
      return false;
    }
  };

  const deleteLocalCalendar = async (calId: string) => {
    const target = calendars.find((c) => c.id === calId);
    if (!target || !isLocalCalendarId(calId)) return;
    if (!window.confirm(`Remover a agenda "${target.name}"? Os eventos dela vão para a agenda principal deste dispositivo.`)) return;
    const next = calendars.filter((c) => c.id !== calId);
    await bridge.saveCalendars(next);
    setCalendars(next);
    const all = await bridge.getAllEvents();
    await bridge.saveAllEvents(all.map((ev) => (ev.calendarId === calId ? { ...ev, calendarId: 'primary' } : ev)));
    await actions.reload();
    showToast?.(`Agenda "${target.name}" removida.`);
  };

  const handleAddAccount = async (loginHint?: string) => {
    setIsAddingAccount(true);
    try {
      const res = await bridge.addGoogleAccount(loginHint);
      const synced = await bridge.syncCalendarNow();
      setCalendars(synced.calendars);
      setEvents(synced.events);
      onUpdateEvents?.(synced.events);
      setLastSyncAt(synced.syncedAt);
      setRangeNonce((n) => n + 1);
      await onRefreshDashboard?.();
      showToast?.(res.account?.email ? `Agenda de ${res.account.email} adicionada.` : 'Conta Google adicionada à Agenda.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const code = (err as { code?: string })?.code || msg;
      if (msg && !code.includes('popup-closed-by-user')) showToast?.(msg);
    } finally {
      setIsAddingAccount(false);
    }
  };

  const handleRemoveAccount = async (accountId: string) => {
    try {
      await bridge.disconnectAccount(accountId);
      if (selectedAccountId === accountId) setSelectedAccountId('all');
      const fresh = await bridge.getInitialData();
      setCalendars(fresh.calendars || []);
      setEvents(fresh.events || []);
      onUpdateEvents?.(fresh.events || []);
      await onRefreshDashboard?.();
      showToast?.('Conta removida da Google Agenda.');
    } catch (err) {
      showToast?.(errorText(err, 'Não foi possível remover a conta.'));
    }
  };

  const handleSync = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      const res = await bridge.syncCalendarNow(selectedAccountId);
      setCalendars(res.calendars);
      setEvents(res.events);
      onUpdateEvents?.(res.events);
      setLastSyncAt(res.syncedAt);
      setRangeNonce((n) => n + 1);
      showToast?.(res.connected ? 'Agenda sincronizada.' : 'Sem conta conectada. Mostrando a agenda local.');
    } catch {
      showToast?.('Não foi possível atualizar a agenda agora.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleNotes = async (ev: EnrichedCalendarEvent) => {
    try {
      const attendees = (ev.guests || [])
        .map((g) => `<li>${escapeHtml(g.name || g.email)} (${escapeHtml(g.email)})</li>`)
        .join('');
      const htmlContent = `<h1>Ata de Reunião: ${escapeHtml(ev.title || 'Reunião')}</h1><p><strong>Data:</strong> ${escapeHtml(new Date(ev.start).toLocaleDateString('pt-BR'))}</p><p><strong>Local / Meet:</strong> ${escapeHtml(ev.meetLink || ev.location || 'Google Meet')}</p><h2>Participantes</h2><ul>${attendees || `<li>${escapeHtml(data?.user?.name || 'Você')}</li>`}</ul><h2>Pauta &amp; Discussão</h2><p>${escapeHtml(ev.description || 'Pontos discutidos na reunião...')}</p><h2>Próximos Passos (Action Items)</h2><ul><li>[ ] Definir próximos passos</li></ul>`;
      const created = await bridge.createDriveDocument('doc', `Ata - ${ev.title}`);
      if (!created) return;
      if (!(await bridge.saveFileContent(created.id, htmlContent))) {
        showToast?.('A ata foi criada, mas o conteúdo não foi salvo.');
        return;
      }
      const synced = await bridge.syncDocToGoogle(created.id, htmlContent, created.name).catch(() => false);
      showToast?.(synced ? 'Ata salva no Google Docs.' : 'Ata salva neste app. O conteúdo não foi enviado ao Google Docs.');
      onOpenApp?.('doc', { id: created.id, name: created.name, content: htmlContent });
    } catch (err) {
      showToast?.(errorText(err, 'Não foi possível criar a ata.'));
    }
  };

  const handleExportICS = () => {
    const blob = new Blob([exportEventsToICS(events)], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'google-calendar-workspace-os.ics';
    a.click();
    URL.revokeObjectURL(url);
    showToast?.('Arquivo .ics exportado.');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const items = parseICSContent(await file.text());
      if (items.length === 0) showToast?.('Nenhum evento válido encontrado no arquivo .ics.');
      else setIcsItems(items);
    } catch (err) {
      showToast?.(errorText(err, 'Não foi possível ler o arquivo.'));
    }
  };

  const toggleSecondaryTimeZone = (tz: string) => {
    const next = secondaryTimeZone === tz ? null : tz;
    setSecondaryTimeZone(next);
    writeStored(TZ_KEY, next);
  };

  const cycleWorkingLocation = (day: Date) => {
    const key = inputDate(day);
    const order = ['Escritório', 'Casa', 'Remoto'];
    const next = order[(order.indexOf(workingLocations[key] || 'Escritório') + 1) % order.length];
    const updated = { ...workingLocations, [key]: next };
    setWorkingLocations(updated);
    writeStored(LOCATIONS_KEY, JSON.stringify(updated));
    showToast?.(`Local de trabalho (${day.toLocaleDateString('pt-BR')}): ${next}`);
  };

  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      setShowCreateDropdown(false);
      setShowMobileSidebar(false);
      setShowSettingsMenu(false);
      setShowViewMenu(false);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const target = e.target as HTMLElement;
    if (target?.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="listbox"]')) return;
    if (document.querySelector('[role="dialog"]')) return;
    const key = e.key.toLowerCase();
    const view = VIEW_MODE_OPTIONS.find((v) => v.shortcut.toLowerCase() === key || v.num === key);
    if (view) setViewMode(view.id);
    else if (e.key === '?') setShowShortcutsModal(true);
    else if (key === 't') handleToday();
    else if (key === 'c') openCreate();
    else if (key === 'j' || key === 'n') handleNavigate(1);
    else if (key === 'k' || key === 'p') handleNavigate(-1);
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const headerTitle =
    viewMode === 'year' ? `${currentDate.getFullYear()}` : `${MONTH_NAMES[currentDate.getMonth()]} de ${currentDate.getFullYear()}`;
  const round = `w-9 h-9 rounded-full border ${borderSubtle} ${hoverItem} flex items-center justify-center shrink-0`;
  const canMove = (ev: EnrichedCalendarEvent) => isEventWritable(ev, calendars);
  const moveEventTo = (ev: EnrichedCalendarEvent, day: Date, hour?: number, minutes?: number) =>
    void actions.drop(ev, day, hour, minutes);
  const liveSelected = selectedEvent ? findSource(events, selectedEvent) : null;
  // keep the occurrence's own times for locally expanded recurrences
  const cardEvent =
    selectedEvent && liveSelected
      ? selectedEvent.id !== liveSelected.id
        ? selectedEvent
        : liveSelected
      : null;

  const renderSidebar = () => (
    <div className="space-y-4">
      <div className="relative">
        <div className="flex items-center rounded-full overflow-hidden bg-[#1A73E8] shadow-sm">
          <button
            type="button"
            data-testid="calendar-create-btn"
            onClick={() => openCreate()}
            className="flex-1 flex items-center justify-center gap-2 py-2.5 pl-4 pr-3 hover:bg-[#1557B0] text-white font-semibold text-xs"
          >
            <Plus size={16} />
            <span>Criar</span>
          </button>
          <button
            type="button"
            data-testid="calendar-create-menu-btn"
            onClick={() => setShowCreateDropdown((v) => !v)}
            aria-expanded={showCreateDropdown}
            className="py-2.5 px-3 bg-[#1765CC] hover:bg-[#1557B0] text-white border-l border-white/20"
            aria-label="Opções de criação"
          >
            <ChevronDown size={15} />
          </button>
        </div>
        {showCreateDropdown && (
          <div className={`absolute left-0 right-0 mt-2 rounded-2xl border ${cardSurface} shadow-2xl p-1.5 z-40 space-y-0.5`}>
            {(Object.keys(ENTRY_TYPE_META) as CalendarEntryType[]).map((key) => {
              const meta = ENTRY_TYPE_META[key];
              return (
                <button
                  key={key}
                  type="button"
                  data-testid={`create-option-${key}`}
                  onClick={() => openCreate(key)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-full text-left text-xs ${hoverItem}`}
                >
                  <span className="w-6 h-6 rounded-full flex items-center justify-center text-white shrink-0" style={{ backgroundColor: meta.defaultColor }}>
                    {meta.icon}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-medium truncate">{meta.label}</span>
                    <span className={`block text-[10px] ${textMuted} truncate`}>{meta.badge}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className={`rounded-2xl border p-3 ${borderSubtle}`}>
        <div className="flex items-center justify-between mb-2.5 px-1">
          <span className="text-xs font-semibold">
            {MONTH_NAMES[miniCalMonth.getMonth()]} {miniCalMonth.getFullYear()}
          </span>
          <div className="flex items-center gap-0.5">
            {([-1, 1] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                onClick={() => setMiniCalMonth(new Date(miniCalMonth.getFullYear(), miniCalMonth.getMonth() + dir, 1))}
                className={`w-7 h-7 rounded-full flex items-center justify-center ${hoverItem}`}
                aria-label={dir < 0 ? 'Mês anterior' : 'Próximo mês'}
              >
                {dir < 0 ? <ChevronLeft size={13} /> : <ChevronRight size={13} />}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-7 text-center text-[10px] font-medium opacity-55 mb-1">
          {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-0.5 text-center">
          {miniCalendarDays.map((cell, idx) => (
            <button
              key={idx}
              type="button"
              aria-label={cell.date.toLocaleDateString('pt-BR')}
              onClick={() => {
                setCurrentDate(new Date(cell.date));
                setShowMobileSidebar(false);
              }}
              className={`h-7 w-7 mx-auto rounded-full text-[11px] flex items-center justify-center ${
                isSameDay(cell.date, new Date())
                  ? 'bg-[#1A73E8] text-white font-semibold'
                  : isSameDay(cell.date, currentDate)
                    ? 'bg-blue-500/20 text-blue-500 font-semibold'
                    : cell.inMonth
                      ? hoverItem
                      : 'opacity-30'
              }`}
            >
              {cell.date.getDate()}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <div className={`flex items-center gap-2 px-3 py-2 rounded-full border ${borderSubtle}`}>
          <Users size={13} className={textMuted} />
          <input
            type="text"
            value={meetWithQuery}
            onChange={(e) => setMeetWithQuery(e.target.value)}
            placeholder="Reunir-se com..."
            aria-label="Reunir-se com..."
            className="bg-transparent text-xs outline-none w-full"
          />
        </div>
        {contactSuggestions.length > 0 && (
          <div className={`rounded-2xl border ${cardSurface} p-1 space-y-0.5 shadow-lg`}>
            {contactSuggestions.map((c) => (
              <button
                key={c.email}
                type="button"
                onClick={() => {
                  setMeetWithQuery('');
                  openCreate('event', { guest: c });
                }}
                className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-full text-left text-xs ${hoverItem}`}
              >
                <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                  {c.name[0]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium truncate">{c.name}</span>
                  <span className={`block text-[10px] ${textMuted} truncate`}>{c.email}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <CalendarSidebar
        calendars={allCalendars}
        accounts={effectiveAccounts}
        selectedAccountId={selectedAccountId}
        onSelectAccount={setSelectedAccountId}
        onSetChecked={(ids, checked) => void setChecked(ids, checked)}
        onDeleteLocal={(id) => void deleteLocalCalendar(id)}
        onCreate={createCalendarEntry}
        isDarkMode={isDarkMode}
        t={t}
      />

      {showWorldClock && (
        <div className={`pt-4 border-t ${borderSubtle} space-y-1`}>
          <div className={`flex items-center gap-1.5 px-1 text-xs font-semibold ${textMuted}`}>
            <Globe size={13} /> Relógio mundial
          </div>
          {WORLD_CLOCKS.map((wc) => {
            const pinned = secondaryTimeZone === wc.tz;
            return (
              <button
                key={wc.city}
                type="button"
                data-testid={`world-clock-${wc.tz.replace(/\//g, '_')}`}
                aria-pressed={pinned}
                onClick={() => toggleSecondaryTimeZone(wc.tz)}
                title={pinned ? 'Remover da grade' : `Mostrar ${wc.city} como fuso secundário na grade`}
                className={`w-full flex items-center justify-between text-xs px-2.5 py-1 rounded-full ${pinned ? `bg-blue-500/15 ${t.accent} font-medium` : hoverItem}`}
              >
                <span>{wc.city}</span>
                <span className="font-mono font-medium">
                  {nowTick.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: wc.tz })}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div
      className={`flex-1 flex flex-col h-full overflow-hidden select-none relative ${bgMain}`}
      style={{ colorScheme: isDarkMode ? 'dark' : 'light' }}
    >
      <header className={`min-h-14 px-3 sm:px-5 py-2 border-b ${borderSubtle} flex flex-wrap items-center justify-between gap-2 sm:gap-3 shrink-0 relative z-40`}>
        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
          <button
            type="button"
            data-testid="calendar-mobile-menu-btn"
            onClick={() => setShowMobileSidebar((v) => !v)}
            className={`md:hidden ${round}`}
            aria-label="Abrir menu de agendas"
          >
            <Menu size={16} />
          </button>
          <div className="hidden sm:flex items-center gap-2 pr-1 shrink-0">
            <div className="w-9 h-9 rounded-full bg-blue-500/15 border border-blue-500/30 flex items-center justify-center">
              <GoogleIcons.Calendar className="w-5 h-5" />
            </div>
            <h1 className="text-sm sm:text-base font-semibold leading-none">Google Agenda</h1>
          </div>
          <button
            type="button"
            data-testid="calendar-today-btn"
            onClick={handleToday}
            className={`px-3.5 h-8 rounded-full text-xs font-medium border ${borderSubtle} ${hoverItem} shrink-0`}
            title="Ir para hoje (Atalho: T)"
          >
            Hoje
          </button>
          <div className="flex items-center gap-0.5 shrink-0">
            <button type="button" data-testid="calendar-prev-btn" onClick={() => handleNavigate(-1)} className={`w-8 h-8 rounded-full ${hoverItem} flex items-center justify-center`} aria-label="Período anterior">
              <ChevronLeft size={16} />
            </button>
            <button type="button" data-testid="calendar-next-btn" onClick={() => handleNavigate(1)} className={`w-8 h-8 rounded-full ${hoverItem} flex items-center justify-center`} aria-label="Próximo período">
              <ChevronRight size={16} />
            </button>
          </div>
          <h2 data-testid="calendar-header-title" className="text-sm sm:text-base lg:text-lg font-semibold tracking-tight truncate">
            {headerTitle}
          </h2>
          <span role="status" aria-live="polite" className={`text-[11px] shrink-0 ${textMuted}`}>
            {rangeState === 'loading' && (
              <>
                <RefreshCw size={12} className="animate-spin inline" aria-hidden="true" />
                <span className="sr-only">Carregando eventos do período</span>
              </>
            )}
            {rangeState === 'error' && (
              <button type="button" onClick={() => setRangeNonce((n) => n + 1)} className="text-amber-500 font-medium">
                {navigator.onLine ? 'Período não carregou. Tentar de novo' : 'Sem conexão. Tentar de novo'}
              </button>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <div className={`h-9 px-3 rounded-full border ${borderSubtle} flex items-center gap-2 w-16 sm:w-52`}>
            <Search size={14} className="opacity-60 shrink-0" />
            <input
              data-testid="calendar-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setSearchQuery('');
              }}
              placeholder="Buscar"
              aria-label="Buscar eventos em todas as contas"
              className="max-sm:placeholder:text-transparent bg-transparent text-xs outline-none min-w-0 w-full"
            />
            {searchQuery && (
              <button type="button" onClick={() => setSearchQuery('')} aria-label="Limpar busca" className="opacity-60 shrink-0">
                <X size={13} />
              </button>
            )}
          </div>

          <button
            type="button"
            data-testid="calendar-invites-btn"
            onClick={() => setShowInvites(true)}
            className={`${round} relative`}
            aria-label={`Convites pendentes: ${invites.length}`}
            title="Convites pendentes"
          >
            <Inbox size={15} />
            {invites.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-[#C5221F] text-white text-[10px] font-bold flex items-center justify-center">
                {invites.length}
              </span>
            )}
          </button>

          <div ref={viewMenuRef} className="relative lg:hidden">
            <button
              type="button"
              data-testid="calendar-view-select"
              aria-label="Modo de visualização"
              aria-expanded={showViewMenu}
              onClick={() => setShowViewMenu((v) => !v)}
              className={`px-3 h-9 rounded-full border text-xs font-medium flex items-center gap-1.5 ${borderSubtle}`}
            >
              <span>{VIEW_MODE_OPTIONS.find((v) => v.id === viewMode)?.label}</span>
              <ChevronDown size={12} className="opacity-60" />
            </button>
            {showViewMenu && (
              <div className={`absolute right-0 top-full mt-1.5 w-40 rounded-2xl border shadow-2xl z-50 p-1 space-y-0.5 ${cardSurface}`}>
                {VIEW_MODE_OPTIONS.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      setViewMode(v.id);
                      setShowViewMenu(false);
                    }}
                    className={`w-full text-left px-3 py-1.5 rounded-full text-xs flex items-center justify-between ${viewMode === v.id ? `bg-blue-500/15 ${t.accent} font-semibold` : hoverItem}`}
                  >
                    <span>{v.label}</span>
                    {viewMode === v.id && <Check size={12} />}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className={`hidden lg:flex items-center p-1 rounded-full border ${borderSubtle} shrink-0`}>
            {VIEW_MODE_OPTIONS.map((v) => (
              <button
                key={v.id}
                type="button"
                data-testid={`calendar-view-${v.id}`}
                aria-pressed={viewMode === v.id}
                onClick={() => setViewMode(v.id)}
                title={`${v.label} (Atalho: ${v.shortcut})`}
                className={`px-3 h-7 rounded-full text-xs font-medium ${viewMode === v.id ? `bg-blue-500/15 ${t.accent}` : textMuted}`}
              >
                {v.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="calendar-mobile-create-btn"
            onClick={() => openCreate()}
            className="md:hidden w-9 h-9 rounded-full bg-[#1A73E8] hover:bg-[#1557B0] text-white flex items-center justify-center shrink-0"
            aria-label="Criar evento"
          >
            <Plus size={14} />
          </button>

          <input ref={icsInputRef} type="file" accept=".ics,text/calendar" onChange={handleImportFile} className="hidden" />

          <button
            type="button"
            data-testid="calendar-refresh-btn"
            onClick={handleSync}
            disabled={isSyncing}
            className={`${round} !hidden sm:!flex disabled:opacity-60`}
            title={
              lastSyncAt
                ? `Atualizar agenda (Última sincronização: ${new Date(lastSyncAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })})`
                : 'Atualizar agenda'
            }
            aria-label="Atualizar agenda"
          >
            <RefreshCw size={15} className={isSyncing ? 'animate-spin text-[#1A73E8]' : ''} />
          </button>

          <div ref={settingsRef} className="relative">
            <button
              type="button"
              aria-label="Configurações da Agenda"
              aria-expanded={showSettingsMenu}
              title="Configurações da Agenda"
              onClick={() => setShowSettingsMenu((v) => !v)}
              className={round}
            >
              <Settings size={15} />
            </button>
            {showSettingsMenu && (
              <div className={`absolute right-0 top-full mt-2 w-72 sm:w-80 rounded-2xl border ${cardSurface} shadow-2xl z-50 p-3 space-y-3`}>
                <div className="space-y-1.5">
                  <div className={`text-xs font-semibold ${textMuted}`}>Contas conectadas</div>
                  <AccountSwitcherBar
                    accounts={effectiveAccounts}
                    selectedAccountId={selectedAccountId}
                    onSelectAccount={setSelectedAccountId}
                    onAddAccount={() => handleAddAccount()}
                    onReconnectAccount={(acc) => handleAddAccount(acc.email)}
                    onRemoveAccount={handleRemoveAccount}
                    isDarkMode={isDarkMode}
                    busy={isAddingAccount}
                    compact
                    alignRight={false}
                  />
                </div>
                <div className={`pt-2 border-t ${borderSubtle} space-y-1`}>
                  <label className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-full cursor-pointer text-xs ${hoverItem}`}>
                    <span className="flex items-center gap-2 font-medium">
                      <Layers size={14} className={textMuted} /> Agrupar eventos duplicados
                    </span>
                    <input type="checkbox" data-testid="calendar-dedupe-events-toggle" checked={dedupe} onChange={(e) => setDedupe(e.target.checked)} className="rounded accent-[#1A73E8]" />
                  </label>
                  <label className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-full cursor-pointer text-xs ${hoverItem}`}>
                    <span className="flex items-center gap-2 font-medium">
                      <Globe size={14} className={textMuted} /> Relógio mundial
                    </span>
                    <input type="checkbox" checked={showWorldClock} onChange={(e) => setShowWorldClock(e.target.checked)} className="rounded accent-[#1A73E8]" />
                  </label>
                </div>
                <div className={`pt-2 border-t ${borderSubtle} space-y-1`}>
                  {[
                    { id: 'calendar-sync-menu-btn', label: 'Atualizar agenda', icon: <RefreshCw size={14} />, run: () => void handleSync() },
                    { id: 'calendar-import-ics-btn', label: 'Importar agenda (.ics)', icon: <Upload size={14} />, run: () => icsInputRef.current?.click() },
                    { id: 'calendar-export-ics-btn', label: 'Exportar agenda (.ics)', icon: <Download size={14} />, run: handleExportICS },
                    { id: 'calendar-print-btn', label: 'Imprimir agenda', icon: <Printer size={14} />, run: () => window.print() },
                    { id: 'calendar-shortcuts-btn', label: 'Atalhos de teclado (?)', icon: <HelpCircle size={14} />, run: () => setShowShortcutsModal(true) },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={item.id}
                      onClick={() => {
                        setShowSettingsMenu(false);
                        item.run();
                      }}
                      className={`w-full text-left px-3 py-1.5 rounded-full text-xs flex items-center gap-2 ${hoverItem}`}
                    >
                      {item.icon} <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <button type="button" onClick={onClose} className={`${round} hover:bg-red-500/20 hover:text-red-400`} aria-label="Fechar Agenda">
            <X size={15} />
          </button>
        </div>
      </header>

      {liveMeeting && (
        <div data-testid="calendar-live-meeting" className={`px-3 sm:px-5 py-1.5 border-b ${borderSubtle} flex items-center gap-2 text-xs shrink-0`}>
          <Video size={14} className="text-blue-500 shrink-0" />
          <button type="button" onClick={() => setSelectedEvent(liveMeeting)} className="min-w-0 truncate text-left flex-1">
            <strong>
              {new Date(liveMeeting.start).getTime() <= nowTick.getTime()
                ? 'Agora'
                : `Em ${Math.max(1, Math.round((new Date(liveMeeting.start).getTime() - nowTick.getTime()) / 60000))} min`}
              :
            </strong>{' '}
            {liveMeeting.title}
          </button>
          <a
            href={liveUrl || undefined}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              if (liveUrl) return;
              e.preventDefault();
              onOpenApp?.('meet', { roomCode: liveMeeting.meetLink });
            }}
            className="px-3 py-1 rounded-full bg-[#1A73E8] text-white font-semibold shrink-0 cursor-pointer"
          >
            Entrar
          </a>
        </div>
      )}

      {failedAccounts.length > 0 && (
        <div data-testid="calendar-range-errors" role="status" className={`px-3 sm:px-5 py-1 border-b ${borderSubtle} flex items-center gap-2 text-[11px] shrink-0`}>
          <AlertTriangle size={12} className="text-amber-500 shrink-0" />
          <span className="min-w-0 break-words">Não carregou neste período: {failedAccounts.join(', ')}</span>
          <button type="button" onClick={() => setRangeNonce((n) => n + 1)} className={`font-medium shrink-0 ${t.accent}`}>
            Tentar de novo
          </button>
        </div>
      )}

      {selectedAccountId !== 'all' && (
        <div className={`px-3 sm:px-5 py-1 border-b ${borderSubtle} flex items-center gap-2 text-[11px] shrink-0`}>
          <span className="truncate">
            Só: {effectiveAccounts.find((a) => normalizeAccountId(a.id) === normalizeAccountId(selectedAccountId))?.email || selectedAccountId}
          </span>
          <button type="button" onClick={() => setSelectedAccountId('all')} className={`${t.accent} font-medium shrink-0`}>
            Mostrar todas
          </button>
        </div>
      )}

      <div className="flex-1 flex overflow-hidden relative">
        <aside className={`hidden md:block w-60 lg:w-64 border-r ${bgSidebar} overflow-y-auto custom-scrollbar p-4 shrink-0`}>
          {renderSidebar()}
        </aside>

        {showMobileSidebar && (
          <div className="md:hidden absolute inset-0 z-40 flex">
            <div className="absolute inset-0 bg-black/50" onClick={() => setShowMobileSidebar(false)} />
            <aside data-testid="calendar-mobile-sidebar" className={`relative z-10 w-72 max-w-[85%] h-full border-r ${bgSidebar} ${isDarkMode ? '!bg-[#1A1D24]' : '!bg-[#F8FAFD]'} overflow-y-auto custom-scrollbar p-4 shadow-2xl`}>
              <div className={`flex items-center justify-between mb-3 pb-2 border-b ${borderSubtle}`}>
                <span className="text-xs font-semibold opacity-80">Agendas e navegação</span>
                <button type="button" onClick={() => setShowMobileSidebar(false)} className={`p-1.5 rounded-lg ${hoverItem}`} aria-label="Fechar menu">
                  <X size={15} />
                </button>
              </div>
              {renderSidebar()}
            </aside>
          </div>
        )}

        <main className="flex-1 flex flex-col overflow-hidden relative min-w-0">
          {searching ? (
            <AgendaView
              days={searchDays}
              accounts={effectiveAccounts}
              conflictsByKey={conflictsByKey}
              emptyText={rangeState === 'loading' ? 'Buscando...' : 'Nenhum evento encontrado em nenhuma conta.'}
              t={t}
              onSelect={setSelectedEvent}
            />
          ) : viewMode === 'month' ? (
            <MonthView
              days={monthGridDays}
              getEvents={getEventsForDay}
              conflictsByKey={conflictsByKey}
              accounts={effectiveAccounts}
              t={t}
              canMove={canMove}
              onSelect={setSelectedEvent}
              onOpenDay={openDay}
              onSlot={openQuick}
              onMove={moveEventTo}
            />
          ) : viewMode === 'year' ? (
            <YearView year={currentDate.getFullYear()} dayKeys={yearDayKeys} t={t} onOpenDay={openDay} />
          ) : viewMode === 'schedule' ? (
            <AgendaView
              days={scheduleDays}
              accounts={effectiveAccounts}
              conflictsByKey={conflictsByKey}
              emptyText="Nenhum compromisso neste período."
              t={t}
              onSelect={setSelectedEvent}
            />
          ) : (
            <TimeGrid
              key={viewMode}
              columns={activeColumns}
              getEvents={getEventsForDay}
              conflictsByKey={conflictsByKey}
              accounts={effectiveAccounts}
              nowTick={nowTick}
              secondaryTimeZone={secondaryTimeZone}
              workingLocations={workingLocations}
              isDarkMode={isDarkMode}
              t={t}
              canMove={canMove}
              onSelect={setSelectedEvent}
              onOpenDay={openDay}
              onSlot={openQuick}
              onMove={moveEventTo}
              onResize={(ev, delta) => void actions.resize(ev, delta)}
              onCycleLocation={cycleWorkingLocation}
            />
          )}

          {actions.snack && (
            <div
              data-testid="calendar-undo-delete-banner"
              role="status"
              className={`absolute bottom-4 left-3 right-3 sm:right-auto sm:max-w-md z-40 px-4 py-2.5 rounded-2xl border ${cardSurface} shadow-2xl flex items-center gap-3`}
            >
              <span className="text-xs font-medium min-w-0 flex-1">{actions.snack.message}</span>
              {actions.snack.undo && (
                <button
                  type="button"
                  data-testid="calendar-undo-delete-btn"
                  onClick={() => {
                    const undo = actions.snack?.undo;
                    actions.dismissSnack();
                    void undo?.();
                  }}
                  className="px-3 py-1 rounded-lg bg-[#1A73E8] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
                >
                  <RotateCcw size={12} /> Desfazer
                </button>
              )}
              <button type="button" onClick={actions.dismissSnack} className={`p-1 rounded-full shrink-0 ${hoverItem}`} aria-label="Dispensar">
                <X size={13} />
              </button>
            </div>
          )}
        </main>
      </div>

      {cardEvent && (
        <EventCard
          key={getCalendarEventKey(cardEvent)}
          event={cardEvent}
          events={events}
          calendars={calendars}
          accounts={effectiveAccounts}
          actions={{
            ...actions,
            remove: async (ev) => {
              const ok = await actions.remove(ev);
              if (ok) setSelectedEvent(null);
              return ok;
            },
            move: async (ev, id) => {
              await actions.move(ev, id);
              setSelectedEvent(null);
            },
            duplicate: async (ev) => {
              await actions.duplicate(ev);
              setSelectedEvent(null);
            },
            shift: async (ev, delta) => {
              await actions.shift(ev, delta);
              setSelectedEvent(null);
            },
            toggleTask: async (ev) => {
              await actions.toggleTask(ev);
              setSelectedEvent(null);
            },
          }}
          isDarkMode={isDarkMode}
          t={t}
          onClose={() => setSelectedEvent(null)}
          onSwitch={setSelectedEvent}
          onEdit={openEdit}
          onNotes={handleNotes}
          onOpenApp={onOpenApp}
        />
      )}

      {quickStart && (
        <QuickCreate
          start={quickStart}
          defaultCalendarId={defaultCalendarId()}
          calendars={calendars}
          accounts={effectiveAccounts}
          isDarkMode={isDarkMode}
          t={t}
          onClose={() => setQuickStart(null)}
          onSave={async (draft) => {
            rememberCalendar(draft.calendarId);
            if (await actions.create(quickPayload(draft))) setQuickStart(null);
          }}
          onMoreOptions={(draft) => {
            setQuickStart(null);
            openCreate('event', { start: draft.start, end: draft.end, title: draft.title, calendarId: draft.calendarId });
          }}
        />
      )}

      {formInit && (
        <EventForm
          init={formInit}
          events={events}
          calendars={calendars}
          accounts={effectiveAccounts}
          files={data?.files || []}
          selectedAccountId={selectedAccountId}
          actions={{
            ...actions,
            create: async (payload, mirror) => {
              rememberCalendar(payload.calendarId);
              return actions.create(payload, mirror);
            },
          }}
          isDarkMode={isDarkMode}
          t={t}
          showToast={showToast}
          onTasksChanged={(next) => {
            setTasks(next);
            onUpdateTasks?.(next);
          }}
          onClose={() => setFormInit(null)}
        />
      )}

      {showInvites && (
        <InvitesDialog
          invites={invites}
          events={events}
          accounts={effectiveAccounts}
          loading={rangeState === 'loading'}
          t={t}
          onClose={() => setShowInvites(false)}
          onOpen={(ev) => {
            setShowInvites(false);
            setSelectedEvent(ev);
          }}
          onRsvp={(ev, status, all) =>
            void actions.rsvp(ev, status, all, isRecurringEvent(ev) ? 'all' : undefined)
          }
        />
      )}

      {icsItems && (
        <ImportDialog
          items={icsItems}
          defaultCalendarId={defaultCalendarId()}
          calendars={calendars}
          accounts={effectiveAccounts}
          isDarkMode={isDarkMode}
          t={t}
          onClose={() => setIcsItems(null)}
          onImported={actions.reload}
        />
      )}

      {scopeRequest && (
        <ScopeDialog
          action={scopeRequest.action}
          t={t}
          onPick={(scope) => {
            scopeRequest.resolve(scope);
            setScopeRequest(null);
          }}
        />
      )}

      {showShortcutsModal && (
        <Dialog
          label="Atalhos de teclado"
          onClose={() => setShowShortcutsModal(false)}
          className={`w-full max-w-md max-h-full overflow-y-auto rounded-3xl border ${cardSurface} p-6 shadow-2xl space-y-4`}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold">Atalhos de teclado</h3>
            <button type="button" onClick={() => setShowShortcutsModal(false)} aria-label="Fechar" className={`p-1 rounded-full ${hoverItem}`}>
              <X size={16} />
            </button>
          </div>
          <div className="space-y-2 text-xs">
            {[
              ['T', 'Ir para Hoje'],
              ['J ou N', 'Próximo período'],
              ['K ou P', 'Período anterior'],
              ['C', 'Criar novo evento'],
              ...VIEW_MODE_OPTIONS.map((v) => [`${v.shortcut} ou ${v.num}`, `Visualização ${v.label}`]),
              ['?', 'Abrir guia de atalhos'],
            ].map(([k, desc]) => (
              <div key={k} className={`flex items-center justify-between py-1.5 border-b ${borderSubtle}`}>
                <span className={textMuted}>{desc}</span>
                <kbd className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-500 font-mono font-semibold">{k}</kbd>
              </div>
            ))}
          </div>
        </Dialog>
      )}
    </div>
  );
}

function monthCells(month: Date): Array<{ date: Date; inMonth: boolean }> {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  return Array.from({ length: 42 }, (_, i) => {
    const date = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay() + i);
    return { date, inMonth: date.getMonth() === first.getMonth() };
  });
}
