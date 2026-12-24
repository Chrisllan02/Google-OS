import { flattenTasks } from './tasksLogic';
import type { CalendarEvent, DriveItem, EmailItem, NoteItem, TaskItem } from './GASBridge';
import type { EnrichedDriveItem } from './driveLogic';

export type SearchTypeFilter = 'all' | 'files' | 'emails' | 'events' | 'tasks' | 'notes';
export type SearchDateFilter = 'any' | 'today' | '7d' | '30d';

export interface WorkspaceSearchInput {
  emails: EmailItem[];
  files: EnrichedDriveItem[];
  events: CalendarEvent[];
  tasks?: TaskItem[];
  notes?: NoteItem[];
}

export interface SearchFilterOptions {
  query: string;
  typeFilter: SearchTypeFilter;
  dateFilter: SearchDateFilter;
  senderFilter: string;
  fileTypeSubfilter?: string;
  now?: Date;
}

export interface FilteredSearchResults {
  emails: EmailItem[];
  files: DriveItem[];
  events: CalendarEvent[];
  tasks: TaskItem[];
  notes: NoteItem[];
}

export const SEARCH_HISTORY_KEY = 'workspace_search_history_v1';

export function parseSearchOperators(rawQuery: string): {
  cleanQuery: string;
  fromToken: string;
  fromTokens: string[];
  typeToken: string;
  typeTokens: string[];
  starredOnly: boolean;
  unreadOnly: boolean;
  hasAttachmentOnly: boolean;
} {
  let clean = rawQuery;
  const fromTokens: string[] = [];
  const typeTokens: string[] = [];
  let starredOnly = false;
  let unreadOnly = false;
  let hasAttachmentOnly = false;

  for (const match of clean.matchAll(/\bfrom:([^\s]+)/gi)) {
    const token = (match[1] || '').trim().toLowerCase();
    if (token && !fromTokens.includes(token)) {
      fromTokens.push(token);
    }
  }
  clean = clean.replace(/\bfrom:([^\s]+)/gi, '');

  for (const match of clean.matchAll(/\btype:([^\s]+)/gi)) {
    const token = (match[1] || '').trim().toLowerCase();
    if (token && !typeTokens.includes(token)) {
      typeTokens.push(token);
    }
  }
  clean = clean.replace(/\btype:([^\s]+)/gi, '');

  if (/\bis:starred\b/i.test(clean)) {
    starredOnly = true;
    clean = clean.replace(/\bis:starred\b/gi, '');
  }

  if (/\bis:unread\b/i.test(clean)) {
    unreadOnly = true;
    clean = clean.replace(/\bis:unread\b/gi, '');
  }

  if (/\bhas:attachment\b/i.test(clean)) {
    hasAttachmentOnly = true;
    clean = clean.replace(/\bhas:attachment\b/gi, '');
  }

  return {
    cleanQuery: clean.replace(/\s+/g, ' ').trim().toLowerCase(),
    fromToken: fromTokens[0] || '',
    fromTokens,
    typeToken: typeTokens[0] || '',
    typeTokens,
    starredOnly,
    unreadOnly,
    hasAttachmentOnly,
  };
}

function parseDateTimestamp(raw: string): number {
  const dateOnlyMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    return new Date(year, month - 1, day, 12, 0, 0, 0).getTime();
  }
  return Date.parse(raw);
}

function matchesDateFilter(isoOrLabel: string | undefined, dateFilter: SearchDateFilter, now: Date): boolean {
  if (dateFilter === 'any') return true;
  const trimmed = (isoOrLabel || '').trim();
  if (!trimmed) return false;

  const lowered = trimmed.toLowerCase();
  if (lowered.includes('hoje') || lowered === 'agora' || /^\d{1,2}:\d{2}$/.test(lowered)) {
    return true;
  }
  if (lowered.includes('ontem')) {
    return dateFilter !== 'today';
  }

  const parsed = parseDateTimestamp(trimmed);
  if (Number.isNaN(parsed)) {
    return dateFilter === '30d';
  }

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime();
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();

  // Never treat future dates beyond today as "Hoje" or "Últimos N dias"
  if (parsed > endOfToday) {
    return false;
  }

  if (dateFilter === 'today') {
    return parsed >= startOfToday && parsed <= endOfToday;
  }

  const diffDays = (now.getTime() - parsed) / (1000 * 60 * 60 * 24);
  if (dateFilter === '7d') return diffDays <= 7;
  return diffDays <= 30;
}

const FILE_SUBTYPES = new Set(['doc', 'sheet', 'slide', 'folder', 'pdf', 'image', 'file']);

function subTypeTargetsModule(subType: string, target: Exclude<SearchTypeFilter, 'all'>): boolean {
  if (FILE_SUBTYPES.has(subType)) return target === 'files';
  if (subType === 'mail' || subType === 'email' || subType === 'emails') return target === 'emails';
  if (subType === 'event' || subType === 'events' || subType === 'calendar') return target === 'events';
  if (subType === 'task' || subType === 'tasks') return target === 'tasks';
  if (subType === 'note' || subType === 'notes' || subType === 'keep') return target === 'notes';
  return target === 'files';
}

