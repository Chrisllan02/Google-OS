import { useEffect, useRef, useState } from 'react';
import { bridge, type DashboardData } from '../../utils/GASBridge';
import { ensureFreshWorkspaceTokens } from '../../utils/firebase';
import { SYNC_INTERVALS, nextSyncDelay, pickBackgroundChannel, type SyncChannel } from '../../utils/activityFeed';
import { normalizeAccountId } from '../../utils/accountsStore';
import { publishSyncStatus, readNotifyPrefs, type ChannelStatus } from './hubStore';

const STAGGER: Record<SyncChannel, number> = { mail: 1_000, chat: 4_000, calendar: 7_000, tasks: 10_000 };

const LEADER_LOCK = 'gos-hub-sync-leader';

interface Run {
  patch: Partial<DashboardData>;
  synced: string[];
  failed: string[];
  /** Shown in account health; a pause or failure of one account never blocks the others. */
  problem: string | null;
}

const emailOf = (id: string) =>
  bridge.getConnectedAccounts({ provider: 'google' }).find((a) => normalizeAccountId(a.id) === id)?.email || id;

function outcome(patch: Partial<DashboardData>, synced: string[] = [], failed: string[] = [], paused: string[] = []): Run {
  const parts = [
    failed.length ? `Não sincronizou: ${failed.map(emailOf).join(', ')}` : '',
    paused.length ? `Pausada pelo Google: ${paused.map(emailOf).join(', ')}` : '',
  ].filter(Boolean);
  return { patch, synced, failed, problem: parts.join('. ') || null };
}

async function runChannel(channel: SyncChannel): Promise<Run> {
  if (channel === 'mail') {
    const res = await bridge.syncGmailNow({ forceFull: false });
    if (res.error) throw new Error(res.error);
    return outcome({ emails: res.emails, labels: res.labels }, res.syncedAccounts, res.failedAccounts, res.pausedAccounts);
  }
  if (channel === 'chat') {
    const res = await bridge.syncChatNow();
    return outcome({ chatSpaces: res.spaces, chatMessages: res.messagesBySpace }, res.syncedAccounts, res.failedAccounts);
  }
  if (channel === 'calendar') {
    const res = await bridge.syncCalendarNow();
    return outcome({ events: res.events, calendars: res.calendars }, res.syncedAccounts, res.failedAccounts);
  }
  const res = await bridge.syncTasksNow();
  if (!res.syncedRemote) throw new Error('Não foi possível ler as tarefas.');
  // Tasks kept only on this device have no account.
  return outcome({ tasks: res.tasks, taskLists: res.lists }, [...(res.syncedAccounts || []), ''], res.failedAccounts);
}

const noticesOn = () =>
  typeof Notification !== 'undefined' && Notification.permission === 'granted' && readNotifyPrefs().browser;

/**
 * One queue for every channel: nothing overlaps and nothing runs offline. A hidden tab only keeps
 * syncing when notices are on, slowly, and only in the leader tab.
 * Returns the `account:channel` pairs already read successfully.
 */
export function useBackgroundSync(options: {
  enabled: boolean;
  skip: ReadonlySet<SyncChannel>;
  onData: (patch: Partial<DashboardData>) => void;
}): ReadonlySet<string> {
  const { enabled } = options;
  const latest = useRef(options);
  latest.current = options;
  const [ready, setReady] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (!enabled) {
      setReady(new Set());
      publishSyncStatus({});
      return;
    }
    let cancelled = false;
    let busy = false;
    // A removed account starts over if it comes back, so its old items stay silent.
    const unsubscribe = bridge.subscribeConnectedAccounts((accounts) => {
      const ids = new Set(['', ...accounts.map((a) => normalizeAccountId(a.id))]);
      setReady((prev) => {
        const kept = [...prev].filter((key) => ids.has(key.slice(0, key.lastIndexOf(':'))));
        return kept.length === prev.size ? prev : new Set(kept);
      });
    }, { provider: 'google' });
    let leader = !navigator.locks;
    let resign: (() => void) | undefined;
    const abort = new AbortController();
    void navigator.locks
      ?.request(LEADER_LOCK, { signal: abort.signal }, () => {
        leader = true;
        return new Promise<void>((resolve) => {
          resign = resolve;
        });
      })
      .catch(() => undefined);
    const failures: Record<SyncChannel, number> = { mail: 0, chat: 0, calendar: 0, tasks: 0 };
    const nextAt: Record<SyncChannel, number> = { mail: 0, chat: 0, calendar: 0, tasks: 0 };
    const lastRunAt: Partial<Record<SyncChannel, number>> = {};
    const status: ChannelStatus = {};
    const scheduleSoon = () => {
      const now = Date.now();
      for (const c of Object.keys(nextAt) as SyncChannel[]) nextAt[c] = now + STAGGER[c];
    };
    scheduleSoon();

    const tick = async () => {
      if (busy || cancelled || !navigator.onLine) return;
      const hidden = document.visibilityState !== 'visible';
      const channel = pickBackgroundChannel({
        nextAt,
        lastRunAt,
        now: Date.now(),
        skip: latest.current.skip,
        hidden,
        leader,
        notices: hidden && noticesOn(),
      });
      if (!channel) return;
      busy = true;
      lastRunAt[channel] = Date.now();
      const failed = (message: string) => {
        failures[channel] += 1;
        status[channel] = { lastOkAt: status[channel]?.lastOkAt ?? null, error: message };
      };
      try {
        await ensureFreshWorkspaceTokens();
        if (cancelled) return;
        const run = await runChannel(channel);
        if (cancelled) return;
        latest.current.onData(run.patch);
        if (run.synced.length) {
          setReady((prev) => {
            const added = run.synced.map((id) => `${id}:${channel}`).filter((key) => !prev.has(key));
            return added.length ? new Set([...prev, ...added]) : prev;
          });
        }
        if (run.synced.length === 0 && run.failed.length > 0) failed(run.problem!);
        else {
          failures[channel] = 0;
          status[channel] = {
            lastOkAt: run.synced.length ? Date.now() : (status[channel]?.lastOkAt ?? null),
            error: run.problem,
          };
        }
      } catch (err) {
        failed(err instanceof Error ? err.message : 'Falha ao sincronizar.');
      } finally {
        if (!cancelled) {
          nextAt[channel] = Date.now() + nextSyncDelay(SYNC_INTERVALS[channel], failures[channel]);
          publishSyncStatus({ ...status });
        }
        busy = false;
      }
    };

    const onReturn = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) scheduleSoon();
    };
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('online', onReturn);
    const timer = window.setInterval(() => void tick(), 1_000);
    return () => {
      cancelled = true;
      unsubscribe();
      abort.abort();
      resign?.();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('online', onReturn);
    };
  }, [enabled]);

  return ready;
}
