import { parseTaskDate } from './tasksLogic';
import type { CalendarEvent, CalendarListEntry, TaskItem } from './GASBridge';

export type CalendarViewMode = 'day' | 'fourDays' | 'week' | 'month' | 'year' | 'schedule';

export type CalendarEntryType = 'event' | 'focusTime' | 'outOfOffice' | 'task';

export type CalendarRecurrenceRule =
  | 'none'
  | 'daily'
  | 'weekdays'
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'yearly';

export interface CalendarAttachment {
  id: string;
  name: string;
  type: string;
  url?: string;
}

export interface CalendarGuestPermissions {
  canModify?: boolean;
  canInviteOthers?: boolean;
  canSeeOtherGuests?: boolean;
}

export interface EnrichedCalendarEvent extends CalendarEvent {
  entryType?: CalendarEntryType;
  recurrenceRule?: CalendarRecurrenceRule;
  recurrenceUntil?: string;
  recurringEventId?: string;
  autoDeclineMeetings?: boolean;
  notificationMinutes?: number;
  visibility?: 'default' | 'public' | 'private';
  busyStatus?: 'busy' | 'free';
  linkedTaskId?: string;
  colorId?: string;
  attachments?: CalendarAttachment[];
  guestPermissions?: CalendarGuestPermissions;
  isDemo?: boolean;
}

export interface PositionedCalendarEvent extends EnrichedCalendarEvent {
  startDate: Date;
  endDate: Date;
  colIndex: number;
  totalCols: number;
}

export const CALENDAR_EVENT_COLORS: Array<{ id: string; googleColorId: string; name: string; hex: string }> = [
  { id: 'peacock', googleColorId: '7', name: 'Pavão (Padrão)', hex: '#039BE5' },
  { id: 'blueberry', googleColorId: '9', name: 'Mirtilo', hex: '#2563EB' },
  { id: 'sage', googleColorId: '2', name: 'Sálvia', hex: '#33B679' },
  { id: 'basil', googleColorId: '10', name: 'Manjericão', hex: '#0B8043' },
  { id: 'banana', googleColorId: '5', name: 'Banana', hex: '#F6BF26' },
  { id: 'tangerine', googleColorId: '6', name: 'Tangerina', hex: '#F4511E' },
  { id: 'tomato', googleColorId: '11', name: 'Tomate', hex: '#D50000' },
  { id: 'flamingo', googleColorId: '4', name: 'Flamingo', hex: '#E67C73' },
  { id: 'lavender', googleColorId: '1', name: 'Lavanda', hex: '#7986CB' },
  { id: 'grape', googleColorId: '3', name: 'Uva', hex: '#8E24AA' },
  { id: 'graphite', googleColorId: '8', name: 'Grafite', hex: '#616161' },
];

const GOOGLE_COLOR_ID_TO_HEX = new Map<string, string>(
  CALENDAR_EVENT_COLORS.map((c) => [c.googleColorId, c.hex]),
);

const HEX_TO_GOOGLE_COLOR_ID = new Map<string, string>(
  CALENDAR_EVENT_COLORS.map((c) => [c.hex.toUpperCase(), c.googleColorId]),
);

export function mapGoogleColorIdToHex(colorId?: string, fallback = '#039BE5'): string {
  if (!colorId) return fallback;
  return GOOGLE_COLOR_ID_TO_HEX.get(String(colorId).trim()) || fallback;
}

export function mapHexToGoogleColorId(hex?: string): string | undefined {
  if (!hex) return undefined;
  return HEX_TO_GOOGLE_COLOR_ID.get(hex.trim().toUpperCase());
}

export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function formatLocalDateKey(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getBaseCalendarEventId(eventId: string): string {
  if (!eventId) return '';
  if (eventId.includes('_occ_')) return eventId.split('_occ_')[0];
  if (eventId.includes('_span_')) return eventId.split('_span_')[0];
  return eventId;
}

function parseYmdParts(ymd: string): [number, number, number] | null {
  const match = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/**
 * Converts Google Calendar / RFC 5545 all-day date strings (where endDate is exclusive)
 * into local inclusive start (00:00:00.000) and end (23:59:59.999) ISO timestamps.
 */
export function parseAllDayDateRange(
  startDateStr: string,
  exclusiveEndDateStr?: string,
): { startIso: string; endIso: string } {
  const startParts = parseYmdParts(startDateStr);
  if (!startParts) {
    const fallbackStart = new Date();
    fallbackStart.setHours(0, 0, 0, 0);
    const fallbackEnd = new Date(fallbackStart);
    fallbackEnd.setHours(23, 59, 59, 999);
    return { startIso: fallbackStart.toISOString(), endIso: fallbackEnd.toISOString() };
  }

  const [sy, sm, sd] = startParts;
  const startDate = new Date(sy, sm - 1, sd, 0, 0, 0, 0);

  let endDate = new Date(sy, sm - 1, sd, 23, 59, 59, 999);
  const endParts = exclusiveEndDateStr ? parseYmdParts(exclusiveEndDateStr) : null;
  if (endParts) {
    const [ey, em, ed] = endParts;
    // Google Calendar & ICS use exclusive end date; subtract 1 day for inclusive end-of-day
    const inclusiveEnd = new Date(ey, em - 1, ed - 1, 23, 59, 59, 999);
    if (inclusiveEnd.getTime() >= startDate.getTime()) {
      endDate = inclusiveEnd;
    }
  }

  return { startIso: startDate.toISOString(), endIso: endDate.toISOString() };
}

/**
 * Converts local inclusive start/end ISO strings for an all-day event into
 * Google Calendar / RFC 5545 YYYY-MM-DD dates with an exclusive endDate (+1 day).
 */
export function toGoogleAllDayDateRange(
  startIso: string,
  endIso: string,
): { startDate: string; endDate: string } {
  const start = new Date(startIso);
  const rawEnd = new Date(endIso);
  const safeStart = Number.isNaN(start.getTime()) ? new Date() : start;
  const safeEnd = Number.isNaN(rawEnd.getTime()) || rawEnd.getTime() < safeStart.getTime() ? safeStart : rawEnd;

  const startLocal = new Date(safeStart.getFullYear(), safeStart.getMonth(), safeStart.getDate());
  const endLocal = new Date(safeEnd.getFullYear(), safeEnd.getMonth(), safeEnd.getDate());
  // Exclusive end date is inclusive end date + 1 day
  const exclusiveEnd = new Date(endLocal.getFullYear(), endLocal.getMonth(), endLocal.getDate() + 1);

  return {
    startDate: formatLocalDateKey(startLocal),
    endDate: formatLocalDateKey(exclusiveEnd),
  };
}

export function formatLocalGmtOffset(date = new Date()): string {
  const offsetMins = -date.getTimezoneOffset();
  const sign = offsetMins >= 0 ? '+' : '-';
  const absMins = Math.abs(offsetMins);
  const hh = String(Math.floor(absMins / 60)).padStart(2, '0');
  const mm = absMins % 60;
  return mm > 0 ? `GMT${sign}${hh}:${String(mm).padStart(2, '0')}` : `GMT${sign}${hh}`;
}

export function formatTimezoneShortGmt(timeZone: string, date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset',
    }).formatToParts(date);
    const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value;
    if (tzPart) return tzPart;
  } catch {
    // Fallback below
  }
  return timeZone.split('/').pop()?.replace(/_/g, ' ') || 'UTC';
}

