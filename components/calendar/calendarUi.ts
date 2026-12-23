import type { CalendarListEntry, EventGuest } from '../../utils/GASBridge';
import {
  CalendarRecurrenceRule,
  CalendarViewMode,
  EnrichedCalendarEvent,
  deduplicateUnifiedCalendarEvents,
  getBaseCalendarEventId,
  getCalendarEventKey,
  isLocalCalendarId,
  isSystemSharedCalendarId,
} from '../../utils/calendarLogic';
import { normalizeAccountId, pickAccountColor, type ConnectedAccountRecord } from '../../utils/accountsStore';
import { extractAccountOrganization, parseNamespacedCalendarId } from '../../utils/multiAccountLogic';

export const WEEKDAY_SHORT = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];
export const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

export const RECURRENCE_LABELS: Record<CalendarRecurrenceRule, string> = {
  none: 'Não se repete',
  daily: 'Todos os dias',
  weekdays: 'Dias úteis (Seg a Sex)',
  weekly: 'Semanalmente',
  biweekly: 'Quinzenalmente (a cada 2 semanas)',
  monthly: 'Mensalmente',
  yearly: 'Anualmente',
};

export const LAST_CALENDAR_KEY = 'workspace_calendar_last_calendar_v1';

export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

export const errorText = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback;

export const pad = (n: number) => String(n).padStart(2, '0');
export const inputDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const inputTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function dateFromInput(date: string, time = '00:00'): Date | null {
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return null;
  const [hh, mm] = time.split(':').map(Number);
  return new Date(y, m - 1, d, Number.isFinite(hh) ? hh : 0, Number.isFinite(mm) ? mm : 0, 0, 0);
}

export function accountIdOf(item: { accountId?: string; accountEmail?: string; calendarId?: string; id?: string }): string {
  return normalizeAccountId(
    item.accountId || item.accountEmail || parseNamespacedCalendarId(item.calendarId || item.id).accountId,
  );
}

export interface AccountVisual {
  accountId: string;
  email: string;
  shortLabel: string;
  color: string;
}

export function accountVisual(
  id: string,
  accounts: ConnectedAccountRecord[],
  preferredColor?: string,
): AccountVisual | null {
  const norm = normalizeAccountId(id);
  if (!norm) return null;
  const record = accounts.find((a) => normalizeAccountId(a.id || a.email) === norm);
  const email = record?.email || id;
  const org = extractAccountOrganization(email);
  const local = email.split('@')[0] || norm;
  return {
    accountId: norm,
    email,
    shortLabel: org.kind === 'workspace' ? `${org.label} · ${local}` : local,
    color: preferredColor || record?.color || pickAccountColor(norm, accounts),
  };
}

export function eventAccountVisual(ev: EnrichedCalendarEvent, accounts: ConnectedAccountRecord[]) {
  return accountVisual(accountIdOf(ev), accounts, ev.accountColor);
}

/** E-mails/ids of every own account holding this meeting. */
export function meetingAccounts(ev: EnrichedCalendarEvent): string[] {
  return Array.from(
    new Set([accountIdOf(ev), ...(ev.alsoInAccounts || []).map((a) => normalizeAccountId(a))].filter(Boolean)),
  );
}

export const sameEventKey = (ev: EnrichedCalendarEvent) =>
  getCalendarEventKey({ ...ev, id: getBaseCalendarEventId(ev.id) });

export function findSource(events: EnrichedCalendarEvent[], ev: EnrichedCalendarEvent): EnrichedCalendarEvent {
  const key = sameEventKey(ev);
  return events.find((e) => sameEventKey(e) === key) || ev;
}

/** Copies of the same meeting stored in other own accounts, including the event itself. */
export function findMeetingCopies(events: EnrichedCalendarEvent[], ev: EnrichedCalendarEvent): EnrichedCalendarEvent[] {
  const source = findSource(events, ev);
  const startMs = new Date(source.start).getTime();
  const byAccount = new Map<string, EnrichedCalendarEvent>([[accountIdOf(source), source]]);
  for (const other of events) {
    const acc = accountIdOf(other);
    if (!acc || byAccount.has(acc) || new Date(other.start).getTime() !== startMs) continue;
    const sameUid = Boolean(source.iCalUID) && source.iCalUID === other.iCalUID;
    const sameId = getBaseCalendarEventId(other.id) === getBaseCalendarEventId(source.id);
    if (sameUid || sameId) byAccount.set(acc, other);
  }
  return Array.from(byAccount.values());
}