export function filterWorkspaceSearchResults(
  data: WorkspaceSearchInput,
  options: SearchFilterOptions
): FilteredSearchResults {
  const { cleanQuery, fromTokens, typeTokens, starredOnly, unreadOnly, hasAttachmentOnly } = parseSearchOperators(options.query);
  const explicitSender = options.senderFilter.trim().toLowerCase();
  const senderNeedles = explicitSender ? [explicitSender] : fromTokens;
  const explicitSubType = (options.fileTypeSubfilter || '').trim().toLowerCase();
  const activeSubTypes = (explicitSubType ? [explicitSubType] : typeTokens).filter((t) => t && t !== 'all');
  const now = options.now || new Date();

  const matchText = (...fields: Array<string | undefined>) => {
    if (!cleanQuery) return true;
    return fields.some((f) => (f || '').toLowerCase().includes(cleanQuery));
  };

  const matchSender = (...fields: Array<string | undefined>) => {
    if (senderNeedles.length === 0) return true;
    return senderNeedles.some((needle) => fields.some((f) => (f || '').toLowerCase().includes(needle)));
  };

  const allow = (target: Exclude<SearchTypeFilter, 'all'>) => {
    if (options.typeFilter !== 'all' && options.typeFilter !== target) return false;
    if (activeSubTypes.length === 0) return true;
    return activeSubTypes.some((subType) => subTypeTargetsModule(subType, target));
  };

  const fileSubtypesOnly = activeSubTypes.filter(
    (subType) => subType !== 'file' && subTypeTargetsModule(subType, 'files')
  );

  const emails = allow('emails')
    ? (data.emails || []).filter((e) => {
        if (!matchText(e.subject, e.preview, e.sender, e.senderEmail)) return false;
        if (!matchSender(e.sender, e.senderEmail)) return false;
        if (starredOnly && !e.isStarred) return false;
        if (unreadOnly && e.read) return false;
        if (hasAttachmentOnly && (!e.attachments || e.attachments.length === 0)) return false;
        if (!matchesDateFilter(e.time, options.dateFilter, now)) return false;
        return true;
      })
    : [];

  const files =
    allow('files') && !unreadOnly && !hasAttachmentOnly
      ? (data.files || []).filter((f: EnrichedDriveItem) => {
          if (f.trashed) return false;
          if (!matchText(f.name, f.owner, f.description, f.type)) return false;
          if (!matchSender(f.owner)) return false;
          if (fileSubtypesOnly.length > 0 && !fileSubtypesOnly.includes((f.type || '').toLowerCase())) {
            return false;
          }
          if (starredOnly && !f.isStarred) return false;
          if (!matchesDateFilter(f.modifiedIso || f.date, options.dateFilter, now)) return false;
          return true;
        })
      : [];

  const events =
    allow('events') && !unreadOnly && !hasAttachmentOnly && !starredOnly
      ? (data.events || []).filter((ev) => {
          if (!matchText(ev.title, ev.description, ev.location)) return false;
          if (
            senderNeedles.length > 0 &&
            !(ev.guests || []).some((g) => matchSender(g.name, g.email))
          ) {
            return false;
          }
          if (!matchesDateFilter(ev.start, options.dateFilter, now)) return false;
          return true;
        })
      : [];

  const tasks =
    allow('tasks') && !unreadOnly && !hasAttachmentOnly
      ? flattenTasks(data.tasks || []).filter((t) => {
          if (!matchText(t.title, t.details, t.linkedSource?.label)) return false;
          if (!matchSender(t.title, t.details)) return false;
          if (starredOnly && !t.starred) return false;
          if (!matchesDateFilter(t.date, options.dateFilter, now)) return false;
          return true;
        })
      : [];

  const notes =
    allow('notes') && !unreadOnly && !hasAttachmentOnly
      ? (data.notes || []).filter((n) => {
          if (n.trashed) return false;
          if (!matchText(n.title, n.content, (n.labels || []).join(' '))) return false;
          if (
            senderNeedles.length > 0 &&
            !(n.participants || []).some((p) => matchSender(p.name, p.email))
          ) {
            return false;
          }
          if (starredOnly && !n.pinned) return false;
          if (!matchesDateFilter(n.date, options.dateFilter, now)) return false;
          return true;
        })
      : [];

  return { emails, files, events, tasks, notes };
}

export function addSearchHistoryEntry(history: string[], query: string, maxItems = 8): string[] {
  const trimmed = query.trim();
  if (trimmed.length < 2) return history;
  const deduped = history.filter((item) => item.toLowerCase() !== trimmed.toLowerCase());
  return [trimmed, ...deduped].slice(0, maxItems);
}

export function removeSearchHistoryEntry(history: string[], query: string): string[] {
  return history.filter((item) => item !== query);
}