export function formatHourInTimeZone(hour: number, baseDate: Date, timeZone: string): string {
  const probe = new Date(baseDate);
  probe.setHours(hour, 0, 0, 0);
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(probe);
  } catch {
    return `${String(hour).padStart(2, '0')}:00`;
  }
}

const RECURRENCE_TO_RRULE: Record<Exclude<CalendarRecurrenceRule, 'none'>, string> = {
  daily: 'FREQ=DAILY',
  weekdays: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
  weekly: 'FREQ=WEEKLY',
  biweekly: 'FREQ=WEEKLY;INTERVAL=2',
  monthly: 'FREQ=MONTHLY',
  yearly: 'FREQ=YEARLY',
};

export function parseRRuleToRecurrence(
  recurrence?: string[],
): { rule: CalendarRecurrenceRule; until?: string } {
  if (!recurrence || recurrence.length === 0) return { rule: 'none' };
  const rawLine = recurrence.find((line) => line.toUpperCase().includes('FREQ=')) || recurrence[0];
  if (!rawLine) return { rule: 'none' };

  const normalized = rawLine.toUpperCase().replace(/^RRULE:/, '');
  let rule: CalendarRecurrenceRule = 'none';

  if (normalized.includes('BYDAY=MO,TU,WE,TH,FR')) {
    rule = 'weekdays';
  } else if (normalized.includes('FREQ=DAILY')) {
    rule = 'daily';
  } else if (normalized.includes('FREQ=WEEKLY')) {
    rule = /INTERVAL=2\b/.test(normalized) ? 'biweekly' : 'weekly';
  } else if (normalized.includes('FREQ=MONTHLY')) {
    rule = 'monthly';
  } else if (normalized.includes('FREQ=YEARLY')) {
    rule = 'yearly';
  }

  let until: string | undefined;
  const untilMatch = normalized.match(/UNTIL=(\d{4})(\d{2})(\d{2})/);
  if (untilMatch) {
    until = `${untilMatch[1]}-${untilMatch[2]}-${untilMatch[3]}`;
  }

  return { rule, until };
}

export function buildRRuleFromRecurrence(
  rule?: CalendarRecurrenceRule,
  untilDate?: string,
): string[] | undefined {
  if (!rule || rule === 'none') return undefined;
  let rrule = RECURRENCE_TO_RRULE[rule];
  if (untilDate) {
    const parts = parseYmdParts(untilDate);
    if (parts) {
      const [y, m, d] = parts;
      const yyyymmdd = `${y}${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}`;
      rrule = `${rrule};UNTIL=${yyyymmdd}T235959Z`;
    }
  }
  return [`RRULE:${rrule}`];
}

export function getCalendarEventKey(
  ev: Pick<CalendarEvent, 'id' | 'calendarId' | 'accountId' | 'start'>,
): string {
  const acc = (ev.accountId || '').trim().toLowerCase();
  const cal = (ev.calendarId || 'primary').trim() || 'primary';
  const baseId = (ev.id || '').trim() || `ev_${ev.start || 'unknown'}`;
  const hasAccPrefix = Boolean(acc) && cal.toLowerCase().startsWith(`${acc}::`);
  return acc && !hasAccPrefix ? `${acc}::${cal}::${baseId}` : `${cal}::${baseId}`;
}

export function isSystemSharedCalendarId(rawCalendarId?: string | null): boolean {
  const raw = (rawCalendarId || '').trim().toLowerCase();
  return (
    raw.includes('#holiday@group.v.calendar.google.com') ||
    raw.includes('#contacts@group.v.calendar.google.com')
  );
}

export function getCanonicalCalendarId(
  cal: Pick<CalendarListEntry, 'id' | 'rawCalendarId' | 'accountId' | 'accountEmail'>,
): string {
  const id = (cal.id || '').trim();
  const sepIdx = id.indexOf('::');
  const idPrefix = sepIdx !== -1 ? id.slice(0, sepIdx).trim().toLowerCase() : '';
  const idSuffix = sepIdx !== -1 ? id.slice(sepIdx + 2).trim() : id;
  const raw = (cal.rawCalendarId || idSuffix || id).trim().toLowerCase();
  if (raw === 'primary') {
    const owner = (cal.accountEmail || cal.accountId || idPrefix || '').trim().toLowerCase();
    return owner || 'primary';
  }
  return raw;
}

const CALENDAR_ROLE_PRIORITY: Record<CalendarListEntry['accessRole'], number> = {
  owner: 3,
  writer: 2,
  reader: 1,
};

export function deduplicateCrossAccountCalendars(calendars: CalendarListEntry[]): CalendarListEntry[] {
  const hasNamespacedPrimary = calendars.some((c) => {
    const id = (c.id || '').trim().toLowerCase();
    return id.includes('::') && (id.endsWith('::primary') || Boolean(c.accountEmail || c.accountId));
  });

  const byCanonical = new Map<string, CalendarListEntry>();
  for (const cal of calendars) {
    if (!cal || !cal.id) continue;
    const rawLower = cal.id.trim().toLowerCase();
    if (hasNamespacedPrimary && rawLower === 'primary' && !cal.accountEmail && !cal.accountId) {
      continue;
    }

    const canonical = getCanonicalCalendarId(cal);
    if (!canonical) continue;

    const existing = byCanonical.get(canonical);
    if (!existing) {
      byCanonical.set(canonical, cal);
      continue;
    }

    const existingRank = CALENDAR_ROLE_PRIORITY[existing.accessRole] ?? 0;
    const candidateRank = CALENDAR_ROLE_PRIORITY[cal.accessRole] ?? 0;
    const candidateWins =
      candidateRank > existingRank ||
      (candidateRank === existingRank && Boolean(cal.checked) && !existing.checked);

    const winner = candidateWins ? cal : existing;
    const other = candidateWins ? existing : cal;
    byCanonical.set(canonical, {
      ...winner,
      checked: winner.checked || other.checked,
    });
  }

  return Array.from(byCanonical.values());
}

export function deduplicateCalendarEvents<T extends CalendarEvent>(events: T[]): T[] {
  const byKey = new Map<string, T>();
  for (const ev of events) {
    if (!ev || !ev.id) continue;
    const key = getCalendarEventKey(ev);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, ev);
      continue;
    }
    // Merge keeping richer metadata
    byKey.set(key, {
      ...existing,
      ...ev,
      guests: ev.guests && ev.guests.length > 0 ? ev.guests : existing.guests,
      meetLink: ev.meetLink || existing.meetLink,
      description: ev.description || existing.description,
    });
  }
  return Array.from(byKey.values()).sort(
    (a, b) => new Date(a.start).getTime() - new Date(b.start).getTime(),
  );
}

function getUnifiedEventAccountEmail(ev: CalendarEvent): string {
  const raw = (ev.accountEmail || ev.accountId || '').trim().toLowerCase();
  if (raw) return raw;
  const cal = (ev.calendarId || '').trim();
  const idx = cal.indexOf('::');
  return idx !== -1 ? cal.slice(0, idx).trim().toLowerCase() : '';
}

function eventRichnessScore(ev: CalendarEvent): number {
  let score = 0;
  if (ev.meetLink) score += 4;
  if (ev.description?.trim()) score += 2;
  if (ev.location?.trim()) score += 1;
  score += Math.min(5, ev.guests?.length || 0);
  if (ev.rawCalendarId === 'primary' || ev.calendarId?.endsWith('::primary')) score += 2;
  return score;
}