export function calendarOf(calendars: CalendarListEntry[], calendarId?: string) {
  return calendars.find((c) => c.id === (calendarId || 'primary'));
}

export function isEventWritable(ev: EnrichedCalendarEvent, calendars: CalendarListEntry[]): boolean {
  return calendarOf(calendars, ev.calendarId)?.accessRole !== 'reader';
}

export function writableCalendars(calendars: CalendarListEntry[]): CalendarListEntry[] {
  return calendars.filter(
    (c) => c.accessRole !== 'reader' && c.id !== 'tasks' && !isSystemSharedCalendarId(c.rawCalendarId || c.id),
  );
}

export function pickDefaultCalendar(
  calendars: CalendarListEntry[],
  selectedAccountId: string,
  lastId: string | null,
): CalendarListEntry | undefined {
  const writable = writableCalendars(calendars);
  const scoped =
    selectedAccountId === 'all'
      ? writable
      : writable.filter((c) => accountIdOf(c) === normalizeAccountId(selectedAccountId));
  const pool = scoped.length > 0 ? scoped : writable;
  return (
    pool.find((c) => c.id === lastId) ||
    pool.find((c) => (c.rawCalendarId || parseNamespacedCalendarId(c.id).rawCalendarId) === 'primary') ||
    pool.find((c) => !isLocalCalendarId(c.id)) ||
    pool[0]
  );
}

export function visibleRange(mode: CalendarViewMode, current: Date): { start: Date; end: Date } {
  const start = new Date(current);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  if (mode === 'day') end.setDate(start.getDate() + 1);
  else if (mode === 'fourDays') end.setDate(start.getDate() + 4);
  else if (mode === 'week') {
    start.setDate(start.getDate() - start.getDay());
    end.setTime(start.getTime());
    end.setDate(start.getDate() + 7);
  } else if (mode === 'month') {
    start.setDate(1);
    start.setDate(1 - start.getDay());
    end.setTime(start.getTime());
    end.setDate(start.getDate() + 42);
  } else if (mode === 'year') {
    start.setMonth(0, 1);
    end.setFullYear(start.getFullYear() + 1, 0, 1);
  } else {
    start.setDate(start.getDate() - 1);
    end.setDate(end.getDate() + 21);
  }
  return { start, end };
}

export function selfGuest(ev: EnrichedCalendarEvent, fallbackEmail = ''): EventGuest | undefined {
  const email = (ev.accountEmail || fallbackEmail).toLowerCase();
  if (!email) return undefined;
  return ev.guests?.find((g) => g.email?.toLowerCase() === email);
}

/** Own account e-mails that appear as guests of this meeting. */
export function invitedOwnAccounts(
  events: EnrichedCalendarEvent[],
  ev: EnrichedCalendarEvent,
  accounts: ConnectedAccountRecord[],
): string[] {
  const own = new Set(accounts.map((a) => a.email.toLowerCase()));
  const found = new Set<string>();
  for (const copy of findMeetingCopies(events, ev)) {
    for (const g of copy.guests || []) {
      const email = (g.email || '').toLowerCase();
      if (own.has(email)) found.add(email);
    }
  }
  return Array.from(found);
}

export function pendingInvitations(events: EnrichedCalendarEvent[], nowMs: number): EnrichedCalendarEvent[] {
  const pending = events
    .filter((ev) => {
      if (new Date(ev.end).getTime() < nowMs) return false;
      const me = selfGuest(ev);
      return Boolean(me && !me.organizer && me.responseStatus === 'needsAction');
    })
    .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
  const seen = new Set<string>();
  return deduplicateUnifiedCalendarEvents(pending).filter((ev) => {
    const series = ev.recurringEventId ? `${accountIdOf(ev)}::${ev.recurringEventId}` : sameEventKey(ev);
    if (seen.has(series)) return false;
    seen.add(series);
    return true;
  });
}

