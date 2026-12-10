import { normalizeAccountId, type ConnectedAccountRecord } from './accountsStore';
import type { CalendarEvent, CalendarListEntry } from './GASBridge';
import type { EmailItem } from './mailLogic';
import { emailBelongsToFolder } from './mailLogic';
import { isConsumerGmailAddress, type ChatSpace } from './chatLogic';

export function buildNamespacedCalendarId(accountId: string, rawCalendarId: string): string {
  const norm = normalizeAccountId(accountId);
  const cleanRaw = (rawCalendarId || 'primary').trim() || 'primary';
  if (!norm) return cleanRaw;
  if (cleanRaw.includes('::')) return cleanRaw;
  return `${norm}::${cleanRaw}`;
}

export function parseNamespacedCalendarId(calendarId?: string | null): {
  accountId: string;
  rawCalendarId: string;
} {
  const clean = (calendarId || 'primary').trim() || 'primary';
  const idx = clean.indexOf('::');
  if (idx === -1) {
    return { accountId: '', rawCalendarId: clean };
  }
  return {
    accountId: normalizeAccountId(clean.slice(0, idx)),
    rawCalendarId: clean.slice(idx + 2) || 'primary',
  };
}

export function tagCalendarWithAccount(
  cal: CalendarListEntry,
  account: { accountId: string; accountEmail: string; accountColor?: string },
): CalendarListEntry {
  const norm = normalizeAccountId(account.accountId || account.accountEmail);
  const parsed = parseNamespacedCalendarId(cal.id);
  const rawCalendarId = cal.rawCalendarId || parsed.rawCalendarId || 'primary';
  return {
    ...cal,
    id: norm ? buildNamespacedCalendarId(norm, rawCalendarId) : cal.id,
    rawCalendarId,
    accountId: norm || cal.accountId,
    accountEmail: account.accountEmail || cal.accountEmail,
    accountColor: account.accountColor || cal.accountColor || cal.color,
  };
}

export function tagEventWithAccount(
  ev: CalendarEvent,
  account: { accountId: string; accountEmail: string; accountColor?: string },
): CalendarEvent {
  const norm = normalizeAccountId(account.accountId || account.accountEmail);
  const parsed = parseNamespacedCalendarId(ev.calendarId);
  const rawCalendarId = ev.rawCalendarId || parsed.rawCalendarId || 'primary';
  return {
    ...ev,
    calendarId: norm ? buildNamespacedCalendarId(norm, rawCalendarId) : ev.calendarId,
    rawCalendarId,
    accountId: norm || ev.accountId,
    accountEmail: account.accountEmail || ev.accountEmail,
    accountColor: account.accountColor || ev.accountColor || ev.color,
  };
}

export function filterCalendarsByAccount(
  calendars: CalendarListEntry[],
  selectedAccountId: 'all' | string,
): CalendarListEntry[] {
  if (!selectedAccountId || selectedAccountId === 'all') return calendars;
  const norm = normalizeAccountId(selectedAccountId);
  return calendars.filter((cal) => {
    const calAcc = normalizeAccountId(cal.accountId || cal.accountEmail || parseNamespacedCalendarId(cal.id).accountId);
    return calAcc === norm;
  });
}

export function filterEventsByAccount<T extends CalendarEvent>(
  events: T[],
  selectedAccountId: 'all' | string,
): T[] {
  if (!selectedAccountId || selectedAccountId === 'all') return events;
  const norm = normalizeAccountId(selectedAccountId);
  return events.filter((ev) => {
    const evAcc = normalizeAccountId(ev.accountId || ev.accountEmail || parseNamespacedCalendarId(ev.calendarId).accountId);
    return evAcc === norm;
  });
}

export interface AccountSummaryMetrics {
  accountId: string;
  unreadEmails: number;
  todayEvents: number;
  unreadChats: number;
}

