import { useCallback, useEffect, useRef, useState } from 'react';
import {
  alertText,
  ingestNotifications,
  pruneNotifications,
  resolveNotifications,
  shouldAlert,
  type FeedItem,
  type NotificationEntry,
  type NotificationPrefs,
  type NotificationState,
} from '../../utils/activityFeed';
import {
  HUB_NOTIFICATIONS_KEY,
  readNotifications,
  readNotifyPrefs,
  writeNotifications,
  writeNotifyPrefs,
} from './hubStore';

const LOCK_NAME = 'gos-hub-notifications';
const OPEN_PARAM = 'gos-open';

const withLock = (run: () => void) => {
  if (navigator.locks) void navigator.locks.request(LOCK_NAME, async () => run());
  else run();
};

async function showAlert(entry: NotificationEntry, prefs: NotificationPrefs, onOpen: (e: NotificationEntry) => void) {
  const { title, body } = alertText(entry, prefs);
  const options = { body, tag: entry.key, icon: '/pwa-192x192.png', data: { gosId: entry.id } };
  try {
    const n = new Notification(title, options);
    n.onclick = () => {
      window.focus();
      n.close();
      onOpen(entry);
    };
  } catch {
    // Android only allows notifications through the service worker.
    const registration = await navigator.serviceWorker?.getRegistration();
    await registration?.showNotification(title, options);
  }
}

export function useNotifications(
  feed: FeedItem[],
  accountIds: string[],
  ready: ReadonlySet<string>,
  onOpen: (entry: NotificationEntry) => void,
) {
  const [state, setState] = useState<NotificationState>(readNotifications);
  const [prefs, setPrefs] = useState<NotificationPrefs>(readNotifyPrefs);
  const [minute, setMinute] = useState(0);
  const openRef = useRef(onOpen);
  openRef.current = onOpen;
  const accountKey = accountIds.join('|');
  // Only what this tab saw leave counts: another tab may hold older data.
  const previousFeedRef = useRef<FeedItem[]>([]);

  useEffect(() => {
    const timer = window.setInterval(() => setMinute((m) => m + 1), 60_000);
    const onStorage = (e: StorageEvent) => {
      if (e.key === HUB_NOTIFICATIONS_KEY) setState(readNotifications());
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    const before = previousFeedRef.current;
    previousFeedRef.current = feed;
    if (!accountKey) {
      previousFeedRef.current = [];
      setState(readNotifications());
      return;
    }
    withLock(() => {
      const current = readNotifications();
      const ids = accountKey.split('|');
      const known = resolveNotifications(pruneNotifications(current, ids), before, feed);
      const res = ingestNotifications(known, feed, ids, ready, Date.now());
      if (res.state !== current) {
        writeNotifications(res.state);
        setState(res.state);
      }
      const currentPrefs = readNotifyPrefs();
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      for (const entry of res.fresh.filter((n) => shouldAlert(n, currentPrefs, new Date())).slice(0, 5)) {
        void showAlert(entry, currentPrefs, (e) => openRef.current(e));
      }
    });
  }, [feed, accountKey, ready, minute]);

  // Clicks on service worker notifications arrive as a message, or in the URL when no tab was open.
  useEffect(() => {
    const openById = (id: unknown) => {
      const entry = readNotifications().items.find((n) => n.id === id);
      if (entry) openRef.current(entry);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === 'gos-open-notification') openById(e.data.id);
    };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage);
  }, []);

  const pendingIdRef = useRef(new URLSearchParams(window.location.hash.slice(1)).get(OPEN_PARAM));
  useEffect(() => {
    const id = pendingIdRef.current;
    if (!id || !accountKey) return;
    const entry = readNotifications().items.find((n) => n.id === id);
    pendingIdRef.current = null;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    // Wait for the dashboard data that the target screen reads.
    if (entry) window.setTimeout(() => openRef.current(entry), 800);
  }, [accountKey]);

  const patchItems = useCallback((fn: (items: NotificationEntry[]) => NotificationEntry[]) => {
    withLock(() => {
      const current = readNotifications();
      const next = { ...current, items: fn(current.items) };
      writeNotifications(next);
      setState(next);
    });
  }, []);

  const updatePrefs = useCallback((patch: Partial<NotificationPrefs>) => {
    const next = { ...readNotifyPrefs(), ...patch };
    writeNotifyPrefs(next);
    setPrefs(next);
  }, []);

  return { items: state.items, prefs, updatePrefs, patchItems };
}

export type NotificationsApi = ReturnType<typeof useNotifications>;
