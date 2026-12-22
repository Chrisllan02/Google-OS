import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  Video,
  MapPin,
  AlignLeft,
  Clock,
  Check,
  X,
  Trash2,
  Edit2,
  Calendar as CalendarIcon,
  Users,
  Globe,
  Download,
  Printer,
  HelpCircle,
  FileText,
  Settings,
  Mail,
  Copy,
  CheckCircle2,
  Repeat,
  Bell,
  Headphones,
  Plane,
  CheckSquare,
  ChevronDown,
  ExternalLink,
  Upload,
  Menu,
  AlertTriangle,
  RotateCcw,
  RefreshCw,
  Paperclip,
  HardDrive,
  Lock,
  Layers,
} from 'lucide-react';
import MinimalSelect from '../MinimalSelect';
import { CustomDatePickerField, CustomTimePickerField } from '../DateTimePickerField';
import {
  AppOpenPayload,
  bridge,
  CalendarEvent,
  CalendarListEntry,
  ContactItem,
  DashboardData,
  EventGuest,
  TaskItem,
  TaskRecurrence,
} from '../../utils/GASBridge';
import type { EnrichedDriveItem } from '../../utils/driveLogic';
import { GoogleIcons } from '../GoogleIcons';
import { escapeHtml } from '../../utils/sanitize';
import { buildOfficialMeetUrl } from '../../utils/meetLogic';
import {
  CalendarViewMode,
  CalendarEntryType,
  CalendarRecurrenceRule,
  CalendarAttachment,
  CalendarGuestPermissions,
  EnrichedCalendarEvent,
  CALENDAR_EVENT_COLORS,
  getCalendarEventKey,
  isSameDay,
  formatLocalGmtOffset,
  formatTimezoneShortGmt,
  formatHourInTimeZone,
  getBaseCalendarEventId,
  buildRRuleFromRecurrence,
  expandEventsForDay,
  arrangeEventsForDay,
  filterCalendarEvents,
  deduplicateCrossAccountCalendars,
  deduplicateUnifiedCalendarEvents,
  isSystemSharedCalendarId,
  findConflictingEvents,
  findNextFreeSlotsAcrossAccounts,
  formatFreeSlotsSummaryText,
  detectCrossAccountConflicts,
  suggestAvailableSlots,
  exportEventsToICS,
  parseICSContent,
} from '../../utils/calendarLogic';

import AccountSwitcherBar from '../AccountSwitcherBar';
import {
  ACCOUNT_COLOR_PALETTE,
  formatShortAccountTag,
  normalizeAccountId,
  pickAccountColor,
  type ConnectedAccountRecord,
} from '../../utils/accountsStore';
import {
  extractAccountOrganization,
  filterCalendarsByAccount,
  formatUnifiedAccountPillLabel,
  parseNamespacedCalendarId,
  resolveCalendarOriginAccount,
} from '../../utils/multiAccountLogic';

interface CalendarAppProps {
  onClose: () => void;
  data: DashboardData;
  onOpenApp?: (type: string, fileData?: AppOpenPayload) => void;
  onUpdateEvents?: (events: CalendarEvent[]) => void;
  onUpdateTasks?: (tasks: TaskItem[]) => void;
  onRefreshDashboard?: () => Promise<void> | void;
  showToast?: (msg: string) => void;
  isDarkMode?: boolean;
}

const WEEKDAY_SHORT = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];
const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const WORLD_CLOCKS = [
  { city: 'São Paulo', tz: 'America/Sao_Paulo', code: 'BRT (GMT-3)' },
  { city: 'Nova York', tz: 'America/New_York', code: 'EDT (GMT-4)' },
  { city: 'Londres', tz: 'Europe/London', code: 'BST (GMT+1)' },
  { city: 'Tóquio', tz: 'Asia/Tokyo', code: 'JST (GMT+9)' },
];

const ENTRY_TYPE_META: Record<
  CalendarEntryType,
  { label: string; badge: string; defaultColor: string; icon: React.ReactNode }
> = {
  event: {
    label: 'Evento',
    badge: 'Reunião / Evento',
    defaultColor: '#039BE5',
    icon: <CalendarIcon size={14} />,
  },
  focusTime: {
    label: 'Horário de foco',
    badge: 'Deep Work · Silenciar notificações',
    defaultColor: '#8E24AA',
    icon: <Headphones size={14} />,
  },
  outOfOffice: {
    label: 'Ausente do escritório',
    badge: 'Recusa automática de convites',
    defaultColor: '#F4511E',
    icon: <Plane size={14} />,
  },
  task: {
    label: 'Tarefa',
    badge: 'Sincronizada com Google Tarefas',
    defaultColor: '#1A73E8',
    icon: <CheckSquare size={14} />,
  },
};

const RECURRENCE_LABELS: Record<CalendarRecurrenceRule, string> = {
  none: 'Não se repete',
  daily: 'Todos os dias',
  weekdays: 'Dias úteis (Seg–Sex)',
  weekly: 'Semanalmente',
  biweekly: 'Quinzenalmente (a cada 2 semanas)',
  monthly: 'Mensalmente',
  yearly: 'Anualmente',
};

const VIEW_MODE_OPTIONS: Array<{ id: CalendarViewMode; label: string; shortcut: string }> = [
  { id: 'day', label: 'Dia', shortcut: 'D' },
  { id: 'fourDays', label: '4 dias', shortcut: 'X' },
  { id: 'week', label: 'Semana', shortcut: 'W' },
  { id: 'month', label: 'Mês', shortcut: 'M' },
  { id: 'year', label: 'Ano', shortcut: 'Y' },
  { id: 'schedule', label: 'Programação', shortcut: 'A' },
];

const getBaseEventId = getBaseCalendarEventId;