export function searchAllEvents(events: EnrichedCalendarEvent[], query: string): EnrichedCalendarEvent[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return deduplicateUnifiedCalendarEvents(events).filter((ev) =>
    [
      ev.title,
      ev.description,
      ev.location,
      ev.accountEmail,
      ...(ev.attachments || []).map((a) => a.name),
      ...(ev.guests || []).map((g) => `${g.name || ''} ${g.email || ''}`),
    ]
      .join(' ')
      .toLowerCase()
      .includes(q),
  );
}

export function timeRangeLabel(ev: { start: string; end: string; isAllDay?: boolean }): string {
  if (ev.isAllDay) return 'Dia inteiro';
  return `${inputTime(new Date(ev.start))} – ${inputTime(new Date(ev.end))}`;
}

/** Time of the event in its own zone, only when that zone differs from the local one. */
export function foreignTimeZoneLabel(ev: { start: string; end: string; isAllDay?: boolean; timeZone?: string }): string {
  if (!ev.timeZone || ev.isAllDay) return '';
  try {
    const fmt = (iso: string, timeZone?: string) =>
      new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone,
      }).format(new Date(iso));
    if (fmt(ev.start, ev.timeZone) === fmt(ev.start)) return '';
    return `${fmt(ev.start, ev.timeZone)} até ${fmt(ev.end, ev.timeZone)} em ${ev.timeZone}`;
  } catch {
    return '';
  }
}

export function currentOrNextMeeting(events: EnrichedCalendarEvent[], nowMs: number): EnrichedCalendarEvent | null {
  const candidates = events
    .filter((ev) => {
      if (!ev.meetLink || ev.isAllDay) return false;
      const start = new Date(ev.start).getTime();
      const end = new Date(ev.end).getTime();
      return end > nowMs && start - nowMs <= 30 * 60_000 && selfGuest(ev)?.responseStatus !== 'declined';
    })
    .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
  return candidates[0] || null;
}

export const isNarrowScreen = () => typeof window !== 'undefined' && window.innerWidth < 640;

export function themeTokens(isDarkMode: boolean) {
  return {
    bgMain: isDarkMode ? 'bg-[#14161A]/95 text-[#E8EAED]' : 'bg-white/95 text-[#202124]',
    bgSidebar: isDarkMode ? 'bg-[#1A1D24]/90 border-white/10' : 'bg-[#F8FAFD] border-black/10',
    borderSubtle: isDarkMode ? 'border-white/10' : 'border-black/10',
    textMuted: isDarkMode ? 'text-[#9AA0A6]' : 'text-[#5F6368]',
    hoverItem: isDarkMode ? 'hover:bg-white/5' : 'hover:bg-black/5',
    cardSurface: isDarkMode ? 'bg-[#20232B] border-white/15' : 'bg-white border-black/15',
    accent: isDarkMode ? 'text-[#8AB4F8]' : 'text-[#1967D2]',
  };
}
export type ThemeTokens = ReturnType<typeof themeTokens>;

/** A series itself (rule but no occurrence id): changing it changes every repetition. */
export const isSeriesMaster = (ev: EnrichedCalendarEvent) => !ev.recurringEventId && Boolean(ev.recurrence?.length);
export const isRecurringEvent = (ev: EnrichedCalendarEvent) => Boolean(ev.recurringEventId) || isSeriesMaster(ev);

/** What moving a recurring event does, said before the person confirms. */
export function recurringMoveNote(ev: EnrichedCalendarEvent, targetCalendarId: string, calendars: CalendarListEntry[]): string {
  const target = calendarOf(calendars, targetCalendarId);
  if (!isRecurringEvent(ev) || !target || targetCalendarId === ev.calendarId) return '';
  const sameAccount = accountIdOf(target) === accountIdOf(ev);
  if (isSeriesMaster(ev)) {
    return sameAccount
      ? 'Evento recorrente: "Todos" leva a série inteira para a outra agenda.'
      : 'Evento recorrente: para outra conta só dá para levar este dia ("Só este"), não a série inteira.';
  }
  return sameAccount
    ? 'Evento recorrente: mover leva a série inteira para a outra agenda.'
    : 'Evento recorrente: só esta ocorrência vai para a outra conta e sai da original. O resto da série fica.';
}