export function computeAccountSummaryMetrics(
  accounts: ConnectedAccountRecord[],
  sources: {
    emails: EmailItem[];
    events: CalendarEvent[];
    chatSpaces: ChatSpace[];
  },
  now = new Date(),
): Record<string, AccountSummaryMetrics> {
  const result: Record<string, AccountSummaryMetrics> = {};
  const todayStr = now.toDateString();

  for (const acc of accounts) {
    const norm = normalizeAccountId(acc.id || acc.email);
    result[norm] = {
      accountId: norm,
      unreadEmails: 0,
      todayEvents: 0,
      unreadChats: 0,
    };
  }

  for (const email of sources.emails) {
    if (!emailBelongsToFolder(email, 'inbox') || email.read || email.isMuted) continue;
    const norm = normalizeAccountId(email.accountId || email.accountEmail || '');
    if (norm && result[norm]) {
      result[norm].unreadEmails += 1;
    }
  }

  for (const ev of sources.events) {
    const startDate = new Date(ev.start);
    if (Number.isNaN(startDate.getTime()) || startDate.toDateString() !== todayStr) continue;
    const norm = normalizeAccountId(ev.accountId || ev.accountEmail || parseNamespacedCalendarId(ev.calendarId).accountId);
    if (norm && result[norm]) {
      result[norm].todayEvents += 1;
    }
  }

  for (const sp of sources.chatSpaces) {
    const norm = normalizeAccountId(sp.accountId || sp.accountEmail || '');
    if (norm && result[norm]) {
      result[norm].unreadChats += Math.max(0, sp.unreadCount || 0);
    }
  }

  return result;
}

export interface UnifiedHubTotals {
  unreadEmails: number;
  totalInboxEmails: number;
  todayEvents: number;
  upcomingEvents: number;
  unreadChats: number;
  totalChatSpaces: number;
}

export function computeUnifiedHubTotals(
  sources: {
    emails: EmailItem[];
    events: CalendarEvent[];
    chatSpaces: ChatSpace[];
  },
  selectedAccountId: 'all' | string = 'all',
  now = new Date(),
): UnifiedHubTotals {
  const norm = selectedAccountId !== 'all' ? normalizeAccountId(selectedAccountId) : '';
  const todayStr = now.toDateString();
  const nowMs = now.getTime();

  const scopedEmails = sources.emails.filter((e) => {
    if (!emailBelongsToFolder(e, 'inbox') || e.isMuted) return false;
    if (!norm) return true;
    return normalizeAccountId(e.accountId || e.accountEmail || '') === norm;
  });

  const scopedEvents = filterEventsByAccount(sources.events, selectedAccountId);
  const todayEvents = scopedEvents.filter((ev) => {
    const d = new Date(ev.start);
    return !Number.isNaN(d.getTime()) && d.toDateString() === todayStr;
  }).length;
  const upcomingEvents = scopedEvents.filter((ev) => {
    const endMs = new Date(ev.end).getTime();
    return Number.isFinite(endMs) && endMs >= nowMs;
  }).length;

  const scopedChats = sources.chatSpaces.filter((sp) => {
    if (!norm) return true;
    return normalizeAccountId(sp.accountId || sp.accountEmail || '') === norm;
  });

  return {
    unreadEmails: scopedEmails.filter((e) => !e.read).length,
    totalInboxEmails: scopedEmails.length,
    todayEvents,
    upcomingEvents,
    unreadChats: scopedChats.reduce((sum, sp) => sum + Math.max(0, sp.unreadCount || 0), 0),
    totalChatSpaces: scopedChats.length,
  };
}

export function buildUnifiedSearchFilter<T>(
  items: T[],
  query: string,
  extractor: (item: T) => string,
): T[] {
  const q = (query || '').trim().toLowerCase();
  if (!q) return items;
  return items.filter((item) => extractor(item).toLowerCase().includes(q));
}

export type OrganizationKind = 'personal' | 'workspace';

export interface OrganizationIdentity {
  id: string;
  domain: string;
  label: string;
  kind: OrganizationKind;
}

export interface OrganizationOption extends OrganizationIdentity {
  color: string;
  accountIds: string[];
  accounts: ConnectedAccountRecord[];
}

const WORKSPACE_ONLY_LAUNCHER_APP_IDS = new Set(['chat']);