export default function CalendarApp({
  onClose,
  data,
  onOpenApp,
  onUpdateEvents,
  onUpdateTasks,
  onRefreshDashboard,
  showToast,
  isDarkMode = true,
}: CalendarAppProps) {
  const [viewMode, setViewMode] = useState<CalendarViewMode>('week');
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date());
  const [miniCalMonth, setMiniCalMonth] = useState<Date>(() => new Date());
  const [events, setEvents] = useState<EnrichedCalendarEvent[]>(() => data?.events || []);
  const [tasks, setTasks] = useState<TaskItem[]>(() => data?.tasks || []);
  const [calendars, setCalendars] = useState<CalendarListEntry[]>(
    () =>
      data?.calendars || [
        { id: 'primary', name: data?.user?.name || 'Minha Agenda', color: '#039BE5', checked: true, accessRole: 'owner' },
      ]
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
  const [showCreateDropdown, setShowCreateDropdown] = useState(false);
  const [showNewCalendarInput, setShowNewCalendarInput] = useState(false);
  const [newCalendarName, setNewCalendarName] = useState('');
  const [newCalendarColor, setNewCalendarColor] = useState('#33B679');
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [showMobileSidebar, setShowMobileSidebar] = useState(false);
  const [showCalSearch, setShowCalSearch] = useState(false);
  const [showCalendarSettingsMenu, setShowCalendarSettingsMenu] = useState(false);
  const [showMobileViewMenu, setShowMobileViewMenu] = useState(false);
  const [showWorldClock, setShowWorldClock] = useState<boolean>(() => {
    try {
      return localStorage.getItem('workspace_calendar_show_world_clock_v1') === 'true';
    } catch {
      return false;
    }
  });
  const [dedupeCrossAccountEvents, setDedupeCrossAccountEvents] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('workspace_calendar_dedupe_events_v1');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [colorByAccount, setColorByAccount] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('workspace_calendar_color_by_account_v1');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [collapsedCalGroups, setCollapsedCalGroups] = useState<Record<string, boolean>>({});
  const [showFreeSlotsPopover, setShowFreeSlotsPopover] = useState(false);
  const [freeSlotsDurationMins, setFreeSlotsDurationMins] = useState(60);
  const [undoDeletedEvent, setUndoDeletedEvent] = useState<EnrichedCalendarEvent | null>(null);
  const [nowTick, setNowTick] = useState<Date>(() => new Date());

  // Create / Edit Modal state
  const [showEventModal, setShowEventModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingEventKey, setEditingEventKey] = useState<string | null>(null);
  const [entryType, setEntryType] = useState<CalendarEntryType>('event');
  const [modalTab, setModalTab] = useState<'details' | 'findTime'>('details');
  const [evTitle, setEvTitle] = useState('');
  const [evDate, setEvDate] = useState('');
  const [evEndDate, setEvEndDate] = useState('');
  const [evStartTime, setEvStartTime] = useState('09:00');
  const [evEndTime, setEvEndTime] = useState('10:00');
  const [evIsAllDay, setEvIsAllDay] = useState(false);
  const [evRecurrence, setEvRecurrence] = useState<CalendarRecurrenceRule>('none');
  const [evRecurrenceUntil, setEvRecurrenceUntil] = useState('');
  const [evCalendarId, setEvCalendarId] = useState('primary');
  const [evColor, setEvColor] = useState('#039BE5');
  const [evLocation, setEvLocation] = useState('');
  const [evDesc, setEvDesc] = useState('');
  const [evMeetLink, setEvMeetLink] = useState('');
  const [evGuests, setEvGuests] = useState<EventGuest[]>([]);
  const [evGuestPermissions, setEvGuestPermissions] = useState<CalendarGuestPermissions>({
    canModify: false,
    canInviteOthers: true,
    canSeeOtherGuests: true,
  });
  const [evAttachments, setEvAttachments] = useState<CalendarAttachment[]>([]);
  const [showDrivePicker, setShowDrivePicker] = useState(false);
  const [openingGooglePicker, setOpeningGooglePicker] = useState(false);
  const [drivePickerFiles, setDrivePickerFiles] = useState<EnrichedDriveItem[]>(() => data?.files || []);
  const [findTimeDurationMins, setFindTimeDurationMins] = useState<number | null>(null);
  const [guestSearch, setGuestSearch] = useState('');
  const [guestResults, setGuestResults] = useState<ContactItem[]>([]);
  const [evAutoDecline, setEvAutoDecline] = useState(true);
  const [evNotificationMins, setEvNotificationMins] = useState(15);
  const [evVisibility, setEvVisibility] = useState<'default' | 'public' | 'private'>('default');
  const [evBusyStatus, setEvBusyStatus] = useState<'busy' | 'free'>('busy');
  const [evSendUpdates, setEvSendUpdates] = useState<'all' | 'externalOnly' | 'none'>('all');
  const [evMirrorBusyHold, setEvMirrorBusyHold] = useState<boolean>(false);
  const [copyTargetAccountId, setCopyTargetAccountId] = useState<string>('');
  const [draggedEventKey, setDraggedEventKey] = useState<string | null>(null);
  const [resizingEvent, setResizingEvent] = useState<{
    event: EnrichedCalendarEvent;
    baseKey: string;
    startY: number;
    origStartMs: number;
    origEndMs: number;
    previewEndMs: number;
  } | null>(null);
  const justResizedAtRef = useRef<number>(0);
  const [creatingMeetSpace, setCreatingMeetSpace] = useState(false);
  const [isSyncingCalendar, setIsSyncingCalendar] = useState(false);
  const [lastCalendarSyncAt, setLastCalendarSyncAt] = useState<number | null>(
    () => bridge.getCalendarSyncMeta().lastSyncAt,
  );
  const [secondaryTimeZone, setSecondaryTimeZone] = useState<string | null>(() => {
    try {
      return localStorage.getItem('workspace_calendar_secondary_tz_v1') || null;
    } catch {
      return null;
    }
  });
  const [workingLocations, setWorkingLocations] = useState<Record<string, 'Escritório' | 'Casa' | 'Remoto'>>(() => {
    try {
      const raw = localStorage.getItem('workspace_working_locations_v1');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const gridScrollRef = useRef<HTMLDivElement>(null);
  const icsFileInputRef = useRef<HTMLInputElement>(null);
  const calSearchRef = useRef<HTMLDivElement>(null);
  const calendarSettingsRef = useRef<HTMLDivElement>(null);
  const mobileViewMenuRef = useRef<HTMLDivElement>(null);
  const freeSlotsPopoverRef = useRef<HTMLDivElement>(null);
  const consumedDraftRef = useRef<unknown>(null);
  const undoTimerRef = useRef<number | null>(null);
  const notifiedRemindersRef = useRef<Set<string>>(new Set());

  const getBaseEventKey = (
    ev: Pick<EnrichedCalendarEvent, 'id' | 'calendarId' | 'accountId' | 'start'>,
  ) => getCalendarEventKey({ ...ev, id: getBaseEventId(ev.id) });

  useEffect(() => {
    try {
      localStorage.setItem('workspace_calendar_show_world_clock_v1', showWorldClock ? 'true' : 'false');
    } catch { /* storage unavailable */ }
    if (!showWorldClock) {
      setSecondaryTimeZone(null);
      try {
        localStorage.removeItem('workspace_calendar_secondary_tz_v1');
      } catch { /* storage unavailable */ }
    }
  }, [showWorldClock]);

  useEffect(() => {
    try {
      localStorage.setItem('workspace_calendar_dedupe_events_v1', dedupeCrossAccountEvents ? 'true' : 'false');
    } catch { /* storage unavailable */ }
  }, [dedupeCrossAccountEvents]);

  useEffect(() => {
    try {
      localStorage.setItem('workspace_calendar_color_by_account_v1', colorByAccount ? 'true' : 'false');
    } catch { /* storage unavailable */ }
  }, [colorByAccount]);

  useEffect(() => {
    const onOutside = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (calSearchRef.current && !calSearchRef.current.contains(target)) {
        setShowCalSearch(false);
      }
      if (calendarSettingsRef.current && !calendarSettingsRef.current.contains(target)) {
        setShowCalendarSettingsMenu(false);
      }
      if (mobileViewMenuRef.current && !mobileViewMenuRef.current.contains(target)) {
        setShowMobileViewMenu(false);
      }
      if (freeSlotsPopoverRef.current && !freeSlotsPopoverRef.current.contains(target)) {
        setShowFreeSlotsPopover(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!resizingEvent) return;
    const handleMouseMove = (moveEv: MouseEvent) => {
      const deltaY = moveEv.clientY - resizingEvent.startY;
      const deltaMins = Math.round((deltaY * (60 / 56)) / 15) * 15;
      const nextEndMs = Math.max(
        resizingEvent.origStartMs + 15 * 60_000,
        resizingEvent.origEndMs + deltaMins * 60_000,
      );
      setResizingEvent((prev) => (prev ? { ...prev, previewEndMs: nextEndMs } : null));
    };
    const handleMouseUp = async () => {
      const current = resizingEvent;
      setResizingEvent(null);
      justResizedAtRef.current = Date.now();
      if (!current || current.previewEndMs === current.origEndMs) return;

      const baseId = getBaseEventId(current.event.id);
      const nextEndIso = new Date(current.previewEndMs).toISOString();
      const updated = await bridge.updateCalendarEvent({
        ...current.event,
        id: baseId,
        end: nextEndIso,
      });
      if (!updated.success) return;
      const nextList = events.map((item) =>
        getBaseEventKey(item) === current.baseKey
          ? { ...item, end: nextEndIso, ...(updated.event || {}) }
          : item,
      );
      setEvents(nextList);
      onUpdateEvents?.(nextList);
      showToast?.('Duração do evento ajustada na agenda.');
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [resizingEvent, events]);

  useEffect(() => {
    if (data?.events) setEvents(data.events);
  }, [data?.events]);

  useEffect(() => {
    if (data?.event && data.event.start) {
      const targetDate = new Date(data.event.start);
      if (Number.isNaN(targetDate.getTime())) return;
      setCurrentDate(targetDate);
      setMiniCalMonth(targetDate);
      setSelectedEvent(data.event);
    }
  }, [data?.event]);

  useEffect(() => {
    const draft = data?.eventDraft;
    if (!draft || consumedDraftRef.current === draft) return;
    consumedDraftRef.current = draft;

    const baseDate = new Date();
    const startH = Math.min(22, Math.max(8, baseDate.getHours() + 1));
    const endH = Math.min(23, startH + 1);
    const yyyy = baseDate.getFullYear();
    const mm = String(baseDate.getMonth() + 1).padStart(2, '0');
    const dd = String(baseDate.getDate()).padStart(2, '0');
    const dateKey = `${yyyy}-${mm}-${dd}`;

    const normTarget = normalizeAccountId(draft.accountId || draft.accountEmail || '');
    const matchingCal =
      (normTarget
        ? calendars.find((c) => {
            const cAcc = normalizeAccountId(c.accountId || c.accountEmail || parseNamespacedCalendarId(c.id).accountId);
            return cAcc === normTarget && (c.rawCalendarId === 'primary' || c.id.endsWith('::primary'));
          }) ||
          calendars.find((c) => {
            const cAcc = normalizeAccountId(c.accountId || c.accountEmail || parseNamespacedCalendarId(c.id).accountId);
            return cAcc === normTarget;
          })
        : undefined) ||
      calendars.find((c) => c.id === 'primary' || c.rawCalendarId === 'primary') ||
      calendars[0];

    setEditingId(null);
    setEditingEventKey(null);
    setEntryType('event');
    setModalTab('details');
    setEvTitle(draft.title || '');
    setEvDesc(draft.description || '');
    setEvMeetLink(draft.meetLink || '');
    setEvDate(dateKey);
    setEvEndDate(dateKey);
    setEvStartTime(`${String(startH).padStart(2, '0')}:00`);
    setEvEndTime(`${String(endH).padStart(2, '0')}:00`);
    setEvIsAllDay(false);
    setEvRecurrence('none');
    setEvRecurrenceUntil('');
    setEvCalendarId(matchingCal?.id || 'primary');
    setEvColor(matchingCal?.accountColor || matchingCal?.color || '#039BE5');
    setEvGuests(
      (draft.guestEmails || [])
        .filter((em) => typeof em === 'string' && em.includes('@'))
        .map((email) => ({
          email: email.trim(),
          name: email.trim().split('@')[0],
          responseStatus: 'needsAction' as const,
        })),
    );
    setShowEventModal(true);
  }, [data?.eventDraft, calendars]);

  useEffect(() => {
    if (data?.tasks) setTasks(data.tasks);
  }, [data?.tasks]);

  useEffect(() => {
    bridge.getCalendars().then((cals) => {
      if (cals && cals.length > 0) setCalendars(cals);
    });
    bridge.getAllEvents().then((fresh) => {
      if (Array.isArray(fresh) && fresh.length > 0) setEvents(fresh);
    });
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNowTick(new Date()), 30000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const nowMs = nowTick.getTime();
    const todayEvents = expandEventsForDay(events, nowTick, [], false);
    for (const ev of todayEvents) {
      if (ev.isAllDay || typeof ev.notificationMinutes !== 'number' || ev.notificationMinutes < 0) {
        continue;
      }
      const startMs = new Date(ev.start).getTime();
      if (Number.isNaN(startMs)) continue;
      const notifyAtMs = startMs - ev.notificationMinutes * 60_000;
      if (nowMs < notifyAtMs || nowMs >= startMs + 60_000) continue;

      const reminderKey = `${getCalendarEventKey(ev)}::${ev.start}::${ev.notificationMinutes}`;
      if (notifiedRemindersRef.current.has(reminderKey)) continue;
      notifiedRemindersRef.current.add(reminderKey);

      const minsLeft = Math.max(0, Math.round((startMs - nowMs) / 60_000));
      const msg =
        minsLeft <= 0
          ? `Lembrete: "${ev.title}" começa agora.`
          : `Lembrete: "${ev.title}" em ${minsLeft} min.`;
      showToast?.(msg);

      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification(ev.title || 'Lembrete da Agenda', { body: msg });
        } catch {
          /* ignore notification errors */
        }
      }
    }
  }, [nowTick, events]);

  // Scroll time grid to 07:30 on mount
  useEffect(() => {
    if (gridScrollRef.current && (viewMode === 'day' || viewMode === 'fourDays' || viewMode === 'week')) {
      gridScrollRef.current.scrollTop = 7.5 * 56;
    }
  }, [viewMode]);

  // Keyboard shortcuts (Google Calendar native keys)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedEvent(null);
        setShowEventModal(false);
        setShowShortcutsModal(false);
        setShowCreateDropdown(false);
        setShowMobileSidebar(false);
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target as HTMLElement)?.isContentEditable) {
        return;
      }
      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setShowShortcutsModal((v) => !v);
      } else if (e.key.toLowerCase() === 't') {
        e.preventDefault();
        handleToday();
      } else if (e.key.toLowerCase() === 'd' || e.key === '1') {
        e.preventDefault();
        setViewMode('day');
      } else if (e.key.toLowerCase() === 'x' || e.key === '2') {
        e.preventDefault();
        setViewMode('fourDays');
      } else if (e.key.toLowerCase() === 'w' || e.key === '3') {
        e.preventDefault();
        setViewMode('week');
      } else if (e.key.toLowerCase() === 'm' || e.key === '4') {
        e.preventDefault();
        setViewMode('month');
      } else if (e.key.toLowerCase() === 'y' || e.key === '5') {
        e.preventDefault();
        setViewMode('year');
      } else if (e.key.toLowerCase() === 'a' || e.key === '6') {
        e.preventDefault();
        setViewMode('schedule');
      } else if (e.key.toLowerCase() === 'c') {
        e.preventDefault();
        openCreateModal('event');
      } else if (e.key.toLowerCase() === 'j' || e.key.toLowerCase() === 'n') {
        e.preventDefault();
        handleNavigate(1);
      } else if (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'p') {
        e.preventDefault();
        handleNavigate(-1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentDate, viewMode]);

  useEffect(() => {
    if (!showDrivePicker) return;
    bridge
      .getAllDriveItems()
      .then((items) => {
        if (items && items.length > 0) setDrivePickerFiles(items.filter((i) => !i.trashed && i.type !== 'folder'));
      })
      .catch(() => {
        /* fallback to data.files */
      });
  }, [showDrivePicker]);

  const handleAttachViaGooglePicker = async () => {
    if (openingGooglePicker) return;
    setOpeningGooglePicker(true);
    try {
      const result = await bridge.openDrivePicker({
        accountId: selectedAccountId !== 'all' ? selectedAccountId : undefined,
        multiSelect: true,
        title: 'Anexar arquivos do Google Drive',
      });
      if (result.requiresAuth) {
        showToast?.('Conecte uma conta Google para abrir o Google Picker.');
        return;
      }
      if (result.cancelled || result.pickedItems.length === 0) return;

      setDrivePickerFiles(result.allItems.filter((i) => !i.trashed && i.type !== 'folder'));
      setEvAttachments((prev) => {
        const existingIds = new Set(prev.map((a) => a.id));
        const added: CalendarAttachment[] = result.pickedItems
          .filter((item) => !existingIds.has(item.id))
          .map((item) => ({
            id: item.id,
            name: item.name,
            type: item.type,
            url: item.webViewLink || item.url,
          }));
        return [...prev, ...added];
      });
      showToast?.(
        result.pickedItems.length === 1
          ? `"${result.pickedItems[0].name}" anexado via Google Picker.`
          : `${result.pickedItems.length} arquivos anexados via Google Picker.`,
      );
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Não foi possível abrir o Google Picker.');
    } finally {
      setOpeningGooglePicker(false);
    }
  };

  const handleToggleSecondaryTimeZone = (tz: string) => {
    const next = secondaryTimeZone === tz ? null : tz;
    setSecondaryTimeZone(next);
    try {
      if (next) localStorage.setItem('workspace_calendar_secondary_tz_v1', next);
      else localStorage.removeItem('workspace_calendar_secondary_tz_v1');
    } catch {
      /* ignore */
    }
    const match = WORLD_CLOCKS.find((w) => w.tz === next);
    showToast?.(
      match
        ? `Fuso secundário ativado na grade: ${match.city}`
        : 'Fuso secundário removido da grade.',
    );
  };

  useEffect(() => {
    const unsubscribe = bridge.subscribeConnectedAccounts((all) => {
      setConnectedAccounts(all.filter((a) => a.capabilities.includes('calendar')));
    });
    return unsubscribe;
  }, []);

  const handleAddGoogleAccount = async (loginHint?: string) => {
    setIsAddingAccount(true);
    try {
      const res = await bridge.addGoogleAccount(loginHint);
      const synced = await bridge.syncCalendarNow();
      setCalendars(synced.calendars);
      setEvents(synced.events);
      onUpdateEvents?.(synced.events);
      setLastCalendarSyncAt(synced.syncedAt);
      await onRefreshDashboard?.();
      showToast?.(
        res.account?.email
          ? `Agenda de ${res.account.email} adicionada.`
          : 'Conta Google adicionada à Agenda.',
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

  const handleRemoveGoogleAccount = async (accountId: string) => {
    await bridge.disconnectAccount(accountId);
    if (selectedAccountId === accountId) setSelectedAccountId('all');
    const fresh = await bridge.getInitialData();
    setCalendars(fresh.calendars || []);
    setEvents(fresh.events || []);
    onUpdateEvents?.(fresh.events || []);
    await onRefreshDashboard?.();
    showToast?.('Conta removida da Google Agenda.');
  };

  const handleSyncCalendar = async () => {
    if (isSyncingCalendar) return;
    setIsSyncingCalendar(true);
    try {
      const res = await bridge.syncCalendarNow(selectedAccountId);
      setCalendars(res.calendars);
      setEvents(res.events);
      onUpdateEvents?.(res.events);
      setLastCalendarSyncAt(res.syncedAt);
      const timeLabel = new Date(res.syncedAt).toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
      });
      showToast?.(
        res.connected
          ? `Agenda sincronizada com Google Calendar às ${timeLabel}.`
          : `Agenda local atualizada às ${timeLabel}.`,
      );
    } catch {
      showToast?.('Não foi possível atualizar a agenda agora. Tente novamente em instantes.');
    } finally {
      setIsSyncingCalendar(false);
    }
  };

  // Contact search for "Reunir-se com..." sidebar
  useEffect(() => {
    if (meetWithQuery.trim().length < 2) {
      setContactSuggestions([]);
      return;
    }
    bridge.searchContacts(meetWithQuery).then(setContactSuggestions);
  }, [meetWithQuery]);

  // Contact search inside modal
  useEffect(() => {
    if (guestSearch.trim().length < 2) {
      setGuestResults([]);
      return;
    }
    bridge.searchContacts(guestSearch).then(setGuestResults);
  }, [guestSearch]);

  const syncEventsEverywhere = async (nextEvents: EnrichedCalendarEvent[]) => {
    setEvents(nextEvents);
    onUpdateEvents?.(nextEvents);
    await bridge.saveAllEvents(nextEvents);
  };

  const accountScopedCalendars = useMemo(
    () => deduplicateCrossAccountCalendars(filterCalendarsByAccount(calendars, selectedAccountId)),
    [calendars, selectedAccountId],
  );

  const getFilteredEventsForDay = (dayDate: Date): EnrichedCalendarEvent[] => {
    const matched = filterCalendarEvents(
      expandEventsForDay(events, dayDate, tasks, includeTasksInCalendar),
      { visibleCalendarIds, searchQuery },
    );
    return dedupeCrossAccountEvents ? deduplicateUnifiedCalendarEvents(matched) : matched;
  };

  const visibleCalendarIds = useMemo(() => {
    const set = new Set<string>();
    accountScopedCalendars.forEach((c) => {
      if (c.checked) set.add(c.id);
    });
    return set;
  }, [accountScopedCalendars]);

  const includeTasksInCalendar =
    selectedAccountId === 'all' ? visibleCalendarIds.has('tasks') : false;

  const effectiveAccounts = useMemo<ConnectedAccountRecord[]>(() => {
    if (connectedAccounts.length > 0) return connectedAccounts;
    const seen = new Map<string, ConnectedAccountRecord>();
    for (const cal of calendars) {
      const email = (cal.accountEmail || cal.accountId || '').trim();
      const norm = normalizeAccountId(email);
      if (!norm || !email.includes('@') || seen.has(norm)) continue;
      seen.set(norm, {
        id: norm,
        provider: 'local',
        identifier: email,
        email,
        name: email.split('@')[0],
        avatar: '',
        color: cal.accountColor || pickAccountColor(norm, []),
        addedAt: 0,
        status: 'connected',
        capabilities: ['mail', 'calendar', 'chat'],
      });
    }
    for (const ev of events) {
      const email = (ev.accountEmail || ev.accountId || '').trim();
      const norm = normalizeAccountId(email);
      if (!norm || !email.includes('@') || seen.has(norm)) continue;
      seen.set(norm, {
        id: norm,
        provider: 'local',
        identifier: email,
        email,
        name: email.split('@')[0],
        avatar: '',
        color: ev.accountColor || pickAccountColor(norm, []),
        addedAt: 0,
        status: 'connected',
        capabilities: ['mail', 'calendar', 'chat'],
      });
    }
    return Array.from(seen.values());
  }, [connectedAccounts, calendars, events]);

  const accountById = useMemo(() => {
    const map = new Map<string, ConnectedAccountRecord>();
    for (const acc of effectiveAccounts) {
      map.set(normalizeAccountId(acc.id || acc.email), acc);
    }
    return map;
  }, [effectiveAccounts]);

  const accountColorMap = useMemo(() => {
    const map = new Map<string, string>();
    const used = new Set<string>();
    const register = (rawId?: string | null, preferredColor?: string | null) => {
      const norm = normalizeAccountId(rawId);
      if (!norm || map.has(norm)) return;
      const cleanPref = (preferredColor || '').trim();
      const canKeep = Boolean(cleanPref) && !used.has(cleanPref.toLowerCase());
      const resolved = canKeep
        ? cleanPref
        : ACCOUNT_COLOR_PALETTE.find((c) => !used.has(c.toLowerCase())) ||
          pickAccountColor(norm, []);
      used.add(resolved.toLowerCase());
      map.set(norm, resolved);
    };
    for (const acc of effectiveAccounts) {
      register(acc.id || acc.email, acc.color);
    }
    for (const cal of calendars) {
      register(cal.accountEmail || cal.accountId, cal.accountColor);
    }
    for (const ev of events) {
      register(ev.accountEmail || ev.accountId, ev.accountColor);
    }
    return map;
  }, [effectiveAccounts, calendars, events]);

  const calendarById = useMemo(() => {
    const map = new Map<string, CalendarListEntry>();
    for (const cal of calendars) {
      map.set(cal.id, cal);
    }
    return map;
  }, [calendars]);

  const allAccountEmails = useMemo(() => {
    const set = new Set<string>();
    for (const acc of effectiveAccounts) {
      if (acc.email) set.add(acc.email);
    }
    for (const cal of calendars) {
      if (cal.accountEmail) set.add(cal.accountEmail);
      const raw = (cal.rawCalendarId || '').trim().toLowerCase();
      if (raw.includes('@') && !raw.includes('@group.') && !raw.includes('@resource.')) {
        set.add(raw);
      }
    }
    return Array.from(set);
  }, [effectiveAccounts, calendars]);

  const disconnectedCalendarAccounts = useMemo(
    () =>
      connectedAccounts.filter(
        (acc) => acc.provider === 'google' && (acc.status === 'disconnected' || acc.status === 'permission_needed'),
      ),
    [connectedAccounts],
  );

  const resolveEventAccountVisual = (ev: Pick<EnrichedCalendarEvent, 'accountId' | 'accountEmail' | 'calendarId' | 'rawCalendarId' | 'accountColor'>) => {
    const matchedCal = calendarById.get(ev.calendarId);
    const ownerEmail = (ev.accountEmail || ev.accountId || parseNamespacedCalendarId(ev.calendarId).accountId || '').trim();
    const originEmail = resolveCalendarOriginAccount({
      rawCalendarId: ev.rawCalendarId || matchedCal?.rawCalendarId,
      calendarId: ev.calendarId,
      accountId: ev.accountId,
      accountEmail: ev.accountEmail,
    });
    const norm = normalizeAccountId(originEmail);
    if (!norm) return null;
    const isExternalOriginCal = Boolean(ownerEmail) && normalizeAccountId(ownerEmail) !== norm;
    const record = accountById.get(norm);
    const fullEmail = record?.email || originEmail;
    const shortLabel = formatUnifiedAccountPillLabel(fullEmail, allAccountEmails);
    const subCalIsDistinct = isExternalOriginCal && Boolean(matchedCal?.color);
    const color =
      (subCalIsDistinct ? matchedCal?.color : undefined) ||
      accountColorMap.get(norm) ||
      matchedCal?.color ||
      (!isExternalOriginCal ? ev.accountColor : undefined) ||
      record?.color ||
      pickAccountColor(norm, connectedAccounts);
    return { accountId: norm, email: fullEmail, shortLabel, color };
  };

  const isUntitledBusyEvent = (ev: Pick<EnrichedCalendarEvent, 'title'>): boolean => {
    const t = (ev.title || '').trim().toLowerCase();
    return !t || t === '(sem título)' || t === 'sem título';
  };

  const formatEventDisplayTitle = (
    ev: Pick<EnrichedCalendarEvent, 'title'>,
    accVisual: ReturnType<typeof resolveEventAccountVisual>,
  ): string => {
    if (isUntitledBusyEvent(ev)) {
      return accVisual ? `Ocupado · ${accVisual.shortLabel}` : 'Ocupado';
    }
    return ev.title;
  };

  const resolveEventDisplayColor = (
    ev: Pick<EnrichedCalendarEvent, 'color' | 'accountId' | 'accountEmail' | 'calendarId' | 'rawCalendarId' | 'accountColor'>,
    accVisual: ReturnType<typeof resolveEventAccountVisual>,
  ): string => {
    if (colorByAccount && selectedAccountId === 'all' && accVisual?.color) {
      return accVisual.color;
    }
    return ev.color || accVisual?.color || '#039BE5';
  };

  const groupedAccountCalendars = useMemo(() => {
    const groups = new Map<string, { groupKey: string; label: string; color: string; items: CalendarListEntry[] }>();
    const systemItems: CalendarListEntry[] = [];
    const usedColors = new Set<string>();

    for (const cal of accountScopedCalendars) {
      if (isSystemSharedCalendarId(cal.rawCalendarId || cal.id)) {
        systemItems.push(cal);
        continue;
      }
      const parsedAcc = parseNamespacedCalendarId(cal.id).accountId;
      const email = (cal.accountEmail || cal.accountId || parsedAcc || '').trim();
      const groupKey = normalizeAccountId(email) || 'local';
      const existing = groups.get(groupKey);
      if (existing) {
        existing.items.push(cal);
      } else {
        const record = email ? accountById.get(normalizeAccountId(email)) : undefined;
        const preferred = (cal.accountColor || record?.color || '').trim();
        const color =
          preferred && !usedColors.has(preferred.toLowerCase())
            ? preferred
            : ACCOUNT_COLOR_PALETTE.find((c) => !usedColors.has(c.toLowerCase())) ||
              (email ? pickAccountColor(email, connectedAccounts) : cal.color);
        usedColors.add(color.toLowerCase());
        groups.set(groupKey, {
          groupKey,
          label: email || 'Agendas locais',
          color,
          items: [cal],
        });
      }
    }
    const list = Array.from(groups.values());
    if (systemItems.length > 0) {
      list.push({
        groupKey: '__system_shared__',
        label: 'Feriados e datas',
        color: '#059669',
        items: systemItems,
      });
    }
    return list;
  }, [accountScopedCalendars, accountById, connectedAccounts]);

  const toggleAccountCalendars = async (groupItems: CalendarListEntry[]) => {
    const groupIds = new Set(groupItems.map((c) => c.id));
    const allChecked = groupItems.every((c) => c.checked);
    const next = calendars.map((c) => (groupIds.has(c.id) ? { ...c, checked: !allChecked } : c));
    setCalendars(next);
    await bridge.saveCalendars(next);
  };

  const handleToday = () => {
    const now = new Date();
    setCurrentDate(now);
    setMiniCalMonth(now);
  };

  const handleNavigate = (dir: -1 | 1) => {
    const next = new Date(currentDate);
    if (viewMode === 'day') next.setDate(next.getDate() + dir);
    else if (viewMode === 'fourDays') next.setDate(next.getDate() + dir * 4);
    else if (viewMode === 'week' || viewMode === 'schedule') next.setDate(next.getDate() + dir * 7);
    else if (viewMode === 'month') next.setMonth(next.getMonth() + dir);
    else if (viewMode === 'year') next.setFullYear(next.getFullYear() + dir);
    setCurrentDate(next);
    setMiniCalMonth(next);
  };

  const toggleCalendarCheck = async (calId: string) => {
    const next = calendars.map((c) => (c.id === calId ? { ...c, checked: !c.checked } : c));
    setCalendars(next);
    await bridge.saveCalendars(next);
  };

  const handleCreateNewCalendar = async () => {
    const name = newCalendarName.trim();
    if (!name) return;
    const ownerAccount =
      (selectedAccountId !== 'all'
        ? effectiveAccounts.find((a) => normalizeAccountId(a.id || a.email) === normalizeAccountId(selectedAccountId))
        : effectiveAccounts[0]) || null;
    const ownerNorm = ownerAccount ? normalizeAccountId(ownerAccount.id || ownerAccount.email) : '';
    const rawId = `cal_${Date.now()}`;
    const newCal: CalendarListEntry = {
      id: ownerNorm ? `${ownerNorm}::${rawId}` : rawId,
      rawCalendarId: rawId,
      name,
      color: newCalendarColor,
      checked: true,
      accessRole: 'owner',
      accountId: ownerNorm || undefined,
      accountEmail: ownerAccount?.email,
      accountColor: ownerAccount?.color || newCalendarColor,
    };
    const next = [...calendars, newCal];
    setCalendars(next);
    await bridge.saveCalendars(next);
    setNewCalendarName('');
    setShowNewCalendarInput(false);
    showToast?.(`Agenda "${name}" criada.`);
  };

  const handleDeleteCalendar = async (calId: string) => {
    const target = calendars.find((c) => c.id === calId);
    if (!target || target.accessRole !== 'owner' || calId === 'primary' || calId === 'tasks') return;
    const nextCals = calendars.filter((c) => c.id !== calId);
    setCalendars(nextCals);
    await bridge.saveCalendars(nextCals);
    if (events.some((ev) => ev.calendarId === calId)) {
      const reassigned = events.map((ev) => (ev.calendarId === calId ? { ...ev, calendarId: 'primary' } : ev));
      await syncEventsEverywhere(reassigned);
    }
    showToast?.(`Agenda "${target.name}" removida.`);
  };

  // Columns for Day / 4-Day / Week views
  const activeColumns = useMemo(() => {
    const cols: Date[] = [];
    if (viewMode === 'day') {
      const d = new Date(currentDate);
      d.setHours(0, 0, 0, 0);
      cols.push(d);
    } else if (viewMode === 'fourDays') {
      for (let i = 0; i < 4; i++) {
        const d = new Date(currentDate);
        d.setDate(currentDate.getDate() + i);
        d.setHours(0, 0, 0, 0);
        cols.push(d);
      }
    } else {
      const start = new Date(currentDate);
      start.setDate(currentDate.getDate() - currentDate.getDay());
      start.setHours(0, 0, 0, 0);
      for (let i = 0; i < 7; i++) {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        cols.push(d);
      }
    }
    return cols;
  }, [currentDate, viewMode]);

  const formatToInputDate = (d: Date) => {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  const openCreateModal = (
    type: CalendarEntryType = 'event',
    dateObj?: Date,
    hour?: number,
    prefillGuest?: ContactItem
  ) => {
    const baseDate = dateObj ? new Date(dateObj) : new Date(currentDate);
    const startH = typeof hour === 'number' ? hour : 9;
    const endH = Math.min(23, startH + 1);

    setEditingId(null);
    setEditingEventKey(null);
    setEntryType(type);
    setModalTab('details');
    setEvTitle(
      type === 'focusTime'
        ? 'Bloco de Foco (Deep Work)'
        : type === 'outOfOffice'
        ? 'Ausente do escritório'
        : ''
    );
    const formattedDate = formatToInputDate(baseDate);
    setEvDate(formattedDate);
    setEvEndDate(formattedDate);
    setEvStartTime(`${String(startH).padStart(2, '0')}:00`);
    setEvEndTime(`${String(endH).padStart(2, '0')}:00`);
    setEvIsAllDay(type === 'outOfOffice');
    setEvRecurrence('none');
    setEvRecurrenceUntil('');
    const defaultCal =
      accountScopedCalendars.find((c) => c.id === 'primary' || c.rawCalendarId === 'primary') ||
      accountScopedCalendars[0] ||
      calendars.find((c) => c.id === 'primary' || c.rawCalendarId === 'primary') ||
      calendars[0];
    setEvCalendarId(type === 'task' ? 'tasks' : defaultCal?.id || 'primary');
    setEvColor(ENTRY_TYPE_META[type].defaultColor);
    setEvLocation('');
    setEvDesc(
      type === 'focusTime'
        ? 'Horário reservado para concentração profunda. Notificações silenciadas.'
        : type === 'outOfOffice'
        ? 'Estarei ausente do escritório neste período. Convites serão recusados automaticamente.'
        : ''
    );
    setEvMeetLink('');
    setEvGuests(
      prefillGuest
        ? [{ name: prefillGuest.name, email: prefillGuest.email, avatar: prefillGuest.avatar, responseStatus: 'needsAction' }]
        : []
    );
    setEvGuestPermissions({ canModify: false, canInviteOthers: true, canSeeOtherGuests: true });
    setEvAttachments([]);
    setShowDrivePicker(false);
    setFindTimeDurationMins(null);
    setEvAutoDecline(true);
    setEvNotificationMins(15);
    setEvVisibility('default');
    setEvBusyStatus('busy');
    setEvSendUpdates('all');
    setEvMirrorBusyHold(false);
    setShowCreateDropdown(false);
    setShowEventModal(true);
  };

  const openEditModal = (ev: EnrichedCalendarEvent) => {
    const targetKey = getBaseEventKey(ev);
    const sourceEv = events.find((e) => getBaseEventKey(e) === targetKey) || ev;
    const s = new Date(sourceEv.start);
    const e = new Date(sourceEv.end);

    setEditingId(sourceEv.id);
    setEditingEventKey(getBaseEventKey(sourceEv));
    setEntryType(sourceEv.entryType || 'event');
    setModalTab('details');
    setEvTitle(sourceEv.title);
    setEvDate(formatToInputDate(s));
    setEvEndDate(formatToInputDate(e));
    setEvStartTime(
      `${String(s.getHours()).padStart(2, '0')}:${String(s.getMinutes()).padStart(2, '0')}`
    );
    setEvEndTime(
      `${String(e.getHours()).padStart(2, '0')}:${String(e.getMinutes()).padStart(2, '0')}`
    );
    setEvIsAllDay(Boolean(sourceEv.isAllDay));
    setEvRecurrence(sourceEv.recurrenceRule || 'none');
    setEvRecurrenceUntil(sourceEv.recurrenceUntil || '');
    setEvCalendarId(sourceEv.calendarId || 'primary');
    setEvColor(sourceEv.color || '#039BE5');
    setEvLocation(sourceEv.location || '');
    setEvDesc(sourceEv.description || '');
    setEvMeetLink(sourceEv.meetLink || '');
    setEvGuests(sourceEv.guests || []);
    setEvGuestPermissions(
      sourceEv.guestPermissions || { canModify: false, canInviteOthers: true, canSeeOtherGuests: true },
    );
    setEvAttachments(sourceEv.attachments || []);
    setShowDrivePicker(false);
    setFindTimeDurationMins(null);
    setEvAutoDecline(sourceEv.autoDeclineMeetings ?? true);
    setEvNotificationMins(sourceEv.notificationMinutes ?? 15);
    setEvVisibility(sourceEv.visibility || 'default');
    setEvBusyStatus(sourceEv.busyStatus || 'busy');
    setEvSendUpdates('all');
    setEvMirrorBusyHold(false);
    setSelectedEvent(null);
    setShowEventModal(true);
  };

  const handleSaveEvent = async () => {
    const title = evTitle.trim() || ENTRY_TYPE_META[entryType].label;
    const [yyyy, mm, dd] = evDate.split('-').map(Number);
    const [eyyyy, emm, edd] = (evEndDate || evDate).split('-').map(Number);
    const [sh, sm] = evStartTime.split(':').map(Number);
    const [eh, em] = evEndTime.split(':').map(Number);

    const safeSh = Number.isFinite(sh) ? sh : 9;
    const safeSm = Number.isFinite(sm) ? sm : 0;
    const safeEh = Number.isFinite(eh) ? eh : 10;
    const safeEm = Number.isFinite(em) ? em : 0;

    const startDate = new Date(
      yyyy,
      (Number.isFinite(mm) ? mm : 1) - 1,
      Number.isFinite(dd) ? dd : 1,
      evIsAllDay ? 0 : safeSh,
      evIsAllDay ? 0 : safeSm,
      0,
      0,
    );
    const endDate = new Date(
      Number.isFinite(eyyyy) ? eyyyy : yyyy,
      (Number.isFinite(emm) ? emm : Number.isFinite(mm) ? mm : 1) - 1,
      Number.isFinite(edd) ? edd : Number.isFinite(dd) ? dd : 1,
      evIsAllDay ? 23 : safeEh,
      evIsAllDay ? 59 : safeEm,
      evIsAllDay ? 59 : 0,
      evIsAllDay ? 999 : 0,
    );
    if (endDate <= startDate) {
      if (evIsAllDay) {
        endDate.setTime(startDate.getTime());
        endDate.setHours(23, 59, 59, 999);
      } else {
        endDate.setTime(startDate.getTime() + 45 * 60000);
      }
    }

    // If user chose entryType === 'task' and is creating a new task, sync real ID via GASBridge!
    if (entryType === 'task' && !editingId) {
      const taskRecurrence: TaskRecurrence =
        evRecurrence === 'weekdays'
          ? 'daily'
          : evRecurrence === 'biweekly'
          ? 'weekly'
          : (evRecurrence as TaskRecurrence);
      const taskRes = await bridge.createTask(title, evDesc, 'default', startDate.toISOString(), undefined, {
        time: evIsAllDay ? undefined : evStartTime,
        recurrence: taskRecurrence,
      });
      if (!taskRes.success) return;
      const freshTasks = await bridge.getTasks('all');
      setTasks(freshTasks);
      onUpdateTasks?.(freshTasks);
      setShowEventModal(false);
      showToast?.('Tarefa criada e sincronizada com o Google Tarefas.');
      return;
    }

    const rrules = buildRRuleFromRecurrence(evRecurrence, evRecurrenceUntil || undefined);

    const chosenCal = calendars.find((c) => c.id === evCalendarId);
    const parsedCal = parseNamespacedCalendarId(evCalendarId);

    const payload: EnrichedCalendarEvent = {
      id: editingId || `ev_${Date.now()}`,
      title,
      start: startDate.toISOString(),
      end: endDate.toISOString(),
      isAllDay: evIsAllDay,
      calendarId: evCalendarId,
      rawCalendarId: chosenCal?.rawCalendarId || parsedCal.rawCalendarId,
      accountId: chosenCal?.accountId || parsedCal.accountId || undefined,
      accountEmail: chosenCal?.accountEmail,
      accountColor: chosenCal?.accountColor || chosenCal?.color,
      color: evColor,
      location: evLocation,
      description: evDesc,
      meetLink: evMeetLink || undefined,
      guests: evGuests,
      guestPermissions: evGuests.length > 0 ? evGuestPermissions : undefined,
      attachments: evAttachments.length > 0 ? evAttachments : undefined,
      entryType,
      recurrenceRule: evRecurrence,
      recurrenceUntil: evRecurrence !== 'none' && evRecurrenceUntil ? evRecurrenceUntil : undefined,
      recurrence: rrules,
      autoDeclineMeetings: entryType === 'focusTime' || entryType === 'outOfOffice' ? evAutoDecline : undefined,
      notificationMinutes: evNotificationMins,
      visibility: evVisibility,
      busyStatus: evBusyStatus,
      sendUpdates: evGuests.length > 0 ? evSendUpdates : undefined,
    };

    let nextEvents: EnrichedCalendarEvent[];
    if (editingId) {
      const updated = await bridge.updateCalendarEvent(payload);
      if (!updated.success) return;
      const persistedEvent = updated.event ? { ...payload, ...updated.event } : payload;
      const matchKey = editingEventKey || getBaseEventKey(payload);
      nextEvents = events.map((e) => (getBaseEventKey(e) === matchKey ? persistedEvent : e));
      showToast?.('Evento atualizado na agenda.');
    } else {
      const created = await bridge.createCalendarEvent(payload);
      if (!created.success) return;
      const persistedEvent = created.event ? { ...payload, ...created.event } : payload;
      nextEvents = [persistedEvent, ...events];
      if (evMirrorBusyHold && entryType !== 'task' && effectiveAccounts.length >= 2) {
        const holdRes = await bridge.mirrorBusyHoldAcrossAccounts(persistedEvent, effectiveAccounts);
        if (holdRes.created.length > 0) {
          nextEvents = [...holdRes.created, ...nextEvents];
          showToast?.(
            `Evento criado e horário bloqueado em mais ${
              holdRes.created.length === 1 ? '1 conta' : `${holdRes.created.length} contas`
            }.`
          );
        } else {
          showToast?.('Evento criado e sincronizado com a Google Agenda.');
        }
      } else {
        showToast?.('Evento criado e sincronizado com a Google Agenda.');
      }
    }

    await syncEventsEverywhere(nextEvents);
    setEditingEventKey(null);
    setShowEventModal(false);
  };

  const handleDeleteEvent = async (ev: EnrichedCalendarEvent) => {
    if (ev.entryType === 'task' && ev.linkedTaskId) {
      const deletedTask = await bridge.deleteTask(ev.linkedTaskId);
      if (!deletedTask) return;
      const nextTasks = tasks.filter((t) => t.id !== ev.linkedTaskId);
      setTasks(nextTasks);
      onUpdateTasks?.(nextTasks);
      setSelectedEvent(null);
      showToast?.('Tarefa removida da agenda e do Google Tarefas.');
      return;
    }

    const baseId = getBaseEventId(ev.id);
    const targetKey = getBaseEventKey(ev);
    const evKey = getCalendarEventKey(ev);
    const sourceEv = events.find((e) => getBaseEventKey(e) === targetKey) || ev;
    const deleted = await bridge.deleteCalendarEvent(baseId, ev.calendarId);
    if (!deleted) return;
    const nextEvents = events.filter(
      (e) => getCalendarEventKey(e) !== evKey && getBaseEventKey(e) !== targetKey,
    );
    await syncEventsEverywhere(nextEvents);
    setSelectedEvent(null);

    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    setUndoDeletedEvent(sourceEv);
    undoTimerRef.current = window.setTimeout(() => {
      setUndoDeletedEvent(null);
    }, 6000);
    showToast?.('Evento excluído.');
  };

  const handleUndoDeleteEvent = async () => {
    if (!undoDeletedEvent) return;
    const toRestore = undoDeletedEvent;
    const created = await bridge.createCalendarEvent(toRestore);
    if (!created.success) return;
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    setUndoDeletedEvent(null);
    const restored = created.event ? { ...toRestore, ...created.event } : toRestore;
    const restoreKey = getBaseEventKey(restored);
    await syncEventsEverywhere([restored, ...events.filter((e) => getBaseEventKey(e) !== restoreKey)]);
    showToast?.('Evento restaurado na agenda.');
  };

  const handleToggleCalendarTaskComplete = async (ev: EnrichedCalendarEvent) => {
    if (!ev.linkedTaskId) return;
    const nextTasks = tasks.map((t) =>
      t.id === ev.linkedTaskId ? { ...t, completed: !t.completed } : t
    );
    setTasks(nextTasks);
    onUpdateTasks?.(nextTasks);
    await bridge.toggleTask(ev.linkedTaskId);
    setSelectedEvent(null);
    showToast?.('Status da tarefa atualizado.');
  };

  const handleDuplicateEvent = async (ev: EnrichedCalendarEvent) => {
    const targetKey = getBaseEventKey(ev);
    const sourceEv = events.find((e) => getBaseEventKey(e) === targetKey) || ev;
    const copy: EnrichedCalendarEvent = {
      ...sourceEv,
      id: `ev_${Date.now()}`,
      title: `${sourceEv.title} (Cópia)`,
    };
    const created = await bridge.createCalendarEvent(copy);
    if (!created.success) return;
    const persistedCopy = created.event ? { ...copy, ...created.event } : copy;
    const nextEvents = [persistedCopy, ...events];
    await syncEventsEverywhere(nextEvents);
    setSelectedEvent(persistedCopy);
    showToast?.('Evento duplicado.');
  };

  const handleQuickReschedule = async (ev: EnrichedCalendarEvent, mode: 'plus30m' | 'tomorrow') => {
    const baseId = getBaseEventId(ev.id);
    const targetKey = getBaseEventKey(ev);
    const s = new Date(ev.start);
    const e = new Date(ev.end);
    const delta = mode === 'plus30m' ? 30 * 60000 : 86400000;
    const updatedStart = new Date(s.getTime() + delta).toISOString();
    const updatedEnd = new Date(e.getTime() + delta).toISOString();

    const updated = await bridge.updateCalendarEvent({
      id: baseId,
      calendarId: ev.calendarId,
      accountId: ev.accountId,
      start: updatedStart,
      end: updatedEnd,
    });
    if (!updated.success) return;
    const nextEvents = events.map((item) =>
      getBaseEventKey(item) === targetKey ? { ...item, start: updatedStart, end: updatedEnd } : item
    );
    await syncEventsEverywhere(nextEvents);
    setSelectedEvent((prev) => (prev ? { ...prev, start: updatedStart, end: updatedEnd } : null));
    showToast?.(mode === 'plus30m' ? 'Adiado em +30 min.' : 'Reagendado para amanhã.');
  };

  const handleRSVP = async (ev: EnrichedCalendarEvent, status: 'accepted' | 'declined' | 'tentative') => {
    const baseId = getBaseEventId(ev.id);
    const targetKey = getBaseEventKey(ev);
    const selfEmail = ev.accountEmail || data?.user?.email || '';
    const selfName = data?.user?.name || 'Você';
    const ok = await bridge.rsvpEvent(baseId, status);
    if (!ok) return;
    const updatedEvents = events.map((item) => {
      if (getBaseEventKey(item) !== targetKey) return item;
      const existingGuests = item.guests || [];
      const hasSelf = selfEmail
        ? existingGuests.some((g) => g.email === selfEmail)
        : existingGuests.some((g) => g.name === selfName);
      const guests = hasSelf
        ? existingGuests.map((g) =>
            (selfEmail ? g.email === selfEmail : g.name === selfName) ? { ...g, responseStatus: status } : g
          )
        : [{ name: selfName, email: selfEmail, responseStatus: status }, ...existingGuests];
      return { ...item, guests };
    });
    await syncEventsEverywhere(updatedEvents);
    const updatedTarget = updatedEvents.find((item) => getBaseEventKey(item) === targetKey);
    if (updatedTarget) setSelectedEvent(updatedTarget);
    const statusLabel = status === 'accepted' ? 'Sim' : status === 'declined' ? 'Não' : 'Talvez';
    showToast?.(`Confirmação de presença atualizada: ${statusLabel}`);
  };

  const handleCreateMeetingNotesDoc = async (ev: EnrichedCalendarEvent) => {
    const dateStr = escapeHtml(new Date(ev.start).toLocaleDateString('pt-BR'));
    const selfName = escapeHtml(data?.user?.name || 'Você');
    const safeTitle = escapeHtml(ev.title || 'Reunião');
    const safeLocation = escapeHtml(ev.meetLink || ev.location || 'Google Meet');
    const safeDescription = escapeHtml(ev.description || 'Pontos discutidos na reunião...');
    const attendees = (ev.guests || [])
      .map((g) => `<li>${escapeHtml(g.name || g.email)} (${escapeHtml(g.email)})</li>`)
      .join('');
    const htmlContent = `<h1>Ata de Reunião: ${safeTitle}</h1><p><strong>Data:</strong> ${dateStr}</p><p><strong>Local / Meet:</strong> ${safeLocation}</p><h2>Participantes</h2><ul>${attendees || `<li>${selfName}</li>`}</ul><h2>Pauta &amp; Discussão</h2><p>${safeDescription}</p><h2>Próximos Passos (Action Items)</h2><ul><li>[ ] Definir próximos passos</li></ul>`;
    const created = await bridge.createDriveDocument('doc', `Ata - ${ev.title}`);
    await bridge.saveFileContent(created.id, htmlContent);
    showToast?.('Ata de reunião criada no Google Docs e salva no Drive!');
    onOpenApp?.('doc', {
      id: created.id,
      name: created.name,
      content: htmlContent,
    });
  };

  const handleExportICS = () => {
    const icsContent = exportEventsToICS(events);
    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'google-calendar-workspace-os.ics';
    a.click();
    URL.revokeObjectURL(url);
    showToast?.('Arquivo .ics exportado com sucesso.');
  };

  const handleImportICSFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const text = String(reader.result || '');
      const imported = parseICSContent(text);
      if (imported.length === 0) {
        showToast?.('Nenhum evento válido encontrado no arquivo .ics.');
        return;
      }
      const next = [...imported, ...events];
      await syncEventsEverywhere(next);
      showToast?.(
        `${
          imported.length === 1 ? '1 evento importado' : `${imported.length} eventos importados`
        } do arquivo .ics!`
      );
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleDropEventOnSlot = async (targetDate: Date, targetHour?: number) => {
    if (!draggedEventKey) return;
    const targetKey = draggedEventKey;
    const sourceEv = events.find((ev) => getBaseEventKey(ev) === targetKey);
    setDraggedEventKey(null);
    if (!sourceEv) return;

    const oldStart = new Date(sourceEv.start);
    const oldEnd = new Date(sourceEv.end);
    const durationMs = Math.max(30 * 60000, oldEnd.getTime() - oldStart.getTime());

    const newStart = new Date(targetDate);
    newStart.setHours(
      typeof targetHour === 'number' ? targetHour : oldStart.getHours(),
      typeof targetHour === 'number' ? 0 : oldStart.getMinutes(),
      0,
      0
    );
    const newEnd = new Date(newStart.getTime() + durationMs);

    const updatedStart = newStart.toISOString();
    const updatedEnd = newEnd.toISOString();
    const updated = await bridge.updateCalendarEvent({
      id: sourceEv.id,
      calendarId: sourceEv.calendarId,
      accountId: sourceEv.accountId,
      start: updatedStart,
      end: updatedEnd,
    });
    if (!updated.success) return;
    const nextEvents = events.map((ev) =>
      getBaseEventKey(ev) === targetKey ? { ...ev, start: updatedStart, end: updatedEnd } : ev
    );
    await syncEventsEverywhere(nextEvents);
    showToast?.(`"${sourceEv.title}" reagendado para ${newStart.toLocaleDateString('pt-BR')} às ${String(newStart.getHours()).padStart(2, '0')}:${String(newStart.getMinutes()).padStart(2, '0')}.`);
  };

  const handleCreateMeetSpace = async () => {
    if (creatingMeetSpace) return;
    setCreatingMeetSpace(true);
    try {
      const space = await bridge.createRealMeetSpace();
      if (space?.meetingUri) {
        setEvMeetLink(space.meetingUri);
        showToast?.('Videoconferência do Google Meet adicionada.');
      } else if (connectedAccounts.length === 0) {
        showToast?.('Conecte uma conta Google para criar uma sala real do Google Meet.');
      } else {
        showToast?.('Criação da sala do Google Meet cancelada.');
      }
    } catch {
      showToast?.('Não foi possível criar a sala do Google Meet. Verifique sua conexão Google.');
    } finally {
      setCreatingMeetSpace(false);
    }
  };

  const cycleWorkingLocation = (dateObj: Date) => {
    const key = formatToInputDate(dateObj);
    const order: Array<'Escritório' | 'Casa' | 'Remoto'> = ['Escritório', 'Casa', 'Remoto'];
    const curr = workingLocations[key] || 'Escritório';
    const nextLoc = order[(order.indexOf(curr) + 1) % order.length];
    const updated = { ...workingLocations, [key]: nextLoc };
    setWorkingLocations(updated);
    try {
      localStorage.setItem('workspace_working_locations_v1', JSON.stringify(updated));
    } catch {
      /* ignore */
    }
    showToast?.(`Local de trabalho (${dateObj.toLocaleDateString('pt-BR')}): ${nextLoc}`);
  };

  const modalDurationMins = useMemo(() => {
    if (evIsAllDay) return 60;
    const [sh, sm] = evStartTime.split(':').map(Number);
    const [eh, em] = evEndTime.split(':').map(Number);
    const safeSh = Number.isFinite(sh) ? sh : 9;
    const safeSm = Number.isFinite(sm) ? sm : 0;
    const safeEh = Number.isFinite(eh) ? eh : 10;
    const safeEm = Number.isFinite(em) ? em : 0;
    const diff = safeEh * 60 + safeEm - (safeSh * 60 + safeSm);
    return diff >= 15 ? diff : 45;
  }, [evStartTime, evEndTime, evIsAllDay]);

  const freeSlotsAcrossAccounts = useMemo(() => {
    if (!showEventModal || entryType === 'task' || evIsAllDay || !evDate) return [];
    const [yyyy, mm, dd] = evDate.split('-').map(Number);
    if (!yyyy || !mm || !dd) return [];
    return findNextFreeSlotsAcrossAccounts(events, {
      date: new Date(yyyy, mm - 1, dd),
      durationMinutes: modalDurationMins,
      maxSlots: 4,
      excludeEventId: editingId || undefined,
      minStartMs: Date.now(),
    });
  }, [showEventModal, entryType, evIsAllDay, evDate, events, modalDurationMins, editingId]);

  const modalConflicts = useMemo(() => {
    if (!showEventModal || entryType === 'task' || !evDate) return [];
    const [yyyy, mm, dd] = evDate.split('-').map(Number);
    if (!yyyy || !mm || !dd) return [];
    const [sh, sm] = evStartTime.split(':').map(Number);
    const [eh, em] = evEndTime.split(':').map(Number);
    const safeSh = Number.isFinite(sh) ? sh : 9;
    const safeSm = Number.isFinite(sm) ? sm : 0;
    const safeEh = Number.isFinite(eh) ? eh : 10;
    const safeEm = Number.isFinite(em) ? em : 0;
    const startDate = new Date(yyyy, mm - 1, dd, evIsAllDay ? 0 : safeSh, evIsAllDay ? 0 : safeSm);
    const endDate = new Date(yyyy, mm - 1, dd, evIsAllDay ? 23 : safeEh, evIsAllDay ? 59 : safeEm);
    if (endDate <= startDate) endDate.setTime(startDate.getTime() + 45 * 60000);
    return findConflictingEvents(events, startDate, endDate, editingId);
  }, [showEventModal, entryType, evDate, evStartTime, evEndTime, evIsAllDay, events, editingId]);

  const [remoteBusyIntervals, setRemoteBusyIntervals] = useState<Array<{ start: string; end: string }>>([]);
  const [checkingFreeBusy, setCheckingFreeBusy] = useState(false);

  useEffect(() => {
    if (!showEventModal || modalTab !== 'findTime' || !evDate) return;
    const emailsToCheck = Array.from(
      new Set([data?.user?.email, ...evGuests.map((g) => g.email)].filter((e): e is string => Boolean(e && e.includes('@')))),
    );
    if (emailsToCheck.length === 0) {
      setRemoteBusyIntervals([]);
      return;
    }
    let cancelled = false;
    setCheckingFreeBusy(true);
    const [yyyy, mm, dd] = evDate.split('-').map(Number);
    const dayStart = new Date(yyyy || 2026, (mm || 1) - 1, dd || 1, 0, 0, 0).toISOString();
    const dayEnd = new Date(yyyy || 2026, (mm || 1) - 1, dd || 1, 23, 59, 59).toISOString();
    bridge
      .checkFreeBusy(dayStart, dayEnd, emailsToCheck)
      .then((res) => {
        if (cancelled) return;
        const merged = Object.values(res.busyByEmail || {}).flat();
        setRemoteBusyIntervals(merged);
      })
      .catch(() => {
        if (!cancelled) setRemoteBusyIntervals([]);
      })
      .finally(() => {
        if (!cancelled) setCheckingFreeBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showEventModal, modalTab, evDate, evGuests, data?.user?.email]);

  // Suggested slots for "Encontrar um horário" tab (combining local events + Google Calendar FreeBusy API)
  const availableSlotsForModalDate = useMemo(() => {
    if (!evDate) return [];
    const [yyyy, mm, dd] = evDate.split('-').map(Number);
    const targetDay = new Date(yyyy || 2026, (mm || 1) - 1, dd || 1);
    const syntheticBusy: EnrichedCalendarEvent[] = remoteBusyIntervals.map((interval, idx) => ({
      id: `fb_${idx}`,
      title: 'Ocupado',
      start: interval.start,
      end: interval.end,
      calendarId: 'primary',
      busyStatus: 'busy',
    }));
    const activeFindDuration = findTimeDurationMins ?? modalDurationMins;
    return suggestAvailableSlots([...events, ...syntheticBusy], targetDay, activeFindDuration);
  }, [events, remoteBusyIntervals, evDate, modalDurationMins, findTimeDurationMins]);

  const localGmtLabel = useMemo(() => formatLocalGmtOffset(), []);
  const secondaryTzLabel = useMemo(
    () => (secondaryTimeZone ? formatTimezoneShortGmt(secondaryTimeZone, nowTick) : ''),
    [secondaryTimeZone, nowTick],
  );

  // Precompute active event days for Year view honoring filters, recurrence & multi-day spans
  const yearEventDayKeys = useMemo(() => {
    const keys = new Set<string>();
    if (viewMode !== 'year') return keys;
    const year = currentDate.getFullYear();
    for (let m = 0; m < 12; m++) {
      const daysInM = new Date(year, m + 1, 0).getDate();
      for (let d = 1; d <= daysInM; d++) {
        const dObj = new Date(year, m, d);
        const matched = getFilteredEventsForDay(dObj);
        if (matched.length > 0) {
          keys.add(`${m}-${d}`);
        }
      }
    }
    return keys;
  }, [viewMode, currentDate, events, tasks, includeTasksInCalendar, visibleCalendarIds, searchQuery, dedupeCrossAccountEvents]);

  // Mini Calendar days
  const miniCalendarDays = useMemo(() => {
    const year = miniCalMonth.getFullYear();
    const month = miniCalMonth.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ date: Date; inMonth: boolean }> = [];

    const prevMonthDays = new Date(year, month, 0).getDate();
    for (let i = firstDay - 1; i >= 0; i--) {
      cells.push({ date: new Date(year, month - 1, prevMonthDays - i), inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ date: new Date(year, month, d), inMonth: true });
    }
    while (cells.length < 42) {
      const nextDay = cells.length - (firstDay + daysInMonth) + 1;
      cells.push({ date: new Date(year, month + 1, nextDay), inMonth: false });
    }
    return cells;
  }, [miniCalMonth]);

  // Month View 42-day grid
  const monthGridDays = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ date: Date; inMonth: boolean }> = [];

    const prevMonthDays = new Date(year, month, 0).getDate();
    for (let i = firstDay - 1; i >= 0; i--) {
      cells.push({ date: new Date(year, month - 1, prevMonthDays - i), inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ date: new Date(year, month, d), inMonth: true });
    }
    while (cells.length < 42) {
      const nextDay = cells.length - (firstDay + daysInMonth) + 1;
      cells.push({ date: new Date(year, month + 1, nextDay), inMonth: false });
    }
    return cells;
  }, [currentDate]);

  // Schedule / Agenda View upcoming 21 days
  const scheduleDays = useMemo(() => {
    const list: Array<{ date: Date; items: EnrichedCalendarEvent[] }> = [];
    const base = new Date(currentDate);
    base.setHours(0, 0, 0, 0);

    for (let i = -1; i < 21; i++) {
      const d = new Date(base);
      d.setDate(base.getDate() + i);
      const dayItems = getFilteredEventsForDay(d).sort(
        (a, b) => new Date(a.start).getTime() - new Date(b.start).getTime(),
      );

      if (dayItems.length > 0 || isSameDay(d, new Date())) {
        list.push({ date: d, items: dayItems });
      }
    }
    return list;
  }, [currentDate, events, tasks, includeTasksInCalendar, visibleCalendarIds, searchQuery, dedupeCrossAccountEvents]);

  const globalFreeSlots = useMemo(
    () =>
      findNextFreeSlotsAcrossAccounts(events, {
        date: currentDate,
        durationMinutes: freeSlotsDurationMins,
        maxSlots: 6,
        minStartMs: Date.now(),
      }),
    [events, currentDate, freeSlotsDurationMins],
  );

  const handleMoveEventToNextFreeSlot = async (ev: EnrichedCalendarEvent) => {
    const startMs = new Date(ev.start).getTime();
    const endMs = new Date(ev.end).getTime();
    const durationMins = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
      ? Math.max(15, Math.round((endMs - startMs) / 60_000))
      : 60;
    const slots = findNextFreeSlotsAcrossAccounts(events, {
      date: new Date(ev.start),
      durationMinutes: durationMins,
      maxSlots: 3,
      excludeEventId: getBaseEventId(ev.id),
      minStartMs: Math.max(Date.now(), endMs),
    });
    const nextSlot = slots[0];
    if (!nextSlot) {
      showToast?.('Nenhum horário livre encontrado nos próximos 3 dias.');
      return;
    }
    const baseId = getBaseEventId(ev.id);
    const res = await bridge.updateCalendarEvent({
      ...ev,
      id: baseId,
      start: nextSlot.startIso,
      end: nextSlot.endIso,
      isAllDay: false,
    });
    if (res.success) {
      const targetKey = getBaseEventKey(ev);
      const nextList = events.map((item) =>
        getBaseEventKey(item) === targetKey
          ? { ...item, start: nextSlot.startIso, end: nextSlot.endIso, isAllDay: false, ...(res.event || {}) }
          : item,
      );
      await syncEventsEverywhere(nextList);
      setSelectedEvent((prev) =>
        prev ? { ...prev, start: nextSlot.startIso, end: nextSlot.endIso, isAllDay: false } : null,
      );
      showToast?.(`Movido para ${nextSlot.label}.`);
    }
  };

  const crossAccountConflictInfo = useMemo(() => {
    const mergedMap = new Map<string, EnrichedCalendarEvent[]>();
    const targetDays =
      viewMode === 'month'
        ? monthGridDays.map((c) => c.date)
        : viewMode === 'schedule'
          ? scheduleDays.map((d) => d.date)
          : activeColumns;

    for (const dayDate of targetDays) {
      const matched = filterCalendarEvents(
        expandEventsForDay(events, dayDate, tasks, includeTasksInCalendar),
        { visibleCalendarIds, searchQuery },
      );
      const dayEvents = dedupeCrossAccountEvents ? deduplicateUnifiedCalendarEvents(matched) : matched;
      const dayMap = detectCrossAccountConflicts(dayEvents);
      for (const [k, list] of dayMap.entries()) {
        if (!mergedMap.has(k)) {
          mergedMap.set(k, list);
        }
      }
    }

    let firstConflictingEvent: EnrichedCalendarEvent | null = null;
    if (mergedMap.size > 0) {
      const firstKey = mergedMap.keys().next().value;
      if (firstKey) {
        for (const dayDate of targetDays) {
          const matched = filterCalendarEvents(
            expandEventsForDay(events, dayDate, tasks, includeTasksInCalendar),
            { visibleCalendarIds, searchQuery },
          );
          const dayEvents = dedupeCrossAccountEvents ? deduplicateUnifiedCalendarEvents(matched) : matched;
          const match = dayEvents.find((ev) => getCalendarEventKey(ev) === firstKey);
          if (match) {
            firstConflictingEvent = match;
            break;
          }
        }
      }
    }

    return {
      conflictsByKey: mergedMap,
      firstConflictingEvent,
      totalConflictingEvents: mergedMap.size,
    };
  }, [viewMode, monthGridDays, scheduleDays, activeColumns, events, tasks, includeTasksInCalendar, visibleCalendarIds, searchQuery, dedupeCrossAccountEvents]);

  // Theme tokens
  const bgMain = isDarkMode ? 'bg-[#14161A]/95 text-[#E8EAED]' : 'bg-white/95 text-[#202124]';
  const bgSidebar = isDarkMode ? 'bg-[#1A1D24]/90 border-white/10' : 'bg-[#F8FAFD] border-black/10';
  const borderSubtle = isDarkMode ? 'border-white/10' : 'border-black/10';
  const textMuted = isDarkMode ? 'text-[#9AA0A6]' : 'text-[#5F6368]';
  const hoverItem = isDarkMode ? 'hover:bg-white/5' : 'hover:bg-black/5';
  const cardSurface = isDarkMode ? 'bg-[#20232B] border-white/15' : 'bg-white border-black/15';

  const headerTitle = useMemo(() => {
    if (viewMode === 'year') return `${currentDate.getFullYear()}`;
    return `${MONTH_NAMES[currentDate.getMonth()]} de ${currentDate.getFullYear()}`;
  }, [currentDate, viewMode]);

  const renderSidebarContent = (isMobileDrawer = false) => (
    <>
      <div className="space-y-4">
        {/* + Criar rounded-full unified pill */}
        <div className="relative">
          <div className="flex items-center rounded-full overflow-hidden bg-[#1A73E8] shadow-sm hover:shadow-md transition-shadow">
            <button
              data-testid={isMobileDrawer ? 'calendar-mobile-drawer-create-btn' : 'calendar-create-btn'}
              onClick={() => {
                if (isMobileDrawer) setShowMobileSidebar(false);
                openCreateModal('event');
              }}
              className="flex-1 flex items-center justify-center gap-2 py-2.5 pl-4 pr-3 hover:bg-[#1557B0] text-white font-semibold text-xs transition-colors"
            >
              <Plus size={16} />
              <span>Criar</span>
            </button>
            <button
              data-testid={isMobileDrawer ? 'calendar-mobile-drawer-create-menu-btn' : 'calendar-create-menu-btn'}
              onClick={() => setShowCreateDropdown((v) => !v)}
              className="py-2.5 px-3 bg-[#1765CC] hover:bg-[#1557B0] text-white border-l border-white/20 transition-colors"
              title="Escolher tipo de registro"
              aria-label="Opções de criação"
            >
              <ChevronDown size={15} />
            </button>
          </div>

          {showCreateDropdown && (
            <div
              className={`absolute left-0 right-0 mt-2 rounded-2xl border ${cardSurface} shadow-2xl p-1.5 z-40 space-y-0.5`}
            >
              {(Object.keys(ENTRY_TYPE_META) as CalendarEntryType[]).map((tKey) => {
                const meta = ENTRY_TYPE_META[tKey];
                return (
                  <button
                    key={tKey}
                    data-testid={isMobileDrawer ? `mobile-create-option-${tKey}` : `create-option-${tKey}`}
                    onClick={() => {
                      if (isMobileDrawer) setShowMobileSidebar(false);
                      openCreateModal(tKey);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-full text-left text-xs ${hoverItem} transition-colors`}
                  >
                    <span
                      className="w-6 h-6 rounded-full flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: meta.defaultColor }}
                    >
                      {meta.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="font-medium truncate">{meta.label}</div>
                      <div className={`text-[10px] ${textMuted} truncate`}>{meta.badge}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Interactive Mini Calendar Card */}
        <div
          className={`rounded-2xl border p-3 ${
            isDarkMode ? 'border-white/10 bg-white/[0.025]' : 'border-black/10 bg-white'
          }`}
        >
          <div className="flex items-center justify-between mb-2.5 px-1">
            <span className="text-xs font-semibold">
              {MONTH_NAMES[miniCalMonth.getMonth()]} {miniCalMonth.getFullYear()}
            </span>
            <div className="flex items-center gap-0.5">
              <button
                onClick={() =>
                  setMiniCalMonth(new Date(miniCalMonth.getFullYear(), miniCalMonth.getMonth() - 1, 1))
                }
                className={`w-7 h-7 rounded-full flex items-center justify-center ${hoverItem}`}
                aria-label="Mês anterior"
              >
                <ChevronLeft size={13} />
              </button>
              <button
                onClick={() =>
                  setMiniCalMonth(new Date(miniCalMonth.getFullYear(), miniCalMonth.getMonth() + 1, 1))
                }
                className={`w-7 h-7 rounded-full flex items-center justify-center ${hoverItem}`}
                aria-label="Próximo mês"
              >
                <ChevronRight size={13} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 text-center text-[10px] font-medium opacity-55 mb-1">
            {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => (
              <span key={i}>{d}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center">
            {miniCalendarDays.map((cell, idx) => {
              const isToday = isSameDay(cell.date, new Date());
              const isSelected = isSameDay(cell.date, currentDate);
              return (
                <button
                  key={idx}
                  onClick={() => {
                    setCurrentDate(new Date(cell.date));
                    if (isMobileDrawer) setShowMobileSidebar(false);
                  }}
                  className={`h-7 w-7 mx-auto rounded-full text-[11px] flex items-center justify-center transition-colors ${
                    isToday
                      ? 'bg-[#1A73E8] text-white font-semibold'
                      : isSelected
                      ? 'bg-blue-500/20 text-blue-500 font-semibold'
                      : cell.inMonth
                      ? hoverItem
                      : 'opacity-30'
                  }`}
                >
                  {cell.date.getDate()}
                </button>
              );
            })}
          </div>
        </div>

        {/* Reunir-se com... pill search */}
        <div className="space-y-1.5">
          <div
            className={`flex items-center gap-2 px-3 py-2 rounded-full border ${
              isDarkMode ? 'border-white/10 bg-white/[0.03]' : 'border-black/10 bg-white'
            }`}
          >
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
                  onClick={() => {
                    setMeetWithQuery('');
                    setContactSuggestions([]);
                    if (isMobileDrawer) setShowMobileSidebar(false);
                    openCreateModal('event', currentDate, 10, c);
                  }}
                  className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-full text-left text-xs ${hoverItem}`}
                >
                  <div className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                    {c.name[0]}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium truncate">{c.name}</div>
                    <div className={`text-[10px] ${textMuted} truncate`}>{c.email}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Minhas agendas */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <span className={`text-xs font-semibold ${textMuted}`}>Minhas agendas</span>
            <button
              data-testid={isMobileDrawer ? 'mobile-add-calendar-btn' : 'add-calendar-btn'}
              onClick={() => setShowNewCalendarInput((v) => !v)}
              className={`w-7 h-7 rounded-full flex items-center justify-center ${hoverItem}`}
              title="Adicionar nova agenda"
              aria-label="Adicionar nova agenda"
            >
              <Plus size={13} />
            </button>
          </div>

          {showNewCalendarInput && (
            <div
              className={`p-2.5 rounded-2xl border ${
                isDarkMode ? 'border-white/10 bg-white/[0.03]' : 'border-black/10 bg-white'
              } space-y-2`}
            >
              <input
                data-testid={isMobileDrawer ? 'mobile-new-calendar-name-input' : 'new-calendar-name-input'}
                type="text"
                value={newCalendarName}
                onChange={(e) => setNewCalendarName(e.target.value)}
                placeholder="Nome da agenda..."
                className={`w-full px-3 py-1.5 rounded-full text-xs border ${borderSubtle} bg-transparent outline-none`}
              />
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  {['#039BE5', '#33B679', '#8E24AA', '#F4511E', '#F6BF26'].map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setNewCalendarColor(hex)}
                      className={`w-4 h-4 rounded-full ${
                        newCalendarColor === hex ? 'ring-2 ring-blue-500 scale-110' : ''
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
                <button
                  data-testid={isMobileDrawer ? 'mobile-save-new-calendar-btn' : 'save-new-calendar-btn'}
                  onClick={handleCreateNewCalendar}
                  className="px-3 py-1 rounded-full bg-[#1A73E8] text-white text-[11px] font-medium"
                >
                  Criar
                </button>
              </div>
            </div>
          )}

          <div className="space-y-2">
            {groupedAccountCalendars.map((group) => {
              const isCollapsed = Boolean(collapsedCalGroups[group.groupKey]);
              const checkedCount = group.items.filter((c) => c.checked).length;
              const isAccountGroup = group.groupKey !== '__system_shared__' && group.groupKey !== 'local';
              return (
              <div
                key={group.groupKey}
                className={`rounded-2xl border p-2 space-y-1 ${
                  isDarkMode ? 'border-white/10 bg-white/[0.02]' : 'border-black/10 bg-white'
                }`}
              >
                {groupedAccountCalendars.length > 1 && (
                  <div className="group/hdr flex items-center justify-between gap-1 px-1 pb-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedCalGroups((prev) => ({
                          ...prev,
                          [group.groupKey]: !prev[group.groupKey],
                        }))
                      }
                      className={`flex items-center gap-1.5 min-w-0 flex-1 text-left text-[11px] font-semibold cursor-pointer ${textMuted} hover:opacity-100`}
                    >
                      {isCollapsed ? (
                        <ChevronRight size={12} className="shrink-0 opacity-70" />
                      ) : (
                        <ChevronDown size={12} className="shrink-0 opacity-70" />
                      )}
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: group.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate">
                        {isAccountGroup
                          ? formatUnifiedAccountPillLabel(group.label, allAccountEmails)
                          : group.label}
                      </span>
                      <span className="text-[10px] opacity-65 tabular-nums shrink-0">
                        {checkedCount}/{group.items.length}
                      </span>
                    </button>
                    {group.items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => void toggleAccountCalendars(group.items)}
                        className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0 opacity-70 sm:opacity-0 sm:group-hover/hdr:opacity-100 focus:opacity-100 transition-opacity cursor-pointer ${hoverItem} ${textMuted}`}
                      >
                        {group.items.every((c) => c.checked) ? 'Ocultar' : 'Mostrar'}
                      </button>
                    )}
                  </div>
                )}
                {!isCollapsed && group.items.map((cal) => {
                  const canDelete =
                    cal.accessRole === 'owner' &&
                    !['primary', 'tasks'].includes(cal.id) &&
                    cal.rawCalendarId !== 'primary';
                  return (
                    <div
                      key={cal.id}
                      className={`group flex items-center gap-1.5 px-2 py-1 rounded-full text-xs ${hoverItem}`}
                    >
                      <label className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={cal.checked}
                          onChange={() => toggleCalendarCheck(cal.id)}
                          className="sr-only"
                        />
                        <span
                          className="w-3.5 h-3.5 rounded-md flex items-center justify-center border transition-all shrink-0"
                          style={{
                            backgroundColor: cal.checked ? cal.color : 'transparent',
                            borderColor: cal.color,
                          }}
                        >
                          {cal.checked && <Check size={10} className="text-white stroke-[3]" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{cal.name}</span>
                          {groupedAccountCalendars.length <= 1 && cal.accountEmail && (
                            <span className={`block text-[10px] truncate ${textMuted}`}>
                              {cal.accountEmail}
                            </span>
                          )}
                        </span>
                      </label>
                      {canDelete && (
                        <button
                          type="button"
                          data-testid={`delete-calendar-${cal.id}`}
                          aria-label={`Remover agenda ${cal.name}`}
                          onClick={() => handleDeleteCalendar(cal.id)}
                          title={`Remover agenda ${cal.name}`}
                          className="w-7 h-7 flex items-center justify-center rounded-full opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 hover:bg-red-500/20 hover:text-red-400 transition-all shrink-0"
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            );
            })}
          </div>
        </div>
      </div>

      {/* Optional World Clock + Mobile ICS actions */}
      {(showWorldClock || isMobileDrawer) && (
        <div className={`mt-5 pt-4 border-t ${borderSubtle} space-y-3`}>
          {isMobileDrawer && (
            <div className="flex items-center gap-2 pb-2 border-b border-current/10">
              <button
                type="button"
                onClick={() => {
                  setShowMobileSidebar(false);
                  icsFileInputRef.current?.click();
                }}
                className={`flex-1 py-1.5 px-2.5 rounded-full border ${borderSubtle} ${hoverItem} text-xs flex items-center justify-center gap-1.5`}
              >
                <Upload size={13} /> Importar .ics
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMobileSidebar(false);
                  handleExportICS();
                }}
                className={`flex-1 py-1.5 px-2.5 rounded-full border ${borderSubtle} ${hoverItem} text-xs flex items-center justify-center gap-1.5`}
              >
                <Download size={13} /> Exportar .ics
              </button>
            </div>
          )}
          {showWorldClock && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-1.5 px-1">
                <div className="flex items-center gap-1.5">
                  <Globe size={13} className={textMuted} />
                  <span className={`text-xs font-semibold ${textMuted}`}>Relógio mundial</span>
                </div>
                {secondaryTimeZone && (
                  <button
                    type="button"
                    onClick={() => handleToggleSecondaryTimeZone(secondaryTimeZone)}
                    className="text-[10px] text-[#1A73E8] hover:underline"
                    title="Ocultar fuso secundário da grade"
                  >
                    Ocultar
                  </button>
                )}
              </div>
              <div className="space-y-1">
                {WORLD_CLOCKS.map((wc) => {
                  let formatted = '';
                  try {
                    formatted = new Intl.DateTimeFormat('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: wc.tz,
                    }).format(nowTick);
                  } catch {
                    formatted = nowTick.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
                  }
                  const isPinned = secondaryTimeZone === wc.tz;
                  return (
                    <button
                      key={wc.city}
                      type="button"
                      data-testid={`world-clock-${wc.tz.replace(/\//g, '_')}`}
                      onClick={() => handleToggleSecondaryTimeZone(wc.tz)}
                      title={isPinned ? 'Remover da grade' : `Mostrar ${wc.city} como fuso secundário na grade`}
                      className={`w-full flex items-center justify-between text-xs px-2.5 py-1 rounded-full transition-colors ${
                        isPinned
                          ? isDarkMode
                            ? 'bg-blue-500/15 text-blue-300 font-medium'
                            : 'bg-blue-50 text-blue-700 font-medium'
                          : hoverItem
                      }`}
                    >
                      <span className={isPinned ? '' : textMuted}>{wc.city}</span>
                      <span className="font-mono font-medium">{formatted}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );

  return (
    <div className={`flex-1 flex flex-col h-full overflow-hidden select-none relative ${bgMain}`}>
      {/* TOP HEADER BAR */}
      <header className={`min-h-14 px-3 sm:px-5 py-2 border-b ${borderSubtle} flex flex-wrap items-center justify-between gap-2 sm:gap-3 shrink-0 relative z-40`}>
        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
          <button
            type="button"
            data-testid="calendar-mobile-menu-btn"
            onClick={() => setShowMobileSidebar((v) => !v)}
            className={`md:hidden w-9 h-9 rounded-full border ${borderSubtle} ${hoverItem} flex items-center justify-center shrink-0`}
            title="Abrir menu de agendas"
            aria-label="Abrir menu de agendas"
          >
            <Menu size={16} />
          </button>

          <div className="flex items-center gap-2 pr-1 shrink-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-blue-500/15 border border-blue-500/30 flex items-center justify-center shrink-0">
              <GoogleIcons.Calendar className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="hidden sm:block">
              <h1 className="text-sm sm:text-base font-semibold tracking-[-0.02em] leading-none">Google Agenda</h1>
            </div>
          </div>

          <button
            data-testid="calendar-today-btn"
            onClick={handleToday}
            className={`px-3.5 h-8 rounded-full text-xs font-medium border ${borderSubtle} ${hoverItem} transition-colors shrink-0`}
            title="Ir para hoje (Atalho: T)"
          >
            Hoje
          </button>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              data-testid="calendar-prev-btn"
              onClick={() => handleNavigate(-1)}
              className={`w-8 h-8 rounded-full ${hoverItem} transition-colors flex items-center justify-center`}
              title="Período anterior"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              data-testid="calendar-next-btn"
              onClick={() => handleNavigate(1)}
              className={`w-8 h-8 rounded-full ${hoverItem} transition-colors flex items-center justify-center`}
              title="Próximo período"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <h2
            data-testid="calendar-header-title"
            className="text-sm sm:text-base lg:text-lg font-semibold tracking-tight truncate"
          >
            {headerTitle}
          </h2>
        </div>

        {/* Right Controls: Expandable Search Sphere + Soft Pill View Switcher + Refresh + Settings + Close */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Expandable Search Sphere */}
          <div
            ref={calSearchRef}
            onMouseEnter={() => setShowCalSearch(true)}
            onMouseLeave={() => {
              if (!searchQuery && document.activeElement?.getAttribute('data-cal-search') !== 'true') {
                setShowCalSearch(false);
              }
            }}
            className={`h-9 rounded-full border flex items-center transition-all duration-200 overflow-hidden ${
              showCalSearch || searchQuery.trim().length > 0
                ? isDarkMode
                  ? 'w-44 sm:w-56 px-3 gap-2 bg-white/10 border-white/20 text-white'
                  : 'w-44 sm:w-56 px-3 gap-2 bg-white border-black/15 text-[#202124] shadow-xs'
                : isDarkMode
                ? 'w-9 justify-center bg-white/5 hover:bg-white/10 border-white/10 text-white/80 cursor-pointer'
                : 'w-9 justify-center bg-black/[0.04] hover:bg-black/[0.08] border-black/10 text-[#5F6368] cursor-pointer'
            }`}
          >
            <button
              type="button"
              aria-label="Buscar eventos na agenda"
              onClick={() => {
                setShowCalSearch(true);
                const inp = calSearchRef.current?.querySelector<HTMLInputElement>('input[data-cal-search="true"]');
                setTimeout(() => inp?.focus(), 40);
              }}
              className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 opacity-75 hover:opacity-100 cursor-pointer"
            >
              <Search size={15} />
            </button>
            <input
              data-testid="calendar-search-input"
              data-cal-search="true"
              type="text"
              value={searchQuery}
              onFocus={() => setShowCalSearch(true)}
              onBlur={() => {
                if (!searchQuery) setShowCalSearch(false);
              }}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar"
              aria-label="Buscar eventos na agenda"
              className={`bg-transparent text-xs outline-none transition-all min-w-0 ${
                showCalSearch || searchQuery.trim().length > 0 ? 'w-full opacity-100' : 'w-0 opacity-0 pointer-events-none'
              }`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Limpar busca"
                className="opacity-60 hover:opacity-100 shrink-0"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* Mobile/Tablet View Switcher Pill + Popover */}
          <div ref={mobileViewMenuRef} className="relative lg:hidden">
            <button
              type="button"
              data-testid="calendar-view-select"
              aria-label="Modo de visualização"
              onClick={() => setShowMobileViewMenu((v) => !v)}
              className={`px-3 h-9 rounded-full border text-xs font-medium flex items-center gap-1.5 ${borderSubtle} ${
                isDarkMode ? 'bg-white/5 text-[#E8EAED]' : 'bg-white text-[#202124]'
              }`}
            >
              <span>{VIEW_MODE_OPTIONS.find((v) => v.id === viewMode)?.label || 'Semana'}</span>
              <ChevronDown size={12} className="opacity-60" />
            </button>

            {showMobileViewMenu && (
              <div
                className={`absolute right-0 top-full mt-1.5 w-40 rounded-2xl border shadow-2xl z-50 p-1 space-y-0.5 ${cardSurface}`}
              >
                {VIEW_MODE_OPTIONS.map((v) => (
                  <button
                    key={`mob_v_${v.id}`}
                    type="button"
                    onClick={() => {
                      setViewMode(v.id);
                      setShowMobileViewMenu(false);
                    }}
                    className={`w-full text-left px-3 py-1.5 rounded-full text-xs flex items-center justify-between transition-colors ${
                      viewMode === v.id
                        ? isDarkMode
                          ? 'bg-blue-500/20 text-blue-300 font-semibold'
                          : 'bg-blue-50 text-[#1A73E8] font-semibold'
                        : hoverItem
                    }`}
                  >
                    <span>{v.label}</span>
                    {viewMode === v.id && <Check size={12} />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 6 Native View Modes Pill Switcher on Desktop */}
          <div
            className={`hidden lg:flex items-center p-1 rounded-full border ${borderSubtle} ${
              isDarkMode ? 'bg-white/[0.04]' : 'bg-black/[0.04]'
            } shrink-0`}
          >
            {VIEW_MODE_OPTIONS.map((v) => (
              <button
                key={v.id}
                data-testid={`calendar-view-${v.id}`}
                onClick={() => setViewMode(v.id)}
                title={`${v.label} (Atalho: ${v.shortcut})`}
                className={`px-3 h-7 rounded-full text-xs font-medium transition-all ${
                  viewMode === v.id
                    ? isDarkMode
                      ? 'bg-white/15 text-white shadow-xs'
                      : 'bg-white text-[#1A73E8] shadow-xs'
                    : `${textMuted} hover:text-current`
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>

          {/* Mobile Quick Create Button */}
          <button
            type="button"
            data-testid="calendar-mobile-create-btn"
            onClick={() => openCreateModal('event')}
            className="md:hidden px-3 h-9 rounded-full bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold flex items-center gap-1 shrink-0"
            title="Criar evento"
          >
            <Plus size={14} />
            <span className="hidden xs:inline">Criar</span>
          </button>

          <input
            ref={icsFileInputRef}
            type="file"
            accept=".ics,text/calendar"
            onChange={handleImportICSFile}
            className="hidden"
          />

          <button
            type="button"
            data-testid="calendar-refresh-btn"
            onClick={handleSyncCalendar}
            disabled={isSyncingCalendar}
            className={`w-9 h-9 rounded-full border ${borderSubtle} ${hoverItem} transition-colors flex items-center justify-center shrink-0 disabled:opacity-60`}
            title={
              lastCalendarSyncAt
                ? `Atualizar agenda (Última sincronização: ${new Date(lastCalendarSyncAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })})`
                : 'Atualizar agenda'
            }
            aria-label="Atualizar agenda"
          >
            <RefreshCw size={15} className={isSyncingCalendar ? 'animate-spin text-[#1A73E8]' : ''} />
          </button>

          {/* Settings Gear Sphere + Consolidated Popover (Accounts, World Clock toggle, ICS, Print, Shortcuts) */}
          <div ref={calendarSettingsRef} className="relative">
            <button
              type="button"
              aria-label="Configurações da Agenda"
              title="Configurações da Agenda"
              onClick={() => setShowCalendarSettingsMenu((v) => !v)}
              className={`w-9 h-9 rounded-full border ${borderSubtle} transition-colors flex items-center justify-center shrink-0 ${
                showCalendarSettingsMenu
                  ? isDarkMode
                    ? 'bg-blue-500/20 text-blue-300 border-blue-400/40'
                    : 'bg-blue-50 text-[#1A73E8] border-blue-200'
                  : hoverItem
              }`}
            >
              <Settings size={15} />
            </button>

            {showCalendarSettingsMenu && (
              <div
                className={`absolute right-0 top-full mt-2 w-72 sm:w-80 rounded-2xl border ${cardSurface} shadow-2xl z-50 p-3 space-y-3`}
              >
                <div className="space-y-1.5">
                  <div className={`text-xs font-semibold ${textMuted}`}>Contas conectadas</div>
                  <AccountSwitcherBar
                    accounts={effectiveAccounts}
                    selectedAccountId={selectedAccountId}
                    onSelectAccount={setSelectedAccountId}
                    onAddAccount={() => handleAddGoogleAccount()}
                    onReconnectAccount={(acc) => handleAddGoogleAccount(acc.email)}
                    onRemoveAccount={handleRemoveGoogleAccount}
                    isDarkMode={isDarkMode}
                    busy={isAddingAccount}
                    compact
                    alignRight={false}
                  />
                </div>

                <div className={`pt-2 border-t ${borderSubtle} space-y-1`}>
                  <label className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-full cursor-pointer text-xs ${hoverItem}`}>
                    <span className="flex items-center gap-2 font-medium">
                      <Layers size={14} className={textMuted} />
                      <span>Colorir eventos por conta</span>
                    </span>
                    <input
                      type="checkbox"
                      data-testid="calendar-color-by-account-toggle"
                      checked={colorByAccount}
                      onChange={(e) => setColorByAccount(e.target.checked)}
                      className="rounded accent-[#1A73E8]"
                    />
                  </label>
                  <label className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-full cursor-pointer text-xs ${hoverItem}`}>
                    <span className="flex items-center gap-2 font-medium">
                      <Layers size={14} className={textMuted} />
                      <span>Agrupar eventos duplicados</span>
                    </span>
                    <input
                      type="checkbox"
                      data-testid="calendar-dedupe-events-toggle"
                      checked={dedupeCrossAccountEvents}
                      onChange={(e) => setDedupeCrossAccountEvents(e.target.checked)}
                      className="rounded accent-[#1A73E8]"
                    />
                  </label>
                  <label className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-full cursor-pointer text-xs ${hoverItem}`}>
                    <span className="flex items-center gap-2 font-medium">
                      <Globe size={14} className={textMuted} />
                      <span>Relógio mundial</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={showWorldClock}
                      onChange={(e) => setShowWorldClock(e.target.checked)}
                      className="rounded accent-[#1A73E8]"
                    />
                  </label>
                </div>

                <div className={`pt-2 border-t ${borderSubtle} space-y-1`}>
                  <button
                    type="button"
                    data-testid="calendar-import-ics-btn"
                    onClick={() => {
                      setShowCalendarSettingsMenu(false);
                      icsFileInputRef.current?.click();
                    }}
                    className={`w-full text-left px-3 py-1.5 rounded-full text-xs flex items-center gap-2 ${hoverItem}`}
                  >
                    <Upload size={14} /> <span>Importar agenda (.ics)</span>
                  </button>
                  <button
                    type="button"
                    data-testid="calendar-export-ics-btn"
                    onClick={() => {
                      setShowCalendarSettingsMenu(false);
                      handleExportICS();
                    }}
                    className={`w-full text-left px-3 py-1.5 rounded-full text-xs flex items-center gap-2 ${hoverItem}`}
                  >
                    <Download size={14} /> <span>Exportar agenda (.ics)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCalendarSettingsMenu(false);
                      window.print();
                    }}
                    className={`w-full text-left px-3 py-1.5 rounded-full text-xs flex items-center gap-2 ${hoverItem}`}
                  >
                    <Printer size={14} /> <span>Imprimir agenda</span>
                  </button>
                  <button
                    type="button"
                    data-testid="calendar-shortcuts-btn"
                    onClick={() => {
                      setShowCalendarSettingsMenu(false);
                      setShowShortcutsModal(true);
                    }}
                    className={`w-full text-left px-3 py-1.5 rounded-full text-xs flex items-center gap-2 ${hoverItem}`}
                  >
                    <HelpCircle size={14} /> <span>Atalhos de teclado (?)</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={onClose}
            className={`w-9 h-9 rounded-full border ${borderSubtle} hover:bg-red-500/20 hover:text-red-400 transition-colors flex items-center justify-center shrink-0`}
            title="Fechar Agenda"
            aria-label="Fechar Agenda"
          >
            <X size={15} />
          </button>
        </div>
      </header>

      {/* DISCONNECTED ACCOUNT BANNER */}
      {disconnectedCalendarAccounts.length > 0 && (
        <div
          className={`px-3 sm:px-5 py-2 border-b ${borderSubtle} flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 ${
            isDarkMode ? 'bg-amber-500/10 text-amber-100' : 'bg-amber-50 text-amber-900'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle size={14} className="text-amber-500 shrink-0" />
            <span className="truncate">
              Conta desconectada: {disconnectedCalendarAccounts.map((a) => a.email).join(', ')}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {disconnectedCalendarAccounts.map((acc) => (
              <button
                key={acc.id}
                type="button"
                disabled={isAddingAccount}
                onClick={() => handleAddGoogleAccount(acc.email)}
                className="px-3 py-1 rounded-full bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
              >
                Reconectar {formatUnifiedAccountPillLabel(acc.email, allAccountEmails)}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* UNIFIED MULTI-ACCOUNT CONTROL SUB-BAR */}
      {effectiveAccounts.length > 0 && (
        <div
          className={`px-3 sm:px-5 py-1.5 border-b ${borderSubtle} flex flex-wrap items-center justify-between gap-2 shrink-0 relative z-30 ${
            isDarkMode ? 'bg-[#171A21]/90' : 'bg-[#F8FAFD]/90'
          }`}
        >
          <div className="flex flex-wrap items-center gap-1.5 min-w-0" data-testid="calendar-account-pills">
            {effectiveAccounts.length > 1 && (
              <button
                type="button"
                onClick={() => setSelectedAccountId('all')}
                className={`inline-flex items-center gap-1 px-2.5 h-7 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                  selectedAccountId === 'all'
                    ? isDarkMode
                      ? 'bg-[#8ab4f8]/20 border-[#8ab4f8]/50 text-[#8ab4f8]'
                      : 'bg-[#e8f0fe] border-[#1a73e8]/40 text-[#1967d2]'
                    : isDarkMode
                      ? 'border-white/10 text-white/75 hover:bg-white/[0.06]'
                      : 'border-black/10 text-gray-700 hover:bg-black/[0.04]'
                }`}
              >
                Todas ({effectiveAccounts.length})
              </button>
            )}
            {effectiveAccounts.map((acc) => {
              const normAcc = normalizeAccountId(acc.id || acc.email);
              const color =
                accountColorMap.get(normAcc) || acc.color || pickAccountColor(normAcc, connectedAccounts);
              const isSel = selectedAccountId === normAcc;
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => setSelectedAccountId(isSel ? 'all' : normAcc)}
                  title={acc.email}
                  style={
                    isSel
                      ? { backgroundColor: `${color}22`, borderColor: color, color: isDarkMode ? '#ffffff' : color }
                      : undefined
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                    isSel
                      ? ''
                      : isDarkMode
                        ? 'border-white/10 text-white/80 hover:bg-white/[0.06]'
                        : 'border-black/10 text-gray-700 hover:bg-black/[0.04]'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                  <span className="truncate max-w-[160px]">
                    {formatUnifiedAccountPillLabel(acc.email, allAccountEmails)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            {crossAccountConflictInfo.totalConflictingEvents > 0 && (
              <button
                type="button"
                data-testid="calendar-conflict-summary-pill"
                onClick={() => {
                  const first = crossAccountConflictInfo.firstConflictingEvent;
                  if (first) {
                    setCurrentDate(new Date(first.start));
                    setMiniCalMonth(new Date(first.start));
                    setSelectedEvent(first);
                  }
                }}
                className={`inline-flex items-center gap-1 px-2.5 h-7 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors ${
                  isDarkMode
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/25'
                    : 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                }`}
              >
                <AlertTriangle size={12} />
                <span>
                  {crossAccountConflictInfo.totalConflictingEvents}{' '}
                  {crossAccountConflictInfo.totalConflictingEvents === 1 ? 'conflito' : 'conflitos'}
                </span>
              </button>
            )}

            <div ref={freeSlotsPopoverRef} className="relative">
              <button
                type="button"
                data-testid="calendar-free-slots-trigger"
                onClick={() => setShowFreeSlotsPopover((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-full text-[11px] font-medium border cursor-pointer transition-colors ${
                  showFreeSlotsPopover
                    ? isDarkMode
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : isDarkMode
                      ? 'border-white/15 bg-white/[0.04] text-white/85 hover:bg-white/[0.08]'
                      : 'border-black/10 bg-white text-[#202124] hover:bg-black/[0.03]'
                }`}
              >
                <Clock size={12} className="text-emerald-500 shrink-0" />
                <span>Horários livres</span>
              </button>

              {showFreeSlotsPopover && (
                <div
                  data-testid="calendar-free-slots-popover"
                  className={`absolute right-0 top-full mt-1.5 w-72 sm:w-80 rounded-2xl border ${cardSurface} shadow-2xl z-50 p-3 space-y-2.5`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">Livres em todas as contas</span>
                    <button
                      type="button"
                      aria-label="Fechar horários livres"
                      onClick={() => setShowFreeSlotsPopover(false)}
                      className={`w-6 h-6 rounded-full flex items-center justify-center ${hoverItem}`}
                    >
                      <X size={13} />
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    {[30, 45, 60, 90].map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setFreeSlotsDurationMins(mins)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
                          freeSlotsDurationMins === mins
                            ? 'bg-[#1A73E8] text-white'
                            : `border ${borderSubtle} ${hoverItem}`
                        }`}
                      >
                        {mins}m
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1 max-h-56 overflow-y-auto custom-scrollbar">
                    {globalFreeSlots.length === 0 ? (
                      <p className={`text-xs py-3 text-center ${textMuted}`}>
                        Sem horários livres encontrados nos próximos dias.
                      </p>
                    ) : (
                      globalFreeSlots.map((slot) => (
                        <button
                          key={`${slot.dateStr}_${slot.startTime}`}
                          type="button"
                          onClick={() => {
                            openCreateModal('event', new Date(slot.startIso));
                            setEvDate(slot.dateStr);
                            setEvEndDate(slot.dateStr);
                            setEvStartTime(slot.startTime);
                            setEvEndTime(slot.endTime);
                            setShowFreeSlotsPopover(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${borderSubtle} ${hoverItem} text-left text-xs cursor-pointer`}
                        >
                          <span className="font-medium tabular-nums">{slot.label}</span>
                          <span className="text-[11px] font-semibold text-[#1A73E8] shrink-0">Agendar</span>
                        </button>
                      ))
                    )}
                  </div>

                  {globalFreeSlots.length > 0 && (
                    <button
                      type="button"
                      data-testid="calendar-copy-free-slots-btn"
                      onClick={async () => {
                        const summary = formatFreeSlotsSummaryText(globalFreeSlots);
                        try {
                          await navigator.clipboard.writeText(summary);
                          showToast?.('Horários livres copiados para colar no Chat ou E-mail.');
                        } catch {
                          showToast?.('Não foi possível copiar automaticamente.');
                        }
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold cursor-pointer transition-colors"
                    >
                      <Copy size={13} />
                      <span>Copiar horários</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* BODY: LEFT SIDEBAR + MAIN VIEWPORT */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* DESKTOP LEFT SIDEBAR */}
        <aside className={`hidden md:flex w-60 lg:w-64 border-r ${bgSidebar} flex-col justify-between overflow-y-auto custom-scrollbar p-4 shrink-0`}>
          {renderSidebarContent(false)}
        </aside>

        {/* MOBILE SLIDE-OVER SIDEBAR DRAWER */}
        {showMobileSidebar && (
          <div className="md:hidden absolute inset-0 z-40 flex">
            <div
              className="absolute inset-0 bg-black/50 backdrop-blur-[1px]"
              onClick={() => setShowMobileSidebar(false)}
            />
            <aside
              data-testid="calendar-mobile-sidebar"
              className={`relative z-10 w-72 max-w-[85%] h-full border-r ${bgSidebar} flex flex-col justify-between overflow-y-auto custom-scrollbar p-4 shadow-2xl`}
            >
              <div className="flex items-center justify-between mb-3 pb-2 border-b border-white/10">
                <span className="text-xs font-semibold opacity-80">Agendas e navegação</span>
                <button
                  type="button"
                  onClick={() => setShowMobileSidebar(false)}
                  className={`p-1.5 rounded-lg ${hoverItem}`}
                  aria-label="Fechar menu"
                >
                  <X size={15} />
                </button>
              </div>
              {renderSidebarContent(true)}
            </aside>
          </div>
        )}

        {/* MAIN VIEWPORT */}
        <main className="flex-1 flex flex-col overflow-hidden relative min-w-0">
          {/* VIEW 1, 2, 3: DAY / 4 DAYS / WEEK TIME GRID */}
          {(viewMode === 'day' || viewMode === 'fourDays' || viewMode === 'week') && (
            <div className="flex-1 flex flex-col overflow-x-auto overflow-y-hidden custom-scrollbar">
              <div
                className={`flex-1 flex flex-col overflow-hidden ${
                  activeColumns.length === 7
                    ? 'min-w-[640px]'
                    : activeColumns.length === 4
                    ? 'min-w-[420px]'
                    : 'min-w-0'
                }`}
              >
              {/* Column Headers + All-Day Row */}
              <div className={`border-b ${borderSubtle} shrink-0`}>
                <div className="flex">
                  {secondaryTimeZone && (
                    <div
                      data-testid="calendar-secondary-tz-header"
                      className={`w-12 sm:w-14 shrink-0 border-r ${borderSubtle} flex items-end justify-center pb-2 text-[9px] font-medium ${textMuted}`}
                      title={`Fuso secundário: ${secondaryTimeZone}`}
                    >
                      {secondaryTzLabel}
                    </div>
                  )}
                  <div className={`w-14 sm:w-16 shrink-0 border-r ${borderSubtle} flex items-end justify-center pb-2 text-[10px] ${textMuted}`}>
                    {localGmtLabel}
                  </div>
                  <div
                    className="flex-1 grid"
                    style={{ gridTemplateColumns: `repeat(${activeColumns.length}, minmax(0, 1fr))` }}
                  >
                    {activeColumns.map((colDate, i) => {
                      const isToday = isSameDay(colDate, new Date());
                      const dayEvents = getFilteredEventsForDay(colDate);
                      const allDayEvents = dayEvents.filter((e) => e.isAllDay);

                      return (
                        <div
                          key={colDate.toISOString()}
                          className={`border-r last:border-r-0 ${borderSubtle} px-1.5 sm:px-2 pt-2 pb-1.5 flex flex-col items-center`}
                        >
                          <span
                            className={`text-[11px] font-semibold tracking-wider ${
                              isToday ? 'text-[#1A73E8]' : textMuted
                            }`}
                          >
                            {WEEKDAY_SHORT[colDate.getDay()]}
                          </span>
                          <button
                            onClick={() => {
                              setCurrentDate(colDate);
                              setViewMode('day');
                            }}
                            className={`mt-0.5 w-8 h-8 rounded-full text-sm font-semibold flex items-center justify-center transition-colors ${
                              isToday
                                ? 'bg-[#1A73E8] text-white shadow'
                                : hoverItem
                            }`}
                          >
                            {colDate.getDate()}
                          </button>

                          {/* Working Location subtle unboxed trigger */}
                          <button
                            type="button"
                            onClick={() => cycleWorkingLocation(colDate)}
                            title="Alternar local de trabalho (Escritório / Casa / Remoto)"
                            className={`mt-1 px-2 min-h-[26px] rounded-full text-[10px] font-medium flex items-center gap-1 opacity-70 hover:opacity-100 transition-opacity ${hoverItem}`}
                          >
                            <MapPin size={9} className="text-[#0071E3] dark:text-[#0A84FF] shrink-0" />
                            <span className="truncate">{workingLocations[formatToInputDate(colDate)] || 'Escritório'}</span>
                          </button>

                          {/* All-day chips */}
                          {allDayEvents.length > 0 && (
                            <div className="w-full mt-1.5 space-y-1">
                              {allDayEvents.slice(0, 2).map((ade) => {
                                const adeVisual = resolveEventAccountVisual(ade);
                                const adeColor = resolveEventDisplayColor(ade, adeVisual);
                                return (
                                <button
                                  key={getCalendarEventKey(ade)}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedEvent(ade);
                                  }}
                                  className="w-full text-left px-2 min-h-[24px] py-0.5 rounded-lg text-[11px] font-medium text-white truncate shadow-sm"
                                  style={{ backgroundColor: adeColor }}
                                >
                                  {ade.entryType === 'outOfOffice' && '✈ '}
                                  {formatEventDisplayTitle(ade, adeVisual)}
                                </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Scrollable 24-Hour Grid */}
              <div ref={gridScrollRef} className="flex-1 overflow-y-auto custom-scrollbar flex relative">
                {/* Secondary Timezone Column (Optional) */}
                {secondaryTimeZone && (
                  <div
                    data-testid="calendar-secondary-tz-column"
                    className={`w-12 sm:w-14 h-max shrink-0 border-r ${borderSubtle} select-none opacity-80`}
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <div key={h} className="h-[56px] relative">
                        <span className={`absolute -top-2 right-1.5 text-[9px] font-mono ${textMuted}`}>
                          {h === 0 ? '' : formatHourInTimeZone(h, activeColumns[0] || currentDate, secondaryTimeZone)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Hour Labels */}
                <div className={`w-14 sm:w-16 h-max shrink-0 border-r ${borderSubtle} select-none`}>
                  {Array.from({ length: 24 }, (_, h) => (
                    <div key={h} className="h-[56px] relative">
                      <span className={`absolute -top-2 right-2 text-[10px] font-mono ${textMuted}`}>
                        {h === 0 ? '' : `${String(h).padStart(2, '0')}:00`}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Day Columns */}
                <div
                  className="flex-1 grid relative"
                  style={{ gridTemplateColumns: `repeat(${activeColumns.length}, minmax(0, 1fr))` }}
                >
                  {activeColumns.map((colDate) => {
                    const dayRaw = getFilteredEventsForDay(colDate);
                    const positioned = arrangeEventsForDay(dayRaw);
                    const isToday = isSameDay(colDate, nowTick);
                    const nowTopPx = (nowTick.getHours() * 60 + nowTick.getMinutes()) * (56 / 60);

                    return (
                      <div key={colDate.toISOString()} className={`relative border-r last:border-r-0 ${borderSubtle}`}>
                        {/* Hour click & drop slots */}
                        {Array.from({ length: 24 }, (_, h) => (
                          <div
                            key={h}
                            onClick={() => openCreateModal('event', colDate, h)}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={() => handleDropEventOnSlot(colDate, h)}
                            className={`h-[56px] border-b ${borderSubtle} ${
                              isDarkMode ? 'hover:bg-white/[0.02]' : 'hover:bg-blue-50/40'
                            } transition-colors cursor-pointer`}
                          />
                        ))}

                        {/* Red Now Indicator Line */}
                        {isToday && (
                          <div
                            className="absolute left-0 right-0 z-20 pointer-events-none flex items-center"
                            style={{ top: `${nowTopPx}px` }}
                          >
                            <div className="w-2.5 h-2.5 rounded-full bg-[#EA4335] -ml-1.5 shadow" />
                            <div className="flex-1 h-[2px] bg-[#EA4335]" />
                          </div>
                        )}

                        {/* Positioned Timed Events */}
                        {positioned.map((ev) => {
                          const baseKey = getBaseEventKey(ev);
                          const isBeingResized = resizingEvent?.baseKey === baseKey;
                          const effectiveEndDate = isBeingResized
                            ? new Date(resizingEvent.previewEndMs)
                            : ev.endDate;
                          const startMins = ev.startDate.getHours() * 60 + ev.startDate.getMinutes();
                          const durationMins = Math.max(
                            15,
                            (effectiveEndDate.getTime() - ev.startDate.getTime()) / 60000
                          );
                          const topPx = startMins * (56 / 60);
                          const heightPx = Math.max(24, durationMins * (56 / 60) - 2);
                          const widthPct = 100 / ev.totalCols;
                          const leftPct = ev.colIndex * widthPct;
                          const timeStr = `${String(ev.startDate.getHours()).padStart(2, '0')}:${String(
                            ev.startDate.getMinutes()
                          ).padStart(2, '0')}`;
                          const endTimeStr = `${String(effectiveEndDate.getHours()).padStart(2, '0')}:${String(
                            effectiveEndDate.getMinutes()
                          ).padStart(2, '0')}`;
                          const evKey = getCalendarEventKey(ev);
                          const accVisual = resolveEventAccountVisual(ev);
                          const conflicts = crossAccountConflictInfo.conflictsByKey.get(evKey) || [];
                          const hasCrossConflict = conflicts.length > 0;
                          const conflictTooltip = hasCrossConflict
                            ? `Conflito de horário com outra conta: ${conflicts.map((c) => `${c.title} (${c.accountEmail || 'outra conta'})`).join(', ')}`
                            : accVisual
                              ? `Conta: ${accVisual.email}`
                              : undefined;

                          return (
                            <div
                              key={evKey}
                              draggable={ev.entryType !== 'task' && !isBeingResized}
                              onDragStart={() => setDraggedEventKey(baseKey)}
                              data-testid={`calendar-event-chip-${ev.id}`}
                              title={conflictTooltip}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (Date.now() - justResizedAtRef.current < 250) return;
                                setSelectedEvent(ev);
                              }}
                              className={`group/card absolute z-10 rounded-lg px-2 py-1 text-white shadow-md cursor-pointer overflow-hidden hover:brightness-110 transition-all border ${
                                hasCrossConflict ? 'border-amber-300 ring-2 ring-amber-400/80' : 'border-white/20'
                              } ${isBeingResized ? 'ring-2 ring-white z-30' : ''} ${
                                isUntitledBusyEvent(ev) ? 'opacity-85' : ''
                              }`}
                              style={{
                                top: `${topPx}px`,
                                height: `${heightPx}px`,
                                left: `calc(${leftPct}% + 2px)`,
                                width: `calc(${widthPct}% - 4px)`,
                                backgroundColor: resolveEventDisplayColor(ev, accVisual),
                                borderLeftWidth: accVisual ? '4px' : undefined,
                                borderLeftColor: accVisual ? accVisual.color : undefined,
                              }}
                            >
                              <div className="flex items-center gap-1 text-[11px] font-semibold leading-tight truncate">
                                {hasCrossConflict && (
                                  <AlertTriangle size={11} className="shrink-0 text-amber-200" />
                                )}
                                {ev.entryType === 'focusTime' && <Headphones size={11} className="shrink-0" />}
                                {ev.entryType === 'outOfOffice' && <Plane size={11} className="shrink-0" />}
                                <span className="truncate">{formatEventDisplayTitle(ev, accVisual)}</span>
                              </div>
                              {heightPx >= 36 && (
                                <div className="flex items-center gap-1.5 text-[10px] opacity-95 truncate mt-0.5">
                                  <span className="tabular-nums shrink-0">
                                    {isBeingResized ? `${timeStr} - ${endTimeStr}` : timeStr}
                                  </span>
                                  {accVisual && ev.totalCols === 1 && heightPx >= 42 && !formatEventDisplayTitle(ev, accVisual).includes(accVisual.shortLabel) && (
                                    <span className="px-1.5 py-0 rounded bg-black/25 text-white/95 font-medium truncate">
                                      {accVisual.shortLabel}
                                    </span>
                                  )}
                                  {!accVisual && (ev.meetLink ? 'Google Meet' : ev.location || '')}
                                </div>
                              )}
                              {ev.entryType !== 'task' && (
                                <div
                                  title="Arraste para ajustar duração"
                                  onMouseDown={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    setResizingEvent({
                                      event: ev,
                                      baseKey,
                                      startY: e.clientY,
                                      origStartMs: ev.startDate.getTime(),
                                      origEndMs: ev.endDate.getTime(),
                                      previewEndMs: ev.endDate.getTime(),
                                    });
                                  }}
                                  className="absolute bottom-0 left-0 right-0 h-2 cursor-ns-resize opacity-0 group-hover/card:opacity-100 flex items-center justify-center bg-black/20"
                                >
                                  <span className="w-5 h-0.5 rounded-full bg-white/80" />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
              </div>
            </div>
          )}

          {/* VIEW 4: MONTH VIEW */}
          {viewMode === 'month' && (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className={`grid grid-cols-7 border-b ${borderSubtle} py-2 text-center text-xs font-semibold ${textMuted}`}>
                {WEEKDAY_SHORT.map((d) => (
                  <div key={d}>{d}</div>
                ))}
              </div>
              <div className="flex-1 grid grid-cols-7 grid-rows-6 overflow-hidden">
                {monthGridDays.map((cell, idx) => {
                  const isToday = isSameDay(cell.date, new Date());
                  const dayEvents = getFilteredEventsForDay(cell.date);

                  return (
                    <div
                      key={idx}
                      onClick={() => openCreateModal('event', cell.date, 9)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => handleDropEventOnSlot(cell.date)}
                      className={`border-r border-b ${borderSubtle} p-1 sm:p-1.5 flex flex-col overflow-hidden cursor-pointer ${
                        !cell.inMonth ? 'opacity-40' : ''
                      } ${hoverItem}`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span
                          className={`w-6 h-6 rounded-full text-xs font-semibold flex items-center justify-center ${
                            isToday ? 'bg-[#1A73E8] text-white' : ''
                          }`}
                        >
                          {cell.date.getDate()}
                        </span>
                        {dayEvents.length > 3 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCurrentDate(new Date(cell.date));
                              setViewMode('day');
                            }}
                            className="text-[10px] font-semibold text-[#1A73E8] hover:underline px-1"
                            title="Ver todos os eventos deste dia"
                          >
                            +{dayEvents.length - 3}
                          </button>
                        )}
                      </div>
                      <div className="space-y-1 overflow-hidden">
                        {dayEvents.slice(0, 3).map((ev) => {
                          const evKey = getCalendarEventKey(ev);
                          const accVisual = resolveEventAccountVisual(ev);
                          const conflicts = crossAccountConflictInfo.conflictsByKey.get(evKey) || [];
                          return (
                            <button
                              key={evKey}
                              draggable={ev.entryType !== 'task'}
                              onDragStart={() => setDraggedEventKey(getBaseEventKey(ev))}
                              title={
                                conflicts.length > 0
                                  ? `Conflito com ${conflicts.map((c) => c.accountEmail || c.title).join(', ')}`
                                  : accVisual?.email
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedEvent(ev);
                              }}
                              className={`w-full text-left px-1.5 py-0.5 rounded text-[11px] font-medium text-white truncate flex items-center gap-1 ${
                                conflicts.length > 0 ? 'ring-1 ring-amber-300' : ''
                              }`}
                              style={{
                                backgroundColor: resolveEventDisplayColor(ev, accVisual),
                                borderLeftWidth: accVisual ? '3px' : undefined,
                                borderLeftColor: accVisual?.color,
                              }}
                            >
                              {conflicts.length > 0 && <AlertTriangle size={10} className="shrink-0 text-amber-200" />}
                              <span className="truncate">{formatEventDisplayTitle(ev, accVisual)}</span>
                              {accVisual && !formatEventDisplayTitle(ev, accVisual).includes(accVisual.shortLabel) && (
                                <span className="ml-auto text-[9px] opacity-85 shrink-0 hidden sm:inline">
                                  {accVisual.shortLabel}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* VIEW 5: YEAR VIEW (12-Month Executive Overview) */}
          {viewMode === 'year' && (
            <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 max-w-6xl mx-auto">
                {MONTH_NAMES.map((mName, mIdx) => {
                  const year = currentDate.getFullYear();
                  const firstDow = new Date(year, mIdx, 1).getDay();
                  const numDays = new Date(year, mIdx + 1, 0).getDate();
                  const blanks = Array.from({ length: firstDow }, (_, i) => i);
                  const days = Array.from({ length: numDays }, (_, i) => i + 1);

                  return (
                    <div key={mName} className={`p-4 rounded-2xl border ${cardSurface}`}>
                      <h3 className="text-sm font-semibold mb-2 text-[#1A73E8]">{mName}</h3>
                      <div className="grid grid-cols-7 text-center text-[10px] opacity-60 mb-1">
                        {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => (
                          <span key={i}>{d}</span>
                        ))}
                      </div>
                      <div className="grid grid-cols-7 gap-y-1 text-center">
                        {blanks.map((b) => (
                          <span key={`b_${b}`} />
                        ))}
                        {days.map((dNum) => {
                          const dObj = new Date(year, mIdx, dNum);
                          const isToday = isSameDay(dObj, new Date());
                          const hasEv = yearEventDayKeys.has(`${mIdx}-${dNum}`);

                          return (
                            <button
                              key={dNum}
                              onClick={() => {
                                setCurrentDate(dObj);
                                setViewMode('day');
                              }}
                              className={`h-7 w-7 mx-auto rounded-full text-[11px] relative flex items-center justify-center ${
                                isToday
                                  ? 'bg-[#1A73E8] text-white font-bold'
                                  : hoverItem
                              }`}
                            >
                              {dNum}
                              {hasEv && !isToday && (
                                <span className="w-1 h-1 rounded-full bg-[#1A73E8] absolute bottom-0.5" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* VIEW 6: SCHEDULE / PROGRAMAÇÃO VIEW */}
          {viewMode === 'schedule' && (
            <div className="flex-1 overflow-y-auto custom-scrollbar p-3 sm:p-6">
              <div className="max-w-4xl mx-auto space-y-3 sm:space-y-4">
                {scheduleDays.map(({ date, items }) => {
                  const isToday = isSameDay(date, new Date());
                  return (
                    <div
                      key={date.toISOString()}
                      className={`rounded-2xl border ${cardSurface} p-3 sm:p-4 flex flex-col sm:flex-row gap-3 sm:gap-4`}
                    >
                      <div className="sm:w-36 shrink-0 flex items-center sm:items-start gap-3">
                        <div
                          className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold shrink-0 ${
                            isToday ? 'bg-[#1A73E8] text-white' : 'bg-blue-500/15 text-blue-400'
                          }`}
                        >
                          {date.getDate()}
                        </div>
                        <div>
                          <div className="text-xs font-semibold">
                            {WEEKDAY_SHORT[date.getDay()]}
                          </div>
                          <div className={`text-xs ${textMuted}`}>
                            {MONTH_NAMES[date.getMonth()].slice(0, 3)}, {date.getFullYear()}
                          </div>
                        </div>
                      </div>

                      <div className="flex-1 space-y-2 min-w-0">
                        {items.length === 0 ? (
                          <div className={`text-xs italic ${textMuted} py-2`}>
                            Nenhum compromisso agendado para hoje.
                          </div>
                        ) : (
                          items.map((ev) => {
                            const s = new Date(ev.start);
                            const e = new Date(ev.end);
                            const timeLabel = ev.isAllDay
                              ? 'Dia inteiro'
                              : `${String(s.getHours()).padStart(2, '0')}:${String(s.getMinutes()).padStart(
                                  2,
                                  '0'
                                )} – ${String(e.getHours()).padStart(2, '0')}:${String(
                                  e.getMinutes()
                                ).padStart(2, '0')}`;

                            const evKey = getCalendarEventKey(ev);
                            const accVisual = resolveEventAccountVisual(ev);
                            const conflicts = crossAccountConflictInfo.conflictsByKey.get(evKey) || [];
                            return (
                              <div
                                key={evKey}
                                onClick={() => setSelectedEvent(ev)}
                                className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 p-2.5 rounded-xl border ${
                                  conflicts.length > 0 ? 'border-amber-400/70 bg-amber-500/5' : borderSubtle
                                } ${hoverItem} cursor-pointer transition-all`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <span
                                    className="w-3 h-3 rounded-full shrink-0"
                                    style={{ backgroundColor: resolveEventDisplayColor(ev, accVisual) }}
                                  />
                                  <span className={`text-xs font-mono shrink-0 ${textMuted}`}>
                                    {timeLabel}
                                  </span>
                                  <span className="text-sm font-medium truncate">{formatEventDisplayTitle(ev, accVisual)}</span>
                                  {accVisual && (
                                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${borderSubtle}`}>
                                      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: accVisual.color }} />
                                      <span>{accVisual.email}</span>
                                    </span>
                                  )}
                                  {conflicts.length > 0 && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-500 text-[10px] font-semibold shrink-0">
                                      <AlertTriangle size={10} /> Conflito entre contas
                                    </span>
                                  )}
                                </div>
                                {ev.meetLink && (
                                  <span className="px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-400 text-[11px] font-medium shrink-0">
                                    Google Meet
                                  </span>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* UNDO DELETE EVENT FLOATING BANNER */}
          {undoDeletedEvent && (
            <div
              data-testid="calendar-undo-delete-banner"
              className={`absolute bottom-5 left-4 right-4 sm:right-auto z-40 px-4 py-2.5 rounded-2xl border ${cardSurface} shadow-2xl flex items-center justify-between gap-4`}
            >
              <span className="text-xs font-medium truncate">
                Evento "{undoDeletedEvent.title}" excluído.
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="calendar-undo-delete-btn"
                  onClick={handleUndoDeleteEvent}
                  className="px-3 py-1 rounded-lg bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <RotateCcw size={12} />
                  Desfazer
                </button>
                <button
                  type="button"
                  onClick={() => setUndoDeletedEvent(null)}
                  className={`p-1 rounded-full ${hoverItem}`}
                  aria-label="Dispensar"
                >
                  <X size={13} />
                </button>
              </div>
            </div>
          )}

          {/* EVENT DETAILS POPOVER / DRAWER */}
          {selectedEvent && (() => {
            const selfEmail = data?.user?.email || '';
            const selfName = data?.user?.name || 'Você';
            const selfRsvp = selectedEvent.guests?.find((g) => (selfEmail ? g.email === selfEmail : g.name === selfName))?.responseStatus;
            return (
            <div
              onClick={() => setSelectedEvent(null)}
              className="absolute inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
            >
              <div
                data-testid="calendar-event-detail-popover"
                onClick={(e) => e.stopPropagation()}
                className={`w-full max-w-md rounded-3xl border ${cardSurface} shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 max-h-full flex flex-col`}
              >
                {/* Top Color Header */}
                <div
                  className="px-5 py-4 text-white flex items-start justify-between gap-3 shrink-0"
                  style={{
                    backgroundColor: resolveEventDisplayColor(
                      selectedEvent,
                      resolveEventAccountVisual(selectedEvent),
                    ),
                  }}
                >
                  <div className="min-w-0">
                    <span className="inline-block px-2 py-0.5 rounded-full bg-black/20 text-[11px] font-semibold mb-1">
                      {ENTRY_TYPE_META[selectedEvent.entryType || 'event'].badge}
                    </span>
                    <h3 className="text-lg font-bold leading-snug break-words">{selectedEvent.title}</h3>
                    <p className="text-xs opacity-90 mt-0.5">
                      {new Date(selectedEvent.start).toLocaleDateString('pt-BR', {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'long',
                      })}{' '}
                      ·{' '}
                      {selectedEvent.isAllDay
                        ? 'Dia inteiro'
                        : `${new Date(selectedEvent.start).toLocaleTimeString('pt-BR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })} – ${new Date(selectedEvent.end).toLocaleTimeString('pt-BR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}`}
                    </p>
                    {selectedEvent.accountEmail && (
                      <p className="text-[11px] opacity-90 mt-1">
                        Conta: {selectedEvent.accountEmail}
                      </p>
                    )}
                    {selectedEvent.alsoInAccounts && selectedEvent.alsoInAccounts.length > 0 && (
                      <p className="text-[11px] opacity-90 mt-0.5">
                        Também em: {selectedEvent.alsoInAccounts.join(', ')}
                      </p>
                    )}
                    {selectedEvent.mirroredInAccounts && selectedEvent.mirroredInAccounts.length > 0 && (
                      <p className="text-[11px] opacity-90 mt-0.5 inline-flex items-center gap-1" data-testid="event-mirrored-badge">
                        <Lock size={11} className="shrink-0" />
                        <span>Bloqueado em: {selectedEvent.mirroredInAccounts.join(', ')}</span>
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {selectedEvent.entryType !== 'task' && (
                      <>
                        <button
                          data-testid="event-detail-edit-btn"
                          onClick={() => openEditModal(selectedEvent)}
                          className="p-1.5 rounded-full hover:bg-white/20 transition-colors"
                          title="Editar evento"
                        >
                          <Edit2 size={15} />
                        </button>
                        <button
                          onClick={() => handleDuplicateEvent(selectedEvent)}
                          className="p-1.5 rounded-full hover:bg-white/20 transition-colors"
                          title="Duplicar evento"
                        >
                          <Copy size={15} />
                        </button>
                      </>
                    )}
                    <button
                      data-testid="event-detail-delete-btn"
                      onClick={() => handleDeleteEvent(selectedEvent)}
                      className="p-1.5 rounded-full hover:bg-white/20 transition-colors"
                      title="Excluir"
                    >
                      <Trash2 size={15} />
                    </button>
                    <button
                      onClick={() => setSelectedEvent(null)}
                      className="p-1.5 rounded-full hover:bg-white/20 transition-colors"
                      title="Fechar"
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>

                {/* Details Body */}
                <div className="p-5 space-y-4 text-xs overflow-y-auto custom-scrollbar">
                  {(() => {
                    const detailConflicts =
                      crossAccountConflictInfo.conflictsByKey.get(getCalendarEventKey(selectedEvent)) || [];
                    if (detailConflicts.length === 0 || selectedEvent.entryType === 'task') return null;
                    return (
                      <div
                        data-testid="event-detail-conflict-box"
                        className={`p-3 rounded-2xl border space-y-2 ${
                          isDarkMode
                            ? 'border-amber-500/40 bg-amber-500/10 text-amber-100'
                            : 'border-amber-300 bg-amber-50 text-amber-950'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <AlertTriangle size={14} className="text-amber-500 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <div className="font-semibold">Conflito entre contas</div>
                            <div className="text-[11px] opacity-85 truncate">
                              {detailConflicts.map((c) => `${c.title} (${c.accountEmail || 'outra conta'})`).join(', ')}
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            data-testid="event-resolve-conflict-next-free-btn"
                            onClick={() => void handleMoveEventToNextFreeSlot(selectedEvent)}
                            className="px-3 py-1.5 rounded-full bg-[#1A73E8] hover:bg-[#1557B0] text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Mover para próximo horário livre
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedEvent(detailConflicts[0])}
                            className={`px-3 py-1.5 rounded-full border ${borderSubtle} ${hoverItem} text-[11px] font-medium cursor-pointer`}
                          >
                            Ver conflito
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Metadata Badges (Recurrence, Notification, Busy/Free) */}
                  {(selectedEvent.recurrenceRule && selectedEvent.recurrenceRule !== 'none') ||
                  selectedEvent.notificationMinutes ||
                  selectedEvent.busyStatus ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {selectedEvent.recurrenceRule && selectedEvent.recurrenceRule !== 'none' && (
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border ${borderSubtle} text-[11px]`}>
                          <Repeat size={11} className="text-blue-400" />
                          {RECURRENCE_LABELS[selectedEvent.recurrenceRule]}
                          {selectedEvent.recurrenceUntil ? ` · até ${selectedEvent.recurrenceUntil}` : ''}
                        </span>
                      )}
                      {selectedEvent.notificationMinutes && (
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border ${borderSubtle} text-[11px]`}>
                          <Bell size={11} className="text-amber-400" />
                          {selectedEvent.notificationMinutes} min antes
                        </span>
                      )}
                      {selectedEvent.busyStatus && (
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border ${borderSubtle} text-[11px]`}>
                          <Clock size={11} className={selectedEvent.busyStatus === 'free' ? 'text-emerald-400' : 'text-purple-400'} />
                          {selectedEvent.busyStatus === 'free' ? 'Disponível' : 'Ocupado'}
                        </span>
                      )}
                    </div>
                  ) : null}

                  {/* Primary RSVP Bar placed above fold */}
                  {selectedEvent.entryType !== 'task' && (
                    <div className={`pb-3 border-b ${borderSubtle} flex flex-wrap items-center justify-between gap-2`}>
                      <span className={textMuted}>Você vai participar?</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          data-testid="rsvp-yes-btn"
                          aria-pressed={selfRsvp === 'accepted'}
                          onClick={() => handleRSVP(selectedEvent, 'accepted')}
                          className={`px-3.5 min-h-[28px] rounded-full border font-semibold ${
                            selfRsvp === 'accepted'
                              ? 'bg-[#0F9D58] border-[#0F9D58] text-white shadow-sm'
                              : isDarkMode
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                              : 'border-emerald-600/30 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          }`}
                        >
                          Sim
                        </button>
                        <button
                          data-testid="rsvp-no-btn"
                          aria-pressed={selfRsvp === 'declined'}
                          onClick={() => handleRSVP(selectedEvent, 'declined')}
                          className={`px-3.5 min-h-[28px] rounded-full border font-semibold ${
                            selfRsvp === 'declined'
                              ? 'bg-[#D93025] border-[#D93025] text-white shadow-sm'
                              : isDarkMode
                              ? 'border-red-500/40 bg-red-500/15 text-red-300 hover:bg-red-500/25'
                              : 'border-red-600/30 bg-red-50 text-red-800 hover:bg-red-100'
                          }`}
                        >
                          Não
                        </button>
                        <button
                          data-testid="rsvp-maybe-btn"
                          aria-pressed={selfRsvp === 'tentative'}
                          onClick={() => handleRSVP(selectedEvent, 'tentative')}
                          className={`px-3.5 min-h-[28px] rounded-full border font-semibold ${
                            selfRsvp === 'tentative'
                              ? 'bg-[#E37400] border-[#E37400] text-white shadow-sm'
                              : isDarkMode
                              ? 'border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                              : 'border-amber-600/35 bg-amber-50 text-amber-900 hover:bg-amber-100'
                          }`}
                        >
                          Talvez
                        </button>
                      </div>
                    </div>
                  )}

                  {selectedEvent.description && (
                    <div className="flex items-start gap-3">
                      <AlignLeft size={15} className={`mt-0.5 shrink-0 ${textMuted}`} />
                      <p className="leading-relaxed">{selectedEvent.description}</p>
                    </div>
                  )}

                  {selectedEvent.location && (
                    <div className="flex items-center gap-3">
                      <MapPin size={15} className={`shrink-0 ${textMuted}`} />
                      <span>{selectedEvent.location}</span>
                    </div>
                  )}

                  {/* Drive Attachments */}
                  {selectedEvent.attachments && selectedEvent.attachments.length > 0 && (
                    <div className="space-y-1.5" data-testid="event-detail-attachments">
                      <div className="flex items-center gap-1.5">
                        <Paperclip size={13} className={textMuted} />
                        <span className={`font-semibold text-[11px] ${textMuted}`}>
                          Anexos ({selectedEvent.attachments.length})
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedEvent.attachments.map((att) => (
                          <button
                            key={att.id}
                            type="button"
                            onClick={() => {
                              const lowerType = (att.type || '').toLowerCase();
                              const targetApp =
                                lowerType.includes('sheet') || lowerType.includes('spreadsheet')
                                  ? 'sheets'
                                  : lowerType.includes('slide') || lowerType.includes('presentation')
                                  ? 'slides'
                                  : lowerType.includes('doc') || lowerType.includes('document')
                                  ? 'docs'
                                  : 'drive';
                              setSelectedEvent(null);
                              onOpenApp?.(targetApp, { id: att.id, name: att.name });
                            }}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border ${borderSubtle} ${hoverItem} text-[11px] font-medium max-w-full`}
                          >
                            <FileText size={12} className="text-[#1A73E8] shrink-0" />
                            <span className="truncate">{att.name}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Google Meet CTA */}
                  {selectedEvent.meetLink && (
                    <div className={`p-3 rounded-2xl border ${borderSubtle} flex flex-col sm:flex-row sm:items-center justify-between gap-2.5`}>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-blue-500/15 text-blue-400 flex items-center justify-center shrink-0">
                          <Video size={16} />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold">Entrar com o Google Meet</div>
                          <div className={`text-[11px] truncate ${textMuted}`}>{selectedEvent.meetLink}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedEvent(null);
                            onOpenApp?.('meet', { roomCode: selectedEvent.meetLink });
                          }}
                          className={`px-3 py-1.5 rounded-xl border ${borderSubtle} font-medium text-xs hover:bg-black/5 dark:hover:bg-white/10 shrink-0`}
                        >
                          Sala interna
                        </button>
                        {buildOfficialMeetUrl(selectedEvent.meetLink) && (
                          <a
                            href={buildOfficialMeetUrl(selectedEvent.meetLink) || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1.5 rounded-xl bg-[#1A73E8] text-white font-semibold text-xs hover:bg-[#1557B0] inline-flex items-center gap-1.5 shrink-0"
                          >
                            Google Meet <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Guests list */}
                  {selectedEvent.guests && selectedEvent.guests.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`font-semibold text-[11px] ${textMuted}`}>
                          {selectedEvent.guests.length}{' '}
                          {selectedEvent.guests.length === 1 ? 'convidado' : 'convidados'}
                        </span>
                        <button
                          onClick={() => {
                            const emails = selectedEvent.guests?.map((g) => g.email).join(', ');
                            setSelectedEvent(null);
                            onOpenApp?.('mail', {
                              composeTo: emails,
                              composeSubject: `Pauta: ${selectedEvent.title}`,
                            });
                          }}
                          className="flex items-center gap-1 text-[#1A73E8] hover:underline text-[11px] font-medium"
                        >
                          <Mail size={12} /> Enviar e-mail aos convidados
                        </button>
                      </div>
                      <div className="space-y-1.5 max-h-32 overflow-y-auto custom-scrollbar">
                        {selectedEvent.guests.map((g, idx) => (
                          <div key={idx} className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="w-6 h-6 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                                {(g.name || g.email)[0].toUpperCase()}
                              </div>
                              <span className="truncate">{g.name || g.email}</span>
                            </div>
                            <span
                              className={`text-[10px] px-2 py-0.5 rounded-full shrink-0 ${
                                g.responseStatus === 'accepted'
                                  ? 'bg-emerald-500/20 text-emerald-400'
                                  : g.responseStatus === 'declined'
                                  ? 'bg-red-500/20 text-red-400'
                                  : 'bg-amber-500/20 text-amber-400'
                              }`}
                            >
                              {g.responseStatus === 'accepted'
                                ? 'Confirmado'
                                : g.responseStatus === 'declined'
                                ? 'Recusou'
                                : 'Pendente'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Quick Actions: Meeting Notes in Google Docs & Quick Reschedule */}
                  {selectedEvent.entryType === 'task' ? (
                    <button
                      onClick={() => handleToggleCalendarTaskComplete(selectedEvent)}
                      className="w-full py-2.5 rounded-xl bg-[#1A73E8] text-white font-semibold flex items-center justify-center gap-2"
                    >
                      <CheckCircle2 size={15} />
                      Alternar conclusão no Google Tarefas
                    </button>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          data-testid="create-meeting-notes-btn"
                          onClick={() => handleCreateMeetingNotesDoc(selectedEvent)}
                          className={`flex-1 py-2 px-3 rounded-xl border ${borderSubtle} ${hoverItem} flex items-center justify-center gap-1.5 font-medium min-w-[160px]`}
                        >
                          <FileText size={14} className="text-blue-400" />
                          Criar ata no Google Docs
                        </button>
                        <button
                          onClick={() => handleQuickReschedule(selectedEvent, 'plus30m')}
                          className={`py-2 px-2.5 rounded-xl border ${borderSubtle} ${hoverItem} font-medium`}
                        >
                          +30 min
                        </button>
                        <button
                          onClick={() => handleQuickReschedule(selectedEvent, 'tomorrow')}
                          className={`py-2 px-2.5 rounded-xl border ${borderSubtle} ${hoverItem} font-medium`}
                        >
                          Amanhã
                        </button>
                      </div>

                      {/* Multi-account Busy Hold & Mirror */}
                      {effectiveAccounts.length >= 2 && (
                        <div className={`p-2.5 rounded-xl border ${borderSubtle} flex flex-wrap items-center justify-between gap-2`}>
                          <button
                            type="button"
                            data-testid="calendar-mirror-busy-btn"
                            onClick={async () => {
                              const res = await bridge.mirrorBusyHoldAcrossAccounts(selectedEvent, effectiveAccounts);
                              if (res.created.length > 0) {
                                const merged = [...res.created, ...events];
                                await syncEventsEverywhere(merged);
                                showToast?.(
                                  `Horário bloqueado em ${
                                    res.created.length === 1 ? '1 outra conta' : `${res.created.length} outras contas`
                                  } sem expor detalhes.`
                                );
                              } else {
                                showToast?.('Este horário já está bloqueado nas outras contas.');
                              }
                            }}
                            className={`px-3 py-1.5 rounded-lg border ${borderSubtle} ${hoverItem} text-xs font-medium inline-flex items-center gap-1.5`}
                          >
                            <Lock size={13} className="text-amber-500" />
                            <span>Bloquear nas outras contas</span>
                          </button>

                          {(() => {
                            const srcAcc = normalizeAccountId(selectedEvent.accountId || selectedEvent.accountEmail || '');
                            const otherAccounts = effectiveAccounts.filter((a) => normalizeAccountId(a.id || a.email) !== srcAcc);
                            if (otherAccounts.length === 0) return null;
                            const chosenTarget =
                              otherAccounts.some((a) => a.id === copyTargetAccountId)
                                ? copyTargetAccountId
                                : otherAccounts[0].id;
                            return (
                              <div className="flex items-center gap-1.5">
                                <MinimalSelect
                                  ariaLabel="Conta destino para copiar evento"
                                  value={chosenTarget}
                                  onChange={(val) => setCopyTargetAccountId(val)}
                                  isDarkMode={isDarkMode}
                                  compact
                                  className="min-w-[165px]"
                                  options={otherAccounts.map((acc) => ({
                                    value: acc.id,
                                    label: acc.email,
                                  }))}
                                />
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const res = await bridge.copyEventToAccount(selectedEvent, chosenTarget);
                                    if (res.success && res.event) {
                                      await syncEventsEverywhere([res.event, ...events]);
                                      showToast?.(`Compromisso espelhado para ${chosenTarget}.`);
                                    }
                                  }}
                                  className={`px-2.5 py-1.5 rounded-lg border ${borderSubtle} ${hoverItem} text-[11px] font-medium inline-flex items-center gap-1`}
                                >
                                  <Copy size={12} />
                                  <span>Copiar</span>
                                </button>
                              </div>
                            );
                          })()}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
            );
          })()}

          {/* CREATE / EDIT FULL MODAL */}
          {showEventModal && (
            <div
              onClick={() => setShowEventModal(false)}
              className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4"
            >
              <div
                data-testid="calendar-event-modal"
                onClick={(e) => e.stopPropagation()}
                className={`w-full max-w-xl rounded-3xl border ${cardSurface} shadow-2xl overflow-hidden flex flex-col max-h-full`}
              >
                {/* Modal Header */}
                <div className={`px-4 sm:px-6 py-3.5 border-b ${borderSubtle} flex items-center justify-between gap-2`}>
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0">
                    {(Object.keys(ENTRY_TYPE_META) as CalendarEntryType[]).map((tKey) => (
                      <button
                        key={tKey}
                        type="button"
                        data-testid={`modal-type-${tKey}`}
                        onClick={() => {
                          setEntryType(tKey);
                          setEvColor(ENTRY_TYPE_META[tKey].defaultColor);
                        }}
                        className={`px-2.5 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all ${
                          entryType === tKey
                            ? 'bg-[#1A73E8] text-white shadow-sm'
                            : `${textMuted} ${hoverItem}`
                        }`}
                      >
                        {ENTRY_TYPE_META[tKey].icon}
                        <span>{ENTRY_TYPE_META[tKey].label}</span>
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={() => setShowEventModal(false)}
                    className={`p-1.5 rounded-full shrink-0 ${hoverItem}`}
                    aria-label="Fechar modal"
                  >
                    <X size={18} />
                  </button>
                </div>

                {/* Modal Sub-tabs: Detalhes do evento | Encontrar um horário */}
                <div className={`px-6 border-b ${borderSubtle} flex items-center gap-6 text-xs font-semibold`}>
                  <button
                    type="button"
                    onClick={() => setModalTab('details')}
                    className={`py-2.5 border-b-2 transition-colors ${
                      modalTab === 'details'
                        ? 'border-[#1A73E8] text-[#1A73E8]'
                        : `border-transparent ${textMuted}`
                    }`}
                  >
                    Detalhes do registro
                  </button>
                  <button
                    type="button"
                    data-testid="modal-tab-find-time"
                    onClick={() => setModalTab('findTime')}
                    className={`py-2.5 border-b-2 flex items-center gap-1.5 transition-colors ${
                      modalTab === 'findTime'
                        ? 'border-[#1A73E8] text-[#1A73E8]'
                        : `border-transparent ${textMuted}`
                    }`}
                  >
                    <Clock size={13} />
                    Encontrar um horário
                  </button>
                </div>

                {/* Modal Content */}
                <div className="p-6 overflow-y-auto custom-scrollbar space-y-4 text-xs flex-1">
                  {modalTab === 'details' ? (
                    <>
                      <input
                        data-testid="event-title-input"
                        type="text"
                        value={evTitle}
                        onChange={(e) => setEvTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && evTitle.trim()) {
                            e.preventDefault();
                            handleSaveEvent();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setShowEventModal(false);
                          }
                        }}
                        placeholder={`Adicionar título (${ENTRY_TYPE_META[entryType].label})`}
                        className={`w-full text-lg font-semibold pb-2 border-b ${borderSubtle} bg-transparent outline-none focus:border-[#1A73E8]`}
                        autoFocus
                      />

                      {entryType !== 'task' && calendars.length > 1 && (
                        <div className="flex flex-wrap items-center gap-1.5" data-testid="modal-account-picker-pills">
                          <span className={`text-[11px] font-medium ${textMuted}`}>Conta destino:</span>
                          {calendars
                            .filter((c) => c.id !== 'tasks' && !isSystemSharedCalendarId(c.rawCalendarId || c.id))
                            .filter((c) => c.rawCalendarId === 'primary' || c.id === 'primary' || c.id === evCalendarId)
                            .slice(0, 5)
                            .map((cal) => {
                              const accVis = resolveEventAccountVisual({
                                accountId: cal.accountId,
                                accountEmail: cal.accountEmail,
                                calendarId: cal.id,
                                accountColor: cal.accountColor || cal.color,
                              });
                              const chipColor = accVis?.color || cal.color || '#1A73E8';
                              const active = evCalendarId === cal.id;
                              return (
                                <button
                                  key={cal.id}
                                  type="button"
                                  onClick={() => {
                                    setEvCalendarId(cal.id);
                                    if (colorByAccount) setEvColor(chipColor);
                                  }}
                                  style={
                                    active
                                      ? { backgroundColor: `${chipColor}22`, borderColor: chipColor, color: isDarkMode ? '#fff' : chipColor }
                                      : undefined
                                  }
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border cursor-pointer transition-colors ${
                                    active
                                      ? ''
                                      : `${borderSubtle} ${hoverItem} ${textMuted}`
                                  }`}
                                >
                                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: chipColor }} />
                                  <span className="truncate max-w-[130px]">
                                    {cal.accountEmail
                                      ? formatUnifiedAccountPillLabel(cal.accountEmail, allAccountEmails)
                                      : cal.name}
                                  </span>
                                </button>
                              );
                            })}
                        </div>
                      )}

                      {/* Date & Time Row (with Multi-day End Date) */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className={`block text-[11px] mb-1 ${textMuted}`}>Data de início</label>
                          <CustomDatePickerField
                            testId="event-date-input"
                            ariaLabel="Data de início"
                            value={evDate}
                            isDarkMode={isDarkMode}
                            onChange={(nextStart) => {
                              setEvDate(nextStart);
                              if (!evEndDate || evEndDate < nextStart) setEvEndDate(nextStart);
                            }}
                          />
                        </div>
                        <div>
                          <label className={`block text-[11px] mb-1 ${textMuted}`}>Data de término</label>
                          <CustomDatePickerField
                            testId="event-end-date-input"
                            ariaLabel="Data de término"
                            min={evDate || undefined}
                            value={evEndDate || evDate}
                            isDarkMode={isDarkMode}
                            alignRight
                            onChange={setEvEndDate}
                          />
                        </div>
                        {!evIsAllDay && (
                          <>
                            <div>
                              <label className={`block text-[11px] mb-1 ${textMuted}`}>Hora de início</label>
                              <CustomTimePickerField
                                testId="event-start-time-input"
                                ariaLabel="Hora de início"
                                value={evStartTime}
                                isDarkMode={isDarkMode}
                                onChange={setEvStartTime}
                              />
                            </div>
                            <div>
                              <label className={`block text-[11px] mb-1 ${textMuted}`}>Hora de término</label>
                              <CustomTimePickerField
                                testId="event-end-time-input"
                                ariaLabel="Hora de término"
                                value={evEndTime}
                                isDarkMode={isDarkMode}
                                onChange={setEvEndTime}
                              />
                            </div>
                          </>
                        )}
                        {!evIsAllDay && (
                          <div className="sm:col-span-2 flex flex-wrap items-center gap-1.5">
                            <span className={`text-[11px] ${textMuted}`}>Duração rápida:</span>
                            {[
                              { label: '30m', mins: 30 },
                              { label: '1h', mins: 60 },
                              { label: '1h30', mins: 90 },
                              { label: '2h', mins: 120 },
                            ].map((opt) => (
                              <button
                                key={opt.mins}
                                type="button"
                                onClick={() => {
                                  const [sh, sm] = evStartTime.split(':').map(Number);
                                  const baseMins = (Number.isFinite(sh) ? sh : 9) * 60 + (Number.isFinite(sm) ? sm : 0);
                                  const endTotal = Math.min(23 * 60 + 55, baseMins + opt.mins);
                                  const eh = Math.floor(endTotal / 60);
                                  const em = endTotal % 60;
                                  setEvEndTime(`${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}`);
                                }}
                                className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border cursor-pointer transition-colors ${
                                  modalDurationMins === opt.mins
                                    ? 'bg-[#1A73E8] border-[#1A73E8] text-white'
                                    : `${borderSubtle} ${hoverItem}`
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {freeSlotsAcrossAccounts.length > 0 && (
                        <div data-testid="calendar-free-slots-bar" className="flex flex-wrap items-center gap-1.5">
                          <span className={`text-[11px] font-medium ${textMuted}`}>
                            Livres em todas as contas:
                          </span>
                          {freeSlotsAcrossAccounts.map((slot) => (
                            <button
                              key={`${slot.dateStr}_${slot.startTime}`}
                              type="button"
                              onClick={() => {
                                setEvDate(slot.dateStr);
                                setEvEndDate(slot.dateStr);
                                setEvStartTime(slot.startTime);
                                setEvEndTime(slot.endTime);
                              }}
                              className={`px-2 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
                                isDarkMode
                                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                                  : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              }`}
                            >
                              {slot.label}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Real-time Conflict Warning */}
                      {modalConflicts.length > 0 && (
                        <div
                          data-testid="calendar-conflict-warning"
                          className={`p-3 rounded-2xl border flex flex-wrap items-center justify-between gap-2 ${
                            isDarkMode
                              ? 'border-amber-500/40 bg-amber-500/10'
                              : 'border-amber-400/80 bg-amber-50'
                          }`}
                        >
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            <AlertTriangle
                              size={15}
                              className={`shrink-0 mt-0.5 ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}
                            />
                            <div className="min-w-0">
                              <div className={`font-semibold ${isDarkMode ? 'text-amber-300' : 'text-amber-900'}`}>
                                Conflito com{' '}
                                {modalConflicts.length === 1
                                  ? '1 compromisso'
                                  : `${modalConflicts.length} compromissos`}
                              </div>
                              <div className={`text-[11px] truncate ${isDarkMode ? 'text-amber-100/80' : 'text-amber-800'}`}>
                                {modalConflicts
                                  .slice(0, 2)
                                  .map((c) => (c.accountEmail ? `${c.accountEmail}: ${c.title}` : c.title))
                                  .join(' · ')}
                                {modalConflicts.some((c) => c.autoDeclineMeetings)
                                  ? ' (Recusa automática ativa)'
                                  : ''}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            data-testid="conflict-find-time-btn"
                            onClick={() => setModalTab('findTime')}
                            className={`px-2.5 py-1 rounded-lg font-semibold text-[11px] shrink-0 transition-colors ${
                              isDarkMode
                                ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-200'
                                : 'bg-amber-200/90 hover:bg-amber-300 text-amber-950'
                            }`}
                          >
                            Ver horários livres
                          </button>
                        </div>
                      )}

                      {/* All-day & Recurrence */}
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            data-testid="event-allday-checkbox"
                            type="checkbox"
                            checked={evIsAllDay}
                            onChange={(e) => setEvIsAllDay(e.target.checked)}
                            className="rounded"
                          />
                          <span>Dia inteiro</span>
                        </label>

                        <div className="flex items-center gap-2">
                          <Repeat size={14} className={textMuted} />
                          <MinimalSelect
                            testId="event-recurrence-select"
                            ariaLabel="Repetição do evento"
                            value={evRecurrence}
                            onChange={(val) => setEvRecurrence(val as CalendarRecurrenceRule)}
                            isDarkMode={isDarkMode}
                            compact
                            className="min-w-[200px]"
                            options={[
                              { value: 'none', label: 'Não se repete' },
                              { value: 'daily', label: 'Todos os dias' },
                              { value: 'weekdays', label: 'Todos os dias úteis (Seg–Sex)' },
                              { value: 'weekly', label: 'Semanalmente' },
                              { value: 'biweekly', label: 'Quinzenalmente (2 semanas)' },
                              { value: 'monthly', label: 'Mensalmente' },
                              { value: 'yearly', label: 'Anualmente' },
                            ]}
                          />
                        </div>

                        {evRecurrence !== 'none' && (
                          <div className="flex items-center gap-1.5">
                            <span className={`text-[11px] ${textMuted}`}>Até</span>
                            <CustomDatePickerField
                              testId="event-recurrence-until-input"
                              ariaLabel="Repetir até"
                              min={evDate || undefined}
                              value={evRecurrenceUntil}
                              onChange={setEvRecurrenceUntil}
                              isDarkMode={isDarkMode}
                              compact
                              clearable
                              placeholder="Sem limite"
                            />
                          </div>
                        )}
                      </div>

                      {/* Focus Time / Out of Office Auto-Decline toggle */}
                      {(entryType === 'focusTime' || entryType === 'outOfOffice') && (
                        <label
                          className={`flex items-center gap-2.5 p-3 rounded-xl border ${borderSubtle} cursor-pointer`}
                        >
                          <input
                            type="checkbox"
                            checked={evAutoDecline}
                            onChange={(e) => setEvAutoDecline(e.target.checked)}
                          />
                          <span>Recusar automaticamente convites de reuniões conflitantes</span>
                        </label>
                      )}

                      {/* Google Meet Video Conferencing */}
                      {entryType === 'event' && (
                        <div className="flex items-center justify-between">
                          {evMeetLink ? (
                            <div className="flex items-center gap-2 text-blue-400 font-medium">
                              <Video size={15} />
                              <span>Videoconferência do Google Meet adicionada ({evMeetLink})</span>
                              <button
                                type="button"
                                onClick={() => setEvMeetLink('')}
                                className="text-red-400 hover:underline ml-2"
                              >
                                Remover
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              data-testid="add-google-meet-btn"
                              disabled={creatingMeetSpace}
                              onClick={handleCreateMeetSpace}
                              className={`px-3.5 py-2 rounded-xl font-medium flex items-center gap-2 transition-colors disabled:opacity-60 ${
                                isDarkMode
                                  ? 'bg-blue-500/15 text-blue-300 hover:bg-blue-500/25'
                                  : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200'
                              }`}
                            >
                              <Video size={15} />
                              {creatingMeetSpace
                                ? 'Criando sala no Google Meet...'
                                : 'Adicionar videoconferência do Google Meet'}
                            </button>
                          )}
                        </div>
                      )}

                      {/* Guests Input */}
                      {entryType === 'event' && (
                        <div className="space-y-2">
                          <label className={`block text-[11px] ${textMuted}`}>Convidados</label>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={guestSearch}
                              onChange={(e) => setGuestSearch(e.target.value)}
                              placeholder="Adicionar convidados por nome ou e-mail..."
                              className={`flex-1 px-3 py-2 rounded-xl border ${borderSubtle} bg-transparent outline-none`}
                            />
                            {guestSearch.includes('@') && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEvGuests((prev) => [
                                    ...prev,
                                    { email: guestSearch.trim(), name: guestSearch.trim().split('@')[0], responseStatus: 'needsAction' },
                                  ]);
                                  setGuestSearch('');
                                }}
                                className="px-3 py-2 rounded-xl bg-[#1A73E8] text-white font-medium"
                              >
                                Convidar
                              </button>
                            )}
                          </div>
                          {guestResults.length > 0 && (
                            <div className={`rounded-xl border ${cardSurface} p-1 flex flex-wrap gap-1`}>
                              {guestResults.map((c) => (
                                <button
                                  key={c.email}
                                  type="button"
                                  onClick={() => {
                                    if (!evGuests.some((g) => g.email === c.email)) {
                                      setEvGuests((prev) => [
                                        ...prev,
                                        { name: c.name, email: c.email, avatar: c.avatar, responseStatus: 'accepted' },
                                      ]);
                                    }
                                    setGuestSearch('');
                                    setGuestResults([]);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-blue-500/15 text-blue-400 text-xs font-medium"
                                >
                                  + {c.name} ({c.email})
                                </button>
                              ))}
                            </div>
                          )}
                          {evGuests.length > 0 && (
                            <div className="space-y-2">
                              <div className="flex flex-wrap gap-1.5">
                                {evGuests.map((g) => (
                                  <span
                                    key={g.email}
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border ${borderSubtle}`}
                                  >
                                    <span>{g.name || g.email}</span>
                                    <button
                                      type="button"
                                      onClick={() => setEvGuests((prev) => prev.filter((x) => x.email !== g.email))}
                                    >
                                      <X size={12} />
                                    </button>
                                  </span>
                                ))}
                              </div>
                              <div className={`flex flex-wrap gap-3 text-[11px] ${textMuted}`}>
                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(evGuestPermissions.canInviteOthers)}
                                    onChange={(e) =>
                                      setEvGuestPermissions((p) => ({ ...p, canInviteOthers: e.target.checked }))
                                    }
                                    className="rounded"
                                  />
                                  <span>Convidar outras pessoas</span>
                                </label>
                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(evGuestPermissions.canSeeOtherGuests)}
                                    onChange={(e) =>
                                      setEvGuestPermissions((p) => ({ ...p, canSeeOtherGuests: e.target.checked }))
                                    }
                                    className="rounded"
                                  />
                                  <span>Ver lista de convidados</span>
                                </label>
                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(evGuestPermissions.canModify)}
                                    onChange={(e) =>
                                      setEvGuestPermissions((p) => ({ ...p, canModify: e.target.checked }))
                                    }
                                    className="rounded"
                                  />
                                  <span>Editar evento</span>
                                </label>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <span className={`text-[11px] ${textMuted}`}>Notificar convidados:</span>
                                <MinimalSelect
                                  ariaLabel="Notificar convidados por e-mail"
                                  value={evSendUpdates}
                                  onChange={(val) =>
                                    setEvSendUpdates(val as 'all' | 'externalOnly' | 'none')
                                  }
                                  isDarkMode={isDarkMode}
                                  compact
                                  className="min-w-[155px]"
                                  options={[
                                    { value: 'all', label: 'Enviar para todos' },
                                    { value: 'externalOnly', label: 'Apenas externos' },
                                    { value: 'none', label: 'Não enviar e-mail' },
                                  ]}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {!editingId && entryType !== 'task' && effectiveAccounts.length >= 2 && (
                        <label className="flex items-center gap-2 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={evMirrorBusyHold}
                            onChange={(e) => setEvMirrorBusyHold(e.target.checked)}
                            className="rounded accent-amber-500"
                          />
                          <span>Bloquear horário como Ocupado (privado) nas outras contas</span>
                        </label>
                      )}

                      {/* Location & Description */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className={`block text-[11px] mb-1 ${textMuted}`}>Local ou Sala</label>
                          <input
                            type="text"
                            value={evLocation}
                            onChange={(e) => setEvLocation(e.target.value)}
                            placeholder="Adicionar local ou sala..."
                            className={`w-full px-3 py-2 rounded-xl border ${borderSubtle} bg-transparent outline-none`}
                          />
                        </div>
                        <div>
                          <label className={`block text-[11px] mb-1 ${textMuted}`}>Agenda</label>
                          <MinimalSelect
                            ariaLabel="Agenda do compromisso"
                            value={evCalendarId}
                            onChange={(val) => setEvCalendarId(val)}
                            isDarkMode={isDarkMode}
                            compact
                            options={calendars.map((c) => ({
                              value: c.id,
                              label: c.accountEmail ? `${c.name} (${c.accountEmail})` : c.name,
                            }))}
                          />
                        </div>
                      </div>

                      <div>
                        <label className={`block text-[11px] mb-1 ${textMuted}`}>Descrição / Pauta</label>
                        <textarea
                          rows={2}
                          value={evDesc}
                          onChange={(e) => setEvDesc(e.target.value)}
                          placeholder="Adicionar descrição, links de documentos ou pauta..."
                          className={`w-full px-3 py-2 rounded-xl border ${borderSubtle} bg-transparent outline-none resize-none`}
                        />
                      </div>

                      {/* Drive Attachments Picker */}
                      {entryType !== 'task' && (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className={`text-[11px] ${textMuted}`}>Anexos do Drive</span>
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                data-testid="event-google-picker-btn"
                                disabled={openingGooglePicker}
                                onClick={handleAttachViaGooglePicker}
                                className="inline-flex items-center gap-1 min-h-[28px] px-2 rounded-lg text-[11px] font-medium text-[#1A73E8] hover:bg-[#1A73E8]/10 disabled:opacity-50"
                              >
                                <HardDrive size={12} />
                                {openingGooglePicker ? 'Abrindo…' : 'Google Picker'}
                              </button>
                              <button
                                type="button"
                                data-testid="event-attach-drive-btn"
                                onClick={() => setShowDrivePicker((v) => !v)}
                                className="inline-flex items-center gap-1 min-h-[28px] text-[11px] font-medium text-[#1A73E8] hover:underline"
                              >
                                <Paperclip size={12} />
                                {showDrivePicker ? 'Fechar lista' : 'Anexar do Drive'}
                              </button>
                            </div>
                          </div>
                          {evAttachments.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {evAttachments.map((att) => (
                                <span
                                  key={att.id}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border ${borderSubtle} text-[11px]`}
                                >
                                  <FileText size={12} className="text-[#1A73E8] shrink-0" />
                                  <span className="max-w-[200px] truncate">{att.name}</span>
                                  <button
                                    type="button"
                                    aria-label={`Remover anexo ${att.name}`}
                                    onClick={() =>
                                      setEvAttachments((prev) => prev.filter((a) => a.id !== att.id))
                                    }
                                  >
                                    <X size={12} />
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}
                          {showDrivePicker && (
                            <div className={`rounded-xl border ${borderSubtle} p-2 max-h-32 overflow-y-auto custom-scrollbar space-y-1`}>
                              {drivePickerFiles.length === 0 ? (
                                <p className={`text-[11px] text-center py-2 ${textMuted}`}>
                                  Nenhum arquivo disponível no Drive.
                                </p>
                              ) : (
                                drivePickerFiles.slice(0, 12).map((file) => {
                                  const alreadyAttached = evAttachments.some((a) => a.id === file.id);
                                  return (
                                    <button
                                      key={file.id}
                                      type="button"
                                      onClick={() => {
                                        if (!alreadyAttached) {
                                          setEvAttachments((prev) => [
                                            ...prev,
                                            { id: file.id, name: file.name, type: file.type },
                                          ]);
                                        }
                                        setShowDrivePicker(false);
                                      }}
                                      disabled={alreadyAttached}
                                      className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-xs ${hoverItem} disabled:opacity-50`}
                                    >
                                      <span className="truncate">{file.name}</span>
                                      <span className={`text-[10px] shrink-0 ${textMuted}`}>
                                        {alreadyAttached ? 'Anexado' : '+ Anexar'}
                                      </span>
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Notification, Busy/Free & Visibility Row */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className={`block text-[11px] mb-1 ${textMuted}`}>Notificação</label>
                          <div className="flex items-center gap-1.5">
                            <Bell size={13} className={textMuted} />
                            <MinimalSelect
                              ariaLabel="Notificação"
                              value={String(evNotificationMins)}
                              onChange={(val) => setEvNotificationMins(Number(val))}
                              isDarkMode={isDarkMode}
                              compact
                              className="flex-1 min-w-0"
                              options={[
                                { value: '5', label: '5 minutos antes' },
                                { value: '10', label: '10 minutos antes' },
                                { value: '15', label: '15 minutos antes' },
                                { value: '30', label: '30 minutos antes' },
                                { value: '60', label: '1 hora antes' },
                              ]}
                            />
                          </div>
                        </div>

                        <div>
                          <label className={`block text-[11px] mb-1 ${textMuted}`}>Disponibilidade</label>
                          <MinimalSelect
                            ariaLabel="Disponibilidade"
                            value={evBusyStatus}
                            onChange={(val) => setEvBusyStatus(val as 'busy' | 'free')}
                            isDarkMode={isDarkMode}
                            compact
                            className="w-full"
                            options={[
                              { value: 'busy', label: 'Ocupado' },
                              { value: 'free', label: 'Disponível (Livre)' },
                            ]}
                          />
                        </div>

                        <div>
                          <label className={`block text-[11px] mb-1 ${textMuted}`}>Visibilidade</label>
                          <MinimalSelect
                            ariaLabel="Visibilidade"
                            value={evVisibility}
                            onChange={(val) => setEvVisibility(val as 'default' | 'public' | 'private')}
                            isDarkMode={isDarkMode}
                            compact
                            className="w-full"
                            options={[
                              { value: 'default', label: 'Visibilidade padrão' },
                              { value: 'public', label: 'Público' },
                              { value: 'private', label: 'Particular' },
                            ]}
                          />
                        </div>
                      </div>

                      {/* 11 Official Google Calendar Colors */}
                      <div>
                        <label className={`block text-[11px] mb-1.5 ${textMuted}`}>Cor do evento</label>
                        <div className="flex flex-wrap items-center gap-2">
                          {CALENDAR_EVENT_COLORS.map((col) => (
                            <button
                              key={col.id}
                              type="button"
                              title={col.name}
                              onClick={() => setEvColor(col.hex)}
                              className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform ${
                                evColor === col.hex ? 'scale-115 ring-2 ring-white shadow' : 'opacity-80 hover:opacity-100'
                              }`}
                              style={{ backgroundColor: col.hex }}
                            >
                              {evColor === col.hex && <Check size={12} className="text-white stroke-[3]" />}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  ) : (
                    /* TAB: ENCONTRAR UM HORÁRIO (Free/Busy Slot Suggester) */
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className={textMuted}>
                          Horários livres recomendados em <strong>{evDate}</strong>
                          {checkingFreeBusy ? ' (consultando...)' : ''}:
                        </p>
                        <div className="flex items-center gap-1">
                          {[30, 45, 60, 90].map((mins) => {
                            const active = (findTimeDurationMins ?? modalDurationMins) === mins;
                            return (
                              <button
                                key={mins}
                                type="button"
                                data-testid={`find-time-duration-${mins}`}
                                onClick={() => setFindTimeDurationMins(mins)}
                                className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                                  active
                                    ? 'bg-[#1A73E8] text-white'
                                    : `border ${borderSubtle} ${hoverItem}`
                                }`}
                              >
                                {mins}m
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div className="space-y-2">
                        {availableSlotsForModalDate.length === 0 ? (
                          <div className={`p-4 rounded-2xl border ${borderSubtle} text-center ${textMuted}`}>
                            Nenhum horário livre encontrado nesta data (possível ausência de dia inteiro ou agenda lotada).
                          </div>
                        ) : (
                          availableSlotsForModalDate.map((slot, idx) => {
                            const s = new Date(slot.start);
                            const e = new Date(slot.end);
                            const startStr = `${String(s.getHours()).padStart(2, '0')}:${String(
                              s.getMinutes()
                            ).padStart(2, '0')}`;
                            const endStr = `${String(e.getHours()).padStart(2, '0')}:${String(
                              e.getMinutes()
                            ).padStart(2, '0')}`;

                            return (
                              <button
                                key={idx}
                                type="button"
                                data-testid={`suggested-slot-${idx}`}
                                onClick={() => {
                                  setEvStartTime(startStr);
                                  setEvEndTime(endStr);
                                  setModalTab('details');
                                  showToast?.(`Horário selecionado: ${startStr} – ${endStr}`);
                                }}
                                className={`w-full p-3 rounded-2xl border ${borderSubtle} ${hoverItem} flex items-center justify-between text-left gap-2`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <Clock size={15} className="text-emerald-400 shrink-0" />
                                  <span className="font-semibold truncate">{slot.label}</span>
                                </div>
                                <span className="text-[#1A73E8] font-medium shrink-0">Aplicar horário →</span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Modal Footer */}
                <div className={`px-6 py-4 border-t ${borderSubtle} flex items-center justify-end gap-2`}>
                  <button
                    type="button"
                    onClick={() => setShowEventModal(false)}
                    className={`px-4 py-2 rounded-xl text-xs font-medium ${hoverItem}`}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    data-testid="save-calendar-event-btn"
                    onClick={handleSaveEvent}
                    className="px-5 py-2 rounded-xl bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold shadow-md transition-all"
                  >
                    Salvar na Agenda
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* KEYBOARD SHORTCUTS MODAL (?) */}
          {showShortcutsModal && (
            <div
              onClick={() => setShowShortcutsModal(false)}
              className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className={`w-full max-w-md rounded-3xl border ${cardSurface} p-6 shadow-2xl space-y-4`}
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold">Atalhos de teclado do Google Agenda</h3>
                  <button onClick={() => setShowShortcutsModal(false)} className={`p-1 rounded-full ${hoverItem}`}>
                    <X size={16} />
                  </button>
                </div>
                <div className="space-y-2 text-xs">
                  {[
                    ['T', 'Ir para Hoje'],
                    ['J ou N', 'Próximo período'],
                    ['K ou P', 'Período anterior'],
                    ['C', 'Criar novo evento'],
                    ['D ou 1', 'Visualização Dia'],
                    ['X ou 2', 'Visualização 4 dias'],
                    ['W ou 3', 'Visualização Semana'],
                    ['M ou 4', 'Visualização Mês'],
                    ['Y ou 5', 'Visualização Ano'],
                    ['A ou 6', 'Visualização Programação (Agenda)'],
                    ['?', 'Abrir guia de atalhos'],
                  ].map(([k, desc]) => (
                    <div key={k} className={`flex items-center justify-between py-1.5 border-b ${borderSubtle}`}>
                      <span className={textMuted}>{desc}</span>
                      <kbd className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-400 font-mono font-semibold">
                        {k}
                      </kbd>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