function areUnifiedCalendarEventsDuplicate(a: CalendarEvent, b: CalendarEvent): boolean {
  const aStart = new Date(a.start).getTime();
  const bStart = new Date(b.start).getTime();
  if (!Number.isFinite(aStart) || !Number.isFinite(bStart) || aStart !== bStart) return false;

  const aUid = (a.iCalUID || '').trim();
  const bUid = (b.iCalUID || '').trim();
  if (aUid && bUid && aUid === bUid) return true;

  const aBaseId = getBaseCalendarEventId(a.id);
  const bBaseId = getBaseCalendarEventId(b.id);
  const aTitle = (a.title || '').trim().toLowerCase();
  const bTitle = (b.title || '').trim().toLowerCase();

  if (aBaseId && bBaseId && aBaseId === bBaseId && aTitle === bTitle) return true;

  const aEnd = new Date(a.end).getTime();
  const bEnd = new Date(b.end).getTime();
  if (!aTitle || aTitle !== bTitle || aEnd !== bEnd) return false;

  // Two different all-day events of one account only share the name (e.g. two colleagues' "Férias").
  if (a.isAllDay && b.isAllDay) {
    return !(aUid && bUid && getUnifiedEventAccountEmail(a) === getUnifiedEventAccountEmail(b));
  }

  const aMeet = (a.meetLink || '').trim().toLowerCase();
  const bMeet = (b.meetLink || '').trim().toLowerCase();
  if (aMeet && bMeet && aMeet === bMeet) return true;

  const aLoc = (a.location || '').trim().toLowerCase();
  const bLoc = (b.location || '').trim().toLowerCase();
  if (aLoc && bLoc && aLoc === bLoc) return true;

  const aGuests = new Set((a.guests || []).map((g) => (g.email || '').trim().toLowerCase()).filter(Boolean));
  const bGuests = (b.guests || []).map((g) => (g.email || '').trim().toLowerCase()).filter(Boolean);
  if (aGuests.size > 0 && bGuests.some((g) => aGuests.has(g))) return true;

  return false;
}

export function deduplicateUnifiedCalendarEvents<T extends CalendarEvent>(events: T[]): T[] {
  const dedupedByKey = deduplicateCalendarEvents(events);
  const buckets = new Map<number, T[]>();

  for (const ev of dedupedByKey) {
    const startMs = new Date(ev.start).getTime();
    if (!Number.isFinite(startMs)) continue;
    const bucket = buckets.get(startMs) || [];
    const matchIdx = bucket.findIndex((existing) => areUnifiedCalendarEventsDuplicate(existing, ev));

    if (matchIdx === -1) {
      bucket.push(ev);
      buckets.set(startMs, bucket);
      continue;
    }

    const existing = bucket[matchIdx];
    const candidateWins = eventRichnessScore(ev) > eventRichnessScore(existing);
    const primary = candidateWins ? ev : existing;
    const secondary = candidateWins ? existing : ev;

    const primaryAcc = getUnifiedEventAccountEmail(primary);
    const secondaryAcc = getUnifiedEventAccountEmail(secondary);
    const mergedSecondary = Array.from(
      new Set(
        [
          ...(existing.alsoInAccounts || []),
          ...(ev.alsoInAccounts || []),
          ...(secondaryAcc && secondaryAcc !== primaryAcc ? [secondaryAcc] : []),
        ].filter((acc) => acc && acc !== primaryAcc),
      ),
    );

    bucket[matchIdx] = {
      ...secondary,
      ...primary,
      guests: primary.guests && primary.guests.length > 0 ? primary.guests : secondary.guests,
      meetLink: primary.meetLink || secondary.meetLink,
      description: primary.description || secondary.description,
      location: primary.location || secondary.location,
      iCalUID: primary.iCalUID || secondary.iCalUID,
      alsoInAccounts: mergedSecondary.length > 0 ? mergedSecondary : undefined,
    };
  }

  return Array.from(buckets.values())
    .flat()
    .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
}

export function expandEventsForDay(
  events: EnrichedCalendarEvent[],
  targetDay: Date,
  tasks: TaskItem[] = [],
  includeTasks = true,
): EnrichedCalendarEvent[] {
  const result: EnrichedCalendarEvent[] = [];
  const targetStart = new Date(targetDay);
  targetStart.setHours(0, 0, 0, 0);
  const targetEnd = new Date(targetDay);
  targetEnd.setHours(23, 59, 59, 999);
  const targetDateKey = formatLocalDateKey(targetStart);

  for (const ev of events) {
    const evStart = new Date(ev.start);
    const evEnd = new Date(ev.end);
    if (Number.isNaN(evStart.getTime()) || Number.isNaN(evEnd.getTime())) continue;

    const evDayStart = new Date(evStart);
    evDayStart.setHours(0, 0, 0, 0);

    if (isSameDay(evStart, targetDay)) {
      result.push(ev);
      continue;
    }

    // Multi-day span: event starts before targetDay and ends on/after targetDay
    if (evStart.getTime() < targetStart.getTime() && evEnd.getTime() > targetStart.getTime()) {
      const clampedStart = new Date(targetStart);
      const clampedEnd = evEnd.getTime() > targetEnd.getTime() ? new Date(targetEnd) : evEnd;
      const spansWholeDay = Boolean(ev.isAllDay) || evEnd.getTime() >= targetEnd.getTime();
      result.push({
        ...ev,
        id: `${ev.id}_span_${targetDateKey}`,
        start: clampedStart.toISOString(),
        end: clampedEnd.toISOString(),
        isAllDay: spansWholeDay,
      });
      continue;
    }

    // Skip client-side recurrence expansion for instances already expanded by Google (singleEvents=true)
    if (ev.recurringEventId) continue;

    const parsedFallback = !ev.recurrenceRule && ev.recurrence ? parseRRuleToRecurrence(ev.recurrence) : null;
    const rule = ev.recurrenceRule || parsedFallback?.rule || 'none';
    const untilStr = ev.recurrenceUntil || parsedFallback?.until;

    if (rule !== 'none' && targetStart.getTime() > evDayStart.getTime()) {
      if (untilStr) {
        const untilParts = parseYmdParts(untilStr);
        if (untilParts) {
          const untilEnd = new Date(untilParts[0], untilParts[1] - 1, untilParts[2], 23, 59, 59, 999);
          if (targetStart.getTime() > untilEnd.getTime()) continue;
        }
      }

      const diffDays = Math.round((targetStart.getTime() - evDayStart.getTime()) / 86400000);
      let matches = false;

      if (rule === 'daily') {
        matches = true;
      } else if (rule === 'weekdays') {
        const dow = targetDay.getDay();
        matches = dow >= 1 && dow <= 5;
      } else if (rule === 'weekly') {
        matches = diffDays % 7 === 0;
      } else if (rule === 'biweekly') {
        matches = diffDays % 14 === 0;
      } else if (rule === 'monthly') {
        const daysInTargetMonth = new Date(targetDay.getFullYear(), targetDay.getMonth() + 1, 0).getDate();
        const clampedDay = Math.min(evStart.getDate(), daysInTargetMonth);
        matches = targetDay.getDate() === clampedDay;
      } else if (rule === 'yearly') {
        matches =
          targetDay.getDate() === evStart.getDate() &&
          targetDay.getMonth() === evStart.getMonth();
      }

      if (matches) {
        if (ev.isAllDay) {
          const occStart = new Date(targetStart);
          const occEnd = new Date(targetEnd);
          result.push({
            ...ev,
            id: `${ev.id}_occ_${targetDateKey}`,
            start: occStart.toISOString(),
            end: occEnd.toISOString(),
          });
        } else {
          const durationMs = Math.max(30 * 60000, evEnd.getTime() - evStart.getTime());
          const occStart = new Date(targetDay);
          occStart.setHours(evStart.getHours(), evStart.getMinutes(), 0, 0);
          const occEnd = new Date(occStart.getTime() + durationMs);
          result.push({
            ...ev,
            id: `${ev.id}_occ_${targetDateKey}`,
            start: occStart.toISOString(),
            end: occEnd.toISOString(),
          });
        }
      }
    }
  }

  if (includeTasks && tasks.length > 0) {
    for (const t of tasks.flatMap((task) => [task, ...(task.subtasks || [])])) {
      if (!t.date) continue;
      const tDate = parseTaskDate(t.date);
      if (Number.isNaN(tDate.getTime()) || !isSameDay(tDate, targetDay)) continue;

      const start = new Date(targetDay);
      if (t.time) {
        const [hh, mm] = t.time.split(':').map(Number);
        start.setHours(Number.isFinite(hh) ? hh : 9, Number.isFinite(mm) ? mm : 0, 0, 0);
      } else {
        start.setHours(9, 0, 0, 0);
      }
      const end = new Date(start.getTime() + 30 * 60000);

      result.push({
        id: `cal_task_${t.id}`,
        title: `${t.completed ? '✓ ' : '☐ '}${t.title}`,
        start: start.toISOString(),
        end: end.toISOString(),
        isAllDay: !t.time,
        calendarId: 'tasks',
        color: t.completed ? '#616161' : '#1A73E8',
        description: t.details || 'Tarefa sincronizada do Google Tasks',
        entryType: 'task',
        linkedTaskId: t.id,
      });
    }
  }

  const seenKeys = new Set<string>();
  const uniqueResult: EnrichedCalendarEvent[] = [];
  for (const item of result) {
    const key = getCalendarEventKey(item);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    uniqueResult.push(item);
  }
  return uniqueResult;
}

