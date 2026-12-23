import { useSyncExternalStore } from 'react';
import { EMPTY_NOTIFICATIONS, DEFAULT_NOTIFICATION_PREFS, type NotificationPrefs, type NotificationState, type SyncChannel } from '../../utils/activityFeed';

export const HUB_FILTER_KEY = 'workspace_hub_filter_v1';
export const HUB_NOTIFICATIONS_KEY = 'workspace_hub_notifications_v1';
export const HUB_NOTIFY_PREFS_KEY = 'workspace_hub_notify_prefs_v1';

export interface HubFilter {
  orgId: string;
  accountId: string;
}

export type ChannelStatus = Partial<Record<SyncChannel, { lastOkAt: number | null; error: string | null }>>;

interface HubState {
  filter: HubFilter;
  accountBadges: Record<string, number>;
  sync: ChannelStatus;
}

function readJson<T extends object>(key: string, fallback: T): T {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) || 'null');
    return parsed && typeof parsed === 'object' ? { ...fallback, ...(parsed as Partial<T>) } : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
}

const ALL: HubFilter = { orgId: 'all', accountId: 'all' };
let state: HubState = {
  filter: typeof localStorage === 'undefined' ? ALL : readJson(HUB_FILTER_KEY, ALL),
  accountBadges: {},
  sync: {},
};
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};
const update = (patch: Partial<HubState>) => {
  state = { ...state, ...patch };
  listeners.forEach((cb) => cb());
};

export function setHubFilter(patch: Partial<HubFilter>): void {
  const filter = { ...state.filter, ...patch };
  if (filter.orgId === state.filter.orgId && filter.accountId === state.filter.accountId) return;
  writeJson(HUB_FILTER_KEY, filter);
  update({ filter });
}

export function publishAccountBadges(accountBadges: Record<string, number>): void {
  update({ accountBadges });
}

export function publishSyncStatus(sync: ChannelStatus): void {
  update({ sync });
}

export const useHubFilter = () => useSyncExternalStore(subscribe, () => state.filter);
export const useAccountBadges = () => useSyncExternalStore(subscribe, () => state.accountBadges);
export const useSyncStatus = () => useSyncExternalStore(subscribe, () => state.sync);

export const readNotifications = (): NotificationState => readJson(HUB_NOTIFICATIONS_KEY, EMPTY_NOTIFICATIONS);
export const writeNotifications = (value: NotificationState) => writeJson(HUB_NOTIFICATIONS_KEY, value);
export const readNotifyPrefs = (): NotificationPrefs => readJson(HUB_NOTIFY_PREFS_KEY, DEFAULT_NOTIFICATION_PREFS);
export const writeNotifyPrefs = (value: NotificationPrefs) => writeJson(HUB_NOTIFY_PREFS_KEY, value);

/** Raw chat preferences (written by ChatApp), usable as a memo dependency. */
export const readChatPrefsRaw = (): string => {
  try {
    return localStorage.getItem('workspace_chat_space_prefs_v1') || '';
  } catch {
    return '';
  }
};

export function parseMutedChatIds(raw: string): Set<string> {
  try {
    const ids = (JSON.parse(raw || '{}') as { mutedIds?: unknown }).mutedIds;
    return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

export function clearHubStorage(): void {
  try {
    for (const key of [HUB_FILTER_KEY, HUB_NOTIFICATIONS_KEY, HUB_NOTIFY_PREFS_KEY]) localStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
  update({ filter: ALL, accountBadges: {}, sync: {} });
}
