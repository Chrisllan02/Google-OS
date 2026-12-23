import { bridge, type AppOpenPayload, type CalendarEvent, type DriveItem } from '../../utils/GASBridge';
import { getBaseCalendarEventId } from '../../utils/calendarLogic';
import { eventAccountId, type FeedKind } from '../../utils/activityFeed';
import { normalizeAccountId } from '../../utils/accountsStore';

export interface InitialTarget {
  kind: 'chat' | 'event';
  id: string;
  accountId?: string;
}

export interface OpenRequest {
  kind: FeedKind | 'file';
  id: string;
  accountId?: string;
}

export type OpenApp = (type: string, payload?: AppOpenPayload, target?: InitialTarget) => void;

export function openFile(file: DriveItem, openApp: OpenApp): void {
  if (file.type === 'doc' || file.type === 'sheet' || file.type === 'slide') return openApp(file.type, file);
  const url = file.webViewLink || file.url;
  if (url && /^https:\/\//i.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
  else openApp('drive', file);
}

/** Takes the person straight to one item inside the app that owns it. */
export async function openTarget({ kind, id, accountId }: OpenRequest, openApp: OpenApp): Promise<void> {
  if (kind === 'mail') {
    openApp('mail', { initialEmailId: id });
    return;
  }
  if (kind === 'chat') {
    openApp('chat', undefined, { kind: 'chat', id, accountId });
    return;
  }
  if (kind === 'task') {
    openApp('tasks', { taskId: id });
    return;
  }
  if (kind === 'file') {
    const file = (await bridge.getAllDriveItems()).find((f) => f.id === id);
    if (!file) return openApp('drive');
    openFile(file, openApp);
    return;
  }
  const events: CalendarEvent[] = await bridge.getAllEvents();
  const matches = events.filter((ev) => ev.id === id || getBaseCalendarEventId(ev.id) === id);
  const event = matches.find((ev) => eventAccountId(ev) === normalizeAccountId(accountId)) || matches[0];
  openApp('calendar', event ? { event } : undefined, { kind: 'event', id, accountId });
}