export function arrangeEventsForDay(events: EnrichedCalendarEvent[]): PositionedCalendarEvent[] {
  if (!events || events.length === 0) return [];
  const timed = events
    .filter((e) => !e.isAllDay)
    .map((e) => ({
      ...e,
      startDate: new Date(e.start),
      endDate: new Date(e.end),
    }))
    .filter((e) => !Number.isNaN(e.startDate.getTime()) && !Number.isNaN(e.endDate.getTime()))
    .sort((a, b) => a.startDate.getTime() - b.startDate.getTime() || b.endDate.getTime() - a.endDate.getTime());

  if (timed.length === 0) return [];

  // Partition into connected overlap clusters so non-overlapping events use 100% width
  const clusters: Array<typeof timed> = [];
  let currentCluster: typeof timed = [];
  let clusterEndMs = -Infinity;

  for (const ev of timed) {
    const startMs = ev.startDate.getTime();
    const endMs = Math.max(ev.endDate.getTime(), startMs + 30 * 60000);
    if (currentCluster.length === 0 || startMs < clusterEndMs) {
      currentCluster.push(ev);
      clusterEndMs = Math.max(clusterEndMs, endMs);
    } else {
      clusters.push(currentCluster);
      currentCluster = [ev];
      clusterEndMs = endMs;
    }
  }
  if (currentCluster.length > 0) clusters.push(currentCluster);

  const positioned: PositionedCalendarEvent[] = [];

  for (const cluster of clusters) {
    const columns: Array<Array<typeof timed[0]>> = [];
    for (const ev of cluster) {
      let placed = false;
      for (let i = 0; i < columns.length; i++) {
        const lastInCol = columns[i][columns[i].length - 1];
        if (lastInCol.endDate.getTime() <= ev.startDate.getTime()) {
          columns[i].push(ev);
          placed = true;
          break;
        }
      }
      if (!placed) columns.push([ev]);
    }
    const totalCols = columns.length;
    for (let i = 0; i < totalCols; i++) {
      for (const ev of columns[i]) {
        positioned.push({
          ...ev,
          colIndex: i,
          totalCols,
        });
      }
    }
  }

  return positioned;
}