function formatDomainLabel(domain: string): string {
  const clean = domain.trim().toLowerCase();
  if (!clean) return 'Organização';
  const primarySegment = clean.split('.')[0] || clean;
  return primarySegment
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function extractAccountOrganization(
  emailOrAccount?: string | Pick<ConnectedAccountRecord, 'email' | 'id'> | null,
): OrganizationIdentity {
  const rawEmail =
    typeof emailOrAccount === 'string'
      ? emailOrAccount
      : emailOrAccount?.email || emailOrAccount?.id || '';
  const clean = rawEmail.trim().toLowerCase();
  const atIdx = clean.lastIndexOf('@');
  const domain = atIdx !== -1 ? clean.slice(atIdx + 1).trim() : '';

  if (!domain || isConsumerGmailAddress(clean)) {
    return {
      id: 'personal',
      domain: domain || 'gmail.com',
      label: 'Pessoal',
      kind: 'personal',
    };
  }

  return {
    id: `org:${domain}`,
    domain,
    label: formatDomainLabel(domain),
    kind: 'workspace',
  };
}

export function groupAccountsByOrganization(
  accounts: ConnectedAccountRecord[],
): OrganizationOption[] {
  const map = new Map<string, OrganizationOption>();

  for (const acc of accounts) {
    const identity = extractAccountOrganization(acc);
    const normId = normalizeAccountId(acc.id || acc.email);
    const existing = map.get(identity.id);
    if (existing) {
      if (normId && !existing.accountIds.includes(normId)) {
        existing.accountIds.push(normId);
      }
      existing.accounts.push(acc);
    } else {
      map.set(identity.id, {
        ...identity,
        color: acc.color || (identity.kind === 'personal' ? '#059669' : '#1A73E8'),
        accountIds: normId ? [normId] : [],
        accounts: [acc],
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === 'workspace' ? -1 : 1;
    }
    return a.label.localeCompare(b.label, 'pt-BR');
  });
}

export function filterAccountsByOrganization(
  accounts: ConnectedAccountRecord[],
  selectedOrgId: 'all' | string,
): ConnectedAccountRecord[] {
  if (!selectedOrgId || selectedOrgId === 'all') return accounts;
  return accounts.filter((acc) => extractAccountOrganization(acc).id === selectedOrgId);
}

function accountMatchesOrganization(
  accountRef: string | undefined | null,
  selectedOrgId: 'all' | string,
): boolean {
  if (!selectedOrgId || selectedOrgId === 'all') return true;
  const clean = normalizeAccountId(accountRef || '');
  if (!clean) return false;
  return extractAccountOrganization(clean).id === selectedOrgId;
}

export function filterEventsByOrganization<T extends CalendarEvent>(
  events: T[],
  selectedOrgId: 'all' | string,
): T[] {
  if (!selectedOrgId || selectedOrgId === 'all') return events;
  return events.filter((ev) => {
    const evAcc =
      ev.accountId || ev.accountEmail || parseNamespacedCalendarId(ev.calendarId).accountId;
    return accountMatchesOrganization(evAcc, selectedOrgId);
  });
}

export function filterEmailsByOrganization<T extends EmailItem>(
  emails: T[],
  selectedOrgId: 'all' | string,
): T[] {
  if (!selectedOrgId || selectedOrgId === 'all') return emails;
  return emails.filter((email) =>
    accountMatchesOrganization(email.accountId || email.accountEmail, selectedOrgId),
  );
}

export function filterChatSpacesByOrganization<T extends ChatSpace>(
  spaces: T[],
  selectedOrgId: 'all' | string,
): T[] {
  if (!selectedOrgId || selectedOrgId === 'all') return spaces;
  if (selectedOrgId === 'personal') return [];
  return spaces.filter((sp) =>
    accountMatchesOrganization(sp.accountId || sp.accountEmail, selectedOrgId),
  );
}

export function filterLauncherAppsByOrganization<T extends { id: string }>(
  apps: T[],
  selectedOrgId: 'all' | string,
  organizations: OrganizationOption[] = [],
): T[] {
  if (!selectedOrgId || selectedOrgId === 'all') return apps;
  const selectedOrg = organizations.find((org) => org.id === selectedOrgId);
  const isPersonal = selectedOrgId === 'personal' || selectedOrg?.kind === 'personal';

  if (isPersonal) {
    return apps.filter((app) => !WORKSPACE_ONLY_LAUNCHER_APP_IDS.has(app.id));
  }

  return apps;
}