export function filterCalendarEvents(
  events: EnrichedCalendarEvent[],
  options: {
    visibleCalendarIds: Set<string>;
    searchQuery?: string;
  },
): EnrichedCalendarEvent[] {
  const { visibleCalendarIds, searchQuery = '' } = options;
  const q = searchQuery.trim().toLowerCase();

  return events.filter((ev) => {
    const calId = ev.calendarId || 'primary';
    if (!visibleCalendarIds.has(calId)) return false;

    if (q) {
      const haystack = [
        ev.title || '',
        ev.description || '',
        ev.location || '',
        ...(ev.attachments || []).map((a) => a.name),
        ...(ev.guests || []).map((g) => `${g.name || ''} ${g.email || ''}`),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

export function findConflictingEvents(
  events: EnrichedCalendarEvent[],
  candidateStart: Date,
  candidateEnd: Date,
  excludeEventId?: string | null,
): EnrichedCalendarEvent[] {
  const startMs = candidateStart.getTime();
  const endMs = candidateEnd.getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return [];

  const startDay = new Date(
    candidateStart.getFullYear(),
    candidateStart.getMonth(),
    candidateStart.getDate(),
  );
  const endDay = new Date(
    candidateEnd.getFullYear(),
    candidateEnd.getMonth(),
    candidateEnd.getDate(),
  );
  const effectiveEndDay = endDay.getTime() >= startDay.getTime() ? endDay : startDay;

  const expandedCandidates: EnrichedCalendarEvent[] = [];
  const cursor = new Date(startDay);
  let dayGuard = 0;
  while (cursor.getTime() <= effectiveEndDay.getTime() && dayGuard < 366) {
    expandedCandidates.push(...expandEventsForDay(events, cursor, [], false));
    cursor.setDate(cursor.getDate() + 1);
    dayGuard += 1;
  }

  const normalizedExclude = excludeEventId ? getBaseCalendarEventId(excludeEventId) : null;
  const seenKeys = new Set<string>();
  const conflicts: EnrichedCalendarEvent[] = [];

  for (const ev of expandedCandidates) {
    const baseId = getBaseCalendarEventId(ev.id);
    if (normalizedExclude && (ev.id === excludeEventId || baseId === normalizedExclude)) continue;
    if (ev.busyStatus === 'free') continue;
    if (ev.isAllDay && ev.entryType !== 'outOfOffice') continue;

    const s = new Date(ev.start).getTime();
    const e = new Date(ev.end).getTime();
    if (!(startMs < e && endMs > s)) continue;

    const dedupKey = ev.id.includes('_span_')
      ? getCalendarEventKey({ ...ev, id: baseId })
      : getCalendarEventKey(ev);
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);
    conflicts.push(ev);
  }

  return conflicts;
}

export function detectCrossAccountConflicts(
  dayEvents: EnrichedCalendarEvent[],
): Map<string, EnrichedCalendarEvent[]> {
  const conflictsByKey = new Map<string, EnrichedCalendarEvent[]>();

  const resolveAccount = (ev: EnrichedCalendarEvent): string => {
    const raw = (ev.accountId || ev.accountEmail || '').trim().toLowerCase();
    if (raw) return raw;
    const calId = (ev.calendarId || '').trim();
    const sepIdx = calId.indexOf('::');
    return sepIdx !== -1 ? calId.slice(0, sepIdx).trim().toLowerCase() : '';
  };

  const candidates = dayEvents
    .filter((ev) => {
      if (ev.entryType === 'task') return false;
      if (ev.busyStatus === 'free') return false;
      if (ev.isAllDay && ev.entryType !== 'outOfOffice') return false;
      const account = resolveAccount(ev);
      if (!account) return false;
      const s = new Date(ev.start).getTime();
      const e = new Date(ev.end).getTime();
      return Number.isFinite(s) && Number.isFinite(e) && e > s;
    })
    .map((ev) => ({
      ev,
      key: getCalendarEventKey(ev),
      account: resolveAccount(ev),
      startMs: new Date(ev.start).getTime(),
      endMs: new Date(ev.end).getTime(),
    }));

  for (let i = 0; i < candidates.length; i += 1) {
    for (let j = i + 1; j < candidates.length; j += 1) {
      const a = candidates[i];
      const b = candidates[j];
      if (a.account === b.account) continue;
      if (a.startMs < b.endMs && b.startMs < a.endMs) {
        const listA = conflictsByKey.get(a.key) || [];
        listA.push(b.ev);
        conflictsByKey.set(a.key, listA);

        const listB = conflictsByKey.get(b.key) || [];
        listB.push(a.ev);
        conflictsByKey.set(b.key, listB);
      }
    }
  }

  return conflictsByKey;
}

export function suggestAvailableSlots(
  events: EnrichedCalendarEvent[],
  targetDay: Date,
  durationMinutes = 45,
): Array<{ start: string; end: string; label: string }> {
  const dayEvents = expandEventsForDay(events, targetDay, [], false);
  const hasAllDayOoo = dayEvents.some(
    (ev) => ev.isAllDay && ev.entryType === 'outOfOffice' && ev.busyStatus !== 'free',
  );
  if (hasAllDayOoo) return [];

  const busyTimed = dayEvents.filter((e) => !e.isAllDay && e.busyStatus !== 'free');
  const candidateHours = [8, 9, 10, 11, 13, 14, 15, 16, 17];
  const suggestions: Array<{ start: string; end: string; label: string }> = [];

  for (const hour of candidateHours) {
    const slotStart = new Date(targetDay);
    slotStart.setHours(hour, 0, 0, 0);
    const slotEnd = new Date(slotStart.getTime() + Math.max(15, durationMinutes) * 60000);

    const hasConflict = busyTimed.some((ev) => {
      const s = new Date(ev.start).getTime();
      const e = new Date(ev.end).getTime();
      return slotStart.getTime() < e && slotEnd.getTime() > s;
    });

    if (!hasConflict) {
      const startStr = `${String(hour).padStart(2, '0')}:00`;
      const endH = slotEnd.getHours();
      const endM = slotEnd.getMinutes();
      const endStr = `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`;
      suggestions.push({
        start: slotStart.toISOString(),
        end: slotEnd.toISOString(),
        label: `${startStr} – ${endStr} (Livre para todos)`,
      });
    }
    if (suggestions.length >= 4) break;
  }

  return suggestions;
}

export function exportEventsToICS(events: EnrichedCalendarEvent[]): string {
  const formatICSDate = (iso: string) =>
    new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Workspace OS//Calendar//PT',
    'CALSCALE:GREGORIAN',
  ];

  for (const ev of events) {
    lines.push('BEGIN:VEVENT', `UID:${ev.id}@workspace.os`, `DTSTAMP:${formatICSDate(new Date().toISOString())}`);
    if (ev.isAllDay) {
      const { startDate, endDate } = toGoogleAllDayDateRange(ev.start, ev.end);
      lines.push(
        `DTSTART;VALUE=DATE:${startDate.replace(/-/g, '')}`,
        `DTEND;VALUE=DATE:${endDate.replace(/-/g, '')}`,
      );
    } else {
      lines.push(`DTSTART:${formatICSDate(ev.start)}`, `DTEND:${formatICSDate(ev.end)}`);
    }
    const rrules =
      ev.recurrenceRule && ev.recurrenceRule !== 'none'
        ? buildRRuleFromRecurrence(ev.recurrenceRule, ev.recurrenceUntil)
        : ev.recurrence;
    if (rrules && rrules.length > 0) {
      for (const r of rrules) {
        lines.push(r.startsWith('RRULE:') ? r : `RRULE:${r}`);
      }
    }
    lines.push(
      `SUMMARY:${(ev.title || 'Evento').replace(/\r?\n/g, ' ')}`,
      `DESCRIPTION:${(ev.description || '').replace(/\r?\n/g, ' ')}`,
      `LOCATION:${(ev.location || 'Google Meet').replace(/\r?\n/g, ' ')}`,
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function isLocalCalendarId(calendarId: string | undefined): boolean {
  return /(^|::)cal_/.test(calendarId || '');
}

export function parseICSContent(icsText: string): EnrichedCalendarEvent[] {
  if (!icsText || !icsText.includes('BEGIN:VEVENT')) return [];
  const blocks = icsText.split('BEGIN:VEVENT').slice(1);
  const parsed: EnrichedCalendarEvent[] = [];

  const parseICSDate = (raw: string): { iso: string; isDateOnly: boolean; ymd?: string } => {
    const isDateOnly = raw.includes('VALUE=DATE') && !raw.includes('VALUE=DATE-TIME');
    const clean = raw.trim().replace(/^.*:/, '');
    const m = clean.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?/);
    if (!m) return { iso: new Date().toISOString(), isDateOnly: false };
    const [, y, mo, d, hh, mm, ss] = m;
    const dateOnlyFlag = isDateOnly || !hh;
    if (dateOnlyFlag) {
      return {
        iso: new Date(Number(y), Number(mo) - 1, Number(d), 0, 0, 0).toISOString(),
        isDateOnly: true,
        ymd: `${y}-${mo}-${d}`,
      };
    }
    if (clean.endsWith('Z')) {
      return { iso: new Date(`${y}-${mo}-${d}T${hh}:${mm}:${ss}.000Z`).toISOString(), isDateOnly: false };
    }
    return {
      iso: new Date(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mm), Number(ss)).toISOString(),
      isDateOnly: false,
    };
  };

  const unescapeICSText = (val: string): string =>
    val
      .replace(/\\\\/g, '\u0000')
      .replace(/\\n/gi, '\n')
      .replace(/\\,/g, ',')
      .replace(/\\;/g, ';')
      .replace(/\u0000/g, '\\')
      .trim();

  const splitICSPropertyLine = (line: string): { propName: string; propValue: string } | null => {
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ':' && !inQuotes) {
        const propName = line.slice(0, i).split(';')[0].trim().toUpperCase();
        const propValue = line.slice(i + 1);
        return propName ? { propName, propValue } : null;
      }
    }
    return null;
  };

  blocks.forEach((blk, idx) => {
    const endIdx = blk.indexOf('END:VEVENT');
    const body = (endIdx >= 0 ? blk.slice(0, endIdx) : blk).replace(/\r?\n[ \t]/g, '');
    const lines = body.split(/\r?\n/);
    let summary = 'Evento Importado';
    let description = '';
    let location = '';
    let dtStart = new Date().toISOString();
    let dtEnd = new Date(Date.now() + 3600000).toISOString();
    let startYmd: string | undefined;
    let endYmd: string | undefined;
    let isAllDay = false;
    let recurrenceRule: CalendarRecurrenceRule = 'none';
    let recurrenceUntil: string | undefined;

    for (const line of lines) {
      const parsedLine = splitICSPropertyLine(line);
      if (!parsedLine) continue;
      const { propName, propValue } = parsedLine;

      if (propName === 'SUMMARY') summary = unescapeICSText(propValue);
      else if (propName === 'DESCRIPTION') description = unescapeICSText(propValue);
      else if (propName === 'LOCATION') location = unescapeICSText(propValue);
      else if (propName === 'DTSTART') {
        const res = parseICSDate(line);
        dtStart = res.iso;
        startYmd = res.ymd;
        if (res.isDateOnly) isAllDay = true;
      } else if (propName === 'DTEND') {
        const res = parseICSDate(line);
        dtEnd = res.iso;
        endYmd = res.ymd;
      } else if (propName === 'RRULE') {
        const parsedRule = parseRRuleToRecurrence([propValue]);
        recurrenceRule = parsedRule.rule;
        recurrenceUntil = parsedRule.until;
      }
    }

    if (isAllDay && startYmd) {
      const range = parseAllDayDateRange(startYmd, endYmd);
      dtStart = range.startIso;
      dtEnd = range.endIso;
    }

    parsed.push({
      id: `ev_ics_${Date.now()}_${idx}`,
      title: summary,
      description,
      location,
      start: dtStart,
      end: dtEnd,
      isAllDay,
      recurrenceRule,
      recurrenceUntil,
      recurrence: buildRRuleFromRecurrence(recurrenceRule, recurrenceUntil),
      calendarId: 'primary',
      color: '#039BE5',
      entryType: 'event',
    });
  });

  return parsed;
}

export function createDemoCalendarBundle(nowMs = Date.now()): {
  calendars: CalendarListEntry[];
  events: EnrichedCalendarEvent[];
} {
  const base = new Date(nowMs);
  const makeLocal = (dayOffset: number, hour: number, minute = 0) => {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + dayOffset, hour, minute, 0, 0);
    return d.toISOString();
  };
  const makeAllDay = (startOffset: number, spanDays = 1) => {
    const s = new Date(base.getFullYear(), base.getMonth(), base.getDate() + startOffset, 0, 0, 0, 0);
    const e = new Date(base.getFullYear(), base.getMonth(), base.getDate() + startOffset + Math.max(0, spanDays - 1), 23, 59, 59, 999);
    return { start: s.toISOString(), end: e.toISOString() };
  };

  const calendars: CalendarListEntry[] = [
    {
      id: 'primary',
      name: 'Agenda principal',
      color: '#2563EB',
      checked: true,
      accessRole: 'owner',
      accountId: 'produto@empresa.com',
      accountEmail: 'produto@empresa.com',
      accountColor: '#2563EB',
    },
    {
      id: 'cal_projetos',
      name: 'Projetos & Produto',
      color: '#059669',
      checked: true,
      accessRole: 'owner',
      accountId: 'consultoria@studio.dev',
      accountEmail: 'consultoria@studio.dev',
      accountColor: '#059669',
    },
    {
      id: 'cal_equipe',
      name: 'Equipe & Feriados',
      color: '#8E24AA',
      checked: true,
      accessRole: 'reader',
      accountId: 'produto@empresa.com',
      accountEmail: 'produto@empresa.com',
      accountColor: '#2563EB',
    },
  ];

  const offsite = makeAllDay(1, 2);
  const ooo = makeAllDay(3, 1);

  const events: EnrichedCalendarEvent[] = [
    {
      id: 'demo_ev_daily',
      title: 'Daily Standup — Produto',
      start: makeLocal(0, 9, 0),
      end: makeLocal(0, 9, 30),
      calendarId: 'primary',
      color: '#039BE5',
      colorId: '7',
      entryType: 'event',
      recurrenceRule: 'weekdays',
      recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'],
      location: 'Google Meet',
      meetLink: 'https://meet.google.com/prd-dly-stnd',
      description: 'Alinhamento rápido de entregas do dia, bloqueios e prioridades do sprint.',
      notificationMinutes: 10,
      busyStatus: 'busy',
      visibility: 'default',
      guests: [
        { email: 'ana.costa@workspace.local', name: 'Ana Costa', responseStatus: 'accepted' },
        { email: 'rafael.lima@workspace.local', name: 'Rafael Lima', responseStatus: 'accepted' },
        { email: 'juliana.melo@workspace.local', name: 'Juliana Melo', responseStatus: 'tentative' },
      ],
      guestPermissions: { canInviteOthers: true, canSeeOtherGuests: true },
      isDemo: true,
    },
    {
      id: 'demo_ev_roadmap',
      title: 'Revisão de Roadmap Q4',
      start: makeLocal(0, 10, 30),
      end: makeLocal(0, 11, 30),
      calendarId: 'cal_projetos',
      color: '#33B679',
      colorId: '2',
      entryType: 'event',
      location: 'Sala Paulista + Google Meet',
      meetLink: 'https://meet.google.com/rdm-q4-plan',
      description: 'Priorização de entregas da Agenda, Drive e integrações do trimestre.',
      notificationMinutes: 15,
      busyStatus: 'busy',
      visibility: 'default',
      guests: [
        { email: 'ana.costa@workspace.local', name: 'Ana Costa', responseStatus: 'accepted', organizer: true },
        { email: 'marcos.silva@workspace.local', name: 'Marcos Silva', responseStatus: 'needsAction' },
      ],
      attachments: [
        { id: 'doc_roadmap_q4', name: 'Roadmap_Q4_Produto.gdoc', type: 'document' },
      ],
      guestPermissions: { canInviteOthers: true, canSeeOtherGuests: true },
      isDemo: true,
    },
    {
      id: 'demo_ev_overlap',
      title: 'Sync rápido de Design',
      start: makeLocal(0, 11, 0),
      end: makeLocal(0, 11, 45),
      calendarId: 'primary',
      color: '#F4511E',
      colorId: '6',
      entryType: 'event',
      location: 'Google Meet',
      meetLink: 'https://meet.google.com/dsn-sync-ui',
      description: 'Revisão de espaçamento mobile e acessibilidade dos novos controles.',
      notificationMinutes: 10,
      busyStatus: 'busy',
      guests: [
        { email: 'juliana.melo@workspace.local', name: 'Juliana Melo', responseStatus: 'accepted' },
      ],
      isDemo: true,
    },
    {
      id: 'demo_ev_focus',
      title: 'Tempo de foco — Arquitetura',
      start: makeLocal(0, 14, 0),
      end: makeLocal(0, 16, 0),
      calendarId: 'primary',
      color: '#2563EB',
      colorId: '9',
      entryType: 'focusTime',
      autoDeclineMeetings: true,
      busyStatus: 'busy',
      notificationMinutes: 5,
      description: 'Bloco protegido para revisão de código e documentação técnica.',
      isDemo: true,
    },
    {
      id: 'demo_ev_1on1',
      title: '1:1 Liderança & Carreira',
      start: makeLocal(1, 15, 0),
      end: makeLocal(1, 15, 45),
      calendarId: 'primary',
      color: '#8E24AA',
      colorId: '3',
      entryType: 'event',
      recurrenceRule: 'biweekly',
      recurrence: ['RRULE:FREQ=WEEKLY;INTERVAL=2'],
      location: 'Google Meet',
      meetLink: 'https://meet.google.com/one-one-lead',
      description: 'Feedback quinzenal, metas do mês e próximos desafios.',
      notificationMinutes: 15,
      busyStatus: 'busy',
      visibility: 'private',
      guests: [
        { email: 'ana.costa@workspace.local', name: 'Ana Costa', responseStatus: 'accepted' },
      ],
      isDemo: true,
    },
    {
      id: 'demo_ev_offsite',
      title: 'Planejamento Trimestral (2 dias)',
      start: offsite.start,
      end: offsite.end,
      isAllDay: true,
      calendarId: 'cal_projetos',
      color: '#0B8043',
      colorId: '10',
      entryType: 'event',
      busyStatus: 'free',
      location: 'Escritório Central',
      description: 'Sessões presenciais de alinhamento estratégico e métricas do trimestre.',
      isDemo: true,
    },
    {
      id: 'demo_ev_demo_review',
      title: 'Review Semanal com Clientes',
      start: makeLocal(2, 10, 0),
      end: makeLocal(2, 11, 0),
      calendarId: 'cal_equipe',
      color: '#8E24AA',
      colorId: '3',
      entryType: 'event',
      location: 'Google Meet',
      meetLink: 'https://meet.google.com/rev-cli-wk',
      description: 'Demonstração das entregas da semana e coleta de feedback.',
      notificationMinutes: 30,
      busyStatus: 'busy',
      guests: [
        { email: 'cliente.piloto@empresa.com', name: 'Equipe Piloto', responseStatus: 'accepted' },
      ],
      isDemo: true,
    },
    {
      id: 'demo_ev_ooo',
      title: 'Ausente do escritório (Consulta)',
      start: ooo.start,
      end: ooo.end,
      isAllDay: true,
      calendarId: 'primary',
      color: '#D50000',
      colorId: '11',
      entryType: 'outOfOffice',
      autoDeclineMeetings: true,
      busyStatus: 'busy',
      description: 'Recusar automaticamente novos convites durante o período.',
      isDemo: true,
    },
  ];

  const eventsWithAccount: EnrichedCalendarEvent[] = events.map((ev) => {
    const isConsultoria = ev.calendarId === 'cal_projetos';
    return {
      ...ev,
      accountId: isConsultoria ? 'consultoria@studio.dev' : 'produto@empresa.com',
      accountEmail: isConsultoria ? 'consultoria@studio.dev' : 'produto@empresa.com',
      accountColor: isConsultoria ? '#059669' : '#2563EB',
    };
  });

  return { calendars, events: eventsWithAccount };
}

function normCalAccountId(raw?: string): string {
  return (raw || '').trim().toLowerCase();
}

export function buildCrossAccountHoldEvents(
  sourceEvent: CalendarEvent,
  accounts: Array<{ id: string; email: string; color?: string }>,
  existingEvents: CalendarEvent[],
): Array<Omit<CalendarEvent, 'id'>> {
  const sourceAcc = normCalAccountId(sourceEvent.accountId || sourceEvent.accountEmail || '');
  const sourceBaseId = getBaseCalendarEventId(sourceEvent.id);
  const srcStartMs = new Date(sourceEvent.start).getTime();
  const srcEndMs = new Date(sourceEvent.end).getTime();
  if (Number.isNaN(srcStartMs) || Number.isNaN(srcEndMs)) return [];

  const seenTargets = new Set<string>();
  const holds: Array<Omit<CalendarEvent, 'id'>> = [];

  for (const acc of accounts) {
    const accId = normCalAccountId(acc.id || acc.email);
    const accEmail = (acc.email || acc.id || '').trim();
    if (!accId || !accEmail || accId === sourceAcc || seenTargets.has(accId)) continue;
    seenTargets.add(accId);

    const alreadyBlocked = existingEvents.some((ev) => {
      const evAcc = normCalAccountId(ev.accountId || ev.accountEmail || '');
      if (evAcc !== accId) return false;
      if (ev.mirroredFromEventId && ev.mirroredFromEventId === sourceBaseId) return true;
      if (ev.busyStatus === 'free') return false;
      const evS = new Date(ev.start).getTime();
      const evE = new Date(ev.end).getTime();
      return Math.abs(evS - srcStartMs) < 60_000 && Math.abs(evE - srcEndMs) < 60_000;
    });
    if (alreadyBlocked) continue;

    holds.push({
      title: 'Ocupado (Compromisso em outra conta)',
      start: new Date(srcStartMs).toISOString(),
      end: new Date(srcEndMs).toISOString(),
      isAllDay: sourceEvent.isAllDay,
      calendarId: `${accId}::primary`,
      rawCalendarId: 'primary',
      accountId: accId,
      accountEmail: accEmail,
      accountColor: acc.color,
      color: '#616161',
      entryType: 'event',
      busyStatus: 'busy',
      visibility: 'private',
      sendUpdates: 'none',
      description: 'Horário bloqueado automaticamente pelo Google OS para evitar conflito entre contas.',
      mirroredFromEventId: sourceBaseId,
      isDemo: false,
    });
  }

  return holds;
}

export interface FreeSlotSuggestion {
  dateStr: string;
  startTime: string;
  endTime: string;
  startIso: string;
  endIso: string;
  label: string;
}

function formatDateInputLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatTimeHmLocal(totalMins: number): string {
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function findNextFreeSlotsAcrossAccounts(
  events: CalendarEvent[],
  options: {
    date: Date;
    durationMinutes?: number;
    workStartHour?: number;
    workEndHour?: number;
    maxSlots?: number;
    excludeEventId?: string;
    minStartMs?: number;
  },
): FreeSlotSuggestion[] {
  const duration = Math.max(15, Math.round(options.durationMinutes ?? 60));
  const workStartMin = Math.max(0, Math.min(23, options.workStartHour ?? 8)) * 60;
  const workEndMin = Math.max(workStartMin + duration, Math.min(24, options.workEndHour ?? 19) * 60);
  const maxSlots = Math.max(1, options.maxSlots ?? 4);
  const excludeBase = options.excludeEventId ? getBaseCalendarEventId(options.excludeEventId) : null;

  const baseDay = new Date(options.date.getFullYear(), options.date.getMonth(), options.date.getDate());
  const todayStr = formatDateInputLocal(new Date());
  const suggestions: FreeSlotSuggestion[] = [];

  for (let offset = 0; offset < 3 && suggestions.length < maxSlots; offset += 1) {
    const day = new Date(baseDay);
    day.setDate(baseDay.getDate() + offset);
    const dayStartMs = day.getTime();
    const dateStr = formatDateInputLocal(day);

    const dayEvents = expandEventsForDay(events, day, [], false);
    const busyIntervals: Array<[number, number]> = [];

    for (const ev of dayEvents) {
      if (excludeBase && getBaseCalendarEventId(ev.id) === excludeBase) continue;
      if (ev.busyStatus === 'free') continue;
      if (ev.entryType === 'task' && (ev as EnrichedCalendarEvent & { completed?: boolean }).completed) continue;
      if (ev.isAllDay && ev.entryType !== 'outOfOffice') continue;

      const sMs = new Date(ev.start).getTime();
      const eMs = new Date(ev.end).getTime();
      if (Number.isNaN(sMs) || Number.isNaN(eMs) || eMs <= sMs) continue;

      const sMin = Math.max(workStartMin, Math.floor((sMs - dayStartMs) / 60_000));
      const eMin = Math.min(workEndMin, Math.ceil((eMs - dayStartMs) / 60_000));
      if (eMin > sMin) busyIntervals.push([sMin, eMin]);
    }

    busyIntervals.sort((a, b) => a[0] - b[0]);
    const merged: Array<[number, number]> = [];
    for (const iv of busyIntervals) {
      const prev = merged[merged.length - 1];
      if (!prev || iv[0] > prev[1]) {
        merged.push([...iv]);
      } else {
        prev[1] = Math.max(prev[1], iv[1]);
      }
    }

    let earliestMin = workStartMin;
    if (options.minStartMs && options.minStartMs > dayStartMs) {
      const deltaMin = Math.ceil((options.minStartMs - dayStartMs) / 60_000);
      earliestMin = Math.max(workStartMin, Math.ceil(deltaMin / 15) * 15);
    }

    let cursorMin = earliestMin;
    for (let i = 0; i <= merged.length && suggestions.length < maxSlots; i += 1) {
      const gapEnd = i < merged.length ? merged[i][0] : workEndMin;
      if (gapEnd - cursorMin >= duration) {
        const slotStart = cursorMin;
        const slotEnd = cursorMin + duration;
        const startTime = formatTimeHmLocal(slotStart);
        const endTime = formatTimeHmLocal(slotEnd);
        const startIso = new Date(dayStartMs + slotStart * 60_000).toISOString();
        const endIso = new Date(dayStartMs + slotEnd * 60_000).toISOString();
        const dayPrefix =
          dateStr === todayStr
            ? 'Hoje'
            : `${String(day.getDate()).padStart(2, '0')}/${String(day.getMonth() + 1).padStart(2, '0')}`;
        suggestions.push({
          dateStr,
          startTime,
          endTime,
          startIso,
          endIso,
          label: `${dayPrefix} ${startTime} - ${endTime}`,
        });
      }
      if (i < merged.length) {
        cursorMin = Math.max(cursorMin, Math.ceil(merged[i][1] / 15) * 15);
      }
    }
  }

  return suggestions;
}

export interface TimeInterval {
  start: number;
  end: number;
}

export function mergeTimeIntervals(intervals: TimeInterval[]): TimeInterval[] {
  const sorted = intervals.filter((i) => i.end > i.start).sort((a, b) => a.start - b.start);
  const merged: TimeInterval[] = [];
  for (const next of sorted) {
    const last = merged[merged.length - 1];
    if (last && next.start <= last.end) last.end = Math.max(last.end, next.end);
    else merged.push({ ...next });
  }
  return merged;
}

/** Free slots in half hour steps. Hours are device time, 08 to 18 on weekdays unless told otherwise. */
export function findFreeMeetingSlots(
  busy: TimeInterval[],
  fromMs: number,
  toMs: number,
  durationMs: number,
  limit = 20,
  options?: { workHours?: { start: number; end: number }; includeWeekends?: boolean },
): TimeInterval[] {
  const hours = options?.workHours || { start: 8, end: 18 };
  const taken = mergeTimeIntervals(busy);
  const step = 30 * 60_000;
  const slots: TimeInterval[] = [];
  for (let start = Math.ceil(fromMs / step) * step; start + durationMs <= toMs && slots.length < limit; start += step) {
    const from = new Date(start);
    const end = start + durationMs;
    const dayStart = new Date(from).setHours(0, hours.start * 60, 0, 0);
    const dayEnd = new Date(from).setHours(0, hours.end * 60, 0, 0);
    const weekend = from.getDay() === 0 || from.getDay() === 6;
    if ((weekend && !options?.includeWeekends) || start < dayStart || end > dayEnd) continue;
    const clash = taken.find((b) => b.start < end && b.end > start);
    if (clash) continue;
    slots.push({ start, end });
    start = end - step;
  }
  return slots;
}

/**
 * Rewrites a series rule when the whole series moves to another day. Returns undefined when the rule
 * needs no change and throws when no single rewrite would be right.
 */
export function shiftRecurrenceRule(
  recurrence: string[] | undefined,
  oldStartIso: string,
  newStartIso: string,
  timeZone?: string,
): string[] | undefined {
  const dayOf = (iso: string) => {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
      .format(new Date(iso))
      .split('-')
      .map(Number);
    const [year, month, day] = parts;
    return {
      month,
      day,
      weekday: ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][new Date(Date.UTC(year, month - 1, day)).getUTCDay()],
      lastOfMonth: day === new Date(Date.UTC(year, month, 0)).getUTCDate(),
      lastOfWeekday: day + 7 > new Date(Date.UTC(year, month, 0)).getUTCDate(),
      key: `${year}-${month}-${day}`,
    };
  };
  const before = dayOf(oldStartIso);
  const after = dayOf(newStartIso);
  if (before.key === after.key) return undefined;
  const refuse = () => {
    throw new Error('Esta série tem uma regra com vários dias. Mude a repetição ou altere só este evento.');
  };
  let changed = false;
  const next = (recurrence || []).map((line) => {
    if (!line.startsWith('RRULE:')) return line;
    const parts = line.slice('RRULE:'.length).split(';').map((part) => part.split('='));
    for (const part of parts) {
      const [name, value] = part;
      if (name === 'BYSETPOS' || name === 'BYYEARDAY' || name === 'BYWEEKNO') refuse();
      if (name !== 'BYDAY' && name !== 'BYMONTHDAY' && name !== 'BYMONTH') continue;
      if (value.includes(',')) refuse();
      if (name === 'BYDAY') {
        const ordinal = value.slice(0, -2);
        const nextOrdinal = !ordinal ? '' : Number(ordinal) < 0 && after.lastOfWeekday ? '-1' : String(Math.ceil(after.day / 7));
        part[1] = `${nextOrdinal}${after.weekday}`;
      } else if (name === 'BYMONTHDAY') {
        part[1] = Number(value) < 0 && after.lastOfMonth ? value : String(after.day);
      } else {
        part[1] = String(after.month);
      }
      changed = changed || part[1] !== value;
    }
    return `RRULE:${parts.map((part) => part.join('=')).join(';')}`;
  });
  return changed ? next : undefined;
}

/** Fields of an edit that really differ from the event; only these are sent to Google. */
export function changedCalendarFields(current: CalendarEvent, data: Partial<CalendarEvent>): Set<string> {
  const normalize = (key: string, value: unknown): string => {
    if (key === 'start' || key === 'end') return String(Date.parse(String(value)));
    if (key === 'guests') {
      return JSON.stringify(((value as CalendarEvent['guests']) || []).map((g) => g.email.toLowerCase()).sort());
    }
    if (value === undefined || value === '' || value === false || value === 'none') return '';
    if (Array.isArray(value) && value.length === 0) return '';
    return JSON.stringify(value);
  };
  const keys = [
    'title', 'description', 'location', 'start', 'end', 'isAllDay', 'timeZone', 'busyStatus', 'visibility',
    'color', 'colorId', 'notificationMinutes', 'guestPermissions', 'recurrence', 'recurrenceRule',
    'recurrenceUntil', 'attachments', 'guests', 'entryType', 'autoDeclineMeetings', 'mirroredFromEventId',
  ] as const;
  const changed = new Set<string>();
  for (const key of keys) {
    if (data[key] === undefined || normalize(key, data[key]) === normalize(key, current[key])) continue;
    changed.add(key);
  }
  return changed;
}
