import { escapeHtml, isSafeImageUrl, isSafeRasterImageMime } from './sanitize';
import { makeInitialsAvatar } from './avatars';
import {
  getAllConnectedGoogleTokens,
  getConnectedAccountIds,
  getConnectedAccountsWithStatus,
  getDefaultGoogleAccountId,
  getWorkspaceAccessToken,
  hydratePersistentGoogleTokens,
  loadUserWorkspaceStores,
  persistWorkspaceStore,
  removeConnectedAccountSession,
  setDefaultGoogleAccountId,
  subscribeConnectedAccounts,
} from './firebase';
import {
  CONNECTED_ACCOUNTS_STORAGE_KEY,
  DEFAULT_GOOGLE_CAPABILITIES,
  loadStoredAccounts,
  mergeConnectedAccounts,
  normalizeAccountId,
  pickAccountColor,
  saveStoredAccounts,
  serializeAccountsForStorage,
  upsertAccountRecord,
  type AccountCapability,
  type AccountFilter,
  type AccountProviderId,
  type ConnectedAccountRecord,
  type GoogleAccountRecord,
} from './accountsStore';
import { getConnector, listConnectors } from './connectorRegistry';
import { deleteAccountFromNeon, pullMailSnapshotFromNeon, pushMailSnapshotToNeon } from './neonPersistence';
import { confirmWorkspaceAction } from './workspaceConfirm';
import {
  mapPickedDocToDriveItem,
  mergePickedDriveItems,
  openGoogleDrivePicker,
} from './googlePicker';
import {
  addChatMemberRemote,
  batchGetGmailThreadsRemote,
  batchModifyGmailMessagesRemote,
  copyDriveFileRemote,
  createCalendarEventRemote,
  createChatReactionRemote,
  createChatSpaceRemote,
  createDriveCommentRemote,
  createDriveFileRemote,
  createDrivePermissionRemote,
  createGmailFilterRemote,
  createGmailLabelRemote,
  createGoogleMeetSpaceRemote,
  createTaskListRemote,
  createTaskRemote,
  deleteCalendarEventRemote,
  deleteChatMessageRemote,
  deleteChatReactionRemote,
  deleteDriveFileRemote,
  deleteDrivePermissionRemote,
  deleteGmailDraftRemote,
  deleteGmailFilterRemote,
  deleteGmailLabelRemote,
  deleteTaskListRemote,
  deleteTaskRemote,
  downloadDriveFileBlobRemote,
  emptyDriveTrashRemote,
  endActiveMeetConferenceRemote,
  extractMatrixFromSheetCells,
  fetchCalendarEventsRemote,
  fetchCalendarListRemote,
  fetchChatMembersRemote,
  fetchChatSpaceMessagesPageRemote,
  fetchChatSpaceMessagesRemote,
  fetchChatSpaceReadStateRemote,
  fetchChatSpacesRemote,
  fetchDriveCommentsRemote,
  fetchDriveFilesRemote,
  fetchDrivePermissionsRemote,
  fetchDriveRevisionsRemote,
  fetchDriveStorageQuotaRemote,
  fetchSharedDrivesRemote,
  fetchGmailAttachmentRemote,
  fetchGmailFiltersRemote,
  fetchGmailFolderMessagesPagedRemote,
  fetchGmailFolderMessagesRemote,
  fetchGmailHistoryRemote,
  fetchGmailLabelsRemote,
  fetchGmailMessagesRemote,
  fetchGmailProfileRemote,
  fetchGmailSendAsRemote,
  fetchGmailSystemLabelCountsRemote,
  type GmailSendAsAlias,
  fetchGmailThreadAsEmailItemRemote,
  fetchGmailThreadFullEmailItemRemote,
  fetchGmailThreadRemote,
  fetchGmailVacationRemote,
  fetchGoogleContactsRemote,
  fetchGoogleDocHtmlRemote,
  fetchGoogleSheetGridRemote,
  fetchGoogleSlidesRemote,
  GOOGLE_CHAT_CONSOLE_CONFIG_URL,
  GoogleApiAuthError,
  GoogleChatPermissionError,
  GoogleChatSetupError,
  GoogleChatUnsupportedAccountError,
  isGoogleApiQuotaError,
  listChatReactionsRemote,
  fetchTasksAndListsRemote,
  mapBatchEmailActionToGmailMutation,
  modifyGmailMessageLabelsRemote,
  modifyGmailThreadLabelsRemote,
  moveDriveFileRemote,
  queryCalendarFreeBusyRemote,
  removeChatMemberRemote,
  renameDriveFileRemote,
  renameTaskListRemote,
  rsvpCalendarEventRemote,
  saveGmailDraftRemote,
  searchCalendarEventsRemote,
  searchDriveFilesRemote,
  searchGmailMessagesRemote,
  sendChatMessageRemote,
  sendGmailMessageRemote,
  setDriveAnyonePermissionRemote,
  setupChatSpaceRemote,
  starDriveFileRemote,
  trashDriveFileRemote,
  trashGmailMessageRemote,
  trashGmailThreadRemote,
  untrashGmailMessageRemote,
  untrashGmailThreadRemote,
  updateCalendarEventRemote,
  updateChatMessageRemote,
  updateChatSpaceReadStateRemote,
  updateChatSpaceRemote,
  updateDriveFileMetadataRemote,
  updateGmailLabelRemote,
  updateGmailSendAsSignatureRemote,
  updateGmailVacationRemote,
  updateGoogleDocRichRemote,
  updateGoogleMeetSpaceConfigRemote,
  updateGoogleSheetValuesRemote,
  updateGoogleSlidesRemote,
  updateGoogleSpreadsheetMultiTabRemote,
  updateTaskRemote,
  uploadChatAttachmentRemote,
  uploadDriveFileMultipartRemote,
  createGoogleFormRemote,
  fetchGoogleFormResponsesRemote,
  fetchGoogleFormsListRemote,
  syncGoogleFormRemote,
  type DriveStorageQuota,
  type GmailInboxFetchDiagnostics,
  type GmailVacationSettings,
  type MeetSpaceConfigInput,
  type SheetTabSyncPayload,
} from './googleWorkspaceApi';
import {
  buildFormResponse,
  createEmptyForm,
  type FormResponseItem,
  type WorkspaceFormItem,
} from './formsLogic';
import {
  clearOfflineCache,
  getOfflineFile,
  listOfflineFileIds,
  removeOfflineFile,
  saveOfflineFile,
} from './offlineCache';
import { mapWithConcurrency } from './perfUtils';
import {
  applyBatchEmailAction,
  cleanEmailSnippet,
  compactEmailsForLocalStorage,
  computeGmailBackoffMs,
  deduplicateAndGroupEmailsByThread,
  emailBelongsToFolder,
  formatEmailDateTime,
  formatEmailFullDateTime,
  mergeRemoteFolderCounts,
  parseEmlContent,
  sanitizeSidebarLabels,
  type EmailItem,
  type EmailThreadMessage,
  type GmailRemoteFolderCounts,
  type MailAutoFilterRule,
  type MailLabel,
} from './mailLogic';
import {
  deduplicateDriveItems,
  getGoogleWorkspaceExportTarget,
  isDescendantFolder,
  type DriveCommentItem,
  type EnrichedDriveItem,
  type SharedDriveItem,
} from './driveLogic';
import {
  buildCrossAccountHoldEvents,
  deduplicateCalendarEvents,
  deduplicateCrossAccountCalendars,
  getBaseCalendarEventId,
  type CalendarAttachment,
  type CalendarEntryType,
  type CalendarGuestPermissions,
  type CalendarRecurrenceRule,
} from './calendarLogic';

import {
  buildNamespacedChatSpaceId,
  computeChatSpaceUnreadCount,
  deduplicateChatSpaces,
  deleteChatMessageFromList,
  editChatMessageInList,
  isConsumerGmailAddress,
  mergeChatMessages,
  normalizeGoogleChatMessage,
  normalizeGoogleChatSpace,
  parseNamespacedChatSpaceId,
  toggleChatMessageReaction,
  type ChatAccountDiagnostics,
  type ChatMessage as GoogleChatMessage,
  type ChatSpace,
  type ChatSpaceMember,
  type ChatSyncMeta,
} from './chatLogic';
import {
  parseNamespacedCalendarId,
  tagCalendarWithAccount,
  tagEventWithAccount,
} from './multiAccountLogic';

export type {
  AccountCapability,
  AccountFilter,
  AccountProviderId,
  ChatAccountDiagnostics,
  ChatSpace,
  ChatSpaceMember,
  ChatSyncMeta,
  ConnectedAccountRecord,
  DriveCommentItem,
  EmailItem,
  EmailThreadMessage,
  GmailRemoteFolderCounts,
  GoogleAccountRecord,
  GoogleChatMessage,
  MailLabel,
  SharedDriveItem,
};

export interface GmailSyncMeta {
  connected: boolean;
  accountEmail: string;
  lastSyncAt: number | null;
  historyId: string;
  folderCounts: GmailRemoteFolderCounts | null;
  backoffUntilMs?: number | null;
  backoffAttempt?: number;
  paused?: boolean;
  accounts?: ConnectedAccountRecord[];
  connectedCount?: number;
  totalAccounts?: number;
  isDemoMode?: boolean;
  pendingQueueCount?: number;
}

export interface GmailSyncResult {
  emails: EmailItem[];
  labels: MailLabel[];
  meta: GmailSyncMeta;
  changed: boolean;
  paused?: boolean;
  error?: string;
}

interface SnoozeRecord {
  untilLabel: string;
  untilMs: number;
}

interface AccountGmailSyncState {
  accountId: string;
  accountEmail: string;
  historyId: string;
  lastSyncAt: number | null;
  folderCounts: GmailRemoteFolderCounts | null;
  lastFullSyncAt: number;
  lastCountsSyncAt: number;
  lastFolderSyncAt: Map<string, number>;
  folderPageTokens: Map<string, string | undefined>;
  backoffAttempt: number;
  backoffUntilMs: number;
  countsRefreshInFlight: Promise<void> | null;
}

interface PendingOutboxEntry {
  clientQueueId: string;
  accountId: string;
  accountEmail: string;
  fromAlias?: string;
  to: string;
  subject: string;
  body: string;
  attachments?: EmailAttachment[];
  cc?: string;
  bcc?: string;
  draftId?: string;
  threadId?: string;
  inReplyTo?: string;
  references?: string;
  localEmailId: string;
  createdAt: number;
}

const GMAIL_SYNC_STATE_KEY = 'workspace_gmail_sync_state_v1';
const GMAIL_OUTBOX_KEY = 'workspace_mail_outbox_v1';
const GMAIL_DEMO_DISMISSED_KEY = 'workspace_mail_demo_dismissed_v1';
const GMAIL_COUNTS_REFRESH_TTL_MS = 180_000;
const GMAIL_FOLDER_SYNC_TTL_MS = 60_000;
const GMAIL_INBOX_REUSE_TTL_MS = 15_000;
const GMAIL_MIN_FIRST_PAGE_INBOX = 15;

const REAL_ONLY_MIGRATION_KEY = 'workspace_real_only_v1';
const USER_SESSION_STORE_KEYS = [
  'workspace_emails_v2',
  'workspace_labels_v2',
  GMAIL_SYNC_STATE_KEY,
  GMAIL_OUTBOX_KEY,
  GMAIL_DEMO_DISMISSED_KEY,
  'workspace_events_v2',
  'workspace_calendars_v2',
  'workspace_calendar_last_sync_v1',
  'workspace_chat_spaces_v1',
  'workspace_chat_messages_v1',
  'workspace_chat_last_sync_v1',
  'workspace_drive_items_v2',
  'workspace_tasks_v2',
  'workspace_task_lists_v2',
  'workspace_notes_v2',
  'workspace_keep_labels_v2',
  'workspace_audit_logs',
  'workspace_permissions',
  'workspace_permissions_initialized',
  'workspace_security',
  'workspace_mfa_backup_v1',
  'workspace_active_sessions_v1',
  'workspace_active_sessions_v2',
  'workspace_oauth_apps_v1',
  'workspace_oauth_apps_v2',
  'workspace_meet_rooms_v1',
  'workspace_nickname',
  'workspace_postit_board_v4',
  'workspace_mail_settings_v1',
  'workspace_mail_rules_v1',
  'workspace_mail_templates_v1',
  'workspace_mail_snoozed_v1',
  'workspace_working_locations_v1',
  'workspace_search_history_v1',
  'workspace_storage_quota_v1',
  'workspace_mail_vacation_v1',
  'workspace_user_settings_v1',
];

const CLOUD_SYNC_STORE_KEYS = new Set<string>([
  CONNECTED_ACCOUNTS_STORAGE_KEY,
  'workspace_notes_v2',
  'workspace_keep_labels_v2',
  'workspace_tasks_v2',
  'workspace_task_lists_v2',
  'workspace_nickname',
  'workspace_user_settings_v1',
  'workspace_mail_settings_v1',
  'workspace_mail_rules_v1',
  'workspace_mail_templates_v1',
  'workspace_mail_snoozed_v1',
  'workspace_mail_vacation_v1',
  'workspace_working_locations_v1',
  'workspace_active_sessions_v2',
  'workspace_security',
  'workspace_audit_logs',
  'workspace_permissions',
  'workspace_postit_board_v4',
  'workspace_meet_rooms_v1',
]);

const USER_SESSION_KEY_PREFIXES = [
  'workspace_docs_bundle_v2_',
  'workspace_doc_content_',
  'workspace_sheet_',
  'workspace_slide_',
];

function createEmptyWorkspaceData(user: CloudUserProfile | null): DashboardData {
  const displayName = user?.name || 'Visitante';
  const email = user?.email || '';
  const avatar = user?.avatar || makeInitialsAvatar(user ? displayName : 'Visitante', '#5F6368');
  return {
    user: {
      name: displayName,
      email,
      avatar,
    },
    weather: {
      temp: '--',
      location: '',
    },
    stats: {
      storageUsed: 0,
      unreadEmails: 0,
    },
    emails: [],
    labels: [],
    events: [],
    calendars: [
      {
        id: 'primary',
        name: user?.name || 'Agenda principal',
        color: '#039BE5',
        checked: true,
        accessRole: 'owner',
      },
    ],
    files: [],
    tasks: [],
    taskLists: [{ id: 'default', title: 'Minhas Tarefas' }],
    notes: [],
  };
}

export interface AuroraSettings {
  colorStops: string[];
  speed: number;
  amplitude: number;
}

export interface GroundingSource {
  web?: { uri?: string; title?: string };
  maps?: { uri?: string; title?: string };
}

export interface ContactItem {
  name: string;
  email: string;
  avatar: string;
  role?: string;
}

export interface CloudUserProfile {
  uid: string;
  name: string;
  email: string;
  avatar: string;
}

export interface EventDraftPayload {
  title?: string;
  description?: string;
  accountId?: string;
  accountEmail?: string;
  guestEmails?: string[];
  meetLink?: string;
}

export interface AppOpenLaunchOptions {
  id?: string | number;
  name?: string;
  type?: string;
  query?: string;
  compose?: boolean;
  composeTo?: string;
  composeSubject?: string;
  composeBody?: string;
  emailId?: string;
  initialEmailId?: string | number;
  initialPane?: 'agenda' | 'email' | 'compose' | 'tasks' | 'keep' | 'event-create' | 'settings';
  isStarred?: boolean;
  event?: CalendarEvent;
  eventDraft?: EventDraftPayload;
  noteId?: number;
  eventId?: string;
  taskId?: string;
  roomCode?: string;
  mimeType?: string;
  url?: string;
  content?: string;
}

export type AppOpenPayload =
  | AppOpenLaunchOptions
  | DriveItem
  | EnrichedDriveItem
  | CalendarEvent
  | EmailItem
  | TaskItem
  | NoteItem;

export interface DashboardData {
  user: { name: string; email: string; avatar: string };
  weather: { temp: string; location: string };
  stats: { storageUsed: number; unreadEmails: number };
  emails: EmailItem[];
  labels?: MailLabel[];
  events: CalendarEvent[];
  calendars?: CalendarListEntry[];
  chatSpaces?: ChatSpace[];
  chatMessages?: Record<string, GoogleChatMessage[]>;
  files: EnrichedDriveItem[];
  tasks: TaskItem[];
  taskLists?: TaskList[];
  notes: NoteItem[];
  activeFile?: AppOpenPayload;
  query?: string;
  compose?: boolean;
  composeTo?: string;
  composeSubject?: string;
  composeBody?: string;
  emailId?: string;
  initialEmailId?: string | number;
  initialPane?: 'agenda' | 'email' | 'compose' | 'tasks' | 'keep' | 'event-create' | 'settings';
  isStarred?: boolean;
  event?: CalendarEvent;
  eventDraft?: EventDraftPayload;
  noteId?: number;
  eventId?: string;
  taskId?: string;
  roomCode?: string;
  id?: string;
  name?: string;
  type?: string;
  url?: string;
  content?: string;
}

export interface ChatMessage {
  id: string;
  sender: string;
  avatar: string;
  text: string;
  time: string;
}

export interface NoteItem {
  id: number;
  title: string;
  content: string;
  color: string;
  pinned: boolean;
  date: string;
  images?: string[];
  labels?: string[];
  checklist?: Array<{ id: string; text: string; checked: boolean }>;
  reminder?: string;
  archived?: boolean;
  trashed?: boolean;
  drawingDataUrl?: string;
  status?: 'completed' | 'in_progress' | 'upcoming';
  badgeType?: 'plus' | 'brain' | 'media' | 'lock' | 'chat';
  connectedTo?: number[];
  linkedTaskId?: string;
  linkedEventId?: string;
  participants?: Array<{ name: string; avatar: string; email?: string }>;
  chatMessages?: ChatMessage[];
  durationLabel?: string;
}

export type TaskRecurrence = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface TaskLinkedSource {
  type: 'mail' | 'doc' | 'sheet' | 'slide' | 'event';
  id: string;
  label: string;
}

export interface TaskList {
  id: string;
  title: string;
  accountId?: string;
  accountEmail?: string;
}

export interface TaskItem {
  id: string;
  title: string;
  details?: string;
  completed: boolean;
  completedAt?: string;
  starred?: boolean;
  date?: string;
  time?: string;
  recurrence?: TaskRecurrence;
  linkedSource?: TaskLinkedSource;
  parent?: string;
  position?: string;
  listId?: string;
  accountId?: string;
  accountEmail?: string;
  subtasks?: TaskItem[];
}

export interface DriveItem {
  id: string;
  name: string;
  type: string;
  mimeType?: string;
  owner: string;
  date: string;
  size?: string;
  thumbnail?: string;
  isStarred?: boolean;
  url?: string;
  webViewLink?: string;
  parentId?: string;
  trashed?: boolean;
  sharedWith?: Permission[];
  accountId?: string;
  accountEmail?: string;
}

export interface Permission {
  id: string;
  name: string;
  email: string;
  role: 'owner' | 'editor' | 'viewer';
  avatar?: string;
}

export interface FileVersion {
  id: string;
  date: string;
  author: string;
  size: string;
}

export interface Slide {
  id: string;
  background: string;
  elements: SlideElement[];
  notes?: string;
}

export interface SlideElement {
  id: string;
  type: 'text' | 'image' | 'shape' | 'line';
  content?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation?: number;
  style: {
    backgroundColor?: string;
    color?: string;
    fontSize?: number;
    fontFamily?: string;
    fontWeight?: string;
    textAlign?: 'left' | 'center' | 'right' | 'justify';
    border?: string;
    borderRadius?: number;
    opacity?: number;
    zIndex?: number;
    boxShadow?: string;
  };
}

export interface DriveResponse {
  category: string;
  currentFolderId: string | null;
  currentFolderName: string;
  parentId: string | null;
  folders: EnrichedDriveItem[];
  files: EnrichedDriveItem[];
}

export interface FileContentResponse {
  success: boolean;
  data?: string;
  mimeType?: string;
  name?: string;
  error?: string;
}

export interface EmailAttachment {
  name: string;
  mimeType: string;
  data: string;
}

export interface SearchResults {
  emails: EmailItem[];
  files: EnrichedDriveItem[];
  events: CalendarEvent[];
  nextMailPageToken?: string;
  nextDrivePageToken?: string;
  source?: 'remote' | 'local';
  error?: string;
}

export type LogStatus = 'SUCCESS' | 'FAILURE' | 'BLOCKED';

export interface AuditLog {
  id: string;
  action: string;
  details: string;
  timestamp: string;
  status: LogStatus;
  ipAddress: string;
  device: string;
}

export type ResourceType = 'calendar' | 'tasks' | 'drive' | 'notes' | 'all';
export type AccessLevel = 'read' | 'write';
export type PermissionStatus = 'ACTIVE' | 'REVOKED' | 'PENDING';

export interface SharedPermission {
  id: string;
  ownerEmail: string;
  collaboratorEmail: string;
  resourceType: ResourceType;
  accessLevel: AccessLevel;
  status: PermissionStatus;
  createdAt: string;
  expiresAt?: string;
}

export interface SecurityState {
  mfaEnabled: boolean;
  mfaSecret: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  isAllDay?: boolean;
  calendarId: string;
  description?: string;
  location?: string;
  recurrence?: string[];
  recurrenceRule?: CalendarRecurrenceRule;
  recurrenceUntil?: string;
  recurringEventId?: string;
  guests?: EventGuest[];
  meetLink?: string;
  color?: string;
  colorId?: string;
  timeZone?: string;
  entryType?: CalendarEntryType;
  autoDeclineMeetings?: boolean;
  notificationMinutes?: number;
  visibility?: 'default' | 'public' | 'private';
  busyStatus?: 'busy' | 'free';
  linkedTaskId?: string;
  attachments?: CalendarAttachment[];
  guestPermissions?: CalendarGuestPermissions;
  isDemo?: boolean;
  accountId?: string;
  accountEmail?: string;
  accountColor?: string;
  rawCalendarId?: string;
  sendUpdates?: 'all' | 'externalOnly' | 'none';
  mirroredFromEventId?: string;
  mirroredInAccounts?: string[];
  iCalUID?: string;
  alsoInAccounts?: string[];
}

export interface EventGuest {
  email: string;
  name?: string;
  avatar?: string;
  responseStatus?: 'needsAction' | 'declined' | 'tentative' | 'accepted';
  organizer?: boolean;
}

export interface CalendarListEntry {
  id: string;
  name: string;
  color: string;
  checked: boolean;
  accessRole: 'owner' | 'reader' | 'writer';
  accountId?: string;
  accountEmail?: string;
  accountColor?: string;
  rawCalendarId?: string;
  sendUpdates?: 'all' | 'externalOnly' | 'none';
  mirroredFromEventId?: string;
}

interface GasScriptRunner {
  withSuccessHandler: (cb: (res: string) => void) => GasScriptRunner;
  withFailureHandler: (cb: (err: unknown) => void) => GasScriptRunner;
  getInitialData: () => void;
  getCalendars: () => void;
  getEvents: (calendarId: string, start: string, end: string) => void;
  getDriveItems: (params: { folderId: string | null; category: string; query: string }) => void;
  getFileContent: (id: string) => void;
  saveFileContent: (id: string, content: string) => void;
}

interface WindowWithGas extends Window {
  google?: {
    script?: {
      run: GasScriptRunner;
    };
  };
}

class GASBridge {
  private cloudUser: CloudUserProfile | null = null;
  private storeCache = new Map<string, unknown>();
  // MFA secret stays strictly in volatile memory (never persisted to localStorage).
  private mfaSecretInMemory = '';
  private gmailAccountStates = new Map<string, AccountGmailSyncState>();
  private gmailDiagnostics = new Map<
    string,
    {
      updatedAt: number;
      mode: 'full' | 'incremental';
      inboxLabelTotal?: number;
      inboxLabelUnread?: number;
      fetch?: GmailInboxFetchDiagnostics;
      mergedInboxCount: number;
      totalStoredCount: number;
      cacheCompacted?: boolean;
      lastError?: string;
    }
  >();
  private gmailSyncInFlight: Promise<GmailSyncResult> | null = null;
  private gmailSyncInFlightForceFull = false;
  private chatAccountDiagnostics = new Map<string, ChatAccountDiagnostics>();
  private chatNextPageTokens = new Map<string, string | undefined>();
  private chatContactsPhotoCache = new Map<string, Map<string, string>>();
  private hydrateInFlight: Promise<DashboardData> | null = null;
  private lastHydratedAt = 0;
  private lastHydratedUid = '';
  private lastHydratedHadToken = false;
  private neonMirrorTimers = new Map<string, ReturnType<typeof setTimeout>>();

  getDefaultAccountId(): string | null {
    return getDefaultGoogleAccountId();
  }

  setDefaultAccountId(accountId: string): void {
    setDefaultGoogleAccountId(accountId);
  }

  private scheduleNeonMailMirror(accountId?: string): void {
    const key = normalizeAccountId(accountId || '') || '__all__';
    const existing = this.neonMirrorTimers.get(key);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.neonMirrorTimers.delete(key);
      const allEmails = this.readStore<EmailItem[]>('workspace_emails_v2', []);
      const allLabels = this.readStore<MailLabel[]>('workspace_labels_v2', []);
      const norm = key === '__all__' ? '' : key;
      const threadsForNeon = allEmails
        .filter((e) => !e.isDemo && (!norm || normalizeAccountId(e.accountId || e.accountEmail || '') === norm))
        .slice(0, 40);
      const labelsForNeon = allLabels.filter(
        (l) => !norm || !l.accountId || normalizeAccountId(l.accountId) === norm,
      );
      const syncStates = Array.from(this.gmailAccountStates.values())
        .filter((st) => !norm || normalizeAccountId(st.accountId) === norm)
        .map((st) => ({
          accountId: st.accountId,
          historyId: st.historyId,
          lastSyncAt: st.lastSyncAt,
          lastFullSyncAt: st.lastFullSyncAt,
          folderCounts: st.folderCounts,
        }));
      void pushMailSnapshotToNeon({
        userEmail: this.cloudUser?.email || '',
        accounts: this.getConnectedAccounts({ capability: 'mail' }),
        labels: labelsForNeon,
        threads: threadsForNeon,
        syncStates,
      });
    }, 1_500);
    this.neonMirrorTimers.set(key, timer);
  }

  private resolveDriveTokenForItem(
    item?: Pick<EnrichedDriveItem, 'accountId' | 'accountEmail'> | null,
    explicitAccountId?: string,
  ): { token: string | null; accountId: string | null; accountEmail: string | null } {
    const candidate = normalizeAccountId(
      explicitAccountId || item?.accountId || item?.accountEmail || getDefaultGoogleAccountId() || '',
    );
    if (candidate) {
      const exactToken = getWorkspaceAccessToken(candidate);
      if (exactToken) {
        return {
          token: exactToken,
          accountId: candidate,
          accountEmail: item?.accountEmail || candidate,
        };
      }
    }
    const fallback = getAllConnectedGoogleTokens()[0];
    if (fallback) {
      return { token: fallback.token, accountId: fallback.accountId, accountEmail: fallback.email };
    }
    const legacy = getWorkspaceAccessToken();
    return {
      token: legacy,
      accountId: candidate || normalizeAccountId(this.cloudUser?.email || '') || null,
      accountEmail: this.cloudUser?.email || candidate || null,
    };
  }

  private parseNamespacedTaskListId(rawListId?: string): { accountId?: string; remoteListId: string } {
    const raw = (rawListId || 'default').trim();
    const sep = raw.indexOf('::');
    if (sep > 0) {
      return {
        accountId: normalizeAccountId(raw.slice(0, sep)),
        remoteListId: raw.slice(sep + 2) || '@default',
      };
    }
    return { remoteListId: raw === 'default' ? '@default' : raw };
  }

  private resolveTaskToken(
    accountIdHint?: string,
    rawListId?: string,
  ): { token: string | null; accountId: string | null; accountEmail: string | null; remoteListId: string } {
    const parsed = this.parseNamespacedTaskListId(rawListId);
    const candidate = normalizeAccountId(
      accountIdHint || parsed.accountId || getDefaultGoogleAccountId() || '',
    );
    if (candidate) {
      const exactToken = getWorkspaceAccessToken(candidate);
      if (exactToken) {
        return {
          token: exactToken,
          accountId: candidate,
          accountEmail: candidate,
          remoteListId: parsed.remoteListId,
        };
      }
    }
    const fallback = getAllConnectedGoogleTokens()[0];
    if (fallback) {
      return {
        token: fallback.token,
        accountId: fallback.accountId,
        accountEmail: fallback.email,
        remoteListId: parsed.remoteListId,
      };
    }
    return {
      token: getWorkspaceAccessToken(),
      accountId: candidate || normalizeAccountId(this.cloudUser?.email || '') || null,
      accountEmail: this.cloudUser?.email || candidate || null,
      remoteListId: parsed.remoteListId,
    };
  }

  getGmailDiagnostics(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of this.gmailDiagnostics.entries()) {
      out[k] = v;
    }
    return out;
  }

  private recordGmailDiagnostic(
    accountId: string,
    patch: {
      mode?: 'full' | 'incremental';
      inboxLabelTotal?: number;
      inboxLabelUnread?: number;
      fetch?: GmailInboxFetchDiagnostics;
      mergedInboxCount?: number;
      totalStoredCount?: number;
      cacheCompacted?: boolean;
      lastError?: string;
    },
  ): void {
    const norm = normalizeAccountId(accountId);
    if (!norm) return;
    const prev = this.gmailDiagnostics.get(norm);
    const next = {
      updatedAt: Date.now(),
      mode: patch.mode ?? prev?.mode ?? 'full',
      inboxLabelTotal: patch.inboxLabelTotal ?? prev?.inboxLabelTotal,
      inboxLabelUnread: patch.inboxLabelUnread ?? prev?.inboxLabelUnread,
      fetch: patch.fetch ?? prev?.fetch,
      mergedInboxCount: patch.mergedInboxCount ?? prev?.mergedInboxCount ?? 0,
      totalStoredCount: patch.totalStoredCount ?? prev?.totalStoredCount ?? 0,
      cacheCompacted: patch.cacheCompacted ?? prev?.cacheCompacted,
      lastError: patch.lastError,
    };
    this.gmailDiagnostics.set(norm, next);
    if (typeof window !== 'undefined') {
      (window as unknown as { __workspaceMailDiag?: Record<string, unknown> }).__workspaceMailDiag =
        this.getGmailDiagnostics();
    }
  }

  constructor() {
    this.ensureRealOnlyMigration();
    this.restorePersistedGmailSyncState();
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        if (e.key) this.storeCache.delete(e.key);
        else this.storeCache.clear();
      });
    }
  }

  private getOrCreateAccountState(accountId: string, accountEmail?: string): AccountGmailSyncState {
    const id = normalizeAccountId(accountId || accountEmail || '');
    const existing = this.gmailAccountStates.get(id);
    if (existing) {
      if (accountEmail && !existing.accountEmail) existing.accountEmail = accountEmail;
      return existing;
    }
    const created: AccountGmailSyncState = {
      accountId: id,
      accountEmail: accountEmail || id,
      historyId: '',
      lastSyncAt: null,
      folderCounts: null,
      lastFullSyncAt: 0,
      lastCountsSyncAt: 0,
      lastFolderSyncAt: new Map<string, number>(),
      folderPageTokens: new Map<string, string | undefined>(),
      backoffAttempt: 0,
      backoffUntilMs: 0,
      countsRefreshInFlight: null,
    };
    this.gmailAccountStates.set(id, created);
    return created;
  }

  private restorePersistedGmailSyncState(): void {
    const saved = this.readStore<{
      version?: number;
      accounts?: Record<
        string,
        {
          accountEmail?: string;
          historyId?: string;
          lastSyncAt?: number | null;
          folderCounts?: GmailRemoteFolderCounts | null;
        }
      >;
      accountEmail?: string;
      historyId?: string;
      lastSyncAt?: number | null;
      folderCounts?: GmailRemoteFolderCounts | null;
    } | null>(GMAIL_SYNC_STATE_KEY, null);
    if (!saved) return;

    if (saved.accounts && typeof saved.accounts === 'object') {
      for (const [rawId, entry] of Object.entries(saved.accounts)) {
        const id = normalizeAccountId(rawId || entry?.accountEmail || '');
        if (!id) continue;
        const st = this.getOrCreateAccountState(id, entry?.accountEmail || id);
        if (entry?.historyId) st.historyId = entry.historyId;
        if (typeof entry?.lastSyncAt === 'number') st.lastSyncAt = entry.lastSyncAt;
        if (entry?.folderCounts) st.folderCounts = entry.folderCounts;
      }
      return;
    }

    // Migrate legacy single-account sync state cleanly
    const legacyId = normalizeAccountId(saved.accountEmail || '');
    if (legacyId) {
      const st = this.getOrCreateAccountState(legacyId, saved.accountEmail || legacyId);
      if (saved.historyId) st.historyId = saved.historyId;
      if (typeof saved.lastSyncAt === 'number') st.lastSyncAt = saved.lastSyncAt;
      if (saved.folderCounts) st.folderCounts = saved.folderCounts;
    }
  }

  private persistGmailSyncState(): void {
    const accounts: Record<
      string,
      {
        accountEmail: string;
        historyId: string;
        lastSyncAt: number | null;
        folderCounts: GmailRemoteFolderCounts | null;
      }
    > = {};
    for (const [id, st] of this.gmailAccountStates.entries()) {
      if (!id) continue;
      accounts[id] = {
        accountEmail: st.accountEmail || id,
        historyId: st.historyId,
        lastSyncAt: st.lastSyncAt,
        folderCounts: st.folderCounts,
      };
    }
    this.writeStoreLocalOnly(GMAIL_SYNC_STATE_KEY, { version: 2, accounts });
  }

  private recordGmailQuotaBackoff(accountId: string, err: unknown): void {
    const st = this.getOrCreateAccountState(accountId);
    st.backoffAttempt += 1;
    const retryAfterSec =
      err && typeof err === 'object' && typeof (err as { retryAfterSec?: unknown }).retryAfterSec === 'number'
        ? (err as { retryAfterSec: number }).retryAfterSec
        : undefined;
    const delayMs = computeGmailBackoffMs(st.backoffAttempt, retryAfterSec);
    st.backoffUntilMs = Date.now() + delayMs;
  }

  private clearGmailQuotaBackoff(accountId: string): void {
    const st = this.getOrCreateAccountState(accountId);
    st.backoffAttempt = 0;
    st.backoffUntilMs = 0;
  }

  private isGmailInBackoff(accountId?: string, nowMs = Date.now()): boolean {
    if (accountId) {
      const st = this.gmailAccountStates.get(normalizeAccountId(accountId));
      return Boolean(st && st.backoffUntilMs > nowMs);
    }
    for (const st of this.gmailAccountStates.values()) {
      if (st.backoffUntilMs > nowMs) return true;
    }
    return false;
  }

  private tagEmailWithAccount(
    email: EmailItem,
    accountId: string,
    accountEmail: string,
    provider: AccountProviderId = 'google',
  ): EmailItem {
    const id = normalizeAccountId(accountId || accountEmail);
    return {
      ...email,
      accountId: id || email.accountId,
      accountEmail: accountEmail || email.accountEmail || id || undefined,
      provider: email.provider || provider,
      isDemo: false,
    };
  }

  private tagLabelWithAccount(
    label: MailLabel,
    accountId: string,
    provider: AccountProviderId = 'google',
  ): MailLabel {
    const id = normalizeAccountId(accountId);
    return {
      ...label,
      accountId: id || label.accountId,
      provider: label.provider || provider,
    };
  }

  private buildCachedByThreadMap(emails: EmailItem[], accountId?: string): Map<string, EmailItem> {
    const targetAcc = accountId ? normalizeAccountId(accountId) : '';
    const map = new Map<string, EmailItem>();
    for (const e of emails) {
      if (e.isDemo) continue;
      if (targetAcc) {
        const eAcc = normalizeAccountId(e.accountId || e.accountEmail || '');
        if (eAcc && eAcc !== targetAcc) continue;
      }
      if (e.threadId) map.set(e.threadId, e);
      if (e.id && !map.has(e.id)) map.set(e.id, e);
    }
    return map;
  }

  private readPendingOutbox(): PendingOutboxEntry[] {
    return this.readStore<PendingOutboxEntry[]>(GMAIL_OUTBOX_KEY, []);
  }

  private writePendingOutbox(entries: PendingOutboxEntry[]): void {
    this.writeStoreLocalOnly(GMAIL_OUTBOX_KEY, entries);
  }

  private resolveEmailAccountId(email?: Pick<EmailItem, 'accountId' | 'accountEmail'> | null): string {
    if (email?.accountId) return normalizeAccountId(email.accountId);
    if (email?.accountEmail) return normalizeAccountId(email.accountEmail);
    return '';
  }

  private resolveAccountEmail(accountId: string): string {
    const norm = normalizeAccountId(accountId);
    if (!norm) return this.cloudUser?.email || '';
    const fromStore = loadStoredAccounts().find((a) => a.id === norm);
    if (fromStore?.email) return fromStore.email;
    const fromState = this.gmailAccountStates.get(norm);
    if (fromState?.accountEmail) return fromState.accountEmail;
    return norm.includes('@') ? norm : this.cloudUser?.email || '';
  }

  private resolveAccountTokenStrict(accountId?: string): { accountId: string; accountEmail: string; token: string | null } {
    const explicit = normalizeAccountId(accountId || '');
    if (explicit) {
      return {
        accountId: explicit,
        accountEmail: this.resolveAccountEmail(explicit),
        token: getWorkspaceAccessToken(explicit),
      };
    }
    const connectedIds = getConnectedAccountIds();
    const fallbackId =
      connectedIds[0] ||
      normalizeAccountId(this.cloudUser?.email || '') ||
      loadStoredAccounts({ capability: 'mail' })[0]?.id ||
      '';
    return {
      accountId: fallbackId,
      accountEmail: this.resolveAccountEmail(fallbackId),
      token: fallbackId ? getWorkspaceAccessToken(fallbackId) : null,
    };
  }

  getAvailableConnectors(capability?: AccountCapability) {
    return listConnectors(capability);
  }

  getConnectedAccounts(filter?: AccountFilter): ConnectedAccountRecord[] {
    const now = Date.now();
    const base = getConnectedAccountsWithStatus(filter, now);
    return base.map((acc) => {
      if (acc.provider !== 'google') return acc;
      const st = this.gmailAccountStates.get(acc.id);
      const isPaused = Boolean(st && st.backoffUntilMs > now);
      return {
        ...acc,
        status: isPaused ? 'paused' : acc.status,
        lastSyncAt: st?.lastSyncAt ?? acc.lastSyncAt ?? null,
        backoffUntilMs: isPaused ? st?.backoffUntilMs ?? null : null,
      };
    });
  }

  subscribeConnectedAccounts(
    cb: (accounts: ConnectedAccountRecord[]) => void,
    filter?: AccountFilter,
  ): () => void {
    return subscribeConnectedAccounts(() => cb(this.getConnectedAccounts(filter)), filter);
  }

  async connectAccount(
    providerId: AccountProviderId = 'google',
    hint?: string,
    options?: { forceConsent?: boolean },
  ): Promise<{
    account: ConnectedAccountRecord;
    syncResult?: GmailSyncResult;
  }> {
    const connector = getConnector(providerId);
    if (!connector) {
      throw new Error(`Conector "${providerId}" não está registrado neste aplicativo.`);
    }
    const { account } = await connector.connect(hint, options);
    if (!account) {
      throw new Error('Não foi possível concluir a conexão da conta.');
    }
    if (providerId === 'google') {
      const [syncResult] = await Promise.allSettled([
        account.capabilities.includes('mail')
          ? this.syncGmailNow({
              targetAccountId: account.id,
              forceFull: true,
              manualRetry: true,
            })
          : Promise.resolve(undefined),
        this.syncCalendarNow(account.id),
        this.syncChatNow(account.id),
        this.syncDriveNow(),
        this.syncTasksNow(),
      ]);
      return {
        account,
        syncResult: syncResult.status === 'fulfilled' ? syncResult.value : undefined,
      };
    }
    return { account };
  }

  async disconnectAccount(
    accountId: string,
  ): Promise<{ emails: EmailItem[]; labels: MailLabel[]; meta: GmailSyncMeta }> {
    const norm = normalizeAccountId(accountId);
    const existing = loadStoredAccounts().find((a) => a.id === norm);
    const connector = existing ? getConnector(existing.provider) : getConnector('google');
    if (connector) {
      await connector.disconnect(norm);
    } else {
      removeConnectedAccountSession(norm);
    }

    if (!existing || existing.provider === 'google') {
      this.gmailAccountStates.delete(norm);
      this.chatAccountDiagnostics.delete(norm);
      this.persistGmailSyncState();
    }

    // Remove only this account's cached emails, labels, calendars, events, chat spaces, and queued outbox entries
    const storedEmails = this.readStore<EmailItem[]>('workspace_emails_v2', []);
    const remainingEmails = storedEmails.filter(
      (e) => normalizeAccountId(e.accountId || e.accountEmail || '') !== norm,
    );
    this.writeStoreLocalOnly('workspace_emails_v2', remainingEmails);

    const storedLabels = this.readStore<MailLabel[]>('workspace_labels_v2', []);
    const remainingLabels = storedLabels.filter(
      (l) => !l.accountId || normalizeAccountId(l.accountId) !== norm,
    );
    this.writeStoreLocalOnly('workspace_labels_v2', remainingLabels);

    const storedCalendars = this.readStore<CalendarListEntry[]>('workspace_calendars_v2', []);
    if (storedCalendars.length > 0) {
      const remainingCalendars = storedCalendars.filter(
        (c) => normalizeAccountId(c.accountId || c.accountEmail || parseNamespacedCalendarId(c.id).accountId) !== norm,
      );
      this.writeStoreLocalOnly('workspace_calendars_v2', remainingCalendars);
    }

    const storedEvents = this.readStore<CalendarEvent[]>('workspace_events_v2', []);
    if (storedEvents.length > 0) {
      const remainingEvents = storedEvents.filter(
        (ev) => normalizeAccountId(ev.accountId || ev.accountEmail || parseNamespacedCalendarId(ev.calendarId).accountId) !== norm,
      );
      this.writeStoreLocalOnly('workspace_events_v2', remainingEvents);
    }

    const storedSpaces = this.readStore<ChatSpace[]>('workspace_chat_spaces_v1', []);
    if (storedSpaces.length > 0) {
      const remainingSpaces = storedSpaces.filter(
        (sp) => normalizeAccountId(sp.accountId || sp.accountEmail || '') !== norm,
      );
      this.writeStoreLocalOnly('workspace_chat_spaces_v1', remainingSpaces);
    }

    const storedChatMessages = this.readStore<Record<string, GoogleChatMessage[]>>('workspace_chat_messages_v1', {});
    if (Object.keys(storedChatMessages).length > 0) {
      const nextMessages: Record<string, GoogleChatMessage[]> = {};
      for (const [spId, list] of Object.entries(storedChatMessages)) {
        const parsed = parseNamespacedChatSpaceId(spId);
        if (parsed.accountId !== norm) {
          nextMessages[spId] = list;
        }
      }
      this.writeStoreLocalOnly('workspace_chat_messages_v1', nextMessages);
    }

    const remainingOutbox = this.readPendingOutbox().filter(
      (o) => normalizeAccountId(o.accountId || o.accountEmail || '') !== norm,
    );
    this.writePendingOutbox(remainingOutbox);

    const storedDriveItems = this.readStore<EnrichedDriveItem[]>('workspace_drive_items_v2', []);
    if (storedDriveItems.length > 0) {
      const remainingDriveItems = storedDriveItems.filter(
        (item) => normalizeAccountId(item.accountId || item.accountEmail || '') !== norm,
      );
      this.writeStoreLocalOnly('workspace_drive_items_v2', remainingDriveItems);
    }

    const storedSharedDrives = this.readStore<SharedDriveItem[]>('workspace_shared_drives_v1', []);
    if (storedSharedDrives.length > 0) {
      const remainingSharedDrives = storedSharedDrives.filter(
        (sd) => normalizeAccountId(sd.accountId || sd.accountEmail || '') !== norm,
      );
      this.writeStoreLocalOnly('workspace_shared_drives_v1', remainingSharedDrives);
    }

    const storedTaskLists = this.readStore<TaskList[]>('workspace_task_lists_v2', []);
    if (storedTaskLists.length > 0) {
      const remainingTaskLists = storedTaskLists.filter((tl) => {
        const listAcc = normalizeAccountId(
          tl.accountId || tl.accountEmail || (tl.id.includes('::') ? tl.id.split('::')[0] : ''),
        );
        return listAcc !== norm;
      });
      this.writeStoreLocalOnly('workspace_task_lists_v2', remainingTaskLists);
    }

    const storedTasks = this.readStore<TaskItem[]>('workspace_tasks_v2', []);
    if (storedTasks.length > 0) {
      const remainingTasks = storedTasks.filter((t) => {
        const taskAcc = normalizeAccountId(
          t.accountId || t.accountEmail || (t.listId?.includes('::') ? t.listId.split('::')[0] : ''),
        );
        return taskAcc !== norm;
      });
      this.writeStoreLocalOnly('workspace_tasks_v2', remainingTasks);
    }

    void deleteAccountFromNeon(norm);

    const [emails, labels] = await Promise.all([this.getEmails(), this.getLabels()]);
    return { emails, labels, meta: this.getGmailSyncMeta() };
  }

  // Thin compatibility wrappers for Google-specific callers
  getGoogleAccounts(): GoogleAccountRecord[] {
    return this.getConnectedAccounts({ provider: 'google' });
  }

  subscribeGoogleAccounts(cb: (accounts: GoogleAccountRecord[]) => void): () => void {
    return this.subscribeConnectedAccounts(cb, { provider: 'google' });
  }

  async addGoogleAccount(
    loginHint?: string,
    options?: { forceConsent?: boolean },
  ): Promise<{
    account: GoogleAccountRecord;
    syncResult: GmailSyncResult;
  }> {
    const { account, syncResult } = await this.connectAccount('google', loginHint, options);
    return {
      account,
      syncResult: syncResult || (await this.syncGmailNow({ targetAccountId: account.id, forceFull: true, manualRetry: true })),
    };
  }

  async removeGoogleAccount(accountId: string): Promise<{ emails: EmailItem[]; labels: MailLabel[]; meta: GmailSyncMeta }> {
    return this.disconnectAccount(accountId);
  }

  private ensureRealOnlyMigration(): void {
    if (typeof window === 'undefined') return;
    try {
      if (localStorage.getItem(REAL_ONLY_MIGRATION_KEY) === '1') return;
      for (const key of USER_SESSION_STORE_KEYS) {
        localStorage.removeItem(key);
      }
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (!k) continue;
        if (
          /^workspace_doc_content_f\d+$/i.test(k) ||
          /^workspace_sheet_doc_v2_f\d+$/i.test(k) ||
          /^workspace_slide_content_f\d+$/i.test(k)
        ) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        localStorage.removeItem(k);
      }
      localStorage.setItem(REAL_ONLY_MIGRATION_KEY, '1');
    } catch {
      /* ignore storage errors */
    }
  }

  clearWorkspaceSessionData(): void {
    this.cloudUser = null;
    this.mfaSecretInMemory = '';
    this.gmailAccountStates.clear();
    this.chatAccountDiagnostics.clear();
    this.chatNextPageTokens.clear();
    this.chatContactsPhotoCache.clear();
    this.gmailSyncInFlight = null;
    this.hydrateInFlight = null;
    this.lastHydratedAt = 0;
    this.lastHydratedUid = '';
    this.lastHydratedHadToken = false;
    this.storeCache.clear();
    if (typeof window === 'undefined') return;
    try {
      for (const key of USER_SESSION_STORE_KEYS) {
        localStorage.removeItem(key);
      }
      const dynamicKeys: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (!k) continue;
        if (USER_SESSION_KEY_PREFIXES.some((prefix) => k.startsWith(prefix))) {
          dynamicKeys.push(k);
        }
      }
      for (const k of dynamicKeys) {
        localStorage.removeItem(k);
      }
    } catch {
      /* ignore storage errors */
    }
    void clearOfflineCache();
  }

  setCloudUser(user: CloudUserProfile | null): void {
    this.cloudUser = user;
  }

  getCloudUser(): CloudUserProfile | null {
    return this.cloudUser;
  }

  async hydrateFromCloud(user: CloudUserProfile): Promise<DashboardData> {
    if (getAllConnectedGoogleTokens().length === 0) {
      await hydratePersistentGoogleTokens().catch(() => 0);
    }
    const primaryAccountId = normalizeAccountId(user.email || '');
    const connectedTokens = getAllConnectedGoogleTokens();
    const hasToken = connectedTokens.length > 0 || Boolean(getWorkspaceAccessToken(primaryAccountId || undefined));
    if (this.hydrateInFlight) {
      return this.hydrateInFlight;
    }
    if (
      this.lastHydratedUid === user.uid &&
      this.lastHydratedHadToken === hasToken &&
      Date.now() - this.lastHydratedAt < 6_000
    ) {
      this.cloudUser = user;
      return this.getInitialData();
    }

    const run = (async (): Promise<DashboardData> => {
      this.cloudUser = user;
      if (user.email) {
        const nextAccounts = upsertAccountRecord(loadStoredAccounts(), {
          provider: 'google',
          identifier: user.email,
          email: user.email,
          name: user.name || user.email.split('@')[0],
          avatar: user.avatar || '',
          externalId: user.uid,
          capabilities: [...DEFAULT_GOOGLE_CAPABILITIES],
        });
        saveStoredAccounts(nextAccounts);
      }

      // 1. Hydrate user-owned Firestore stores and Neon mail snapshot in parallel for instant multi-device load
      const [firestoreRes, neonRes] = await Promise.allSettled([
        loadUserWorkspaceStores(user.uid),
        pullMailSnapshotFromNeon({ limit: 100 }),
      ]);

      if (firestoreRes.status === 'fulfilled') {
        const cloudStores = firestoreRes.value;
        for (const [storeKey, value] of Object.entries(cloudStores)) {
          if (!CLOUD_SYNC_STORE_KEYS.has(storeKey) || value === undefined) continue;
          if (storeKey === CONNECTED_ACCOUNTS_STORAGE_KEY) {
            const merged = mergeConnectedAccounts(loadStoredAccounts(), value);
            saveStoredAccounts(merged);
            continue;
          }
          this.writeStoreLocalOnly(storeKey, value);
        }
        const localAccountsAfterHydrate = loadStoredAccounts();
        if (localAccountsAfterHydrate.length > 0 && !cloudStores[CONNECTED_ACCOUNTS_STORAGE_KEY]) {
          void persistWorkspaceStore(
            user.uid,
            CONNECTED_ACCOUNTS_STORAGE_KEY,
            serializeAccountsForStorage(localAccountsAfterHydrate),
          );
        }
      }

      if (neonRes.status === 'fulfilled' && neonRes.value) {
        const snap = neonRes.value;
        if (snap.accounts.length > 0) {
          const mergedAccounts = mergeConnectedAccounts(loadStoredAccounts(), snap.accounts);
          saveStoredAccounts(mergedAccounts);
        }
        if (snap.labels.length > 0) {
          const localLabels = this.readStore<MailLabel[]>('workspace_labels_v2', []);
          if (localLabels.length === 0) {
            this.writeStoreLocalOnly('workspace_labels_v2', sanitizeSidebarLabels(snap.labels));
          }
        }
        if (snap.threads.length > 0) {
          const localEmails = this.readStore<EmailItem[]>('workspace_emails_v2', []).filter((e) => !e.isDemo);
          const mergedEmails = deduplicateAndGroupEmailsByThread([...localEmails, ...snap.threads]);
          this.writeStoreLocalOnly('workspace_emails_v2', mergedEmails);
        }
        for (const [accId, syncState] of Object.entries(snap.syncStates)) {
          const normAcc = normalizeAccountId(accId);
          if (!normAcc) continue;
          const st = this.getOrCreateAccountState(normAcc, accId);
          if (!st.historyId && syncState.historyId) st.historyId = syncState.historyId;
          if (!st.lastSyncAt && syncState.lastSyncAt) st.lastSyncAt = syncState.lastSyncAt;
          if (!st.lastFullSyncAt && syncState.lastFullSyncAt) st.lastFullSyncAt = syncState.lastFullSyncAt;
          if (!st.folderCounts && syncState.folderCounts) st.folderCounts = syncState.folderCounts;
        }
      }

      const existingCalendars = this.readStore<CalendarListEntry[]>('workspace_calendars_v2', []);
      if (existingCalendars.length === 0) {
        const defaultCalendars: CalendarListEntry[] = [
          {
            id: primaryAccountId ? `${primaryAccountId}::primary` : 'primary',
            name: user.name || user.email || 'Agenda principal',
            color: '#039BE5',
            checked: true,
            accessRole: 'owner',
            accountId: primaryAccountId || undefined,
            accountEmail: user.email || undefined,
          },
        ];
        this.writeStoreLocalOnly('workspace_calendars_v2', defaultCalendars);
      }

      const liveTokens = getAllConnectedGoogleTokens();
      if (liveTokens.length > 0) {
        await Promise.allSettled([
          ...liveTokens.map((entry) =>
            this.syncAccountGmail(entry.accountId, entry.token, {
              forceFull: true,
              refreshLabels: true,
            }),
          ),
          this.syncDriveNow(),
          this.syncCalendarNow(),
          this.syncChatNow(),
          this.syncTasksNow(),
        ]);

        await this.logAudit(
          'WORKSPACE_SYNC',
          `Dados sincronizados diretamente de ${
            liveTokens.length === 1 ? '1 conta Google' : `${liveTokens.length} contas Google`
          } (${liveTokens.map((t) => t.email).join(', ')}).`,
          'SUCCESS',
        );
      }

      this.lastHydratedAt = Date.now();
      this.lastHydratedUid = user.uid;
      this.lastHydratedHadToken = liveTokens.length > 0;
      return this.getInitialData();
    })();

    this.hydrateInFlight = run;
    try {
      return await run;
    } finally {
      if (this.hydrateInFlight === run) {
        this.hydrateInFlight = null;
      }
    }
  }

  async createRealMeetSpace(options?: {
    accountId?: string;
    accessType?: 'OPEN' | 'TRUSTED' | 'RESTRICTED';
    entryPointAccess?: 'ALL' | 'CREATOR_APP_ONLY';
  }): Promise<{
    spaceName: string;
    meetingUri: string;
    meetingCode: string;
    accountId?: string;
    accountEmail?: string;
  } | null> {
    const requestedAcc = options?.accountId ? normalizeAccountId(options.accountId) : '';
    const resolved = requestedAcc
      ? this.resolveDriveTokenForItem(null, requestedAcc)
      : (() => {
          const fallbackToken = getWorkspaceAccessToken();
          return { token: fallbackToken, accountId: getDefaultGoogleAccountId() || '', accountEmail: '' };
        })();
    if (!resolved.token) return null;
    const hostLabel = resolved.accountEmail ? ` pela conta ${resolved.accountEmail}` : '';
    const ok = await confirmWorkspaceAction({
      title: 'Criar sala real no Google Meet?',
      description: `Uma nova sala de videoconferência será criada diretamente no Google Meet${hostLabel}.`,
      confirmLabel: 'Criar sala no Meet',
    });
    if (!ok) return null;
    const config: MeetSpaceConfigInput | undefined =
      options?.accessType || options?.entryPointAccess
        ? {
            ...(options?.accessType ? { accessType: options.accessType } : {}),
            ...(options?.entryPointAccess ? { entryPointAccess: options.entryPointAccess } : {}),
          }
        : undefined;
    const space = await createGoogleMeetSpaceRemote(resolved.token, config);
    return {
      spaceName: space.name,
      meetingUri: space.meetingUri,
      meetingCode: space.meetingCode,
      accountId: resolved.accountId || undefined,
      accountEmail: resolved.accountEmail || undefined,
    };
  }

  async updateRealMeetSpaceConfig(
    spaceName: string,
    config: MeetSpaceConfigInput,
    accountId?: string,
  ): Promise<boolean> {
    const resolved = this.resolveDriveTokenForItem(null, accountId);
    if (!resolved.token || !spaceName) return false;
    await updateGoogleMeetSpaceConfigRemote(resolved.token, spaceName, config);
    return true;
  }

  async endRealMeetConference(spaceName: string, accountId?: string): Promise<boolean> {
    const resolved = this.resolveDriveTokenForItem(null, accountId);
    if (!resolved.token || !spaceName) return false;
    const ok = await confirmWorkspaceAction({
      title: 'Encerrar videoconferência ativa para todos?',
      description: 'Todos os participantes conectados nesta sala do Google Meet serão desconectados.',
      confirmLabel: 'Encerrar sala',
      danger: true,
    });
    if (!ok) return false;
    await endActiveMeetConferenceRemote(resolved.token, spaceName);
    return true;
  }

  private getGasRunner(): GasScriptRunner | null {
    if (typeof window === 'undefined') return null;
    return (window as WindowWithGas).google?.script?.run ?? null;
  }

  private normalizeData(data: Partial<DashboardData>): DashboardData {
    const base: DashboardData = {
      ...createEmptyWorkspaceData(this.cloudUser),
      ...data,
    };
    if (Array.isArray(base.events)) {
      base.events = base.events.map((ev) => ({
        ...ev,
        start: new Date(ev.start).toISOString(),
        end: new Date(ev.end).toISOString(),
      }));
    }
    const unreadEmails = (base.emails || []).filter((e) => !e.read && e.folder === 'inbox').length;
    const usedBytes = (base.files || []).reduce((acc, f) => acc + (f.sizeBytes || 0), 0);
    base.stats = {
      storageUsed: Number((usedBytes / (1024 * 1024 * 1024)).toFixed(2)),
      unreadEmails,
    };
    return base;
  }

  async getInitialData(): Promise<DashboardData> {
    const runner = this.getGasRunner();
    if (runner) {
      return new Promise((resolve) => {
        runner
          .withSuccessHandler((res: string) => {
            try {
              resolve(this.normalizeData(JSON.parse(res) as Partial<DashboardData>));
            } catch {
              resolve(this.normalizeData({}));
            }
          })
          .withFailureHandler(() => resolve(this.normalizeData({})))
          .getInitialData();
      });
    }

    const base: DashboardData = createEmptyWorkspaceData(this.cloudUser);
    if (this.hasStoreKey('workspace_task_lists_v2')) base.taskLists = this.readStore<TaskList[]>('workspace_task_lists_v2', base.taskLists || []);
    if (this.hasStoreKey('workspace_tasks_v2')) base.tasks = this.readStore<TaskItem[]>('workspace_tasks_v2', []);
    const [initialEmails, initialLabels] = await Promise.all([this.getEmails(), this.getLabels()]);
    base.emails = initialEmails;
    base.labels = initialLabels;
    if (this.hasStoreKey('workspace_notes_v2')) base.notes = this.readStore<NoteItem[]>('workspace_notes_v2', []);
    const [initialEvents, initialCalendars, initialChatSpaces] = await Promise.all([
      this.getAllEvents(),
      this.getCalendars(),
      this.getChatSpaces(),
    ]);
    base.events = initialEvents;
    base.calendars = initialCalendars;
    base.chatSpaces = initialChatSpaces;
    base.chatMessages = this.getStoredChatMessagesMap();
    base.files = await this.getAllDriveItems();
    return Promise.resolve(this.normalizeData(base));
  }

  // --- MEET SIGNALING ---
  async registerMeeting(roomCode: string, peerId: string): Promise<boolean> {
    const rooms = this.readStore<Record<string, { peerId: string; updatedAt: number }>>('workspace_meet_rooms_v1', {});
    rooms[roomCode.trim().toLowerCase()] = { peerId, updatedAt: Date.now() };
    this.writeStore('workspace_meet_rooms_v1', rooms);
    return Promise.resolve(true);
  }
  async getMeetingPeer(roomCode: string): Promise<string | null> {
    const rooms = this.readStore<Record<string, { peerId: string; updatedAt: number }>>('workspace_meet_rooms_v1', {});
    const entry = rooms[roomCode.trim().toLowerCase()];
    return Promise.resolve(entry?.peerId || null);
  }

  // --- CALENDAR ---
  private shouldUseDemoCalendar(): boolean {
    return false;
  }

  getCalendarSyncMeta(): {
    connected: boolean;
    accountEmail: string;
    connectedCount: number;
    totalAccounts: number;
    accounts: ConnectedAccountRecord[];
    lastSyncAt: number | null;
    isDemoMode: boolean;
  } {
    const accounts = this.getConnectedAccounts({ capability: 'calendar' });
    const connectedIds = getConnectedAccountIds();
    const token = getWorkspaceAccessToken();
    const lastSync = this.readStore<number | null>('workspace_calendar_last_sync_v1', null);
    return {
      connected: connectedIds.length > 0 || Boolean(token),
      accountEmail: accounts.find((a) => a.status === 'connected')?.email || this.cloudUser?.email || '',
      connectedCount: accounts.filter((a) => a.status === 'connected').length,
      totalAccounts: accounts.length,
      accounts,
      lastSyncAt: typeof lastSync === 'number' && Number.isFinite(lastSync) ? lastSync : null,
      isDemoMode: connectedIds.length === 0 && !token && this.shouldUseDemoCalendar(),
    };
  }

  private resolveCalendarAccountContext(preferredAccountId?: string, calendarId?: string): {
    accountId: string;
    accountEmail: string;
    accountColor: string;
    rawCalendarId: string;
    token: string | null;
  } {
    const parsed = parseNamespacedCalendarId(calendarId);
    const accounts = this.getConnectedAccounts({ capability: 'calendar' });
    const normPreferred = normalizeAccountId(preferredAccountId || parsed.accountId || '');
    const matched =
      (normPreferred ? accounts.find((a) => a.id === normPreferred) : undefined) ||
      accounts.find((a) => a.status === 'connected') ||
      accounts[0];

    const resolvedId = normPreferred || matched?.id || normalizeAccountId(this.cloudUser?.email || '');
    const token = resolvedId ? getWorkspaceAccessToken(resolvedId) : getWorkspaceAccessToken();
    return {
      accountId: resolvedId,
      accountEmail: matched?.email || resolvedId || this.cloudUser?.email || '',
      accountColor: matched?.color || '#039BE5',
      rawCalendarId: parsed.rawCalendarId || 'primary',
      token,
    };
  }

  async syncCalendarNow(targetAccountId?: string): Promise<{
    calendars: CalendarListEntry[];
    events: CalendarEvent[];
    syncedAt: number;
    connected: boolean;
  }> {
    const connectedIds = getConnectedAccountIds();
    const normTarget = targetAccountId && targetAccountId !== 'all' ? normalizeAccountId(targetAccountId) : '';
    const accountsToSync = normTarget
      ? connectedIds.includes(normTarget)
        ? [normTarget]
        : getWorkspaceAccessToken(normTarget)
        ? [normTarget]
        : []
      : connectedIds;

    if (accountsToSync.length === 0) {
      const [calendars, events] = await Promise.all([this.getCalendars(), this.getAllEvents()]);
      return { calendars, events, syncedAt: Date.now(), connected: false };
    }

    const storedAccounts = this.getConnectedAccounts({ capability: 'calendar' });
    const existingCalendars = this.readStore<CalendarListEntry[]>('workspace_calendars_v2', []);
    const existingEvents = this.readStore<CalendarEvent[]>('workspace_events_v2', []).filter((e) => !e.isDemo);
    const checkedByCalId = new Map(existingCalendars.map((c) => [c.id, c.checked]));

    const syncedAccountSet = new Set(accountsToSync);

    const listResults = await Promise.allSettled(
      accountsToSync.map(async (accId) => {
        const token = getWorkspaceAccessToken(accId);
        if (!token) return null;
        const rec = storedAccounts.find((a) => a.id === accId);
        const accountEmail = rec?.email || accId;
        const accountColor = rec?.color || pickAccountColor(accId, storedAccounts);

        const remoteCalendars = await fetchCalendarListRemote(token).catch(() => null);
        const rawCals: CalendarListEntry[] =
          remoteCalendars && remoteCalendars.length > 0
            ? remoteCalendars
            : [
                {
                  id: 'primary',
                  name: rec?.name || accountEmail || 'Agenda principal',
                  color: accountColor,
                  checked: true,
                  accessRole: 'owner',
                },
              ];

        const taggedCals = rawCals.map((cal) => {
          const tagged = tagCalendarWithAccount(cal, { accountId: accId, accountEmail, accountColor });
          const prevChecked = checkedByCalId.get(tagged.id);
          return prevChecked !== undefined ? { ...tagged, checked: prevChecked } : tagged;
        });
        return {
          accId,
          token,
          accountEmail,
          accountColor,
          rawCals,
          taggedCals,
        };
      }),
    );

    const collectedAccountCalendars = listResults
      .filter(
        (r): r is PromiseFulfilledResult<{
          accId: string;
          token: string;
          accountEmail: string;
          accountColor: string;
          rawCals: CalendarListEntry[];
          taggedCals: CalendarListEntry[];
        } | null> => r.status === 'fulfilled',
      )
      .map((r) => r.value)
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    const preservedCalendars = existingCalendars.filter((c) => {
      const acc = normalizeAccountId(c.accountId || c.accountEmail || parseNamespacedCalendarId(c.id).accountId);
      return acc && !syncedAccountSet.has(acc);
    });
    const preservedEvents = existingEvents.filter((ev) => {
      const acc = normalizeAccountId(ev.accountId || ev.accountEmail || parseNamespacedCalendarId(ev.calendarId).accountId);
      return acc && !syncedAccountSet.has(acc);
    });

    const allFetchedTagged = collectedAccountCalendars.flatMap((entry) => entry.taggedCals);
    const mergedCalendars = deduplicateCrossAccountCalendars([...allFetchedTagged, ...preservedCalendars]);
    const winningIds = new Set(mergedCalendars.map((c) => c.id));

    const eventResults = await Promise.allSettled(
      collectedAccountCalendars.map(async (entry) => {
        const winningRawCalIds = new Set(
          entry.taggedCals
            .filter((tc) => winningIds.has(tc.id))
            .map((tc) => tc.rawCalendarId || parseNamespacedCalendarId(tc.id).rawCalendarId),
        );
        const calsToFetch = entry.rawCals.filter((c) => winningRawCalIds.has(c.id));
        if (calsToFetch.length === 0) return [] as CalendarEvent[];
        const remoteEvents = await fetchCalendarEventsRemote(
          entry.token,
          calsToFetch.map((c) => ({ ...c, checked: true })),
        ).catch(() => []);
        return remoteEvents.map((ev) =>
          tagEventWithAccount(ev, {
            accountId: entry.accId,
            accountEmail: entry.accountEmail,
            accountColor: entry.accountColor,
          }),
        );
      }),
    );

    const freshEvents: CalendarEvent[] = eventResults
      .filter((r): r is PromiseFulfilledResult<CalendarEvent[]> => r.status === 'fulfilled')
      .flatMap((r) => r.value);

    const mergedEvents = deduplicateCalendarEvents([...freshEvents, ...preservedEvents]);
    const syncedAt = Date.now();
    this.writeStoreLocalOnly('workspace_calendars_v2', mergedCalendars);
    this.writeStoreLocalOnly('workspace_events_v2', mergedEvents);
    this.writeStoreLocalOnly('workspace_calendar_last_sync_v1', syncedAt);
    return { calendars: mergedCalendars, events: mergedEvents, syncedAt, connected: true };
  }

  async getCalendars(): Promise<CalendarListEntry[]> {
    const runner = this.getGasRunner();
    if (runner) {
      return new Promise((resolve, reject) =>
        runner
          .withSuccessHandler((res: string) => {
            try {
              resolve(JSON.parse(res) as CalendarListEntry[]);
            } catch (err) {
              reject(err);
            }
          })
          .withFailureHandler(reject)
          .getCalendars(),
      );
    }
    if (this.hasStoreKey('workspace_calendars_v2')) {
      const stored = this.readStore<CalendarListEntry[]>('workspace_calendars_v2', []);
      const realOnly = deduplicateCrossAccountCalendars(
        stored.filter(
          (c) =>
            !c.id.startsWith('demo_') &&
            c.accountEmail !== 'produto@empresa.com' &&
            c.accountEmail !== 'consultoria@studio.dev',
        ),
      );
      if (realOnly.length !== stored.length) {
        this.writeStoreLocalOnly('workspace_calendars_v2', realOnly);
      }
      if (realOnly.length > 0) return Promise.resolve(realOnly);
    }
    return Promise.resolve([
      {
        id: 'primary',
        name: this.cloudUser?.name || 'Agenda principal',
        color: '#039BE5',
        checked: true,
        accessRole: 'owner',
      },
    ]);
  }
  async saveCalendars(calendars: CalendarListEntry[]): Promise<boolean> {
    this.writeStore('workspace_calendars_v2', calendars);
    return Promise.resolve(true);
  }
  async getAllEvents(): Promise<CalendarEvent[]> {
    if (this.hasStoreKey('workspace_events_v2')) {
      const stored = this.readStore<CalendarEvent[]>('workspace_events_v2', []);
      const realOnly = stored.filter(
        (ev) => !Boolean((ev as { isDemo?: boolean }).isDemo) && !String(ev.id).startsWith('demo_'),
      );
      if (realOnly.length !== stored.length) {
        this.writeStoreLocalOnly('workspace_events_v2', realOnly);
      }
      return Promise.resolve(deduplicateCalendarEvents(realOnly));
    }
    return Promise.resolve([]);
  }
  async saveAllEvents(events: CalendarEvent[]): Promise<boolean> {
    this.writeStore('workspace_events_v2', deduplicateCalendarEvents(events));
    return Promise.resolve(true);
  }
  async getEvents(calendarId: string, start: string, end: string): Promise<CalendarEvent[]> {
    const runner = this.getGasRunner();
    if (runner) {
      return new Promise((resolve, reject) => {
        runner
          .withSuccessHandler((res: string) => {
            try {
              resolve(
                (JSON.parse(res) as CalendarEvent[]).map((ev) => ({
                  ...ev,
                  start: new Date(ev.start).toISOString(),
                  end: new Date(ev.end).toISOString(),
                })),
              );
            } catch (err) {
              reject(err);
            }
          })
          .withFailureHandler(reject)
          .getEvents(calendarId, start, end);
      });
    }
    const allEvents = await this.getAllEvents();
    const startMs = new Date(start).getTime();
    const endMs = new Date(end).getTime();
    const filtered = allEvents.filter((ev) => {
      const evStart = new Date(ev.start).getTime();
      const matchesCalendar = !calendarId || calendarId === 'primary' || ev.calendarId === calendarId;
      const inRange = evStart >= startMs && evStart <= endMs;
      return matchesCalendar && inRange;
    });
    return Promise.resolve(
      filtered.map((ev) => ({
        ...ev,
        start: new Date(ev.start).toISOString(),
        end: new Date(ev.end).toISOString(),
      })),
    );
  }
  async createCalendarEvent(
    data: Partial<CalendarEvent>,
  ): Promise<{ success: boolean; id?: string; meetLink?: string; event?: CalendarEvent }> {
    const all = await this.getAllEvents();
    const ctx = this.resolveCalendarAccountContext(data.accountId || data.accountEmail, data.calendarId);
    const newId = data.id || `ev_${Date.now()}`;
    let newEvent: CalendarEvent = {
      ...data,
      id: newId,
      title: data.title || 'Novo Evento',
      start: data.start ? new Date(data.start).toISOString() : new Date().toISOString(),
      end: data.end ? new Date(data.end).toISOString() : new Date(Date.now() + 3600000).toISOString(),
      calendarId: data.calendarId || (ctx.accountId ? `${ctx.accountId}::${ctx.rawCalendarId}` : 'primary'),
      rawCalendarId: data.rawCalendarId || ctx.rawCalendarId,
      accountId: data.accountId || ctx.accountId || undefined,
      accountEmail: data.accountEmail || ctx.accountEmail || undefined,
      accountColor: data.accountColor || ctx.accountColor || undefined,
      color: data.color || ctx.accountColor || '#039BE5',
      description: data.description || '',
      location: data.location || '',
      guests: data.guests || [],
      meetLink: data.meetLink,
      isDemo: false,
    };
    if (ctx.token) {
      const ok = await confirmWorkspaceAction({
        title: 'Criar evento na Google Agenda?',
        description: `O evento "${newEvent.title}" será criado na conta ${ctx.accountEmail || 'Google Calendar'}.`,
        confirmLabel: 'Criar evento',
      });
      if (!ok) return { success: false };
      const remoteEv = await createCalendarEventRemote(ctx.token, {
        ...newEvent,
        calendarId: ctx.rawCalendarId,
      });
      newEvent = tagEventWithAccount(
        { ...newEvent, ...remoteEv },
        {
          accountId: ctx.accountId,
          accountEmail: ctx.accountEmail,
          accountColor: ctx.accountColor,
        },
      );
    }
    const next = deduplicateCalendarEvents([newEvent, ...all.filter((e) => e.id !== newEvent.id)]);
    this.writeStore('workspace_events_v2', next);
    return Promise.resolve({ success: true, id: newEvent.id, meetLink: newEvent.meetLink, event: newEvent });
  }
  async checkFreeBusy(
    start: string,
    end: string,
    emails: string[],
  ): Promise<{
    success: boolean;
    busyByEmail: Record<string, Array<{ start: string; end: string }>>;
    hasConflicts: boolean;
  }> {
    const cleanEmails = Array.from(new Set(emails.map((e) => e.trim()).filter((e) => e.includes('@'))));
    const connectedTokens = getAllConnectedGoogleTokens();
    const busyByEmail: Record<string, Array<{ start: string; end: string }>> = {};
    let hasConflicts = false;
    let remoteQueried = false;

    if (connectedTokens.length > 0 && cleanEmails.length > 0) {
      const settled = await Promise.allSettled(
        connectedTokens.map(async (entry) => {
          const targets = Array.from(new Set([entry.email, ...cleanEmails].filter(Boolean)));
          return queryCalendarFreeBusyRemote(entry.token, start, end, targets);
        }),
      );
      for (const res of settled) {
        if (res.status !== 'fulfilled') continue;
        remoteQueried = true;
        for (const email of cleanEmails) {
          const busy = res.value.calendars?.[email]?.busy || [];
          if (busy.length > 0) {
            busyByEmail[email] = [...(busyByEmail[email] || []), ...busy];
            hasConflicts = true;
          } else if (!busyByEmail[email]) {
            busyByEmail[email] = [];
          }
        }
      }
      if (remoteQueried) {
        return { success: true, busyByEmail, hasConflicts };
      }
    }

    const all = await this.getAllEvents();
    const sMs = new Date(start).getTime();
    const eMs = new Date(end).getTime();
    for (const email of cleanEmails) {
      const lower = email.toLowerCase();
      const overlaps = all
        .filter((ev) => {
          if (ev.busyStatus === 'free') return false;
          const evS = new Date(ev.start).getTime();
          const evE = new Date(ev.end).getTime();
          const overlapsTime = evS < eMs && evE > sMs;
          const involvesGuest =
            lower === (this.cloudUser?.email || '').toLowerCase() ||
            lower === (ev.accountEmail || '').toLowerCase() ||
            (ev.guests || []).some((g) => g.email?.toLowerCase() === lower);
          return overlapsTime && involvesGuest;
        })
        .map((ev) => ({ start: ev.start, end: ev.end }));
      busyByEmail[email] = overlaps;
      if (overlaps.length > 0) hasConflicts = true;
    }
    return { success: true, busyByEmail, hasConflicts };
  }
  async updateCalendarEvent(
    data: Partial<CalendarEvent>,
  ): Promise<{ success: boolean; event?: CalendarEvent }> {
    const all = await this.getAllEvents();
    const baseId = data.id ? getBaseCalendarEventId(data.id) : '';
    let updatedEvent: CalendarEvent | undefined;
    const next = all.map((ev) => {
      if (ev.id !== data.id && ev.id !== baseId) return ev;
      updatedEvent = {
        ...ev,
        ...data,
        id: ev.id,
        start: data.start ? new Date(data.start).toISOString() : ev.start,
        end: data.end ? new Date(data.end).toISOString() : ev.end,
      };
      return updatedEvent;
    });
    const ctx = this.resolveCalendarAccountContext(
      updatedEvent?.accountId || updatedEvent?.accountEmail || data.accountId,
      updatedEvent?.calendarId || data.calendarId,
    );
    const isLocalOnly = !updatedEvent || updatedEvent.id.startsWith('ev_') || updatedEvent.id.startsWith('demo_');
    if (ctx.token && updatedEvent && !isLocalOnly) {
      const ok = await confirmWorkspaceAction({
        title: 'Atualizar evento na Google Agenda?',
        description: `As alterações em "${updatedEvent.title}" serão salvas na conta ${ctx.accountEmail || 'Google Calendar'}.`,
        confirmLabel: 'Atualizar evento',
      });
      if (!ok) return { success: false };
      await updateCalendarEventRemote(ctx.token, {
        ...updatedEvent,
        calendarId: updatedEvent.rawCalendarId || ctx.rawCalendarId,
      });
    }
    this.writeStore('workspace_events_v2', deduplicateCalendarEvents(next));
    return Promise.resolve({ success: true, event: updatedEvent });
  }
  async deleteCalendarEvent(id: string, calendarId?: string): Promise<boolean> {
    const all = await this.getAllEvents();
    const baseId = getBaseCalendarEventId(id);
    const target = all.find((ev) => ev.id === id || ev.id === baseId);
    const ctx = this.resolveCalendarAccountContext(
      target?.accountId || target?.accountEmail,
      calendarId || target?.calendarId,
    );
    const isLocalOnly = !target || target.id.startsWith('ev_') || target.id.startsWith('demo_');
    if (ctx.token && target && !isLocalOnly) {
      const ok = await confirmWorkspaceAction({
        title: 'Excluir evento da Google Agenda?',
        description: `O evento "${target.title}" será removido permanentemente da conta ${ctx.accountEmail || 'Google Calendar'}.`,
        confirmLabel: 'Excluir evento',
        danger: true,
      });
      if (!ok) return false;
      await deleteCalendarEventRemote(ctx.token, target.id, target.rawCalendarId || ctx.rawCalendarId);
    }
    const next = all.filter((ev) => ev.id !== id && ev.id !== baseId);
    if (next.length === 0 && !ctx.token) {
      this.writeStoreLocalOnly('workspace_calendar_demo_dismissed_v1', true);
    }
    this.writeStore('workspace_events_v2', next);
    return Promise.resolve(true);
  }
  async rsvpEvent(eventId: string, status: 'accepted' | 'declined' | 'tentative'): Promise<boolean> {
    const all = await this.getAllEvents();
    const baseId = getBaseCalendarEventId(eventId);
    const target = all.find((ev) => ev.id === eventId || ev.id === baseId);
    const ctx = this.resolveCalendarAccountContext(
      target?.accountId || target?.accountEmail,
      target?.calendarId,
    );
    const activeEmail = ctx.accountEmail || this.cloudUser?.email || '';
    const activeName = this.cloudUser?.name || 'Você';

    const isLocalOnly = !target || target.id.startsWith('ev_') || target.id.startsWith('demo_');
    if (ctx.token && target && activeEmail && !isLocalOnly) {
      const label = status === 'accepted' ? 'Sim' : status === 'declined' ? 'Não' : 'Talvez';
      const ok = await confirmWorkspaceAction({
        title: `Responder "${label}" no Google Agenda?`,
        description: `Sua confirmação para "${target.title}" será atualizada na conta ${activeEmail}.`,
        confirmLabel: 'Enviar resposta',
      });
      if (!ok) return false;
      await rsvpCalendarEventRemote(ctx.token, target.rawCalendarId || ctx.rawCalendarId, target.id, activeEmail, status);
    }

    const next = all.map((ev) => {
      if (ev.id !== eventId && ev.id !== baseId) return ev;
      const existingGuests = ev.guests || [];
      const hasSelf = activeEmail ? existingGuests.some((g) => g.email === activeEmail) : false;
      const guests = hasSelf
        ? existingGuests.map((g) => (g.email === activeEmail ? { ...g, responseStatus: status } : g))
        : [{ name: activeName, email: activeEmail || 'voce@workspace.local', responseStatus: status }, ...existingGuests];
      return { ...ev, guests };
    });
    this.writeStore('workspace_events_v2', next);
    return Promise.resolve(true);
  }

  async mirrorBusyHoldAcrossAccounts(
    sourceEvent: CalendarEvent,
    accountsOverride?: Array<{ id: string; email: string; color?: string }>,
  ): Promise<{ created: CalendarEvent[]; skipped: number }> {
    const storedAccounts = this.getConnectedAccounts({ capability: 'calendar' });
    const accountPool =
      accountsOverride && accountsOverride.length > 0
        ? accountsOverride
        : storedAccounts.map((a) => ({ id: a.id, email: a.email, color: a.color }));
    const allEvents = await this.getAllEvents();
    const holds = buildCrossAccountHoldEvents(sourceEvent, accountPool, allEvents);
    const totalOtherAccounts = accountPool.filter(
      (a) => normalizeAccountId(a.id || a.email) !== normalizeAccountId(sourceEvent.accountId || sourceEvent.accountEmail || ''),
    ).length;

    if (holds.length === 0) {
      return { created: [], skipped: totalOtherAccounts };
    }

    const anyRemoteToken = holds.some((h) => Boolean(this.resolveAccountTokenStrict(h.accountId).token));
    if (anyRemoteToken) {
      const targetEmails = holds.map((h) => h.accountEmail || h.accountId).filter(Boolean).join(', ');
      const ok = await confirmWorkspaceAction({
        title: 'Bloquear horário nas outras contas?',
        description: `Cria um bloco privado "Ocupado" em ${targetEmails} para evitar reuniões simultâneas, sem expor título ou participantes.`,
        confirmLabel: 'Bloquear contas',
      });
      if (!ok) {
        return { created: [], skipped: totalOtherAccounts };
      }
    }

    const createdHolds: CalendarEvent[] = [];
    for (let i = 0; i < holds.length; i += 1) {
      const hold = holds[i];
      const resolved = this.resolveAccountTokenStrict(hold.accountId);
      let persistedHold: CalendarEvent = {
        ...hold,
        id: `ev_hold_${Date.now()}_${i}`,
      };
      if (resolved.token) {
        try {
          const remote = await createCalendarEventRemote(resolved.token, {
            ...hold,
            calendarId: 'primary',
          });
          persistedHold = tagEventWithAccount(
            { ...persistedHold, ...remote },
            {
              accountId: resolved.accountId || hold.accountId,
              accountEmail: resolved.accountEmail || hold.accountEmail,
              accountColor: hold.accountColor,
            },
          );
        } catch {
          // Keep local hold if a single account fails
        }
      }
      createdHolds.push(persistedHold);
    }

    if (createdHolds.length > 0) {
      const merged = deduplicateCalendarEvents([...createdHolds, ...allEvents]);
      this.writeStore('workspace_events_v2', merged);
    }
    return {
      created: createdHolds,
      skipped: Math.max(0, totalOtherAccounts - holds.length),
    };
  }

  async copyEventToAccount(
    sourceEvent: CalendarEvent,
    targetAccountId: string,
    targetCalendarId = 'primary',
  ): Promise<{ success: boolean; event?: CalendarEvent }> {
    const normTarget = normalizeAccountId(targetAccountId);
    const targetAcc = this.getConnectedAccounts({ capability: 'calendar' }).find((a) => a.id === normTarget);
    const resolved = this.resolveAccountTokenStrict(normTarget);
    const email = resolved.accountEmail || targetAcc?.email || targetAccountId;
    const rawCal = parseNamespacedCalendarId(targetCalendarId).rawCalendarId || 'primary';
    const namespacedCal = `${normTarget || normalizeAccountId(email)}::${rawCal}`;

    return this.createCalendarEvent({
      ...sourceEvent,
      id: undefined,
      calendarId: namespacedCal,
      rawCalendarId: rawCal,
      accountId: normTarget || normalizeAccountId(email),
      accountEmail: email,
      accountColor: targetAcc?.color || sourceEvent.accountColor,
      color: targetAcc?.color || sourceEvent.color,
      sendUpdates: 'none',
    });
  }

  // --- GOOGLE CHAT (MULTI-ACCOUNT UNIFIED) ---
  private getStoredChatMessagesMap(): Record<string, GoogleChatMessage[]> {
    if (!this.hasStoreKey('workspace_chat_messages_v1')) {
      return {};
    }
    const raw = this.readStore<Record<string, GoogleChatMessage[]>>('workspace_chat_messages_v1', {});
    const cleaned: Record<string, GoogleChatMessage[]> = {};
    let changed = false;
    for (const [spaceKey, list] of Object.entries(raw || {})) {
      if (spaceKey.includes('demo_')) {
        changed = true;
        continue;
      }
      const realMsgs = (Array.isArray(list) ? list : []).filter(
        (m) => !m.isDemo && !String(m.id).startsWith('demo_'),
      );
      if (realMsgs.length !== (Array.isArray(list) ? list.length : 0)) changed = true;
      cleaned[spaceKey] = realMsgs;
    }
    if (changed) {
      this.writeStoreLocalOnly('workspace_chat_messages_v1', cleaned);
    }
    return cleaned;
  }

  getChatSyncMeta(): ChatSyncMeta {
    const accounts = this.getConnectedAccounts({ capability: 'chat' });
    const connectedIds = getConnectedAccountIds();
    const lastSync = this.readStore<number | null>('workspace_chat_last_sync_v1', null);
    const storedSpaces = this.readStore<ChatSpace[]>('workspace_chat_spaces_v1', []);
    const isDemoMode =
      connectedIds.length === 0 &&
      (storedSpaces.length === 0 || storedSpaces.every((s) => s.isDemo === true));

    const diagnostics: ChatAccountDiagnostics[] = accounts.map((acc) => {
      const recorded = this.chatAccountDiagnostics.get(acc.id);
      if (recorded) return recorded;
      if (acc.status !== 'connected') {
        return {
          accountId: acc.id,
          accountEmail: acc.email,
          status: 'disconnected',
          message: 'Reconecte esta conta Google para atualizar conversas.',
        };
      }
      if (isConsumerGmailAddress(acc.email)) {
        return {
          accountId: acc.id,
          accountEmail: acc.email,
          status: 'consumer_account_unsupported',
          message: 'A API do Google Chat aceita apenas contas corporativas do Google Workspace (contas @gmail.com pessoais não são suportadas).',
        };
      }
      return {
        accountId: acc.id,
        accountEmail: acc.email,
        status: 'connected',
      };
    });

    return {
      connected: connectedIds.length > 0,
      connectedAccounts: accounts.filter((a) => a.status === 'connected').length,
      totalAccounts: accounts.length,
      lastSyncAt: typeof lastSync === 'number' && Number.isFinite(lastSync) ? lastSync : null,
      isDemoMode,
      accountDiagnostics: diagnostics,
    };
  }

  async getChatSpaces(): Promise<ChatSpace[]> {
    if (this.hasStoreKey('workspace_chat_spaces_v1')) {
      const stored = this.readStore<ChatSpace[]>('workspace_chat_spaces_v1', []);
      const realOnly = stored.filter((s) => !s.isDemo && !String(s.id).includes('demo_'));
      if (realOnly.length !== stored.length) {
        this.writeStoreLocalOnly('workspace_chat_spaces_v1', realOnly);
      }
      return Promise.resolve(deduplicateChatSpaces(realOnly));
    }
    return Promise.resolve([]);
  }

  async getChatMessages(spaceId: string): Promise<GoogleChatMessage[]> {
    const map = this.getStoredChatMessagesMap();
    const local = map[spaceId] || [];
    const parsed = parseNamespacedChatSpaceId(spaceId);
    const token = parsed.accountId ? getWorkspaceAccessToken(parsed.accountId) : null;
    if (!token || !parsed.spaceName || parsed.spaceName.includes('demo_') || parsed.spaceName.includes('local_')) {
      return Promise.resolve(local);
    }
    const accounts = this.getConnectedAccounts({ capability: 'chat' });
    const rec = accounts.find((a) => a.id === parsed.accountId);
    const currentUserAvatar = isSafeImageUrl(rec?.avatar) ? rec?.avatar : undefined;
    try {
      const [page, avatarMap, members] = await Promise.all([
        fetchChatSpaceMessagesPageRemote(token, parsed.spaceName, 30),
        this.ensureChatAvatarMap(parsed.accountId, token),
        fetchChatMembersRemote(token, parsed.spaceName, 50).catch(() => []),
      ]);
      const memberNameByUserId = new Map<string, string>();
      for (const m of members) {
        const uid = m.member?.name?.trim();
        const dname = m.member?.displayName?.trim();
        if (uid && dname) memberNameByUserId.set(uid, dname);
      }
      this.chatNextPageTokens.set(spaceId, page.nextPageToken);
      const normalized = page.messages.map((m) =>
        normalizeGoogleChatMessage(m, spaceId, parsed.spaceName, {
          accountId: parsed.accountId,
          accountEmail: rec?.email || parsed.accountId,
          accountColor: rec?.color || '#2563EB',
          currentUserName: rec?.name,
          currentUserAvatar,
          memberNameByUserId,
          avatarLookup: (nameOrId) =>
            nameOrId ? avatarMap.get(nameOrId.trim().toLowerCase()) : undefined,
        }),
      );
      const merged = mergeChatMessages(local, normalized);
      map[spaceId] = merged;
      this.writeStoreLocalOnly('workspace_chat_messages_v1', map);
      return merged;
    } catch {
      return local;
    }
  }

  hasOlderChatMessages(spaceId: string): boolean {
    return Boolean(this.chatNextPageTokens.get(spaceId));
  }

  async loadOlderChatMessages(
    spaceId: string,
  ): Promise<{ messages: GoogleChatMessage[]; hasMore: boolean }> {
    const map = this.getStoredChatMessagesMap();
    const local = map[spaceId] || [];
    const pageToken = this.chatNextPageTokens.get(spaceId);
    const parsed = parseNamespacedChatSpaceId(spaceId);
    const token = parsed.accountId ? getWorkspaceAccessToken(parsed.accountId) : null;
    if (!pageToken || !token || !parsed.spaceName || parsed.spaceName.includes('local_')) {
      return { messages: local, hasMore: false };
    }
    const accounts = this.getConnectedAccounts({ capability: 'chat' });
    const rec = accounts.find((a) => a.id === parsed.accountId);
    const currentUserAvatar = isSafeImageUrl(rec?.avatar) ? rec?.avatar : undefined;
    const [page, avatarMap, members] = await Promise.all([
      fetchChatSpaceMessagesPageRemote(token, parsed.spaceName, 30, pageToken),
      this.ensureChatAvatarMap(parsed.accountId, token),
      fetchChatMembersRemote(token, parsed.spaceName, 50).catch(() => []),
    ]);
    const memberNameByUserId = new Map<string, string>();
    for (const m of members) {
      const uid = m.member?.name?.trim();
      const dname = m.member?.displayName?.trim();
      if (uid && dname) memberNameByUserId.set(uid, dname);
    }
    this.chatNextPageTokens.set(spaceId, page.nextPageToken);
    const normalized = page.messages.map((m) =>
      normalizeGoogleChatMessage(m, spaceId, parsed.spaceName, {
        accountId: parsed.accountId,
        accountEmail: rec?.email || parsed.accountId,
        accountColor: rec?.color || '#2563EB',
        currentUserName: rec?.name,
        currentUserAvatar,
        memberNameByUserId,
        avatarLookup: (nameOrId) =>
          nameOrId ? avatarMap.get(nameOrId.trim().toLowerCase()) : undefined,
      }),
    );
    const merged = mergeChatMessages(local, normalized);
    map[spaceId] = merged;
    this.writeStoreLocalOnly('workspace_chat_messages_v1', map);
    return { messages: merged, hasMore: Boolean(page.nextPageToken) };
  }

  private async ensureChatAvatarMap(accId: string, token: string): Promise<Map<string, string>> {
    const existing = this.chatContactsPhotoCache.get(accId);
    if (existing) return existing;
    const map = new Map<string, string>();
    for (const acc of this.getConnectedAccounts({ provider: 'google' })) {
      if (isSafeImageUrl(acc.avatar)) {
        if (acc.email) map.set(normalizeAccountId(acc.email), acc.avatar);
        if (acc.name) map.set(acc.name.trim().toLowerCase(), acc.avatar);
      }
    }
    if (this.cloudUser?.email && isSafeImageUrl(this.cloudUser.avatar)) {
      map.set(normalizeAccountId(this.cloudUser.email), this.cloudUser.avatar);
      if (this.cloudUser.name) map.set(this.cloudUser.name.trim().toLowerCase(), this.cloudUser.avatar);
    }
    try {
      const contacts = await fetchGoogleContactsRemote(token);
      for (const c of contacts) {
        if (!isSafeImageUrl(c.avatar)) continue;
        if (c.email) map.set(normalizeAccountId(c.email), c.avatar);
        if (c.name) map.set(c.name.trim().toLowerCase(), c.avatar);
      }
    } catch {
      // contacts scope optional
    }
    this.chatContactsPhotoCache.set(accId, map);
    return map;
  }

  async getChatSpaceMembers(spaceId: string): Promise<ChatSpaceMember[]> {
    const parsed = parseNamespacedChatSpaceId(spaceId);
    const token = parsed.accountId ? getWorkspaceAccessToken(parsed.accountId) : null;
    if (!token || !parsed.spaceName || parsed.spaceName.includes('demo_') || parsed.spaceName.includes('local_')) {
      return [];
    }
    try {
      const [remote, avatarMap] = await Promise.all([
        fetchChatMembersRemote(token, parsed.spaceName, 50),
        this.ensureChatAvatarMap(parsed.accountId, token),
      ]);
      if (remote.length > 0) {
        return remote.map((m, idx) => {
          const displayName = m.member?.displayName?.trim() || 'Participante Workspace';
          const avatar = avatarMap.get(displayName.toLowerCase());
          return {
            id: m.member?.name || m.name || `member_${idx}`,
            ...(m.name ? { membershipName: m.name } : {}),
            displayName,
            ...(avatar ? { avatar } : {}),
            type: m.member?.type,
            role: m.role,
          };
        });
      }
      return [];
    } catch {
      return [];
    }
  }

  async markChatSpaceRead(spaceId: string): Promise<ChatSpace[]> {
    const spaces = await this.getChatSpaces();
    const target = spaces.find((s) => s.id === spaceId);
    const readAtMs = Math.max(Date.now(), (target?.lastMessageTimeMs || 0) + 1000);
    const next = spaces.map((sp) =>
      sp.id === spaceId ? { ...sp, unreadCount: 0, lastReadTimeMs: readAtMs } : sp,
    );
    this.writeStoreLocalOnly('workspace_chat_spaces_v1', next);

    const parsed = parseNamespacedChatSpaceId(spaceId);
    const token = parsed.accountId ? getWorkspaceAccessToken(parsed.accountId) : null;
    if (token && parsed.spaceName && !target?.isDemo) {
      void updateChatSpaceReadStateRemote(token, parsed.spaceName, new Date(readAtMs).toISOString());
    }
    return next;
  }

  async markAllChatSpacesRead(accountId?: string): Promise<ChatSpace[]> {
    const spaces = await this.getChatSpaces();
    const norm = accountId && accountId !== 'all' ? normalizeAccountId(accountId) : '';
    const nowMs = Date.now();
    const toSyncRemote = spaces.filter(
      (sp) => sp.unreadCount > 0 && (!norm || normalizeAccountId(sp.accountId) === norm) && !sp.isDemo,
    );
    const next = spaces.map((sp) =>
      !norm || normalizeAccountId(sp.accountId) === norm
        ? { ...sp, unreadCount: 0, lastReadTimeMs: Math.max(nowMs, (sp.lastMessageTimeMs || 0) + 1000) }
        : sp,
    );
    this.writeStoreLocalOnly('workspace_chat_spaces_v1', next);

    for (const sp of toSyncRemote) {
      const parsed = parseNamespacedChatSpaceId(sp.id);
      const token = parsed.accountId ? getWorkspaceAccessToken(parsed.accountId) : null;
      if (token && parsed.spaceName) {
        const readAtIso = new Date(Math.max(nowMs, (sp.lastMessageTimeMs || 0) + 1000)).toISOString();
        void updateChatSpaceReadStateRemote(token, parsed.spaceName, readAtIso);
      }
    }
    return next;
  }

  async toggleChatSpaceUnread(spaceId: string): Promise<ChatSpace[]> {
    const spaces = await this.getChatSpaces();
    const target = spaces.find((s) => s.id === spaceId);
    const markAsUnread = !(target && target.unreadCount > 0);
    const baseMsgMs = target?.lastMessageTimeMs || Date.now();
    const nextReadMs = markAsUnread
      ? Math.max(1000, baseMsgMs - 1000)
      : Math.max(Date.now(), baseMsgMs + 1000);
    const next = spaces.map((sp) =>
      sp.id === spaceId
        ? { ...sp, unreadCount: markAsUnread ? 1 : 0, lastReadTimeMs: nextReadMs }
        : sp,
    );
    this.writeStoreLocalOnly('workspace_chat_spaces_v1', next);

    const parsed = parseNamespacedChatSpaceId(spaceId);
    const token = parsed.accountId ? getWorkspaceAccessToken(parsed.accountId) : null;
    if (token && parsed.spaceName && !target?.isDemo) {
      void updateChatSpaceReadStateRemote(token, parsed.spaceName, new Date(nextReadMs).toISOString());
    }
    return next;
  }

  async createChatSpace(input: {
    displayName: string;
    spaceType: 'SPACE' | 'DIRECT_MESSAGE';
    accountId?: string;
    recipientEmail?: string;
    description?: string;
    memberEmails?: string[];
  }): Promise<{ space: ChatSpace; spaces: ChatSpace[]; remoteError?: string }> {
    const cleanName = (input.displayName || input.recipientEmail || '').trim();
    const cleanRecipient = (input.recipientEmail || '').trim().toLowerCase();
    const cleanMemberEmails = Array.from(
      new Set(
        [
          ...(input.memberEmails || []),
          ...(input.spaceType === 'DIRECT_MESSAGE' && cleanRecipient.includes('@') ? [cleanRecipient] : []),
        ]
          .map((e) => e.trim().toLowerCase())
          .filter((e) => e.includes('@')),
      ),
    );
    const existingSpaces = await this.getChatSpaces();
    const accounts = this.getConnectedAccounts();
    const chosenAcc =
      (input.accountId && accounts.find((a) => normalizeAccountId(a.id || a.email) === normalizeAccountId(input.accountId))) ||
      accounts.find((a) => !isConsumerGmailAddress(a.email)) ||
      accounts[0] || {
        id: 'consultoria@studio.dev',
        provider: 'local' as const,
        email: 'consultoria@studio.dev',
        color: '#059669',
      };
    const accountId = normalizeAccountId(chosenAcc.id || chosenAcc.email);
    const token =
      chosenAcc.provider === 'google' && !isConsumerGmailAddress(chosenAcc.email)
        ? getWorkspaceAccessToken(accountId)
        : null;

    let createdSpace: ChatSpace | null = null;
    let remoteError: string | undefined;
    const now = Date.now();
    const rawSpaceName = `spaces/local_${now}_${Math.random().toString(36).slice(2, 6)}`;
    if (token) {
      if (input.spaceType === 'DIRECT_MESSAGE' && cleanMemberEmails.length > 0) {
        try {
          const remote = await setupChatSpaceRemote(token, {
            spaceType: 'DIRECT_MESSAGE',
            memberEmails: [cleanMemberEmails[0]],
          });
          createdSpace = normalizeGoogleChatSpace(
            remote,
            { accountId, accountEmail: chosenAcc.email, accountColor: chosenAcc.color },
            cleanName || cleanMemberEmails[0],
          );
        } catch (err) {
          remoteError =
            err instanceof Error
              ? err.message
              : 'Não foi possível criar a conversa direta na API do Google Chat.';
        }
      } else if (input.spaceType === 'SPACE' && cleanName) {
        try {
          const remote =
            cleanMemberEmails.length > 0
              ? await setupChatSpaceRemote(token, {
                  spaceType: 'SPACE',
                  displayName: cleanName,
                  description: input.description,
                  memberEmails: cleanMemberEmails,
                })
              : await createChatSpaceRemote(token, {
                  displayName: cleanName,
                  spaceType: 'SPACE',
                  description: input.description,
                });
          createdSpace = normalizeGoogleChatSpace(
            remote,
            { accountId, accountEmail: chosenAcc.email, accountColor: chosenAcc.color },
            cleanName,
          );
          if (input.description?.trim() && !createdSpace.description) {
            createdSpace.description = input.description.trim();
          }
        } catch (err) {
          remoteError =
            err instanceof Error
              ? err.message
              : 'Não foi possível criar o espaço na API do Google Chat.';
        }
      }
    }

    if (!createdSpace) {
      createdSpace = {
        id: buildNamespacedChatSpaceId(accountId, rawSpaceName),
        spaceName: rawSpaceName,
        displayName: cleanName || (input.spaceType === 'DIRECT_MESSAGE' ? 'Mensagem direta' : 'Novo espaço'),
        ...(input.description?.trim() ? { description: input.description.trim() } : {}),
        spaceType: input.spaceType,
        accountId,
        accountEmail: chosenAcc.email,
        accountColor: chosenAcc.color,
        memberCount: input.spaceType === 'DIRECT_MESSAGE' ? 2 : Math.max(1, 1 + cleanMemberEmails.length),
        lastMessageTimeMs: now,
        unreadCount: 0,
        isDemo: false,
      };
    }

    const nextSpaces = deduplicateChatSpaces([createdSpace, ...existingSpaces]);
    const messagesMap = this.getStoredChatMessagesMap();
    if (!messagesMap[createdSpace.id]) {
      messagesMap[createdSpace.id] = [];
      this.writeStoreLocalOnly('workspace_chat_messages_v1', messagesMap);
    }
    this.writeStoreLocalOnly('workspace_chat_spaces_v1', nextSpaces);
    return { space: createdSpace, spaces: nextSpaces, ...(remoteError ? { remoteError } : {}) };
  }

  async renameChatSpace(
    spaceId: string,
    updates: { displayName?: string; description?: string },
  ): Promise<{ success: boolean; spaces: ChatSpace[]; error?: string }> {
    const spaces = await this.getChatSpaces();
    const target = spaces.find((s) => s.id === spaceId);
    if (!target) return { success: false, spaces, error: 'Conversa não encontrada.' };
    const cleanName = updates.displayName?.trim();
    const cleanDesc = typeof updates.description === 'string' ? updates.description.trim() : undefined;
    if (!cleanName && cleanDesc === undefined) {
      return { success: false, spaces, error: 'Informe um novo nome ou descrição.' };
    }

    const parsed = parseNamespacedChatSpaceId(spaceId);
    const token =
      !target.isDemo && parsed.accountId && !target.spaceName.includes('local_')
        ? getWorkspaceAccessToken(parsed.accountId)
        : null;
    if (token) {
      try {
        await updateChatSpaceRemote(token, target.spaceName, {
          ...(cleanName ? { displayName: cleanName } : {}),
          ...(cleanDesc !== undefined ? { description: cleanDesc } : {}),
        });
      } catch (err) {
        return {
          success: false,
          spaces,
          error: err instanceof Error ? err.message : 'Falha ao atualizar espaço no Google Chat.',
        };
      }
    }

    const nextSpaces = spaces.map((sp) =>
      sp.id === spaceId
        ? {
            ...sp,
            ...(cleanName ? { displayName: cleanName } : {}),
            ...(cleanDesc !== undefined ? { description: cleanDesc || undefined } : {}),
          }
        : sp,
    );
    this.writeStoreLocalOnly('workspace_chat_spaces_v1', nextSpaces);
    return { success: true, spaces: nextSpaces };
  }

  async addChatSpaceMember(
    spaceId: string,
    email: string,
  ): Promise<{ success: boolean; members: ChatSpaceMember[]; error?: string }> {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { success: false, members: await this.getChatSpaceMembers(spaceId), error: 'Informe um e-mail válido.' };
    }
    const parsed = parseNamespacedChatSpaceId(spaceId);
    const token =
      parsed.accountId && parsed.spaceName && !parsed.spaceName.includes('local_') && !parsed.spaceName.includes('demo_')
        ? getWorkspaceAccessToken(parsed.accountId)
        : null;
    if (!token) {
      return {
        success: false,
        members: [],
        error: 'Conecte a conta Google Workspace para adicionar participantes.',
      };
    }
    try {
      await addChatMemberRemote(token, parsed.spaceName, cleanEmail);
      const members = await this.getChatSpaceMembers(spaceId);
      const spaces = await this.getChatSpaces();
      const nextSpaces = spaces.map((sp) =>
        sp.id === spaceId ? { ...sp, memberCount: members.length || (sp.memberCount || 0) + 1 } : sp,
      );
      this.writeStoreLocalOnly('workspace_chat_spaces_v1', nextSpaces);
      return { success: true, members };
    } catch (err) {
      return {
        success: false,
        members: await this.getChatSpaceMembers(spaceId),
        error: err instanceof Error ? err.message : 'Não foi possível adicionar o participante.',
      };
    }
  }

  async removeChatSpaceMember(
    spaceId: string,
    membershipName: string,
  ): Promise<{ success: boolean; members: ChatSpaceMember[]; error?: string }> {
    const parsed = parseNamespacedChatSpaceId(spaceId);
    const token =
      parsed.accountId && membershipName.startsWith('spaces/')
        ? getWorkspaceAccessToken(parsed.accountId)
        : null;
    if (!token) {
      return {
        success: false,
        members: await this.getChatSpaceMembers(spaceId),
        error: 'Não é possível remover este participante sem sessão ativa.',
      };
    }
    try {
      await removeChatMemberRemote(token, membershipName);
      const members = await this.getChatSpaceMembers(spaceId);
      const spaces = await this.getChatSpaces();
      const nextSpaces = spaces.map((sp) =>
        sp.id === spaceId ? { ...sp, memberCount: Math.max(1, members.length) } : sp,
      );
      this.writeStoreLocalOnly('workspace_chat_spaces_v1', nextSpaces);
      return { success: true, members };
    } catch (err) {
      return {
        success: false,
        members: await this.getChatSpaceMembers(spaceId),
        error: err instanceof Error ? err.message : 'Não foi possível remover o participante.',
      };
    }
  }

  async syncChatNow(targetAccountId?: string): Promise<{
    spaces: ChatSpace[];
    messagesBySpace: Record<string, GoogleChatMessage[]>;
    meta: ChatSyncMeta;
  }> {
    const connectedIds = getConnectedAccountIds();
    const normTarget = targetAccountId && targetAccountId !== 'all' ? normalizeAccountId(targetAccountId) : '';
    const accountsToSync = normTarget
      ? connectedIds.includes(normTarget) || Boolean(getWorkspaceAccessToken(normTarget))
        ? [normTarget]
        : []
      : connectedIds;

    if (accountsToSync.length === 0) {
      const spaces = await this.getChatSpaces();
      const messagesBySpace = this.getStoredChatMessagesMap();
      return { spaces, messagesBySpace, meta: this.getChatSyncMeta() };
    }

    const storedAccounts = this.getConnectedAccounts({ capability: 'chat' });
    const existingSpaces = this.readStore<ChatSpace[]>('workspace_chat_spaces_v1', []).filter((s) => !s.isDemo);
    const existingById = new Map(existingSpaces.map((s) => [s.id, s]));
    const messagesMap: Record<string, GoogleChatMessage[]> = {
      ...this.readStore<Record<string, GoogleChatMessage[]>>('workspace_chat_messages_v1', {}),
    };
    const syncedSet = new Set(accountsToSync);

    const perAccountResults = await Promise.allSettled(
      accountsToSync.map(async (accId) => {
        const token = getWorkspaceAccessToken(accId);
        const rec = storedAccounts.find((a) => a.id === accId);
        const accountEmail = rec?.email || accId;
        const accountColor = rec?.color || pickAccountColor(accId, storedAccounts);
        const currentUserAvatar = isSafeImageUrl(rec?.avatar) ? rec?.avatar : undefined;
        if (!token) {
          return { spaces: [] as ChatSpace[], messagesBySpace: {} as Record<string, GoogleChatMessage[]> };
        }

        if (isConsumerGmailAddress(accountEmail)) {
          this.chatAccountDiagnostics.set(accId, {
            accountId: accId,
            accountEmail,
            status: 'consumer_account_unsupported',
            message: 'Contas pessoais @gmail.com não têm acesso à API do Google Chat. Conecte uma conta corporativa do Google Workspace para sincronizar o Chat.',
          });
          return { spaces: [] as ChatSpace[], messagesBySpace: {} as Record<string, GoogleChatMessage[]> };
        }

        const localMessages: Record<string, GoogleChatMessage[]> = {};
        try {
          const [remoteSpaces, avatarMap] = await Promise.all([
            fetchChatSpacesRemote(token, 50),
            this.ensureChatAvatarMap(accId, token),
          ]);

          const sortedRemoteSpaces = [...remoteSpaces]
            .sort((a, b) => {
              const ta = a.lastActiveTime ? Date.parse(a.lastActiveTime) : 0;
              const tb = b.lastActiveTime ? Date.parse(b.lastActiveTime) : 0;
              return tb - ta;
            })
            .slice(0, 35);

          let readStatePermissionDenied = false;

          const hydratedSpaces = await mapWithConcurrency(
            sortedRemoteSpaces.map((rawSpace, idx) => ({ rawSpace, idx })),
            4,
            async ({ rawSpace, idx }) => {
              let fallbackName: string | undefined;
              let dmPeerAvatar: string | undefined;
              const memberNameByUserId = new Map<string, string>();
              const isDm = (rawSpace.spaceType || rawSpace.type || '').toUpperCase().includes('DIRECT');

              if ((!rawSpace.displayName || isDm || idx < 20) && rawSpace.name) {
                const members = await fetchChatMembersRemote(token, rawSpace.name, 10).catch(() => []);
                const otherNames: string[] = [];
                for (const m of members) {
                  const userId = m.member?.name?.trim();
                  const displayName = m.member?.displayName?.trim();
                  if (userId && displayName) memberNameByUserId.set(userId, displayName);
                  if (displayName && displayName.toLowerCase() !== (rec?.name || '').toLowerCase()) {
                    otherNames.push(displayName);
                    if (!dmPeerAvatar) {
                      dmPeerAvatar = avatarMap.get(displayName.toLowerCase());
                    }
                  }
                }
                if (!rawSpace.displayName && otherNames.length > 0) {
                  fallbackName = otherNames.slice(0, 2).join(', ');
                }
              }

              const space = normalizeGoogleChatSpace(
                rawSpace,
                { accountId: accId, accountEmail, accountColor },
                fallbackName,
              );
              const prevSpace = existingById.get(space.id);
              if (!dmPeerAvatar && space.spaceType === 'DIRECT_MESSAGE' && space.displayName) {
                dmPeerAvatar = avatarMap.get(space.displayName.toLowerCase());
              }
              if (dmPeerAvatar || prevSpace?.avatar) {
                space.avatar = dmPeerAvatar || prevSpace?.avatar;
              }

              let hasRemoteReadState = false;
              let remoteLastReadTimeIso: string | null | undefined;
              if (rawSpace.name) {
                try {
                  const readState = await fetchChatSpaceReadStateRemote(token, rawSpace.name);
                  if (readState) {
                    hasRemoteReadState = true;
                    remoteLastReadTimeIso = readState.lastReadTime ?? null;
                  }
                } catch (err) {
                  if (err instanceof GoogleChatPermissionError) {
                    readStatePermissionDenied = true;
                  }
                }
              }

              let spaceMessages = messagesMap[space.id] || [];
              if (rawSpace.name && idx < 25) {
                const rawMsgs = await fetchChatSpaceMessagesRemote(token, rawSpace.name, 15).catch(() => []);
                if (rawMsgs.length > 0) {
                  const normalizedMsgs = rawMsgs.map((m) =>
                    normalizeGoogleChatMessage(m, space.id, space.spaceName, {
                      accountId: accId,
                      accountEmail,
                      accountColor,
                      currentUserName: rec?.name,
                      currentUserAvatar,
                      memberNameByUserId,
                      avatarLookup: (nameOrId) =>
                        nameOrId ? avatarMap.get(nameOrId.trim().toLowerCase()) : undefined,
                    }),
                  );
                  spaceMessages = mergeChatMessages(spaceMessages, normalizedMsgs);
                  localMessages[space.id] = spaceMessages;
                  const latest = spaceMessages[spaceMessages.length - 1];
                  if (latest) {
                    space.lastMessageText = latest.text;
                    space.lastMessageSender = latest.isFromMe ? 'Você' : latest.senderName;
                    space.lastMessageTimeMs = latest.timestampMs;
                  }
                }
              } else if (prevSpace?.lastMessageText && !space.lastMessageText) {
                space.lastMessageText = prevSpace.lastMessageText;
                space.lastMessageSender = prevSpace.lastMessageSender;
                space.lastMessageTimeMs = Math.max(space.lastMessageTimeMs, prevSpace.lastMessageTimeMs);
              }

              const unreadResult = computeChatSpaceUnreadCount({
                messages: spaceMessages,
                spaceLastActiveMs: space.lastMessageTimeMs,
                remoteLastReadTimeIso,
                hasRemoteReadState,
                existingUnreadCount: prevSpace?.unreadCount ?? 0,
                existingLastMessageMs: prevSpace?.lastMessageTimeMs ?? 0,
              });
              space.unreadCount = unreadResult.unreadCount;
              if (unreadResult.lastReadTimeMs !== undefined) {
                space.lastReadTimeMs = unreadResult.lastReadTimeMs;
              } else if (prevSpace?.lastReadTimeMs !== undefined) {
                space.lastReadTimeMs = prevSpace.lastReadTimeMs;
              }

              return space;
            },
          );

          this.chatAccountDiagnostics.set(
            accId,
            readStatePermissionDenied
              ? {
                  accountId: accId,
                  accountEmail,
                  status: 'needs_readstate_permission',
                  message:
                    'Autorize o acesso ao status de leitura para sincronizar conversas não lidas direto do Google Chat.',
                }
              : {
                  accountId: accId,
                  accountEmail,
                  status: 'connected',
                },
          );
          return { spaces: hydratedSpaces, messagesBySpace: localMessages };
        } catch (err) {
          if (err instanceof GoogleChatSetupError) {
            this.chatAccountDiagnostics.set(accId, {
              accountId: accId,
              accountEmail,
              status: 'needs_chat_config',
              message: err.message,
              setupUrl: err.setupUrl || GOOGLE_CHAT_CONSOLE_CONFIG_URL,
            });
          } else if (err instanceof GoogleChatPermissionError) {
            this.chatAccountDiagnostics.set(accId, {
              accountId: accId,
              accountEmail,
              status: 'needs_chat_permission',
              message: err.message,
              setupUrl: err.setupUrl || GOOGLE_CHAT_CONSOLE_CONFIG_URL,
            });
          } else if (err instanceof GoogleChatUnsupportedAccountError) {
            this.chatAccountDiagnostics.set(accId, {
              accountId: accId,
              accountEmail,
              status: 'consumer_account_unsupported',
              message: err.message,
            });
          } else {
            this.chatAccountDiagnostics.set(accId, {
              accountId: accId,
              accountEmail,
              status: 'disconnected',
              message: err instanceof Error ? err.message : 'Falha ao sincronizar Google Chat.',
            });
          }
          return { spaces: [] as ChatSpace[], messagesBySpace: {} as Record<string, GoogleChatMessage[]> };
        }
      }),
    );

    const freshSpaces: ChatSpace[] = [];
    for (const res of perAccountResults) {
      if (res.status !== 'fulfilled') continue;
      freshSpaces.push(...res.value.spaces);
      for (const [spaceKey, msgs] of Object.entries(res.value.messagesBySpace)) {
        messagesMap[spaceKey] = mergeChatMessages(messagesMap[spaceKey] || [], msgs);
      }
    }

    const preservedSpaces = existingSpaces.filter((s) => !syncedSet.has(normalizeAccountId(s.accountId)));
    const mergedSpaces = deduplicateChatSpaces([...freshSpaces, ...preservedSpaces]);
    this.writeStoreLocalOnly('workspace_chat_spaces_v1', mergedSpaces);
    this.writeStoreLocalOnly('workspace_chat_messages_v1', messagesMap);
    this.writeStoreLocalOnly('workspace_chat_last_sync_v1', Date.now());
    return { spaces: mergedSpaces, messagesBySpace: messagesMap, meta: this.getChatSyncMeta() };
  }

  async sendChatMessage(
    spaceId: string,
    text: string,
    options?: {
      threadName?: string;
      attachments?: Array<{
        name: string;
        mimeType: string;
        sizeBytes?: number;
        previewDataUrl?: string;
        bytes?: Uint8Array;
      }>;
    },
  ): Promise<{ success: boolean; message?: GoogleChatMessage; spaces: ChatSpace[]; messages: GoogleChatMessage[] }> {
    const cleanText = (text || '').trim();
    const pendingAttachments = options?.attachments || [];
    const spaces = await this.getChatSpaces();
    const messagesMap = this.getStoredChatMessagesMap();
    const existingList = messagesMap[spaceId] || [];
    const targetSpace = spaces.find((s) => s.id === spaceId);
    if ((!cleanText && pendingAttachments.length === 0) || !targetSpace) {
      return { success: false, spaces, messages: existingList };
    }

    const parsed = parseNamespacedChatSpaceId(spaceId);
    const token =
      !targetSpace.isDemo && parsed.accountId && !targetSpace.spaceName.includes('local_')
        ? getWorkspaceAccessToken(parsed.accountId)
        : null;

    const MAX_PREVIEW_DATA_URL_LEN = 250_000;
    const sanitizePreview = (url?: string): string | undefined => {
      if (!url || !url.startsWith('data:image/')) return undefined;
      return url.length <= MAX_PREVIEW_DATA_URL_LEN ? url : undefined;
    };

    let createdMessage: GoogleChatMessage;
    if (token && !targetSpace.isDemo) {
      const storedAccounts = this.getConnectedAccounts({ capability: 'chat' });
      const rec = storedAccounts.find(
        (a) => normalizeAccountId(a.id || a.email) === normalizeAccountId(targetSpace.accountId || targetSpace.accountEmail),
      );
      const currentUserAvatar = isSafeImageUrl(rec?.avatar) ? rec?.avatar : undefined;
      const uploadedAttachments: Array<{
        contentName?: string;
        contentType?: string;
        attachmentDataRef: { attachmentUploadToken: string };
      }> = [];
      const localAttachmentMeta: NonNullable<GoogleChatMessage['attachments']> = [];

      for (const att of pendingAttachments) {
        const safePreview = sanitizePreview(att.previewDataUrl);
        if (att.bytes && att.bytes.byteLength > 0) {
          const uploaded = await uploadChatAttachmentRemote(token, targetSpace.spaceName, {
            name: att.name,
            mimeType: att.mimeType,
            bytes: att.bytes,
          });
          uploadedAttachments.push({
            contentName: att.name,
            contentType: att.mimeType,
            attachmentDataRef: { attachmentUploadToken: uploaded.attachmentUploadToken },
          });
          localAttachmentMeta.push({
            name: att.name,
            contentType: att.mimeType,
            sizeBytes: att.sizeBytes,
            attachmentUploadToken: uploaded.attachmentUploadToken,
            ...(safePreview ? { previewDataUrl: safePreview } : {}),
          });
        }
      }

      const remote = await sendChatMessageRemote(token, targetSpace.spaceName, cleanText, {
        threadName: options?.threadName,
        ...(uploadedAttachments.length > 0 ? { attachments: uploadedAttachments } : {}),
      });
      createdMessage = normalizeGoogleChatMessage(remote, spaceId, targetSpace.spaceName, {
        accountId: targetSpace.accountId,
        accountEmail: targetSpace.accountEmail,
        accountColor: targetSpace.accountColor,
        currentUserName: rec?.name || 'Você',
        currentUserAvatar,
      });
      createdMessage.isFromMe = true;
      if (currentUserAvatar && !createdMessage.senderAvatar) {
        createdMessage.senderAvatar = currentUserAvatar;
      }
      if (localAttachmentMeta.length > 0) {
        const existingAtts = createdMessage.attachments || [];
        createdMessage.attachments = localAttachmentMeta.map((meta, idx) => ({
          ...existingAtts[idx],
          ...meta,
        }));
      }
    } else {
      const now = Date.now();
      const localAtts = pendingAttachments.map((att) => {
        const safePreview = sanitizePreview(att.previewDataUrl);
        return {
          name: att.name,
          contentType: att.mimeType,
          ...(typeof att.sizeBytes === 'number' ? { sizeBytes: att.sizeBytes } : {}),
          ...(safePreview ? { previewDataUrl: safePreview } : {}),
        };
      });
      createdMessage = {
        id: `local_chat_${now}_${Math.random().toString(36).slice(2, 6)}`,
        spaceId,
        spaceName: targetSpace.spaceName,
        accountId: targetSpace.accountId,
        accountEmail: targetSpace.accountEmail,
        accountColor: targetSpace.accountColor,
        senderName: 'Você',
        senderEmail: targetSpace.accountEmail,
        senderInit: 'VC',
        isFromMe: true,
        text: cleanText,
        ...(localAtts.length > 0 ? { attachments: localAtts } : {}),
        ...(options?.threadName ? { threadName: options.threadName } : {}),
        createTimeIso: new Date(now).toISOString(),
        timestampMs: now,
        isDemo: targetSpace.isDemo,
      };
    }

    const previewSummary =
      createdMessage.text ||
      (createdMessage.attachments && createdMessage.attachments.length > 0
        ? `Anexo: ${createdMessage.attachments[0].name}`
        : '');
    const nextMessages = mergeChatMessages(existingList, [createdMessage]);
    messagesMap[spaceId] = nextMessages;
    const nextSpaces = deduplicateChatSpaces(
      spaces.map((sp) =>
        sp.id === spaceId
          ? {
              ...sp,
              lastMessageText: previewSummary,
              lastMessageSender: 'Você',
              lastMessageTimeMs: createdMessage.timestampMs,
              unreadCount: 0,
            }
          : sp,
      ),
    );
    this.writeStoreLocalOnly('workspace_chat_messages_v1', messagesMap);
    this.writeStoreLocalOnly('workspace_chat_spaces_v1', nextSpaces);
    return { success: true, message: createdMessage, spaces: nextSpaces, messages: nextMessages };
  }

  async forwardChatMessage(
    sourceMessage: GoogleChatMessage,
    targetSpaceId: string,
    note?: string,
  ): Promise<{ success: boolean; message?: GoogleChatMessage; spaces: ChatSpace[]; messages: GoogleChatMessage[] }> {
    const cleanNote = (note || '').trim();
    const quoted = (sourceMessage.text || '')
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n');
    const attachmentHint =
      !sourceMessage.text && sourceMessage.attachments && sourceMessage.attachments.length > 0
        ? `> [Anexo: ${sourceMessage.attachments.map((a) => a.name).join(', ')}]`
        : '';
    const forwardedHeader = `Encaminhado de ${sourceMessage.senderName || 'Participante'}:`;
    const body = [cleanNote, forwardedHeader, quoted || attachmentHint].filter(Boolean).join('\n');
    return this.sendChatMessage(targetSpaceId, body);
  }

  async toggleChatReaction(
    spaceId: string,
    messageId: string,
    emoji: string,
  ): Promise<GoogleChatMessage[]> {
    const cleanEmoji = (emoji || '').trim();
    const messagesMap = this.getStoredChatMessagesMap();
    const current = messagesMap[spaceId] || [];
    const targetMsg = current.find((m) => m.id === messageId);
    const wasMine = Boolean(targetMsg?.myReactions?.includes(cleanEmoji));
    const next = toggleChatMessageReaction(current, messageId, cleanEmoji);
    messagesMap[spaceId] = next;
    this.writeStoreLocalOnly('workspace_chat_messages_v1', messagesMap);

    const parsed = parseNamespacedChatSpaceId(spaceId);
    const token = parsed.accountId ? getWorkspaceAccessToken(parsed.accountId) : null;
    if (token && messageId.startsWith('spaces/') && cleanEmoji) {
      if (!wasMine) {
        void createChatReactionRemote(token, messageId, cleanEmoji).catch(() => {});
      } else {
        const rec = this.getConnectedAccounts({ capability: 'chat' }).find(
          (a) => normalizeAccountId(a.id || a.email) === parsed.accountId,
        );
        const myName = (rec?.name || '').trim().toLowerCase();
        void listChatReactionsRemote(token, messageId, cleanEmoji)
          .then((list) => {
            const mine =
              (myName
                ? list.find((r) => (r.user?.displayName || '').trim().toLowerCase() === myName)
                : undefined) || (list.length === 1 ? list[0] : undefined);
            if (mine?.name) {
              return deleteChatReactionRemote(token, mine.name);
            }
            return undefined;
          })
          .catch(() => {});
      }
    }
    return next;
  }

  async editChatMessage(
    spaceId: string,
    messageId: string,
    newText: string,
  ): Promise<{ success: boolean; spaces: ChatSpace[]; messages: GoogleChatMessage[] }> {
    const cleanText = (newText || '').trim();
    const spaces = await this.getChatSpaces();
    const messagesMap = this.getStoredChatMessagesMap();
    const current = messagesMap[spaceId] || [];
    if (!cleanText) return { success: false, spaces, messages: current };

    const parsed = parseNamespacedChatSpaceId(spaceId);
    const token = parsed.accountId ? getWorkspaceAccessToken(parsed.accountId) : null;
    if (token && messageId.startsWith('spaces/')) {
      await updateChatMessageRemote(token, messageId, cleanText);
    }

    const nextMessages = editChatMessageInList(current, messageId, cleanText);
    messagesMap[spaceId] = nextMessages;
    this.writeStoreLocalOnly('workspace_chat_messages_v1', messagesMap);

    const latest = nextMessages[nextMessages.length - 1];
    const nextSpaces = spaces.map((sp) =>
      sp.id === spaceId && latest
        ? { ...sp, lastMessageText: latest.text, lastMessageSender: latest.isFromMe ? 'Você' : latest.senderName }
        : sp,
    );
    this.writeStoreLocalOnly('workspace_chat_spaces_v1', nextSpaces);
    return { success: true, spaces: nextSpaces, messages: nextMessages };
  }

  async deleteChatMessage(
    spaceId: string,
    messageId: string,
  ): Promise<{ success: boolean; spaces: ChatSpace[]; messages: GoogleChatMessage[] }> {
    const spaces = await this.getChatSpaces();
    const messagesMap = this.getStoredChatMessagesMap();
    const current = messagesMap[spaceId] || [];
    const parsed = parseNamespacedChatSpaceId(spaceId);
    const token = parsed.accountId ? getWorkspaceAccessToken(parsed.accountId) : null;
    if (token && messageId.startsWith('spaces/')) {
      const ok = await confirmWorkspaceAction({
        title: 'Excluir mensagem no Google Chat?',
        description: 'A mensagem será removida permanentemente da conversa no Google Chat.',
        confirmLabel: 'Excluir mensagem',
      });
      if (!ok) return { success: false, spaces, messages: current };
      await deleteChatMessageRemote(token, messageId);
    }

    const nextMessages = deleteChatMessageFromList(current, messageId);
    messagesMap[spaceId] = nextMessages;
    this.writeStoreLocalOnly('workspace_chat_messages_v1', messagesMap);

    const latest = nextMessages[nextMessages.length - 1];
    const nextSpaces = spaces.map((sp) =>
      sp.id === spaceId
        ? {
            ...sp,
            lastMessageText: latest ? latest.text : 'Sem mensagens recentes',
            lastMessageSender: latest ? (latest.isFromMe ? 'Você' : latest.senderName) : undefined,
          }
        : sp,
    );
    this.writeStoreLocalOnly('workspace_chat_spaces_v1', nextSpaces);
    return { success: true, spaces: nextSpaces, messages: nextMessages };
  }

  async syncAllConnectedChannels(): Promise<DashboardData> {
    await Promise.allSettled([
      this.syncGmailNow({ forceFull: false, manualRetry: true }),
      this.syncCalendarNow(),
      this.syncChatNow(),
      this.syncDriveNow(),
      this.syncTasksNow(),
    ]);
    return this.getInitialData();
  }

  // --- MAIL & CONTACTS ---
  private readSnoozeMap(): Record<string, SnoozeRecord> {
    return this.readStore<Record<string, SnoozeRecord>>('workspace_mail_snoozed_v1', {});
  }

  private writeSnoozeMap(map: Record<string, SnoozeRecord>): void {
    this.writeStoreLocalOnly('workspace_mail_snoozed_v1', map);
  }

  private applySnoozeMetadata(emails: EmailItem[]): EmailItem[] {
    const snoozeMap = this.readSnoozeMap();
    const now = Date.now();
    return emails.map((e) => {
      const key = e.threadId || e.id;
      const rec = snoozeMap[key] || snoozeMap[e.id];
      if (!rec) return e;
      if (now >= rec.untilMs) return e;
      if (e.folder === 'trash' || e.folder === 'spam' || e.folder === 'inbox') return e;
      return {
        ...e,
        folder: 'snoozed',
        snoozedUntil: rec.untilLabel,
        snoozedUntilMs: rec.untilMs,
      };
    });
  }

  private computeSnoozeSchedule(until: string): SnoozeRecord {
    const now = new Date();
    if (until === 'today') {
      const target = new Date(now);
      target.setHours(18, 0, 0, 0);
      if (target.getTime() <= now.getTime()) {
        target.setTime(now.getTime() + 2 * 60 * 60 * 1000);
      }
      return { untilLabel: 'Hoje, 18:00', untilMs: target.getTime() };
    }
    if (until === 'tomorrow') {
      const target = new Date(now);
      target.setDate(target.getDate() + 1);
      target.setHours(8, 0, 0, 0);
      return { untilLabel: 'Amanhã, 08:00', untilMs: target.getTime() };
    }
    if (until === 'nextWeek') {
      const target = new Date(now);
      const day = target.getDay();
      const daysUntilMon = day === 0 ? 1 : 8 - day;
      target.setDate(target.getDate() + daysUntilMon);
      target.setHours(8, 0, 0, 0);
      return { untilLabel: 'Seg, 08:00', untilMs: target.getTime() };
    }
    const parsed = Date.parse(until);
    if (Number.isFinite(parsed) && parsed > now.getTime()) {
      return { untilLabel: formatEmailDateTime(parsed), untilMs: parsed };
    }
    return { untilLabel: until || 'Amanhã, 08:00', untilMs: now.getTime() + 24 * 60 * 60 * 1000 };
  }

  private aggregateFolderCountsForView(
    selectedAccountId?: string,
  ): GmailRemoteFolderCounts | null {
    const rawStored = this.readStore<EmailItem[]>('workspace_emails_v2', []);
    const realEmails = rawStored.filter((e) => !e.isDemo);
    const normFilter =
      selectedAccountId && selectedAccountId !== 'all'
        ? normalizeAccountId(selectedAccountId)
        : '';

    if (normFilter) {
      const st = this.gmailAccountStates.get(normFilter);
      if (!st?.folderCounts) return null;
      const accEmails = realEmails.filter(
        (e) => normalizeAccountId(e.accountId || e.accountEmail || '') === normFilter,
      );
      const localUnread = accEmails.filter((e) => emailBelongsToFolder(e, 'inbox') && !e.read).length;
      const localDrafts = accEmails.filter((e) => emailBelongsToFolder(e, 'drafts')).length;
      return {
        ...st.folderCounts,
        inboxUnread: Math.max(st.folderCounts.inboxUnread ?? 0, localUnread),
        drafts: Math.max(st.folderCounts.drafts ?? 0, localDrafts),
      };
    }

    const accounts = this.getConnectedAccounts({ capability: 'mail' });
    const accountIds = new Set<string>(accounts.map((a) => a.id));
    for (const id of this.gmailAccountStates.keys()) {
      if (id) accountIds.add(id);
    }
    if (accountIds.size === 0) return null;

    let anyRemote = false;
    let inboxTotal = 0;
    let inboxUnread = 0;
    let starred = 0;
    let important = 0;
    let sent = 0;
    let drafts = 0;
    let spam = 0;
    let trash = 0;
    let allCount = 0;

    for (const accId of accountIds) {
      const st = this.gmailAccountStates.get(accId);
      const accEmails = realEmails.filter((e) => {
        const eAcc = normalizeAccountId(e.accountId || e.accountEmail || '');
        return eAcc === accId || (!eAcc && accountIds.size === 1);
      });
      const localInboxTotal = accEmails.filter((e) => emailBelongsToFolder(e, 'inbox')).length;
      const localInboxUnread = accEmails.filter((e) => emailBelongsToFolder(e, 'inbox') && !e.read).length;
      const localStarred = accEmails.filter((e) => emailBelongsToFolder(e, 'starred')).length;
      const localImportant = accEmails.filter((e) => emailBelongsToFolder(e, 'important')).length;
      const localSent = accEmails.filter((e) => emailBelongsToFolder(e, 'sent')).length;
      const localDrafts = accEmails.filter((e) => emailBelongsToFolder(e, 'drafts')).length;
      const localSpam = accEmails.filter((e) => emailBelongsToFolder(e, 'spam')).length;
      const localTrash = accEmails.filter((e) => emailBelongsToFolder(e, 'trash')).length;
      const localAll = accEmails.filter((e) => emailBelongsToFolder(e, 'all')).length;

      if (st?.folderCounts) {
        anyRemote = true;
        inboxTotal += Math.max(st.folderCounts.inboxTotal ?? 0, localInboxTotal);
        inboxUnread += Math.max(st.folderCounts.inboxUnread ?? 0, localInboxUnread);
        starred += st.folderCounts.starred ?? localStarred;
        important += st.folderCounts.important ?? localImportant;
        sent += Math.max(st.folderCounts.sent ?? 0, localSent);
        drafts += Math.max(st.folderCounts.drafts ?? 0, localDrafts);
        spam += st.folderCounts.spam ?? localSpam;
        trash += st.folderCounts.trash ?? localTrash;
        allCount += st.folderCounts.all ?? localAll;
      } else {
        inboxTotal += localInboxTotal;
        inboxUnread += localInboxUnread;
        starred += localStarred;
        important += localImportant;
        sent += localSent;
        drafts += localDrafts;
        spam += localSpam;
        trash += localTrash;
        allCount += localAll;
      }
    }

    if (!anyRemote) return null;
    return {
      inboxTotal,
      inboxUnread,
      starred,
      important,
      sent,
      drafts,
      spam,
      trash,
      all: allCount,
    };
  }

  getGmailSyncMeta(selectedAccountId?: string): GmailSyncMeta {
    const now = Date.now();
    const accounts = this.getConnectedAccounts({ capability: 'mail' });
    const connectedIds = getConnectedAccountIds();
    const normFilter =
      selectedAccountId && selectedAccountId !== 'all'
        ? normalizeAccountId(selectedAccountId)
        : '';

    const scopedStates = normFilter
      ? [this.gmailAccountStates.get(normFilter)].filter((s): s is AccountGmailSyncState => Boolean(s))
      : Array.from(this.gmailAccountStates.values());

    let latestSyncAt: number | null = null;
    let maxBackoffUntil: number | null = null;
    let maxBackoffAttempt = 0;
    for (const st of scopedStates) {
      if (typeof st.lastSyncAt === 'number' && (latestSyncAt === null || st.lastSyncAt > latestSyncAt)) {
        latestSyncAt = st.lastSyncAt;
      }
      if (st.backoffUntilMs > now && (maxBackoffUntil === null || st.backoffUntilMs > maxBackoffUntil)) {
        maxBackoffUntil = st.backoffUntilMs;
        maxBackoffAttempt = Math.max(maxBackoffAttempt, st.backoffAttempt);
      }
    }

    const connected = normFilter
      ? Boolean(getWorkspaceAccessToken(normFilter))
      : connectedIds.length > 0;
    const primaryAccountEmail = normFilter
      ? this.resolveAccountEmail(normFilter)
      : accounts.find((a) => a.status === 'connected')?.email ||
        accounts[0]?.email ||
        this.cloudUser?.email ||
        '';
    const rawStored = this.readStore<EmailItem[]>('workspace_emails_v2', []);
    const isDemoMode =
      connectedIds.length === 0 &&
      (rawStored.length === 0 || rawStored.every((e) => e.isDemo === true));
    const pendingOutboxCount = this.readPendingOutbox().length;
    const pendingDraftsCount = rawStored.filter((e) => e.folder === 'drafts' && e.localPendingSync).length;

    return {
      connected,
      accountEmail: primaryAccountEmail,
      lastSyncAt: latestSyncAt,
      historyId: normFilter ? this.gmailAccountStates.get(normFilter)?.historyId || '' : '',
      folderCounts: this.aggregateFolderCountsForView(selectedAccountId),
      backoffUntilMs: maxBackoffUntil,
      backoffAttempt: maxBackoffAttempt,
      paused: Boolean(maxBackoffUntil && maxBackoffUntil > now),
      accounts,
      connectedCount: connectedIds.length,
      totalAccounts: accounts.length,
      isDemoMode,
      pendingQueueCount: pendingOutboxCount + pendingDraftsCount,
    };
  }

  private async refreshGmailCountsBackground(accountId: string, token: string): Promise<void> {
    const norm = normalizeAccountId(accountId);
    if (!norm) return;
    const st = this.getOrCreateAccountState(norm);
    if (this.isGmailInBackoff(norm)) return;
    if (Date.now() - st.lastCountsSyncAt < 25_000) return;
    if (st.countsRefreshInFlight) return st.countsRefreshInFlight;

    const run = (async () => {
      try {
        const counts = await fetchGmailSystemLabelCountsRemote(token);
        st.folderCounts = mergeRemoteFolderCounts(st.folderCounts, counts);
        st.lastCountsSyncAt = Date.now();
        st.lastSyncAt = Date.now();
        this.persistGmailSyncState();
      } catch (err) {
        if (isGoogleApiQuotaError(err)) {
          this.recordGmailQuotaBackoff(norm, err);
        }
      }
    })();

    st.countsRefreshInFlight = run;
    try {
      await run;
    } finally {
      if (st.countsRefreshInFlight === run) {
        st.countsRefreshInFlight = null;
      }
    }
  }

  private async flushPendingGmailQueue(accountId: string, token: string): Promise<boolean> {
    const norm = normalizeAccountId(accountId);
    if (!norm || !token || this.isGmailInBackoff(norm)) return false;
    const accountEmail = this.resolveAccountEmail(norm);
    let anySynced = false;

    // 1. Flush queued offline outgoing emails idempotently for this exact account (or unassigned 'local')
    const outbox = this.readPendingOutbox();
    const matchingOutbox = outbox.filter((entry) => {
      const entryAcc = normalizeAccountId(entry.accountId || entry.accountEmail || '');
      return entryAcc === norm || !entryAcc || entryAcc === 'local';
    });

    if (matchingOutbox.length > 0) {
      const completedIds = new Set<string>();
      const storedEmails = this.readStore<EmailItem[]>('workspace_emails_v2', []);
      let nextEmails = [...storedEmails];

      for (const entry of matchingOutbox) {
        try {
          const remoteSent = await sendGmailMessageRemote(token, {
            from: entry.fromAlias,
            to: entry.to,
            subject: entry.subject || '(Sem assunto)',
            body: entry.body,
            cc: entry.cc,
            bcc: entry.bcc,
            threadId: entry.threadId && this.isRemoteGoogleId(entry.threadId) ? entry.threadId : undefined,
            inReplyTo: entry.inReplyTo,
            references: entry.references,
            attachments: entry.attachments || [],
          });
          if (entry.draftId && this.isRemoteGoogleId(entry.draftId)) {
            await deleteGmailDraftRemote(token, entry.draftId).catch(() => undefined);
          }
          completedIds.add(entry.clientQueueId);
          anySynced = true;
          nextEmails = nextEmails.map((em) => {
            if (em.clientQueueId === entry.clientQueueId || String(em.id) === String(entry.localEmailId)) {
              return {
                ...em,
                id: remoteSent.id || em.id,
                threadId: remoteSent.threadId || em.threadId,
                messageIds: remoteSent.id ? [remoteSent.id] : em.messageIds,
                accountId: norm,
                accountEmail,
                queuedForSend: false,
                localPendingSync: false,
                isDemo: false,
                folder: 'sent',
                rawLabelIds: Array.from(new Set([...(em.rawLabelIds || []), 'SENT'])),
              };
            }
            return em;
          });
        } catch (err) {
          if (isGoogleApiQuotaError(err)) {
            this.recordGmailQuotaBackoff(norm, err);
            break;
          }
        }
      }

      if (completedIds.size > 0) {
        this.writePendingOutbox(outbox.filter((o) => !completedIds.has(o.clientQueueId)));
        this.writeStoreLocalOnly('workspace_emails_v2', deduplicateAndGroupEmailsByThread(nextEmails));
      }
    }

    // 2. Sync local offline drafts belonging to this account without duplicating
    if (!this.isGmailInBackoff(norm)) {
      const storedEmails = this.readStore<EmailItem[]>('workspace_emails_v2', []);
      const pendingDrafts = storedEmails.filter((e) => {
        if (e.folder !== 'drafts' || !e.localPendingSync) return false;
        const eAcc = normalizeAccountId(e.accountId || e.accountEmail || '');
        return eAcc === norm || !eAcc || eAcc === 'local';
      });

      if (pendingDrafts.length > 0) {
        let nextEmails = [...storedEmails];
        let draftsUpdated = false;
        for (const draft of pendingDrafts) {
          try {
            const remote = await saveGmailDraftRemote(token, {
              draftId: draft.draftId && this.isRemoteGoogleId(draft.draftId) ? draft.draftId : undefined,
              to: draft.to || '',
              subject: draft.subject || '(Sem assunto)',
              body: draft.body || '',
              cc: draft.cc,
              bcc: draft.bcc,
              threadId: draft.threadId && this.isRemoteGoogleId(draft.threadId) ? draft.threadId : undefined,
            });
            const newDraftId = remote.id || draft.draftId || draft.id;
            const newMsgId = remote.message?.id || newDraftId;
            const newThreadId = remote.message?.threadId || draft.threadId || newDraftId;
            nextEmails = nextEmails.map((em) =>
              String(em.id) === String(draft.id)
                ? {
                    ...em,
                    id: newMsgId,
                    threadId: newThreadId,
                    draftId: newDraftId,
                    messageIds: [newMsgId],
                    accountId: norm,
                    accountEmail,
                    localPendingSync: false,
                    isDemo: false,
                    rawLabelIds: ['DRAFT'],
                  }
                : em,
            );
            draftsUpdated = true;
            anySynced = true;
          } catch (err) {
            if (isGoogleApiQuotaError(err)) {
              this.recordGmailQuotaBackoff(norm, err);
              break;
            }
          }
        }
        if (draftsUpdated) {
          this.writeStoreLocalOnly('workspace_emails_v2', deduplicateAndGroupEmailsByThread(nextEmails));
        }
      }
    }

    return anySynced;
  }

  private async syncAccountGmail(
    accountId: string,
    token: string,
    options?: {
      forceFull?: boolean;
      activeFolder?: string;
      manualRetry?: boolean;
      refreshLabels?: boolean;
    },
  ): Promise<{ changed: boolean; paused: boolean }> {
    const norm = normalizeAccountId(accountId);
    if (!norm || !token) return { changed: false, paused: false };
    const st = this.getOrCreateAccountState(norm, this.resolveAccountEmail(norm));

    if (this.isGmailInBackoff(norm) && !options?.manualRetry) {
      return { changed: false, paused: true };
    }

    const storedRaw = this.readStore<EmailItem[]>('workspace_emails_v2', []);
    // Strip demo placeholders when syncing a real account
    const allRealEmails = storedRaw.filter((e) => !e.isDemo);
    const knownAccountIds = new Set(this.getConnectedAccounts({ capability: 'mail' }).map((a) => a.id));
    const belongsToThisAccount = (e: EmailItem): boolean => {
      const eAcc = normalizeAccountId(e.accountId || e.accountEmail || '');
      if (eAcc) return eAcc === norm;
      // Legacy untagged cached emails belong to the sole account when only 1 account exists
      return knownAccountIds.size <= 1;
    };

    const accountEmails = allRealEmails.filter(belongsToThisAccount).map((e) =>
      this.tagEmailWithAccount(e, norm, st.accountEmail || norm),
    );
    const otherAccountEmails = allRealEmails.filter((e) => !belongsToThisAccount(e));
    const cachedByThreadId = this.buildCachedByThreadMap(accountEmails, norm);

    // Flush any queued offline sends / drafts for this account first
    const queueFlushed = await this.flushPendingGmailQueue(norm, token);

    if (this.isGmailInBackoff(norm) && !options?.manualRetry) {
      return { changed: queueFlushed, paused: true };
    }

    try {
      // Auto-unsnooze elapsed snoozed threads belonging to this account
      const snoozeMap = this.readSnoozeMap();
      const now = Date.now();
      let snoozeChanged = false;
      for (const em of accountEmails) {
        const key = em.threadId || em.id;
        const rec = snoozeMap[key] || snoozeMap[em.id];
        if (rec && now >= rec.untilMs) {
          delete snoozeMap[key];
          delete snoozeMap[em.id];
          snoozeChanged = true;
          if (this.isRemoteGoogleId(key)) {
            await modifyGmailThreadLabelsRemote(token, key, { addLabelIds: ['INBOX'] }).catch(() => undefined);
          }
        }
      }
      if (snoozeChanged) this.writeSnoozeMap(snoozeMap);

      // Re-read after queue flush in case queued emails were updated
      const latestStored = this.readStore<EmailItem[]>('workspace_emails_v2', []).filter((e) => !e.isDemo);
      const latestAccountEmails = latestStored.filter(belongsToThisAccount).map((e) =>
        this.tagEmailWithAccount(e, norm, st.accountEmail || norm),
      );
      const latestOtherEmails = latestStored.filter((e) => !belongsToThisAccount(e));

      // CRITICAL GUARD against 1-conversation cache regression:
      // 1. If we haven't completed a full first-page sync in this session yet and have fewer than 15 cached inbox threads,
      //    NEVER trust a stale persisted inboxTotal or historyId — force a complete first-page fetch.
      // 2. Even after a full sync in this session, if cachedInboxCount < min(15, remoteInboxTotal), force a full fetch.
      const cachedInboxCount = latestAccountEmails.filter((e) => emailBelongsToFolder(e, 'inbox')).length;
      const hasFreshSessionFullSync = st.lastFullSyncAt > 0;
      const expectedMinInbox = hasFreshSessionFullSync
        ? Math.min(
            GMAIL_MIN_FIRST_PAGE_INBOX,
            typeof st.folderCounts?.inboxTotal === 'number' ? st.folderCounts.inboxTotal : GMAIL_MIN_FIRST_PAGE_INBOX,
          )
        : GMAIL_MIN_FIRST_PAGE_INBOX;
      const isInboxCacheIncomplete =
        cachedInboxCount < expectedMinInbox ||
        (cachedInboxCount <= 1 && Date.now() - st.lastFullSyncAt > 30_000);

      // 1. Incremental sync via historyId ONLY when inbox cache is complete and not forceFull
      if (!options?.forceFull && st.historyId && !isInboxCacheIncomplete) {
        const history = await fetchGmailHistoryRemote(token, st.historyId);
        if (!history.expired) {
          st.historyId = history.historyId || st.historyId;
          this.clearGmailQuotaBackoff(norm);
          const hasDelta =
            history.changedThreadIds.length > 0 ||
            history.deletedMessageIds.length > 0 ||
            snoozeChanged ||
            queueFlushed;

          if (hasDelta) {
            const affectedEntries = history.changedThreadIds.slice(0, 30).map((id) => ({ id }));
            const { items: rawUpdatedThreads, deletedThreadIds } =
              affectedEntries.length > 0
                ? await batchGetGmailThreadsRemote(token, affectedEntries, {
                    format: 'metadata',
                    cachedByThreadId,
                  })
                : { items: [] as EmailItem[], deletedThreadIds: [] as string[] };
            const updatedThreads = rawUpdatedThreads.map((t) =>
              this.tagEmailWithAccount(t, norm, st.accountEmail || norm),
            );

            const deletedThreads = new Set<string>(deletedThreadIds);
            const deletedMsgSet = new Set(history.deletedMessageIds);
            const updatedThreadSet = new Set(updatedThreads.map((t) => t.threadId || t.id));
            const keptThisAccount = latestAccountEmails.filter((e) => {
              if (e.queuedForSend || e.localPendingSync) return true;
              const tid = e.threadId || e.id;
              if (deletedThreads.has(tid) || updatedThreadSet.has(tid)) return false;
              if (deletedMsgSet.size > 0) {
                const ids = e.messageIds?.length ? e.messageIds : [e.id];
                if (ids.every((mId) => deletedMsgSet.has(mId))) return false;
              }
              return true;
            });

            // MERGE deltas into existing cache — NEVER drop other threads or other accounts!
            const merged = this.applySnoozeMetadata(
              deduplicateAndGroupEmailsByThread([...updatedThreads, ...keptThisAccount, ...latestOtherEmails]),
            );
            this.writeStoreLocalOnly('workspace_emails_v2', merged);

            if (Date.now() - st.lastCountsSyncAt > GMAIL_COUNTS_REFRESH_TTL_MS || !st.folderCounts) {
              const [counts, fetchedLabels] = await Promise.all([
                fetchGmailSystemLabelCountsRemote(token).catch((err) => {
                  if (isGoogleApiQuotaError(err)) throw err;
                  return st.folderCounts;
                }),
                fetchGmailLabelsRemote(token).catch((err) => {
                  if (isGoogleApiQuotaError(err)) throw err;
                  return null;
                }),
              ]);
              if (counts) {
                st.folderCounts = mergeRemoteFolderCounts(st.folderCounts, counts);
                st.lastCountsSyncAt = Date.now();
              }
              if (fetchedLabels) {
                this.mergeAccountLabels(norm, fetchedLabels);
              }
            } else if (st.folderCounts) {
              const accInboxUnread = merged.filter(
                (e) =>
                  normalizeAccountId(e.accountId || e.accountEmail || '') === norm &&
                  emailBelongsToFolder(e, 'inbox') &&
                  !e.read,
              ).length;
              // Never clobber remote inboxUnread downward using a partial local cache
              if (accInboxUnread > (st.folderCounts.inboxUnread ?? 0)) {
                st.folderCounts = {
                  ...st.folderCounts,
                  inboxUnread: accInboxUnread,
                };
              }
            }

            st.lastSyncAt = Date.now();
            this.persistGmailSyncState();
            this.scheduleNeonMailMirror(norm);
            return { changed: true, paused: false };
          }

          st.lastSyncAt = Date.now();
          this.persistGmailSyncState();
          return { changed: false, paused: false };
        }
      }

      // 2. First-page full metadata sync (initial load, incomplete cache recovery, forceFull, or expired historyId)
      const profile = await fetchGmailProfileRemote(token);
      if (profile?.historyId) st.historyId = profile.historyId;
      if (profile?.emailAddress) {
        st.accountEmail = profile.emailAddress;
        const nextAccounts = upsertAccountRecord(loadStoredAccounts(), {
          provider: 'google',
          identifier: profile.emailAddress,
          email: profile.emailAddress,
          name: profile.emailAddress.split('@')[0],
          capabilities: [...DEFAULT_GOOGLE_CAPABILITIES],
          lastSyncAt: Date.now(),
        });
        saveStoredAccounts(nextAccounts);
      }
      const resolvedEmail = st.accountEmail || norm;

      const existingLabels = this.readStore<MailLabel[]>('workspace_labels_v2', []);
      const accountHasLabels = existingLabels.some((l) => normalizeAccountId(l.accountId || '') === norm);
      const shouldFetchLabels = Boolean(options?.forceFull || options?.refreshLabels) || !accountHasLabels;
      const shouldFetchCounts =
        Boolean(options?.forceFull) ||
        !st.folderCounts ||
        isInboxCacheIncomplete ||
        Date.now() - st.lastCountsSyncAt > GMAIL_COUNTS_REFRESH_TTL_MS;

      // Fetch lightweight remote counts & labels BEFORE inbox threads so:
      // (a) we avoid a simultaneous quota burst, and
      // (b) we know live counts.inboxTotal to validate the first page fetch.
      const [fetchedLabels, counts] = await Promise.all([
        shouldFetchLabels
          ? fetchGmailLabelsRemote(token).catch((err) => {
              if (isGoogleApiQuotaError(err)) throw err;
              return null;
            })
          : Promise.resolve(null),
        shouldFetchCounts
          ? fetchGmailSystemLabelCountsRemote(token, { profileThreadsTotal: profile?.threadsTotal }).catch((err) => {
              if (isGoogleApiQuotaError(err)) throw err;
              return st.folderCounts;
            })
          : Promise.resolve(st.folderCounts),
      ]);

      if (counts) {
        st.folderCounts = mergeRemoteFolderCounts(st.folderCounts, counts);
        st.lastCountsSyncAt = Date.now();
      }
      if (fetchedLabels) {
        this.mergeAccountLabels(norm, fetchedLabels);
      }

      let fetchDiag: GmailInboxFetchDiagnostics | undefined;
      const rawBaseEmails = await fetchGmailMessagesRemote(token, 25, {
        cachedByThreadId,
        forceRefresh: Boolean(options?.forceFull || isInboxCacheIncomplete),
        expectedInboxTotal: st.folderCounts?.inboxTotal,
        onDiagnostics: (diag) => {
          fetchDiag = diag;
        },
        onNextPageToken: (tok) => {
          st.folderPageTokens.set('inbox', tok);
        },
      });

      const rawExtraEmails =
        options?.activeFolder &&
        !['inbox', 'all', 'snoozed', 'scheduled'].includes(options.activeFolder)
          ? await fetchGmailFolderMessagesPagedRemote(token, options.activeFolder, 25, { cachedByThreadId })
              .then((res) => {
                st.folderPageTokens.set(options.activeFolder!, res.nextPageToken);
                return res.emails;
              })
              .catch((err) => {
                if (isGoogleApiQuotaError(err)) throw err;
                return [] as EmailItem[];
              })
          : ([] as EmailItem[]);

      const baseEmails = rawBaseEmails.map((e) => this.tagEmailWithAccount(e, norm, resolvedEmail));
      const extraEmails = rawExtraEmails.map((e) => this.tagEmailWithAccount(e, norm, resolvedEmail));

      // Guard against overwriting a healthy cached inbox with an unexpectedly tiny/empty response
      const remoteSaysInboxHasMore = (st.folderCounts?.inboxTotal ?? 0) > 1;
      const suspiciouslyIncompleteFetch =
        baseEmails.length <= 1 && cachedInboxCount > baseEmails.length && remoteSaysInboxHasMore;

      const preservedAccountEmails = suspiciouslyIncompleteFetch
        ? latestAccountEmails
        : latestAccountEmails.filter((e) => {
            if (e.queuedForSend || e.localPendingSync) return true;
            if (emailBelongsToFolder(e, 'inbox')) return false;
            if (
              options?.activeFolder &&
              options.activeFolder !== 'inbox' &&
              emailBelongsToFolder(e, options.activeFolder) &&
              extraEmails.length > 0
            ) {
              return false;
            }
            return true;
          });

      const merged = this.applySnoozeMetadata(
        deduplicateAndGroupEmailsByThread([
          ...extraEmails,
          ...baseEmails,
          ...preservedAccountEmails,
          ...latestOtherEmails,
        ]),
      );

      // Ensure inboxUnread is accurate even if system label counts were partially unavailable
      const mergedAccInbox = merged.filter(
        (e) =>
          normalizeAccountId(e.accountId || e.accountEmail || '') === norm &&
          emailBelongsToFolder(e, 'inbox'),
      );
      const mergedAccInboxUnread = mergedAccInbox.filter((e) => !e.read).length;
      if (st.folderCounts) {
        st.folderCounts = {
          ...st.folderCounts,
          inboxUnread: Math.max(st.folderCounts.inboxUnread ?? 0, mergedAccInboxUnread),
        };
      }

      const syncedAt = Date.now();
      st.lastSyncAt = syncedAt;
      st.lastFullSyncAt = syncedAt;
      st.lastFolderSyncAt.set('inbox', syncedAt);
      if (options?.activeFolder) {
        st.lastFolderSyncAt.set(options.activeFolder, syncedAt);
      }
      this.clearGmailQuotaBackoff(norm);
      this.writeStoreLocalOnly('workspace_emails_v2', merged);
      this.persistGmailSyncState();
      this.recordGmailDiagnostic(norm, {
        mode: 'full',
        inboxLabelTotal: st.folderCounts?.inboxTotal,
        inboxLabelUnread: st.folderCounts?.inboxUnread,
        fetch: fetchDiag,
        mergedInboxCount: mergedAccInbox.length,
        totalStoredCount: merged.length,
      });

      // Mirror synced account snapshot to Neon Postgres serverless in background (non-blocking)
      const accThreadsForNeon = merged
        .filter((e) => !e.isDemo && normalizeAccountId(e.accountId || e.accountEmail || '') === norm)
        .slice(0, 40);
      const accLabelsForNeon = this.readStore<MailLabel[]>('workspace_labels_v2', []).filter(
        (l) => !l.accountId || normalizeAccountId(l.accountId) === norm,
      );
      void pushMailSnapshotToNeon({
        userEmail: this.cloudUser?.email || resolvedEmail,
        accounts: this.getConnectedAccounts({ capability: 'mail' }),
        labels: accLabelsForNeon,
        threads: accThreadsForNeon,
        syncStates: [
          {
            accountId: norm,
            historyId: st.historyId,
            lastSyncAt: st.lastSyncAt,
            lastFullSyncAt: st.lastFullSyncAt,
            folderCounts: st.folderCounts,
          },
        ],
      });

      return { changed: true, paused: false };
    } catch (err) {
      if (isGoogleApiQuotaError(err)) {
        this.recordGmailQuotaBackoff(norm, err);
        this.recordGmailDiagnostic(norm, { lastError: 'quota_backoff' });
        return { changed: queueFlushed, paused: true };
      }
      if (err instanceof GoogleApiAuthError) {
        this.recordGmailDiagnostic(norm, { lastError: 'auth_expired' });
        return { changed: queueFlushed, paused: false };
      }
      this.recordGmailDiagnostic(norm, {
        lastError: err instanceof Error ? err.message.slice(0, 120) : 'sync_error',
      });
      return { changed: queueFlushed, paused: false };
    }
  }

  private mergeAccountLabels(accountId: string, fetchedLabels: MailLabel[]): void {
    const norm = normalizeAccountId(accountId);
    const existing = this.readStore<MailLabel[]>('workspace_labels_v2', []);
    const otherLabels = existing.filter((l) => l.accountId && normalizeAccountId(l.accountId) !== norm);
    const tagged = sanitizeSidebarLabels(fetchedLabels).map((l) => this.tagLabelWithAccount(l, norm));
    this.writeStoreLocalOnly('workspace_labels_v2', sanitizeSidebarLabels([...tagged, ...otherLabels]));
  }

  async syncGmailNow(options?: {
    forceFull?: boolean;
    activeFolder?: string;
    manualRetry?: boolean;
    targetAccountId?: string;
  }): Promise<GmailSyncResult> {
    const wantsForceFull = Boolean(options?.forceFull);
    if (this.gmailSyncInFlight) {
      if (!wantsForceFull || this.gmailSyncInFlightForceFull) {
        return this.gmailSyncInFlight;
      }
      // Never silently drop a forceFull sync behind a weaker incremental sync
      await this.gmailSyncInFlight.catch(() => undefined);
    }

    const run = (async (): Promise<GmailSyncResult> => {
      let awaitedHydrate = false;
      if (this.hydrateInFlight) {
        awaitedHydrate = true;
        await this.hydrateInFlight.catch(() => undefined);
      }

      const targetIds =
        options?.targetAccountId && options.targetAccountId !== 'all'
          ? [normalizeAccountId(options.targetAccountId)].filter(Boolean)
          : getConnectedAccountIds();

      if (targetIds.length === 0) {
        const [emails, labels] = await Promise.all([this.getEmails(), this.getLabels()]);
        return {
          emails,
          labels,
          meta: this.getGmailSyncMeta(options?.targetAccountId),
          changed: false,
        };
      }

      const storedReal = this.readStore<EmailItem[]>('workspace_emails_v2', []).filter((e) => !e.isDemo);
      let anyChanged = false;
      let anyPaused = false;
      for (const accId of targetIds) {
        const token = getWorkspaceAccessToken(accId);
        if (!token) continue;
        const st = this.gmailAccountStates.get(accId);
        const accInboxCount = storedReal.filter((e) => {
          const eAcc = normalizeAccountId(e.accountId || e.accountEmail || '');
          return (eAcc === accId || (!eAcc && targetIds.length <= 1)) && emailBelongsToFolder(e, 'inbox');
        }).length;
        const expectedMin = Math.min(
          GMAIL_MIN_FIRST_PAGE_INBOX,
          typeof st?.folderCounts?.inboxTotal === 'number' ? st.folderCounts.inboxTotal : GMAIL_MIN_FIRST_PAGE_INBOX,
        );
        const cacheLooksIncomplete =
          accInboxCount < expectedMin ||
          (accInboxCount <= 1 && (st?.folderCounts?.inboxTotal === undefined || st.folderCounts.inboxTotal > 1));
        const recentlyFullSynced = Boolean(st?.lastFullSyncAt && Date.now() - st.lastFullSyncAt < GMAIL_INBOX_REUSE_TTL_MS);
        if (
          !options?.manualRetry &&
          !cacheLooksIncomplete &&
          recentlyFullSynced &&
          (!wantsForceFull || awaitedHydrate)
        ) {
          continue;
        }
        const res = await this.syncAccountGmail(accId, token, {
          forceFull: wantsForceFull || cacheLooksIncomplete,
          activeFolder: options?.activeFolder,
          manualRetry: options?.manualRetry,
        });
        if (res.changed) anyChanged = true;
        if (res.paused) anyPaused = true;
      }

      const [emails, labels] = await Promise.all([this.getEmails(), this.getLabels()]);
      return {
        emails,
        labels,
        meta: this.getGmailSyncMeta(options?.targetAccountId),
        changed: anyChanged,
        paused: anyPaused,
      };
    })();

    this.gmailSyncInFlight = run;
    this.gmailSyncInFlightForceFull = wantsForceFull;
    try {
      return await run;
    } finally {
      if (this.gmailSyncInFlight === run) {
        this.gmailSyncInFlight = null;
        this.gmailSyncInFlightForceFull = false;
      }
    }
  }

  async syncGmailFolder(folder: string, selectedAccountId?: string): Promise<{ emails: EmailItem[]; meta: GmailSyncMeta }> {
    if (this.hydrateInFlight && folder === 'inbox') {
      await this.hydrateInFlight.catch(() => undefined);
    }
    const existing = await this.getEmails();
    if (folder === 'snoozed' || folder === 'scheduled') {
      return { emails: existing, meta: this.getGmailSyncMeta(selectedAccountId) };
    }

    const accountIds =
      selectedAccountId && selectedAccountId !== 'all'
        ? [normalizeAccountId(selectedAccountId)].filter(Boolean)
        : getConnectedAccountIds();

    if (accountIds.length === 0) {
      return { emails: existing, meta: this.getGmailSyncMeta(selectedAccountId) };
    }

    const realExisting = existing.filter((e) => !e.isDemo);
    const fetchedAll: EmailItem[] = [];
    for (const accId of accountIds) {
      const token = getWorkspaceAccessToken(accId);
      if (!token || this.isGmailInBackoff(accId)) continue;
      const st = this.getOrCreateAccountState(accId, this.resolveAccountEmail(accId));
      const lastSynced = st.lastFolderSyncAt.get(folder) || 0;
      const ttl = folder === 'inbox' ? GMAIL_INBOX_REUSE_TTL_MS : GMAIL_FOLDER_SYNC_TTL_MS;
      if (Date.now() - lastSynced < ttl) continue;

      try {
        const cachedByThreadId = this.buildCachedByThreadMap(realExisting, accId);
        const pageRes = await fetchGmailFolderMessagesPagedRemote(token, folder, 25, { cachedByThreadId });
        st.folderPageTokens.set(folder, pageRes.nextPageToken);
        const accEmail = st.accountEmail || this.resolveAccountEmail(accId);
        for (const item of pageRes.emails) {
          fetchedAll.push(this.tagEmailWithAccount(item, accId, accEmail));
        }
        const now = Date.now();
        st.lastFolderSyncAt.set(folder, now);
        st.lastSyncAt = now;
        this.clearGmailQuotaBackoff(accId);
      } catch (err) {
        if (isGoogleApiQuotaError(err)) {
          this.recordGmailQuotaBackoff(accId, err);
        }
      }
    }

    if (fetchedAll.length > 0) {
      const merged = this.applySnoozeMetadata(deduplicateAndGroupEmailsByThread([...fetchedAll, ...realExisting]));
      this.writeStoreLocalOnly('workspace_emails_v2', merged);
      this.persistGmailSyncState();
      return { emails: merged, meta: this.getGmailSyncMeta(selectedAccountId) };
    }

    return { emails: existing, meta: this.getGmailSyncMeta(selectedAccountId) };
  }

  hasMoreGmailFolder(folder: string, selectedAccountId?: string): boolean {
    if (!folder || folder === 'snoozed' || folder === 'scheduled') return false;
    const accountIds =
      selectedAccountId && selectedAccountId !== 'all'
        ? [normalizeAccountId(selectedAccountId)].filter(Boolean)
        : getConnectedAccountIds();
    return accountIds.some((accId) => {
      const st = this.gmailAccountStates.get(normalizeAccountId(accId));
      return Boolean(st?.folderPageTokens.get(folder));
    });
  }

  async loadMoreGmailFolder(
    folder: string,
    selectedAccountId?: string,
  ): Promise<{ emails: EmailItem[]; loadedCount: number; hasMore: boolean }> {
    const existing = await this.getEmails();
    if (!folder || folder === 'snoozed' || folder === 'scheduled') {
      return { emails: existing, loadedCount: 0, hasMore: false };
    }
    const accountIds =
      selectedAccountId && selectedAccountId !== 'all'
        ? [normalizeAccountId(selectedAccountId)].filter(Boolean)
        : getConnectedAccountIds();
    const realExisting = existing.filter((e) => !e.isDemo);
    const fetchedAll: EmailItem[] = [];

    for (const accId of accountIds) {
      const normAcc = normalizeAccountId(accId);
      const token = getWorkspaceAccessToken(normAcc);
      if (!token || this.isGmailInBackoff(normAcc)) continue;
      const st = this.getOrCreateAccountState(normAcc, this.resolveAccountEmail(normAcc));
      const pageToken = st.folderPageTokens.get(folder);
      if (!pageToken) continue;

      try {
        const cachedByThreadId = this.buildCachedByThreadMap(realExisting, normAcc);
        const pageRes = await fetchGmailFolderMessagesPagedRemote(token, folder, 25, {
          pageToken,
          cachedByThreadId,
        });
        st.folderPageTokens.set(folder, pageRes.nextPageToken);
        const accEmail = st.accountEmail || this.resolveAccountEmail(normAcc);
        for (const item of pageRes.emails) {
          fetchedAll.push(this.tagEmailWithAccount(item, normAcc, accEmail));
        }
        this.clearGmailQuotaBackoff(normAcc);
      } catch (err) {
        if (isGoogleApiQuotaError(err)) {
          this.recordGmailQuotaBackoff(normAcc, err);
        }
      }
    }

    if (fetchedAll.length > 0) {
      const merged = this.applySnoozeMetadata(deduplicateAndGroupEmailsByThread([...realExisting, ...fetchedAll]));
      this.writeStoreLocalOnly('workspace_emails_v2', merged);
      return {
        emails: merged,
        loadedCount: fetchedAll.length,
        hasMore: this.hasMoreGmailFolder(folder, selectedAccountId),
      };
    }

    return {
      emails: existing,
      loadedCount: 0,
      hasMore: this.hasMoreGmailFolder(folder, selectedAccountId),
    };
  }

  async searchGmailRemote(query: string, selectedAccountId?: string): Promise<EmailItem[]> {
    const trimmed = (query || '').trim();
    if (!trimmed) return [];
    const accountIds =
      selectedAccountId && selectedAccountId !== 'all'
        ? [normalizeAccountId(selectedAccountId)].filter(Boolean)
        : getConnectedAccountIds();
    if (accountIds.length === 0) return [];

    const existing = (await this.getEmails()).filter((e) => !e.isDemo);
    const collected: EmailItem[] = [];

    for (const accId of accountIds) {
      const token = getWorkspaceAccessToken(accId);
      if (!token || this.isGmailInBackoff(accId)) continue;
      const accEmail = this.resolveAccountEmail(accId);
      const cachedByThreadId = this.buildCachedByThreadMap(existing, accId);
      try {
        const res = await searchGmailMessagesRemote(token, trimmed, 25, undefined, { cachedByThreadId });
        for (const em of res.emails) {
          collected.push(this.tagEmailWithAccount(em, accId, accEmail));
        }
      } catch (err) {
        if (isGoogleApiQuotaError(err)) {
          this.recordGmailQuotaBackoff(accId, err);
        }
      }
    }

    if (collected.length > 0) {
      const merged = this.applySnoozeMetadata(deduplicateAndGroupEmailsByThread([...collected, ...existing]));
      this.writeStoreLocalOnly('workspace_emails_v2', merged);
    }
    return this.applySnoozeMetadata(deduplicateAndGroupEmailsByThread(collected));
  }

  async importEmlFiles(
    files: Array<{ name: string; content: string }>,
    targetAccountId?: string,
  ): Promise<{ importedCount: number; emails: EmailItem[] }> {
    if (!files || files.length === 0) {
      return { importedCount: 0, emails: await this.getEmails() };
    }
    const mailAccounts = loadStoredAccounts({ capability: 'mail' });
    const normAcc =
      targetAccountId && targetAccountId !== 'all'
        ? normalizeAccountId(targetAccountId)
        : normalizeAccountId(this.cloudUser?.email || mailAccounts[0]?.id || 'local');
    const matchedAccount = mailAccounts.find((a) => a.id === normAcc);
    const accEmail = normAcc === 'local' ? 'Modo local' : this.resolveAccountEmail(normAcc);
    const parsed: EmailItem[] = [];

    for (const f of files) {
      if (!f.content?.trim()) continue;
      const email = parseEmlContent(f.content, f.name, {
        id: normAcc || 'local',
        email: accEmail || undefined,
        provider: matchedAccount?.provider || 'local',
      });
      parsed.push(email);
    }

    if (parsed.length === 0) {
      return { importedCount: 0, emails: await this.getEmails() };
    }

    const existing = await this.getEmails();
    const merged = this.applySnoozeMetadata(deduplicateAndGroupEmailsByThread([...parsed, ...existing]));
    this.writeStoreLocalOnly('workspace_emails_v2', merged);
    return { importedCount: parsed.length, emails: merged };
  }

  async markEmailReadSilent(email: EmailItem): Promise<EmailItem[]> {
    const all = await this.getEmails();
    const emailAcc = this.resolveEmailAccountId(email);
    const targetIds = new Set([String(email.id), String(email.threadId || email.id)]);
    const updated = all.map((e) => {
      const eAcc = this.resolveEmailAccountId(e);
      if (emailAcc && eAcc && eAcc !== emailAcc) return e;
      if (!targetIds.has(String(e.id)) && !targetIds.has(String(e.threadId || ''))) return e;
      const rawLabels = (e.rawLabelIds || []).filter((l) => l !== 'UNREAD');
      return { ...e, read: true, rawLabelIds: rawLabels.length > 0 ? rawLabels : e.rawLabelIds };
    });
    this.writeStoreLocalOnly('workspace_emails_v2', updated);

    const { accountId, token } = this.resolveAccountTokenStrict(emailAcc || undefined);
    const st = accountId ? this.gmailAccountStates.get(accountId) : undefined;
    if (!email.read && st?.folderCounts && typeof st.folderCounts.inboxUnread === 'number' && email.folder === 'inbox') {
      st.folderCounts = {
        ...st.folderCounts,
        inboxUnread: Math.max(0, st.folderCounts.inboxUnread - 1),
      };
    }

    const targetThreadIds = Array.from(
      new Set(
        (email.threadIds && email.threadIds.length > 0 ? email.threadIds : [email.threadId || email.id]).filter(
          (tid) => this.isRemoteGoogleId(tid),
        ),
      ),
    );
    if (token && !email.read && !email.isDemo && targetThreadIds.length > 0) {
      void mapWithConcurrency(targetThreadIds, 4, (tid) =>
        modifyGmailThreadLabelsRemote(token, tid, { removeLabelIds: ['UNREAD'] }).catch(() =>
          modifyGmailMessageLabelsRemote(token, email.id, { removeLabelIds: ['UNREAD'] }),
        ),
      )
        .then(() => this.refreshGmailCountsBackground(accountId, token))
        .catch(() => undefined);
    }
    this.scheduleNeonMailMirror(emailAcc || accountId || undefined);
    return updated;
  }

  async getEmails(): Promise<EmailItem[]> {
    const raw = this.readStore<EmailItem[]>('workspace_emails_v2', []);
    if (raw.length > 0) {
      const realOnly = raw.filter((e) => !e.isDemo && !String(e.id).startsWith('demo_'));
      if (realOnly.length !== raw.length) {
        this.writeStoreLocalOnly('workspace_emails_v2', realOnly);
      }
      return Promise.resolve(this.applySnoozeMetadata(deduplicateAndGroupEmailsByThread(realOnly)));
    }
    return Promise.resolve([]);
  }
  async saveAllEmails(emails: EmailItem[]): Promise<boolean> {
    const deduped = deduplicateAndGroupEmailsByThread(emails);
    this.writeStore('workspace_emails_v2', deduped);
    return Promise.resolve(true);
  }
  async getLabels(): Promise<MailLabel[]> {
    const raw = this.readStore<MailLabel[]>('workspace_labels_v2', []);
    if (raw.length > 0) {
      const realOnly = raw.filter((l) => !String(l.id).startsWith('demo_'));
      if (realOnly.length !== raw.length) {
        this.writeStoreLocalOnly('workspace_labels_v2', realOnly);
      }
      return Promise.resolve(sanitizeSidebarLabels(realOnly));
    }
    return Promise.resolve([]);
  }
  async saveLabels(labels: MailLabel[]): Promise<boolean> {
    this.writeStore('workspace_labels_v2', sanitizeSidebarLabels(labels));
    return Promise.resolve(true);
  }
  async searchAll(
    query: string,
    options?: { mailPageToken?: string; drivePageToken?: string },
  ): Promise<SearchResults> {
    const trimmed = (query || '').trim();
    if (!trimmed) return Promise.resolve({ emails: [], files: [], events: [] });
    const q = trimmed.toLowerCase();
    const connectedTokens = getAllConnectedGoogleTokens();
    const fallbackToken = connectedTokens[0]?.token || getWorkspaceAccessToken();

    const [allEmails, allFiles, allEvents] = await Promise.all([
      this.getEmails(),
      this.getAllDriveItems(),
      this.getAllEvents(),
    ]);

    const localEmails = allEmails.filter(
      (e) =>
        (e.subject || '').toLowerCase().includes(q) ||
        (e.preview || '').toLowerCase().includes(q) ||
        (e.sender || '').toLowerCase().includes(q) ||
        (e.accountEmail || '').toLowerCase().includes(q),
    );
    const localFiles = allFiles.filter(
      (f) =>
        !f.trashed &&
        ((f.name || '').toLowerCase().includes(q) ||
          (f.owner || '').toLowerCase().includes(q) ||
          (f.description || '').toLowerCase().includes(q) ||
          (f.accountEmail || '').toLowerCase().includes(q)),
    );
    const localEvents = allEvents.filter(
      (ev) =>
        (ev.title || '').toLowerCase().includes(q) ||
        (ev.description || '').toLowerCase().includes(q) ||
        (ev.location || '').toLowerCase().includes(q) ||
        (ev.accountEmail || '').toLowerCase().includes(q),
    );

    if (!fallbackToken) {
      return { emails: localEmails, files: localFiles, events: localEvents, source: 'local' };
    }

    const searchEntries =
      connectedTokens.length > 0
        ? connectedTokens
        : [{ accountId: normalizeAccountId(this.cloudUser?.email || 'primary'), email: this.cloudUser?.email || '', token: fallbackToken }];

    // Paginated continuation applies to the primary/first entry; initial search fans out across ALL connected accounts.
    const isPagination = Boolean(options?.mailPageToken || options?.drivePageToken);
    const entriesToQuery = isPagination ? searchEntries.slice(0, 1) : searchEntries;

    const perAccountResults = await Promise.allSettled(
      entriesToQuery.map(async (entry) => {
        const calIdsForEntry = this.readStore<CalendarListEntry[]>('workspace_calendars_v2', [])
          .filter((c) => normalizeAccountId(c.accountId || c.accountEmail || '') === entry.accountId)
          .map((c) => c.rawCalendarId || parseNamespacedCalendarId(c.id).rawCalendarId)
          .filter(Boolean);
        const [mailRes, driveRes, eventsRes] = await Promise.allSettled([
          searchGmailMessagesRemote(entry.token, trimmed, 15, options?.mailPageToken),
          searchDriveFilesRemote(entry.token, trimmed, 20, options?.drivePageToken),
          isPagination
            ? Promise.resolve([] as CalendarEvent[])
            : searchCalendarEventsRemote(
                entry.token,
                trimmed,
                15,
                calIdsForEntry.length > 0 ? calIdsForEntry : ['primary'],
              ),
        ]);
        return {
          accountId: entry.accountId,
          accountEmail: entry.email,
          emails:
            mailRes.status === 'fulfilled'
              ? mailRes.value.emails.map((e) => this.tagEmailWithAccount(e, entry.accountId, entry.email))
              : [],
          nextMailPageToken: mailRes.status === 'fulfilled' ? mailRes.value.nextPageToken : undefined,
          files:
            driveRes.status === 'fulfilled'
              ? driveRes.value.files.map((f) => ({
                  ...f,
                  accountId: entry.accountId,
                  accountEmail: entry.email,
                }))
              : [],
          nextDrivePageToken: driveRes.status === 'fulfilled' ? driveRes.value.nextPageToken : undefined,
          events:
            eventsRes.status === 'fulfilled'
              ? eventsRes.value.map((ev) =>
                  tagEventWithAccount(ev, { accountId: entry.accountId, accountEmail: entry.email }),
                )
              : [],
        };
      }),
    );

    const mergeByKey = <T extends { id: string; accountId?: string }>(primary: T[], secondary: T[]): T[] => {
      const map = new Map<string, T>();
      for (const item of primary) {
        const key = `${item.accountId || ''}::${item.id}`;
        map.set(key, item);
      }
      for (const item of secondary) {
        const key = `${item.accountId || ''}::${item.id}`;
        if (!map.has(key) && !map.has(`::${item.id}`)) map.set(key, item);
      }
      return Array.from(map.values());
    };

    const remoteEmails: EmailItem[] = [];
    const remoteFiles: EnrichedDriveItem[] = [];
    const remoteEvents: CalendarEvent[] = [];
    let nextMailPageToken: string | undefined;
    let nextDrivePageToken: string | undefined;

    for (const settled of perAccountResults) {
      if (settled.status !== 'fulfilled') continue;
      remoteEmails.push(...settled.value.emails);
      remoteFiles.push(...settled.value.files);
      remoteEvents.push(...settled.value.events);
      if (!nextMailPageToken && settled.value.nextMailPageToken) {
        nextMailPageToken = settled.value.nextMailPageToken;
      }
      if (!nextDrivePageToken && settled.value.nextDrivePageToken) {
        nextDrivePageToken = settled.value.nextDrivePageToken;
      }
    }

    const emails = options?.mailPageToken ? remoteEmails : mergeByKey(remoteEmails, localEmails);
    const files = options?.drivePageToken ? remoteFiles : mergeByKey(remoteFiles, localFiles);
    const events = mergeByKey(remoteEvents, localEvents);

    return {
      emails,
      files,
      events,
      nextMailPageToken,
      nextDrivePageToken,
      source: 'remote',
    };
  }
  async getEmailsPaged(start: number, limit: number, folder: string, query = ''): Promise<EmailItem[]> {
    const all = await this.getEmails();
    const q = query.trim().toLowerCase();
    const filtered = all.filter((e) => {
      if (folder && folder !== 'all' && !folder.startsWith('label_')) {
        if (folder === 'starred' && !e.isStarred) return false;
        else if (folder === 'important' && !e.isImportant) return false;
        else if (folder !== 'starred' && folder !== 'important' && e.folder !== folder) return false;
      }
      if (folder?.startsWith('label_') && !(e.labels || []).includes(folder)) return false;
      if (!q) return true;
      return (
        (e.subject || '').toLowerCase().includes(q) ||
        (e.sender || '').toLowerCase().includes(q) ||
        (e.preview || '').toLowerCase().includes(q)
      );
    });
    return Promise.resolve(filtered.slice(start, start + limit));
  }
  async createLabel(name: string, colorClass = 'text-blue-400', accountId?: string): Promise<MailLabel> {
    const labels = await this.getLabels();
    const resolved = this.resolveAccountTokenStrict(accountId && accountId !== 'all' ? accountId : undefined);
    let newLabel: MailLabel = {
      id: `label_${Date.now()}`,
      name: name.trim(),
      colorClass,
      accountId: resolved.accountId || undefined,
    };
    if (resolved.token) {
      const ok = await confirmWorkspaceAction({
        title: 'Criar marcador no Gmail?',
        description: `O marcador "${name.trim()}" será criado na conta ${resolved.accountEmail || 'Google'}.`,
        confirmLabel: 'Criar marcador',
      });
      if (ok) {
        const remote = await createGmailLabelRemote(resolved.token, name.trim(), colorClass);
        newLabel = { ...remote, colorClass, accountId: resolved.accountId || undefined };
      }
    }
    this.writeStore('workspace_labels_v2', [...labels, newLabel]);
    return Promise.resolve(newLabel);
  }
  async deleteLabel(labelId: string): Promise<boolean> {
    const labels = await this.getLabels();
    const target = labels.find((l) => l.id === labelId);
    const resolved = this.resolveAccountTokenStrict(target?.accountId);
    if (resolved.token && !labelId.startsWith('label_')) {
      const ok = await confirmWorkspaceAction({
        title: 'Excluir marcador no Gmail?',
        description: `O marcador "${target?.name || labelId}" será excluído da conta ${resolved.accountEmail || 'Google'}.`,
        confirmLabel: 'Excluir marcador',
        danger: true,
      });
      if (!ok) return false;
      await deleteGmailLabelRemote(resolved.token, labelId);
    }
    this.writeStore(
      'workspace_labels_v2',
      labels.filter((l) => l.id !== labelId),
    );
    return true;
  }
  async updateLabel(labelId: string, name: string, colorClass = 'text-blue-400'): Promise<MailLabel | null> {
    const cleanName = name.trim();
    if (!cleanName) return null;
    const labels = await this.getLabels();
    const target = labels.find((l) => l.id === labelId);
    if (!target) return null;
    let nextLabel: MailLabel = { ...target, name: cleanName, colorClass };
    const resolved = this.resolveAccountTokenStrict(target.accountId);
    if (resolved.token && !labelId.startsWith('label_') && !labelId.startsWith('demo_')) {
      const remote = await updateGmailLabelRemote(resolved.token, labelId, cleanName, colorClass);
      nextLabel = { ...nextLabel, ...remote, colorClass };
    }
    this.writeStore(
      'workspace_labels_v2',
      labels.map((l) => (l.id === labelId ? nextLabel : l)),
    );
    return nextLabel;
  }
  async getMailSendAsAccounts(accountId?: string): Promise<Record<string, GmailSendAsAlias[]>> {
    const cached = this.readStore<Record<string, GmailSendAsAlias[]>>('workspace_mail_sendas_v1', {});
    const mailAccounts = loadStoredAccounts({ capability: 'mail' });
    const targetAccounts =
      accountId && accountId !== 'all'
        ? mailAccounts.filter((a) => normalizeAccountId(a.id) === normalizeAccountId(accountId))
        : mailAccounts;
    const nextMap: Record<string, GmailSendAsAlias[]> = { ...cached };
    let updated = false;

    for (const acc of targetAccounts) {
      const normAcc = normalizeAccountId(acc.id);
      if (!normAcc) continue;
      const token = getWorkspaceAccessToken(normAcc);
      if (token && acc.provider !== 'local') {
        try {
          const remoteAliases = await fetchGmailSendAsRemote(token);
          if (remoteAliases.length > 0) {
            nextMap[normAcc] = remoteAliases;
            updated = true;
            continue;
          }
        } catch {
          // Keep cached aliases when offline or restricted
        }
      }
      if (!nextMap[normAcc] && acc.email) {
        nextMap[normAcc] = [
          {
            sendAsEmail: acc.email,
            displayName: acc.name || undefined,
            signature: '',
            isPrimary: true,
            isDefault: true,
          },
        ];
        updated = true;
      }
    }

    if (updated) {
      this.writeStoreLocalOnly('workspace_mail_sendas_v1', nextMap);
    }
    return nextMap;
  }
  async saveMailSignature(
    accountId: string,
    sendAsEmail: string,
    signatureHtml: string,
  ): Promise<boolean> {
    const normAcc = normalizeAccountId(accountId || sendAsEmail);
    const resolved = this.resolveAccountTokenStrict(normAcc || undefined);
    const targetEmail = (sendAsEmail || resolved.accountEmail || accountId).trim();
    if (!targetEmail) return false;

    let savedAlias: GmailSendAsAlias = {
      sendAsEmail: targetEmail,
      signature: signatureHtml,
      isPrimary: true,
      isDefault: true,
    };

    if (resolved.token) {
      const ok = await confirmWorkspaceAction({
        title: 'Salvar assinatura oficial no Gmail?',
        description: `A assinatura do remetente ${targetEmail} será atualizada diretamente no Gmail.`,
        confirmLabel: 'Salvar assinatura',
      });
      if (!ok) return false;
      savedAlias = await updateGmailSendAsSignatureRemote(resolved.token, targetEmail, signatureHtml);
    }

    const cached = this.readStore<Record<string, GmailSendAsAlias[]>>('workspace_mail_sendas_v1', {});
    const storeKey = normAcc || normalizeAccountId(targetEmail);
    const currentList = cached[storeKey] || [];
    const exists = currentList.some((a) => a.sendAsEmail.toLowerCase() === targetEmail.toLowerCase());
    const nextList = exists
      ? currentList.map((a) =>
          a.sendAsEmail.toLowerCase() === targetEmail.toLowerCase()
            ? { ...a, ...savedAlias, signature: signatureHtml }
            : a,
        )
      : [savedAlias, ...currentList];
    this.writeStore('workspace_mail_sendas_v1', { ...cached, [storeKey]: nextList });
    return true;
  }
  async getMailVacationSettings(accountId?: string): Promise<GmailVacationSettings> {
    const resolved = this.resolveAccountTokenStrict(accountId && accountId !== 'all' ? accountId : undefined);
    if (resolved.token) {
      try {
        const remote = await fetchGmailVacationRemote(resolved.token);
        this.writeStoreLocalOnly('workspace_mail_vacation_v1', remote);
        return remote;
      } catch {
        // fallback to cached
      }
    }
    return this.readStore<GmailVacationSettings>('workspace_mail_vacation_v1', {
      enableAutoReply: false,
      responseSubject: '',
      responseBodyPlainText: '',
    });
  }
  async saveMailVacationSettings(settings: GmailVacationSettings, accountId?: string): Promise<boolean> {
    const resolved = this.resolveAccountTokenStrict(accountId && accountId !== 'all' ? accountId : undefined);
    if (resolved.token) {
      const ok = await confirmWorkspaceAction({
        title: 'Atualizar resposta automática de férias no Gmail?',
        description: settings.enableAutoReply
          ? `A resposta automática ("${settings.responseSubject || 'Ausente'}") será ativada na conta ${resolved.accountEmail || 'Google'}.`
          : `A resposta automática de férias será desativada na conta ${resolved.accountEmail || 'Google'}.`,
        confirmLabel: 'Salvar no Gmail',
      });
      if (!ok) return false;
      await updateGmailVacationRemote(resolved.token, settings);
    }
    this.writeStore('workspace_mail_vacation_v1', settings);
    return true;
  }
  async getMailAutoFilters(accountId?: string): Promise<MailAutoFilterRule[]> {
    const cached = this.readStore<MailAutoFilterRule[]>('workspace_mail_rules_v1', []);
    const resolved = this.resolveAccountTokenStrict(accountId && accountId !== 'all' ? accountId : undefined);
    if (resolved.token) {
      try {
        const remote = await fetchGmailFiltersRemote(resolved.token);
        if (remote.length > 0) {
          const localOnly = cached.filter((r) => r.id.startsWith('rule_'));
          const merged = [...remote, ...localOnly];
          this.writeStoreLocalOnly('workspace_mail_rules_v1', merged);
          return merged;
        }
      } catch {
        // fallback to cached rules
      }
    }
    return cached;
  }
  async createMailAutoFilter(rule: Omit<MailAutoFilterRule, 'id'>, accountId?: string): Promise<MailAutoFilterRule | null> {
    const existing = this.readStore<MailAutoFilterRule[]>('workspace_mail_rules_v1', []);
    const resolved = this.resolveAccountTokenStrict(accountId && accountId !== 'all' ? accountId : undefined);
    let created: MailAutoFilterRule = { ...rule, id: `rule_${Date.now()}` };
    if (resolved.token) {
      const ok = await confirmWorkspaceAction({
        title: 'Criar filtro automático no Gmail?',
        description: `O filtro para "${rule.from || rule.to || rule.subject || rule.hasWords || 'mensagens com anexo'}" será criado na conta ${resolved.accountEmail || 'Google'}.`,
        confirmLabel: 'Criar filtro',
      });
      if (!ok) return null;
      created = await createGmailFilterRemote(resolved.token, rule);
    }
    this.writeStore('workspace_mail_rules_v1', [created, ...existing]);
    return created;
  }
  async saveAttachmentToDrive(
    attachment: { name: string; mimeType?: string; size?: string; data?: string },
    sourceEmail?: { subject?: string; sender?: string },
  ): Promise<{ success: boolean; item: EnrichedDriveItem }> {
    const ext = (attachment.name.split('.').pop() || '').toLowerCase();
    const mime = (attachment.mimeType || '').toLowerCase();
    const fileType: 'doc' | 'sheet' | 'slide' | 'pdf' | 'image' =
      mime.includes('spreadsheet') || ['csv', 'xlsx', 'xls'].includes(ext)
        ? 'sheet'
        : mime.includes('presentation') || ['ppt', 'pptx'].includes(ext)
        ? 'slide'
        : mime.includes('pdf') || ext === 'pdf'
        ? 'pdf'
        : mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)
        ? 'image'
        : 'doc';

    const safeName = (attachment.name || 'anexo-email').trim();
    if (fileType === 'doc' || fileType === 'sheet' || fileType === 'slide') {
      const created = await this.createDriveDocument(fileType, safeName);
      if (attachment.data && fileType === 'doc') {
        try {
          const decoded =
            typeof atob === 'function' ? atob(attachment.data) : Buffer.from(attachment.data, 'base64').toString('utf-8');
          this.writeStore(
            `workspace_doc_content_${created.id}`,
            `<p><strong>Anexo salvo do Gmail</strong>${sourceEmail?.subject ? ` — ${escapeHtml(sourceEmail.subject)}` : ''}</p><pre>${escapeHtml(decoded.slice(0, 20_000))}</pre>`,
          );
        } catch {
          // binary attachment metadata saved
        }
      }
      return { success: true, item: created };
    }

    const all = await this.getAllDriveItems();
    const actor = this.cloudUser?.name || 'Você';
    let item: EnrichedDriveItem = {
      id: `up_${Date.now()}`,
      name: safeName,
      type: fileType,
      owner: 'eu',
      date: 'Salvo agora',
      modifiedIso: new Date().toISOString(),
      size: attachment.size || '128 KB',
      sizeBytes: 131072,
      isStarred: false,
      webViewLink: '#',
      versions: [{ id: `v_${Date.now()}`, date: 'Agora mesmo', author: actor, size: attachment.size || '128 KB' }],
      activityLog: [
        {
          id: `act_${Date.now()}`,
          actor,
          action: `Salvou anexo do Gmail${sourceEmail?.subject ? ` (${sourceEmail.subject})` : ''}`,
          timestamp: 'Agora',
        },
      ],
    };

    const token = getWorkspaceAccessToken();
    if (token && attachment.data) {
      const ok = await confirmWorkspaceAction({
        title: 'Salvar anexo no Google Drive?',
        description: `O anexo "${safeName}" será enviado para o seu Google Drive.`,
        confirmLabel: 'Salvar no Drive',
      });
      if (ok) {
        const remote = await uploadDriveFileMultipartRemote(token, {
          name: safeName,
          mimeType: attachment.mimeType || (fileType === 'pdf' ? 'application/pdf' : 'image/png'),
          base64Data: attachment.data,
        });
        item = { ...item, ...remote };
      }
    }

    this.writeStore('workspace_drive_items_v2', [item, ...all]);
    return { success: true, item };
  }
  async deleteMailAutoFilter(filterId: string, accountId?: string): Promise<boolean> {
    const existing = this.readStore<MailAutoFilterRule[]>('workspace_mail_rules_v1', []);
    const resolved = this.resolveAccountTokenStrict(accountId && accountId !== 'all' ? accountId : undefined);
    if (resolved.token && !filterId.startsWith('rule_')) {
      const ok = await confirmWorkspaceAction({
        title: 'Remover filtro do Gmail?',
        description: `Essa regra automática será removida permanentemente da conta ${resolved.accountEmail || 'Google'}.`,
        confirmLabel: 'Remover filtro',
        danger: true,
      });
      if (!ok) return false;
      await deleteGmailFilterRemote(resolved.token, filterId);
    }
    this.writeStore(
      'workspace_mail_rules_v1',
      existing.filter((r) => r.id !== filterId),
    );
    return true;
  }
  private isRemoteGoogleId(id: string): boolean {
    const clean = String(id || '').trim();
    if (clean.length < 6) return false;
    return !/^(fld_|doc_|sheet_|slide_|up_|drv_|f\d|em_|draft_|ev_|tk_|note_|local_|demo_|eml_)/.test(clean);
  }
  isRemoteDriveFile(id: string): boolean {
    return Boolean(getWorkspaceAccessToken()) && this.isRemoteGoogleId(id);
  }
  async batchManageEmails(
    ids: Array<number | string>,
    action: string,
    payload?: string,
  ): Promise<boolean> {
    const idSet = new Set(ids.map(String));
    const all = await this.getEmails();
    const matchedItems = all.filter(
      (e) =>
        idSet.has(String(e.id)) ||
        (e.threadId ? idSet.has(String(e.threadId)) : false),
    );
    const mutation = mapBatchEmailActionToGmailMutation(action, payload);

    // Group remote mutations STRICTLY by owning account so actions NEVER cross accounts!
    if (mutation.kind !== 'noop') {
      const remoteGroups = new Map<
        string,
        { accountId: string; accountEmail: string; token: string; threadIds: Set<string>; messageIds: Set<string> }
      >();
      for (const item of matchedItems) {
        if (item.isDemo) continue;
        const itemAcc = this.resolveEmailAccountId(item);
        const resolved = this.resolveAccountTokenStrict(itemAcc || undefined);
        if (!resolved.token) continue;
        const tids = (item.threadIds && item.threadIds.length > 0 ? item.threadIds : [item.threadId || item.id]).filter(
          (tid) => this.isRemoteGoogleId(tid),
        );
        const mids = (item.messageIds && item.messageIds.length > 0 ? item.messageIds : [item.id]).filter((mid) =>
          this.isRemoteGoogleId(mid),
        );
        if (tids.length === 0 && mids.length === 0) continue;
        const groupKey = resolved.accountId || 'primary';
        const existingGroup = remoteGroups.get(groupKey) || {
          accountId: resolved.accountId,
          accountEmail: resolved.accountEmail,
          token: resolved.token,
          threadIds: new Set<string>(),
          messageIds: new Set<string>(),
        };
        for (const tid of tids) existingGroup.threadIds.add(tid);
        for (const mid of mids) existingGroup.messageIds.add(mid);
        remoteGroups.set(groupKey, existingGroup);
      }

      if (remoteGroups.size > 0) {
        const totalThreads = Array.from(remoteGroups.values()).reduce((sum, g) => sum + g.threadIds.size, 0);
        const accountNames = Array.from(remoteGroups.values())
          .map((g) => g.accountEmail || g.accountId)
          .filter(Boolean)
          .join(', ');
        const accountSuffix = accountNames ? ` (Conta: ${accountNames})` : '';

        const convCount = totalThreads === 1 ? '1 conversa' : `${totalThreads} conversas`;
        const convMove = totalThreads === 1 ? 'a conversa' : 'as conversas';
        const readSuffix = totalThreads === 1 ? 'lida' : 'lidas';
        const unreadSuffix = totalThreads === 1 ? 'não lida' : 'não lidas';
        const actionMeta: Record<string, { title: string; desc: string; danger?: boolean }> = {
          trash: {
            title: `Mover ${convCount} para a lixeira do Gmail?`,
            desc: `Essa ação enviará ${convCount} para a lixeira.${accountSuffix}`,
            danger: true,
          },
          delete_forever: {
            title: `Remover ${convCount} no Gmail?`,
            desc: `Essa ação enviará ${convCount} para a lixeira.${accountSuffix}`,
            danger: true,
          },
          archive: {
            title: `Arquivar ${convCount} no Gmail?`,
            desc: `Remove da Caixa de Entrada mantendo em Todos os e-mails.${accountSuffix}`,
          },
          spam: {
            title: `Denunciar ${convCount} como spam no Gmail?`,
            desc: `Move ${convMove} para a pasta Spam.${accountSuffix}`,
            danger: true,
          },
          restore: {
            title: `Restaurar ${convCount} para a Entrada do Gmail?`,
            desc: `Retira da Lixeira/Spam e devolve para a Caixa de Entrada.${accountSuffix}`,
          },
          read: {
            title: `Marcar ${convCount} como ${readSuffix} no Gmail?`,
            desc: `Atualiza o status de leitura diretamente no Gmail.${accountSuffix}`,
          },
          unread: {
            title: `Marcar ${convCount} como ${unreadSuffix} no Gmail?`,
            desc: `Atualiza o status de leitura diretamente no Gmail.${accountSuffix}`,
          },
          star: {
            title: `Adicionar estrela no Gmail?`,
            desc: `Marca ${convCount} com estrela.${accountSuffix}`,
          },
          unstar: {
            title: `Remover estrela no Gmail?`,
            desc: `Remove a estrela de ${convCount}.${accountSuffix}`,
          },
          important: {
            title: `Marcar como importante no Gmail?`,
            desc: `Adiciona o marcador Importante em ${convCount}.${accountSuffix}`,
          },
          unimportant: {
            title: `Remover marcador Importante no Gmail?`,
            desc: `Remove o marcador Importante de ${convCount}.${accountSuffix}`,
          },
          add_label: {
            title: `Aplicar marcador no Gmail?`,
            desc: `Adiciona o marcador selecionado em ${convCount}.${accountSuffix}`,
          },
          remove_label: {
            title: `Remover marcador no Gmail?`,
            desc: `Remove o marcador selecionado de ${convCount}.${accountSuffix}`,
          },
        };
        const meta = actionMeta[action] || {
          title: `Atualizar ${convCount} no Gmail?`,
          desc: `Essa alteração será sincronizada diretamente com o Gmail.${accountSuffix}`,
        };
        const ok = await confirmWorkspaceAction({
          title: meta.title,
          description: meta.desc,
          confirmLabel: 'Confirmar no Gmail',
          danger: meta.danger,
        });
        if (!ok) return false;

        for (const group of remoteGroups.values()) {
          const tids = Array.from(group.threadIds);
          if (mutation.kind === 'modify' && group.messageIds.size >= 2) {
            try {
              await batchModifyGmailMessagesRemote(group.token, Array.from(group.messageIds), {
                addLabelIds: mutation.addLabelIds,
                removeLabelIds: mutation.removeLabelIds,
              });
              void this.refreshGmailCountsBackground(group.accountId, group.token);
              continue;
            } catch {
              // Fall back to per-thread modify below on partial/batch failure
            }
          }
          await mapWithConcurrency(tids, 5, async (threadId) => {
            if (mutation.kind === 'trash') {
              await trashGmailThreadRemote(group.token, threadId).catch(() =>
                trashGmailMessageRemote(group.token, threadId),
              );
            } else if (mutation.kind === 'untrash') {
              await untrashGmailThreadRemote(group.token, threadId).catch(() =>
                untrashGmailMessageRemote(group.token, threadId).catch(() => undefined),
              );
              await modifyGmailThreadLabelsRemote(group.token, threadId, {
                addLabelIds: mutation.addLabelIds,
                removeLabelIds: mutation.removeLabelIds,
              }).catch(() =>
                modifyGmailMessageLabelsRemote(group.token, threadId, {
                  addLabelIds: mutation.addLabelIds,
                  removeLabelIds: mutation.removeLabelIds,
                }),
              );
            } else if (mutation.kind === 'modify') {
              await modifyGmailThreadLabelsRemote(group.token, threadId, {
                addLabelIds: mutation.addLabelIds,
                removeLabelIds: mutation.removeLabelIds,
              }).catch(() =>
                modifyGmailMessageLabelsRemote(group.token, threadId, {
                  addLabelIds: mutation.addLabelIds,
                  removeLabelIds: mutation.removeLabelIds,
                }),
              );
            }
          });
          void this.refreshGmailCountsBackground(group.accountId, group.token);
        }
      }
    }

    if (['restore', 'trash', 'delete_forever', 'spam', 'archive'].includes(action)) {
      const snoozeMap = this.readSnoozeMap();
      let dirty = false;
      for (const item of matchedItems) {
        const k1 = item.threadId || item.id;
        if (snoozeMap[k1]) {
          delete snoozeMap[k1];
          dirty = true;
        }
        if (snoozeMap[item.id]) {
          delete snoozeMap[item.id];
          dirty = true;
        }
      }
      if (dirty) this.writeSnoozeMap(snoozeMap);
    }

    const structuredPayload =
      action === 'add_label' || action === 'remove_label'
        ? payload
          ? { labelId: payload }
          : undefined
        : action === 'snooze'
        ? payload
          ? { snoozedUntil: payload }
          : undefined
        : undefined;

    const updated = applyBatchEmailAction(
      all,
      ids.map(String),
      action as Parameters<typeof applyBatchEmailAction>[2],
      structuredPayload,
    );
    if (updated.length === 0) {
      this.writeStoreLocalOnly(GMAIL_DEMO_DISMISSED_KEY, true);
    }
    this.writeStore('workspace_emails_v2', updated);
    this.scheduleNeonMailMirror();
    return Promise.resolve(true);
  }
  async snoozeEmail(id: number | string, until: string): Promise<boolean> {
    const all = await this.getEmails();
    const target = all.find((e) => String(e.id) === String(id) || String(e.threadId) === String(id));
    const schedule = this.computeSnoozeSchedule(until);
    const emailAcc = this.resolveEmailAccountId(target);
    const resolved = this.resolveAccountTokenStrict(emailAcc || undefined);
    const threadId = target?.threadId || String(id);

    if (resolved.token && !target?.isDemo && this.isRemoteGoogleId(threadId)) {
      const ok = await confirmWorkspaceAction({
        title: 'Adiar conversa no Gmail?',
        description: `A conversa sairá da Entrada da conta ${resolved.accountEmail || 'Google'} agora e voltará automaticamente em "${schedule.untilLabel}".`,
        confirmLabel: 'Adiar conversa',
      });
      if (!ok) return false;
      await modifyGmailThreadLabelsRemote(resolved.token, threadId, { removeLabelIds: ['INBOX'] }).catch(() =>
        modifyGmailMessageLabelsRemote(resolved.token!, target?.id || threadId, { removeLabelIds: ['INBOX'] }),
      );
      void this.refreshGmailCountsBackground(resolved.accountId, resolved.token);
    }

    const snoozeMap = this.readSnoozeMap();
    snoozeMap[threadId] = schedule;
    this.writeSnoozeMap(snoozeMap);

    const updated = all.map((e) => {
      if (String(e.id) !== String(id) && String(e.threadId) !== String(id)) return e;
      return {
        ...e,
        folder: 'snoozed',
        snoozedUntil: schedule.untilLabel,
        snoozedUntilMs: schedule.untilMs,
        rawLabelIds: (e.rawLabelIds || []).filter((l) => l !== 'INBOX'),
      };
    });
    this.writeStore('workspace_emails_v2', updated);
    return Promise.resolve(true);
  }
  async unsnoozeEmail(id: number | string): Promise<boolean> {
    const all = await this.getEmails();
    const target = all.find((e) => String(e.id) === String(id) || String(e.threadId) === String(id));
    const threadId = target?.threadId || String(id);
    const emailAcc = this.resolveEmailAccountId(target);
    const resolved = this.resolveAccountTokenStrict(emailAcc || undefined);

    if (resolved.token && !target?.isDemo && this.isRemoteGoogleId(threadId)) {
      await modifyGmailThreadLabelsRemote(resolved.token, threadId, { addLabelIds: ['INBOX'] }).catch(() =>
        modifyGmailMessageLabelsRemote(resolved.token!, target?.id || threadId, { addLabelIds: ['INBOX'] }),
      );
      void this.refreshGmailCountsBackground(resolved.accountId, resolved.token);
    }

    const snoozeMap = this.readSnoozeMap();
    delete snoozeMap[threadId];
    if (target?.id) delete snoozeMap[target.id];
    this.writeSnoozeMap(snoozeMap);

    const updated = all.map((e) => {
      if (String(e.id) !== String(id) && String(e.threadId) !== String(id)) return e;
      const nextRaw = Array.from(new Set([...(e.rawLabelIds || []), 'INBOX']));
      return {
        ...e,
        folder: 'inbox',
        snoozedUntil: undefined,
        snoozedUntilMs: undefined,
        rawLabelIds: nextRaw,
      };
    });
    this.writeStore('workspace_emails_v2', updated);
    return true;
  }
  async discardDraft(email: EmailItem): Promise<boolean> {
    const emailAcc = this.resolveEmailAccountId(email);
    const resolved = this.resolveAccountTokenStrict(emailAcc || undefined);
    const remoteDraftId = email.draftId && this.isRemoteGoogleId(email.draftId) ? email.draftId : '';
    const threadId = email.threadId || email.id;

    if (resolved.token && !email.isDemo && (remoteDraftId || this.isRemoteGoogleId(threadId))) {
      const ok = await confirmWorkspaceAction({
        title: 'Descartar rascunho no Gmail?',
        description: `O rascunho "${email.subject || '(Sem assunto)'}" será removido da conta ${resolved.accountEmail || 'Google'}.`,
        confirmLabel: 'Descartar rascunho',
        danger: true,
      });
      if (!ok) return false;
      if (remoteDraftId) {
        await deleteGmailDraftRemote(resolved.token, remoteDraftId).catch(() =>
          trashGmailThreadRemote(resolved.token!, threadId).catch(() => undefined),
        );
      } else {
        await trashGmailThreadRemote(resolved.token, threadId).catch(() => undefined);
      }
      void this.refreshGmailCountsBackground(resolved.accountId, resolved.token);
    }

    const all = await this.getEmails();
    const next = all.filter(
      (e) => String(e.id) !== String(email.id) && (!email.draftId || e.draftId !== email.draftId),
    );
    this.writeStore('workspace_emails_v2', next);
    this.scheduleNeonMailMirror(emailAcc || undefined);
    return true;
  }
  async sendEmail(
    to: string,
    subject: string,
    body: string,
    attachments: EmailAttachment[] = [],
    meta?: {
      cc?: string;
      bcc?: string;
      fromAlias?: string;
      draftId?: string;
      threadId?: string;
      inReplyTo?: string;
      references?: string;
      accountId?: string;
    },
  ): Promise<{ success: boolean; email: EmailItem; queued?: boolean }> {
    const all = await this.getEmails();
    const cleaned = meta?.draftId
      ? all.filter((e) => String(e.id) !== String(meta.draftId) && e.draftId !== meta.draftId)
      : all;
    const nowMs = Date.now();
    const plainPreview = cleanEmailSnippet('', body, '');
    const nowTime = formatEmailDateTime(nowMs);
    const nowFull = formatEmailFullDateTime(nowMs);

    const existingThread = meta?.threadId
      ? cleaned.find((e) => e.threadId === meta.threadId || e.id === meta.threadId)
      : undefined;
    const requestedAccId =
      (meta?.accountId && meta.accountId !== 'all' ? normalizeAccountId(meta.accountId) : '') ||
      this.resolveEmailAccountId(existingThread);
    const resolved = this.resolveAccountTokenStrict(requestedAccId || undefined);

    const accountRecord = loadStoredAccounts().find((a) => a.id === resolved.accountId);
    const senderName = accountRecord?.name || this.cloudUser?.name || 'Você';
    const senderEmail = meta?.fromAlias?.trim() || resolved.accountEmail || this.cloudUser?.email || '';
    const targetAccountId = resolved.accountId || 'local';

    let sentId = `em_${nowMs}`;
    let sentThreadId = meta?.threadId || `t_${nowMs}`;
    let queuedForSend = false;
    let clientQueueId: string | undefined;

    if (resolved.token) {
      const ok = await confirmWorkspaceAction({
        title: 'Enviar e-mail real pelo Gmail?',
        description: `Enviar "${subject || '(Sem assunto)'}" para ${to} usando a conta ${senderEmail || 'Google'}?`,
        confirmLabel: 'Enviar agora',
      });
      if (!ok) {
        return {
          success: false,
          email: {
            id: sentId,
            sender: senderName,
            senderInit: senderName.slice(0, 2).toUpperCase(),
            senderEmail,
            accountId: targetAccountId,
            accountEmail: senderEmail,
            to,
            subject: subject || '(Sem assunto)',
            preview: plainPreview,
            body,
            time: nowTime,
            timestampMs: nowMs,
            folder: 'drafts',
            read: true,
          },
        };
      }
      const remoteSent = await sendGmailMessageRemote(resolved.token, {
        from: meta?.fromAlias?.trim() || undefined,
        to,
        subject: subject || '(Sem assunto)',
        body,
        cc: meta?.cc,
        bcc: meta?.bcc,
        threadId: meta?.threadId && this.isRemoteGoogleId(meta.threadId) ? meta.threadId : undefined,
        inReplyTo: meta?.inReplyTo,
        references: meta?.references,
        attachments,
      });
      sentId = remoteSent.id || sentId;
      sentThreadId = remoteSent.threadId || sentThreadId;
      if (meta?.draftId && this.isRemoteGoogleId(meta.draftId)) {
        await deleteGmailDraftRemote(resolved.token, meta.draftId).catch(() => undefined);
      }
      void this.refreshGmailCountsBackground(resolved.accountId, resolved.token);
    } else {
      // Offline / disconnected graceful degradation: queue outgoing email for automatic send on reconnect
      queuedForSend = true;
      clientQueueId = `q_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
      const currentOutbox = this.readPendingOutbox();
      this.writePendingOutbox([
        ...currentOutbox,
        {
          clientQueueId,
          accountId: targetAccountId,
          accountEmail: senderEmail,
          fromAlias: meta?.fromAlias?.trim() || undefined,
          to,
          subject: subject || '(Sem assunto)',
          body,
          attachments,
          cc: meta?.cc,
          bcc: meta?.bcc,
          draftId: meta?.draftId,
          threadId: meta?.threadId,
          inReplyTo: meta?.inReplyTo,
          references: meta?.references,
          localEmailId: sentId,
          createdAt: nowMs,
        },
      ]);
    }

    const newThreadMsg: EmailThreadMessage = {
      id: sentId,
      threadId: sentThreadId,
      from: senderName,
      fromEmail: senderEmail,
      senderInit: senderName[0]?.toUpperCase() || 'V',
      to,
      cc: meta?.cc?.trim() || undefined,
      date: nowFull,
      timestampMs: nowMs,
      body,
      plainBody: plainPreview,
      attachments: attachments.map((a, idx) => ({
        id: `att_${nowMs}_${idx}`,
        messageId: sentId,
        name: a.name,
        size: `${Math.max(1, Math.round((a.data?.length || 1024) / 1024))} KB`,
        mimeType: a.mimeType,
        data: a.data,
      })),
      labelIds: ['SENT'],
    };

    const sentItem: EmailItem = existingThread
      ? {
          ...existingThread,
          id: sentId,
          threadId: sentThreadId,
          accountId: targetAccountId,
          accountEmail: senderEmail || existingThread.accountEmail,
          messageIds: Array.from(new Set([...(existingThread.messageIds || [existingThread.id]), sentId])),
          messageCount: (existingThread.messages?.length || 1) + 1,
          preview: plainPreview || (queuedForSend ? 'Na fila para envio' : 'Mensagem enviada'),
          body,
          time: nowTime,
          timestampMs: nowMs,
          dateIso: new Date(nowMs).toISOString(),
          read: true,
          queuedForSend,
          localPendingSync: queuedForSend,
          clientQueueId,
          hasAttachment: Boolean(existingThread.hasAttachment || attachments.length > 0),
          rawLabelIds: Array.from(new Set([...(existingThread.rawLabelIds || []), 'SENT'])),
          messages: [...(existingThread.messages || []), newThreadMsg],
        }
      : {
          id: sentId,
          threadId: sentThreadId,
          accountId: targetAccountId,
          accountEmail: senderEmail || undefined,
          messageIds: [sentId],
          messageCount: 1,
          sender: senderName,
          senderInit: senderName[0]?.toUpperCase() || 'V',
          senderEmail,
          to,
          cc: meta?.cc?.trim() || undefined,
          bcc: meta?.bcc?.trim() || undefined,
          subject: subject || '(Sem assunto)',
          preview: plainPreview || (queuedForSend ? 'Na fila para envio' : 'Mensagem enviada'),
          body,
          time: nowTime,
          timestampMs: nowMs,
          dateIso: new Date(nowMs).toISOString(),
          color: 'bg-blue-600',
          folder: 'sent',
          category: 'primary',
          read: true,
          isStarred: false,
          isImportant: false,
          queuedForSend,
          localPendingSync: queuedForSend,
          clientQueueId,
          hasAttachment: attachments.length > 0,
          attachments: newThreadMsg.attachments,
          rawLabelIds: ['SENT'],
          messages: [newThreadMsg],
        };

    const merged = deduplicateAndGroupEmailsByThread([sentItem, ...cleaned]);
    this.writeStore('workspace_emails_v2', merged);
    this.scheduleNeonMailMirror(targetAccountId !== 'local' ? targetAccountId : undefined);
    return Promise.resolve({ success: true, email: sentItem, queued: queuedForSend });
  }
  async scheduleSend(
    to: string,
    subject: string,
    body: string,
    time: string,
    attachments: EmailAttachment[] = [],
    meta?: { cc?: string; bcc?: string; draftId?: string; accountId?: string },
  ): Promise<{ success: boolean; email: EmailItem }> {
    const all = await this.getEmails();
    const cleaned = meta?.draftId ? all.filter((e) => String(e.id) !== String(meta.draftId)) : all;
    const scheduleLabelMap: Record<string, string> = {
      tomorrow: 'Amanhã, 08:00',
      afternoon: 'Amanhã, 13:00',
      monday: 'Segunda-feira, 08:00',
    };
    const nowMs = Date.now();
    let scheduledFor = scheduleLabelMap[time] || time;
    if (!scheduleLabelMap[time] && /\d{4}-\d{2}-\d{2}/.test(time)) {
      const parsed = Date.parse(time);
      if (Number.isFinite(parsed) && parsed > 0) {
        scheduledFor = formatEmailFullDateTime(parsed);
      }
    }
    const plainPreview = cleanEmailSnippet('', body, '');
    const resolved = this.resolveAccountTokenStrict(
      meta?.accountId && meta.accountId !== 'all' ? meta.accountId : undefined,
    );
    const accountRecord = loadStoredAccounts().find((a) => a.id === resolved.accountId);
    const senderName = accountRecord?.name || this.cloudUser?.name || 'Você';
    const senderEmail = resolved.accountEmail || this.cloudUser?.email || '';
    const scheduledItem: EmailItem = {
      id: `em_sched_${nowMs}`,
      threadId: `t_sched_${nowMs}`,
      accountId: resolved.accountId || 'local',
      accountEmail: senderEmail || undefined,
      messageIds: [`em_sched_${nowMs}`],
      messageCount: 1,
      sender: senderName,
      senderInit: senderName[0]?.toUpperCase() || 'V',
      senderEmail,
      to,
      cc: meta?.cc?.trim() || undefined,
      bcc: meta?.bcc?.trim() || undefined,
      subject: subject || '(Sem assunto)',
      preview: plainPreview || 'Envio agendado',
      body,
      time: formatEmailDateTime(nowMs),
      timestampMs: nowMs,
      dateIso: new Date(nowMs).toISOString(),
      scheduledFor,
      color: 'bg-blue-600',
      folder: 'scheduled',
      category: 'primary',
      read: true,
      hasAttachment: attachments.length > 0,
      messages: [
        {
          id: `msg_sched_${nowMs}`,
          from: senderName,
          fromEmail: senderEmail,
          senderInit: senderName[0]?.toUpperCase() || 'V',
          to,
          cc: meta?.cc?.trim() || undefined,
          date: `Agendado para ${scheduledFor}`,
          timestampMs: nowMs,
          body,
        },
      ],
    };
    this.writeStore('workspace_emails_v2', deduplicateAndGroupEmailsByThread([scheduledItem, ...cleaned]));
    return Promise.resolve({ success: true, email: scheduledItem });
  }
  async saveDraft(
    to: string,
    subject: string,
    body: string,
    attachments: EmailAttachment[] = [],
    meta?: {
      cc?: string;
      bcc?: string;
      fromAlias?: string;
      draftId?: string;
      threadId?: string;
      accountId?: string;
      silentLocal?: boolean;
    },
  ): Promise<{ success: boolean; email: EmailItem; syncedRemote?: boolean }> {
    const all = await this.getEmails();
    const cleaned = meta?.draftId
      ? all.filter((e) => String(e.id) !== String(meta.draftId) && e.draftId !== meta.draftId)
      : all;
    const nowMs = Date.now();
    const plainPreview = cleanEmailSnippet('', body, '');
    let draftId = meta?.draftId || `draft_${nowMs}`;
    let messageId = draftId;
    let threadId = meta?.threadId || draftId;
    const resolved = this.resolveAccountTokenStrict(
      meta?.accountId && meta.accountId !== 'all' ? meta.accountId : undefined,
    );
    const senderEmail = resolved.accountEmail || this.cloudUser?.email || '';
    const targetAccountId = resolved.accountId || 'local';
    let syncedRemote = false;

    if (resolved.token && !meta?.silentLocal) {
      const ok = await confirmWorkspaceAction({
        title: 'Salvar rascunho no Gmail?',
        description: `O rascunho "${subject || '(Sem assunto)'}" será sincronizado com Rascunhos na conta ${senderEmail || 'Google'}.`,
        confirmLabel: 'Salvar rascunho',
      });
      if (!ok) {
        return {
          success: false,
          email: {
            id: draftId,
            accountId: targetAccountId,
            accountEmail: senderEmail || undefined,
            sender: 'Rascunho',
            senderInit: 'R',
            senderEmail,
            to,
            subject: subject || '(Sem assunto)',
            preview: plainPreview || 'Rascunho salvo...',
            body,
            time: formatEmailDateTime(nowMs),
            timestampMs: nowMs,
            folder: 'drafts',
            read: true,
          },
        };
      }
      const remote = await saveGmailDraftRemote(resolved.token, {
        draftId: meta?.draftId && this.isRemoteGoogleId(meta.draftId) ? meta.draftId : undefined,
        from: meta?.fromAlias?.trim() || undefined,
        to,
        subject: subject || '(Sem assunto)',
        body,
        cc: meta?.cc,
        bcc: meta?.bcc,
        threadId: meta?.threadId && this.isRemoteGoogleId(meta.threadId) ? meta.threadId : undefined,
        attachments,
      });
      draftId = remote.id || draftId;
      messageId = remote.message?.id || draftId;
      threadId = remote.message?.threadId || threadId;
      syncedRemote = true;
      void this.refreshGmailCountsBackground(resolved.accountId, resolved.token);
    }

    const draftItem: EmailItem = {
      id: messageId,
      threadId,
      draftId,
      accountId: targetAccountId,
      accountEmail: senderEmail || undefined,
      messageIds: [messageId],
      messageCount: 1,
      sender: 'Rascunho',
      senderInit: 'R',
      senderEmail,
      to,
      cc: meta?.cc?.trim() || undefined,
      bcc: meta?.bcc?.trim() || undefined,
      subject: subject || '(Sem assunto)',
      preview: plainPreview || 'Rascunho salvo localmente...',
      body,
      time: formatEmailDateTime(nowMs),
      timestampMs: nowMs,
      dateIso: new Date(nowMs).toISOString(),
      color: 'bg-gray-600',
      folder: 'drafts',
      category: 'primary',
      read: true,
      localPendingSync: !syncedRemote,
      hasAttachment: attachments.length > 0,
      rawLabelIds: ['DRAFT'],
    };
    this.writeStore('workspace_emails_v2', deduplicateAndGroupEmailsByThread([draftItem, ...cleaned]));
    this.scheduleNeonMailMirror(targetAccountId !== 'local' ? targetAccountId : undefined);
    return Promise.resolve({ success: true, email: draftItem, syncedRemote });
  }
  async getThreadDetails(
    threadIdOrEmailId: string | number,
    accountIdHint?: string,
  ): Promise<{ success: boolean; messages: EmailThreadMessage[] }> {
    const all = await this.getEmails();
    const normHint = accountIdHint ? normalizeAccountId(accountIdHint) : '';
    const found = all.find((e) => {
      if (normHint) {
        const eAcc = this.resolveEmailAccountId(e);
        if (eAcc && eAcc !== normHint) return false;
      }
      return (
        String(e.id) === String(threadIdOrEmailId) ||
        String(e.threadId) === String(threadIdOrEmailId) ||
        (e.threadIds || []).includes(String(threadIdOrEmailId))
      );
    });

    if (found?.bodyLoaded === true && found.messages && found.messages.length > 0) {
      return { success: true, messages: found.messages };
    }

    const emailAcc = this.resolveEmailAccountId(found) || normHint;
    const resolved = this.resolveAccountTokenStrict(emailAcc || undefined);
    const targetThreadIds = Array.from(
      new Set(
        (found?.threadIds && found.threadIds.length > 0
          ? found.threadIds
          : [found?.threadId || String(threadIdOrEmailId)]
        ).filter((tid) => this.isRemoteGoogleId(tid)),
      ),
    );

    if (resolved.token && !found?.isDemo && targetThreadIds.length > 0 && !this.isGmailInBackoff(resolved.accountId)) {
      try {
        const fetchedFullItems = await mapWithConcurrency(targetThreadIds, 2, (tid) =>
          fetchGmailThreadFullEmailItemRemote(resolved.token!, tid).catch((err) => {
            if (isGoogleApiQuotaError(err)) throw err;
            return null;
          }),
        );
        const validFull = fetchedFullItems
          .filter((it): it is EmailItem => it !== null)
          .map((it) => this.tagEmailWithAccount(it, resolved.accountId, resolved.accountEmail));
        if (validFull.length > 0) {
          const mergedAll = this.applySnoozeMetadata(
            deduplicateAndGroupEmailsByThread([...validFull, ...all.filter((e) => !e.isDemo)]),
          );
          this.writeStoreLocalOnly('workspace_emails_v2', mergedAll);
          const refreshed = mergedAll.find(
            (e) =>
              String(e.id) === String(threadIdOrEmailId) ||
              String(e.threadId) === String(threadIdOrEmailId) ||
              (e.threadIds || []).includes(String(threadIdOrEmailId)) ||
              validFull.some((v) => String(v.id) === String(e.id) || String(v.threadId) === String(e.threadId)),
          );
          if (refreshed?.messages && refreshed.messages.length > 0) {
            return { success: true, messages: refreshed.messages };
          }
          const combinedMessages = validFull.flatMap((v) => v.messages || []);
          if (combinedMessages.length > 0) {
            return { success: true, messages: combinedMessages };
          }
        }
      } catch (err) {
        if (isGoogleApiQuotaError(err)) {
          this.recordGmailQuotaBackoff(resolved.accountId, err);
        }
      }
    }

    if (!found) {
      return Promise.resolve({ success: false, messages: [] });
    }
    const messages: EmailThreadMessage[] =
      found.messages && found.messages.length > 0
        ? found.messages
        : [
            {
              id: found.id,
              from: found.sender,
              fromEmail: found.senderEmail || '',
              senderInit: found.senderInit || found.sender[0] || '?',
              to: found.to || this.cloudUser?.email || '',
              date: found.time || 'Hoje',
              body: found.body || `<p>${escapeHtml(found.preview || '')}</p>`,
              attachments: found.attachments || [],
            },
          ];
    return Promise.resolve({ success: true, messages });
  }
  async getEmailAttachment(
    messageId: string,
    attachmentIndexOrId: number | string,
    meta?: { name?: string; mimeType?: string; accountId?: string },
  ): Promise<FileContentResponse> {
    const all = await this.getEmails();
    const msg = all.find(
      (e) => String(e.id) === String(messageId) || (e.messages || []).some((m) => String(m.id) === String(messageId)),
    );
    const allAtts = [
      ...(msg?.attachments || []),
      ...((msg?.messages || []).flatMap((m) => m.attachments || [])),
    ];
    const matched =
      typeof attachmentIndexOrId === 'number'
        ? allAtts[attachmentIndexOrId]
        : allAtts.find((a) => String(a.id) === String(attachmentIndexOrId));

    if (matched?.data) {
      return {
        success: true,
        data: matched.data,
        mimeType: matched.mimeType || meta?.mimeType || 'application/octet-stream',
        name: matched.name || meta?.name || `anexo_${messageId}`,
      };
    }

    const emailAcc = meta?.accountId || this.resolveEmailAccountId(msg);
    const resolved = this.resolveAccountTokenStrict(emailAcc || undefined);
    const remoteAttachmentId =
      typeof attachmentIndexOrId === 'string' && !attachmentIndexOrId.startsWith('att_')
        ? attachmentIndexOrId
        : matched?.id && !String(matched.id).startsWith('att_')
        ? String(matched.id)
        : '';

    const targetMessageId = matched?.messageId || messageId;
    if (resolved.token && !msg?.isDemo && remoteAttachmentId && this.isRemoteGoogleId(targetMessageId)) {
      try {
        const fetched = await fetchGmailAttachmentRemote(resolved.token, targetMessageId, remoteAttachmentId);
        if (fetched.data) {
          return {
            success: true,
            data: fetched.data,
            mimeType: matched?.mimeType || meta?.mimeType || 'application/octet-stream',
            name: matched?.name || meta?.name || `anexo_${targetMessageId}`,
          };
        }
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Falha ao baixar anexo do Gmail.',
        };
      }
    }

    return {
      success: false,
      error: 'Conteúdo do anexo não disponível localmente. Conecte a conta Google correspondente para baixar anexos do Gmail.',
    };
  }
  async searchContacts(query: string): Promise<ContactItem[]> {
    const [emails, events] = await Promise.all([this.getEmails(), this.getAllEvents()]);
    const byEmail = new Map<string, ContactItem>();
    const addContact = (item: ContactItem) => {
      if (!item.email || !item.email.includes('@')) return;
      const key = item.email.toLowerCase();
      if (!byEmail.has(key)) byEmail.set(key, item);
    };

    const token = getWorkspaceAccessToken();
    if (token) {
      try {
        const remoteContacts = await fetchGoogleContactsRemote(token, query);
        for (const c of remoteContacts) addContact(c);
      } catch {
        // Fallback smoothly to emails/calendar contacts
      }
    }

    for (const em of emails) {
      if (em.senderEmail && em.senderEmail.includes('@')) {
        addContact({
          name: em.sender || em.senderEmail.split('@')[0],
          email: em.senderEmail,
          avatar: (em.sender || em.senderEmail)[0].toUpperCase(),
        });
      }
    }
    for (const ev of events) {
      for (const g of ev.guests || []) {
        if (g.email && g.email.includes('@')) {
          addContact({
            name: g.name || g.email.split('@')[0],
            email: g.email,
            avatar: (g.name || g.email)[0].toUpperCase(),
          });
        }
      }
    }
    const contacts = Array.from(byEmail.values());
    if (!query) return Promise.resolve(contacts);
    const q = query.toLowerCase();
    return Promise.resolve(
      contacts.filter((c) => c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q)),
    );
  }

  // --- DRIVE ---
  private shouldUseDemoDrive(): boolean {
    return false;
  }

  getDriveSyncMeta(): { connected: boolean; lastSyncAt: number | null; isDemoMode: boolean } {
    const connected = Boolean(getWorkspaceAccessToken());
    const lastSyncAt = this.readStore<number | null>('workspace_drive_last_sync_v1', null);
    return {
      connected,
      lastSyncAt,
      isDemoMode: !connected && this.shouldUseDemoDrive(),
    };
  }

  async syncDriveNow(): Promise<{
    items: EnrichedDriveItem[];
    quota: DriveStorageQuota | null;
    syncedRemote: boolean;
  }> {
    const connectedTokens = getAllConnectedGoogleTokens();
    const fallbackToken = connectedTokens[0]?.token || getWorkspaceAccessToken();
    if (!fallbackToken) {
      const [items, quota] = await Promise.all([
        this.getAllDriveItems(),
        this.getDriveStorageQuota(),
      ]);
      return { items, quota, syncedRemote: false };
    }

    const entries =
      connectedTokens.length > 0
        ? connectedTokens
        : [{ accountId: normalizeAccountId(this.cloudUser?.email || 'primary'), email: this.cloudUser?.email || '', token: fallbackToken }];

    const connectedAccountsMeta = this.getConnectedAccounts({ capability: 'drive' });
    const [offlineIds, perAccount] = await Promise.all([
      listOfflineFileIds().then((ids) => new Set(ids)).catch(() => new Set<string>()),
      Promise.allSettled(
        entries.map(async (entry) => {
          const accColor =
            connectedAccountsMeta.find((a) => normalizeAccountId(a.id) === entry.accountId)?.color ||
            pickAccountColor(entry.email || entry.accountId, connectedAccountsMeta);
          const [filesRes, quotaRes, sharedDrivesRes] = await Promise.allSettled([
            fetchDriveFilesRemote(entry.token, 100, 2),
            fetchDriveStorageQuotaRemote(entry.token),
            fetchSharedDrivesRemote(entry.token, {
              accountId: entry.accountId,
              accountEmail: entry.email || entry.accountId,
              accountColor: accColor,
            }),
          ]);
          return {
            accountId: entry.accountId,
            email: entry.email,
            color: accColor,
            files:
              filesRes.status === 'fulfilled'
                ? filesRes.value.map((f) => ({
                    ...f,
                    accountId: entry.accountId,
                    accountEmail: entry.email,
                    offlineAvailable: offlineIds.has(f.id) || f.offlineAvailable,
                  }))
                : null,
            quota: quotaRes.status === 'fulfilled' ? quotaRes.value : null,
            sharedDrives: sharedDrivesRes.status === 'fulfilled' ? sharedDrivesRes.value : [],
          };
        }),
      ),
    ]);

    const mergedItems: EnrichedDriveItem[] = [];
    const mergedSharedDrives: SharedDriveItem[] = [];
    const quotaByAccount: Record<string, DriveStorageQuota & { accountId: string; email: string; color?: string }> = {};
    let anyFilesSynced = false;
    let totalUsageBytes = 0;
    let totalLimitBytes = 0;
    let totalUsageInDrive = 0;
    let totalUsageInTrash = 0;
    let quotaCount = 0;

    for (const settled of perAccount) {
      if (settled.status !== 'fulfilled') continue;
      if (settled.value.files) {
        anyFilesSynced = true;
        mergedItems.push(...settled.value.files);
      }
      if (settled.value.sharedDrives?.length) {
        mergedSharedDrives.push(...settled.value.sharedDrives);
      }
      if (settled.value.quota) {
        quotaCount += 1;
        totalUsageBytes += settled.value.quota.usageBytes || 0;
        totalLimitBytes += settled.value.quota.limitBytes || 0;
        totalUsageInDrive += settled.value.quota.usageInDriveBytes || 0;
        totalUsageInTrash += settled.value.quota.usageInDriveTrashBytes || 0;
        quotaByAccount[settled.value.accountId] = {
          ...settled.value.quota,
          accountId: settled.value.accountId,
          email: settled.value.email || settled.value.accountId,
          color: settled.value.color,
        };
      }
    }

    let items: EnrichedDriveItem[];
    if (anyFilesSynced) {
      items = deduplicateDriveItems(mergedItems);
      this.writeStoreLocalOnly('workspace_drive_items_v2', items);
      this.writeStoreLocalOnly('workspace_shared_drives_v1', mergedSharedDrives);
      this.writeStoreLocalOnly('workspace_drive_last_sync_v1', Date.now());
    } else {
      items = await this.getAllDriveItems();
    }

    let quota: DriveStorageQuota | null;
    if (quotaCount > 0) {
      quota = {
        usageBytes: totalUsageBytes,
        limitBytes: totalLimitBytes,
        usageInDriveBytes: totalUsageInDrive,
        usageInDriveTrashBytes: totalUsageInTrash,
      };
      this.writeStoreLocalOnly('workspace_storage_quota_v1', quota);
      this.writeStoreLocalOnly('workspace_storage_quota_by_account_v1', quotaByAccount);
    } else {
      quota = this.readStore<DriveStorageQuota | null>('workspace_storage_quota_v1', null);
    }

    return { items, quota, syncedRemote: anyFilesSynced };
  }

  getSharedDrives(): SharedDriveItem[] {
    return this.readStore<SharedDriveItem[]>('workspace_shared_drives_v1', []);
  }

  getDriveStorageQuotaByAccount(): Record<string, DriveStorageQuota & { accountId: string; email: string; color?: string }> {
    return this.readStore<Record<string, DriveStorageQuota & { accountId: string; email: string; color?: string }>>(
      'workspace_storage_quota_by_account_v1',
      {},
    );
  }

  async getAllDriveItems(): Promise<EnrichedDriveItem[]> {
    const stored = this.readStore<EnrichedDriveItem[]>('workspace_drive_items_v2', []);
    const realOnly = stored.filter(
      (i) =>
        !Boolean((i as { isDemo?: boolean }).isDemo) &&
        !String(i.id).startsWith('demo_') &&
        !String(i.id).startsWith('drv_demo_'),
    );
    if (realOnly.length !== stored.length) {
      this.writeStoreLocalOnly('workspace_drive_items_v2', realOnly);
    }
    return Promise.resolve(realOnly);
  }
  async saveAllDriveItems(items: EnrichedDriveItem[]): Promise<boolean> {
    this.writeStore('workspace_drive_items_v2', items);
    if (!getWorkspaceAccessToken() && items.length === 0) {
      this.writeStoreLocalOnly('workspace_drive_demo_dismissed_v1', true);
    }
    return Promise.resolve(true);
  }
  hasLiveDriveAccessToken(accountId?: string): boolean {
    return Boolean(getWorkspaceAccessToken(accountId));
  }
  async importPickedDriveFiles(picked: EnrichedDriveItem[]): Promise<EnrichedDriveItem[]> {
    if (!picked.length) return this.getAllDriveItems();
    const existing = await this.getAllDriveItems();
    const merged = mergePickedDriveItems(existing, picked);
    this.writeStore('workspace_drive_items_v2', merged);
    return merged;
  }
  async openDrivePicker(options?: {
    accountId?: string;
    multiSelect?: boolean;
    title?: string;
  }): Promise<{
    requiresAuth: boolean;
    cancelled: boolean;
    pickedItems: EnrichedDriveItem[];
    allItems: EnrichedDriveItem[];
  }> {
    const token = getWorkspaceAccessToken(options?.accountId);
    if (!token) {
      const current = await this.getAllDriveItems();
      return { requiresAuth: true, cancelled: false, pickedItems: [], allItems: current };
    }
    const docs = await openGoogleDrivePicker({
      accessToken: token,
      multiSelect: options?.multiSelect ?? true,
      title: options?.title || 'Selecionar arquivos do Google Drive',
    });
    if (!docs) {
      const current = await this.getAllDriveItems();
      return { requiresAuth: false, cancelled: true, pickedItems: [], allItems: current };
    }
    const ownerLabel = this.cloudUser?.email ? 'eu' : 'eu';
    const pickedItems = docs
      .map((doc) => mapPickedDocToDriveItem(doc, { ownerLabel }))
      .filter((item): item is EnrichedDriveItem => Boolean(item));
    const allItems = await this.importPickedDriveFiles(pickedItems);
    return { requiresAuth: false, cancelled: false, pickedItems, allItems };
  }
  async getDriveItems(folderId: string | null, category: string, query: string): Promise<DriveResponse> {
    const runner = this.getGasRunner();
    if (runner) {
      return new Promise((resolve, reject) =>
        runner
          .withSuccessHandler((res: string) => resolve(JSON.parse(res) as DriveResponse))
          .withFailureHandler(reject)
          .getDriveItems({ folderId, category, query }),
      );
    }
    const all = await this.getAllDriveItems();
    const currentFolder = folderId ? all.find((i) => i.id === folderId) : null;
    const folders = all.filter((i) => i.type === 'folder' && !i.trashed && (i.parentId || null) === (folderId || null));
    const files = all.filter((i) => i.type !== 'folder' && !i.trashed && (i.parentId || null) === (folderId || null));
    return Promise.resolve({
      files,
      folders,
      category: category || 'my-drive',
      currentFolderName: currentFolder ? currentFolder.name : 'Meu Drive',
      currentFolderId: folderId || null,
      parentId: currentFolder?.parentId || null,
    });
  }
  async getFolderTree(_parentId?: string | null): Promise<EnrichedDriveItem[]> {
    const all = await this.getAllDriveItems();
    return Promise.resolve(all.filter((i) => i.type === 'folder' && !i.trashed));
  }
  async createDriveFolder(
    name: string,
    parentId: string | null,
    color = '#1A73E8',
    accountId?: string,
  ): Promise<EnrichedDriveItem> {
    const all = await this.getAllDriveItems();
    const parentItem = parentId ? all.find((i) => i.id === parentId) : null;
    const resolved = this.resolveDriveTokenForItem(parentItem, accountId);
    const actor = this.cloudUser?.name || 'Você';
    let newFolder: EnrichedDriveItem = {
      id: `fld_${Date.now()}`,
      name: name.trim(),
      type: 'folder',
      owner: 'eu',
      date: 'Criado agora',
      modifiedIso: new Date().toISOString(),
      parentId: parentId || undefined,
      isStarred: false,
      folderColor: color,
      accountId: resolved.accountId || undefined,
      accountEmail: resolved.accountEmail || undefined,
      activityLog: [{ id: `act_${Date.now()}`, actor, action: `Criou a pasta "${name.trim()}"`, timestamp: 'Agora' }],
    };
    if (resolved.token) {
      const ok = await confirmWorkspaceAction({
        title: 'Criar pasta no Google Drive?',
        description: `A pasta "${name.trim()}" será criada diretamente no Google Drive (${resolved.accountEmail || 'sua conta'}).`,
        confirmLabel: 'Criar pasta',
      });
      if (!ok) {
        return newFolder;
      }
      const remote = await createDriveFileRemote(resolved.token, { name: name.trim(), type: 'folder', parentId });
      newFolder = {
        ...newFolder,
        ...remote,
        folderColor: color,
        accountId: resolved.accountId || undefined,
        accountEmail: resolved.accountEmail || undefined,
      };
    }
    this.writeStore('workspace_drive_items_v2', [newFolder, ...all]);
    return Promise.resolve(newFolder);
  }
  async createDriveDocument(
    docType: 'doc' | 'sheet' | 'slide',
    name: string,
    parentId: string | null = null,
    accountId?: string,
  ): Promise<EnrichedDriveItem> {
    const all = await this.getAllDriveItems();
    const parentItem = parentId ? all.find((i) => i.id === parentId) : null;
    const resolved = this.resolveDriveTokenForItem(parentItem, accountId);
    const actor = this.cloudUser?.name || 'Você';
    let newDoc: EnrichedDriveItem = {
      id: `${docType}_${Date.now()}`,
      name: name.trim(),
      type: docType,
      owner: 'eu',
      date: 'Criado agora',
      modifiedIso: new Date().toISOString(),
      size: '128 KB',
      sizeBytes: 131072,
      parentId: parentId || undefined,
      isStarred: false,
      webViewLink: '#',
      accountId: resolved.accountId || undefined,
      accountEmail: resolved.accountEmail || undefined,
      versions: [{ id: `v_${Date.now()}`, date: 'Agora mesmo', author: actor, size: '128 KB' }],
      activityLog: [{ id: `act_${Date.now()}`, actor, action: `Criou ${name.trim()}`, timestamp: 'Agora' }],
    };
    if (resolved.token) {
      const ok = await confirmWorkspaceAction({
        title: 'Criar arquivo no Google Drive?',
        description: `O arquivo "${name.trim()}" será criado no Google Drive (${resolved.accountEmail || 'sua conta'}).`,
        confirmLabel: 'Criar no Drive',
      });
      if (!ok) {
        return newDoc;
      }
      const remote = await createDriveFileRemote(resolved.token, { name: name.trim(), type: docType, parentId });
      newDoc = {
        ...newDoc,
        ...remote,
        accountId: resolved.accountId || undefined,
        accountEmail: resolved.accountEmail || undefined,
      };
    }
    this.writeStore('workspace_drive_items_v2', [newDoc, ...all]);
    return Promise.resolve(newDoc);
  }
  async renameDriveItem(id: string, name: string): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const target = all.find((i) => i.id === id);
    const { token, accountEmail } = this.resolveDriveTokenForItem(target);
    if (token && this.isRemoteGoogleId(id)) {
      const ok = await confirmWorkspaceAction({
        title: 'Renomear arquivo no Google Drive?',
        description: `O item será renomeado para "${name.trim()}" no Google Drive (${accountEmail || 'sua conta'}).`,
        confirmLabel: 'Renomear',
      });
      if (!ok) return false;
      await renameDriveFileRemote(token, id, name.trim());
    }
    const actor = this.cloudUser?.name || 'Você';
    const next = all.map((item) =>
      item.id === id
        ? {
            ...item,
            name: name.trim(),
            date: 'Editado agora',
            modifiedIso: new Date().toISOString(),
            activityLog: [
              { id: `act_${Date.now()}`, actor, action: `Renomeou para "${name.trim()}"`, timestamp: 'Agora' },
              ...(item.activityLog || []),
            ],
          }
        : item,
    );
    this.writeStore('workspace_drive_items_v2', next);
    return Promise.resolve(true);
  }
  async trashDriveItem(id: string): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const target = all.find((i) => i.id === id);
    const { token, accountEmail } = this.resolveDriveTokenForItem(target);
    if (token && this.isRemoteGoogleId(id)) {
      const ok = await confirmWorkspaceAction({
        title: 'Mover para a lixeira do Google Drive?',
        description: `O item "${target?.name || id}" será enviado para a lixeira (${accountEmail || 'sua conta'}).`,
        confirmLabel: 'Mover para lixeira',
        danger: true,
      });
      if (!ok) return false;
      await trashDriveFileRemote(token, id, true);
    }
    const next = all.map((item) => (item.id === id ? { ...item, trashed: true } : item));
    this.writeStore('workspace_drive_items_v2', next);
    return Promise.resolve(true);
  }
  async restoreDriveItem(id: string): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const target = all.find((i) => i.id === id);
    const { token } = this.resolveDriveTokenForItem(target);
    if (token && this.isRemoteGoogleId(id)) {
      await trashDriveFileRemote(token, id, false);
    }
    const next = all.map((item) => (item.id === id ? { ...item, trashed: false, spam: false } : item));
    this.writeStore('workspace_drive_items_v2', next);
    return Promise.resolve(true);
  }
  async deleteDriveItemForever(id: string): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const target = all.find((i) => i.id === id);
    const { token, accountEmail } = this.resolveDriveTokenForItem(target);
    if (token && this.isRemoteGoogleId(id)) {
      const ok = await confirmWorkspaceAction({
        title: 'Excluir permanentemente do Google Drive?',
        description: `O arquivo "${target?.name || id}" será apagado definitivamente (${accountEmail || 'sua conta'}). Essa ação não pode ser desfeita.`,
        confirmLabel: 'Excluir permanentemente',
        danger: true,
      });
      if (!ok) return false;
      await deleteDriveFileRemote(token, id);
    }
    const next = all.filter((item) => item.id !== id && item.parentId !== id);
    this.writeStore('workspace_drive_items_v2', next);
    if (!token && next.length === 0) {
      this.writeStoreLocalOnly('workspace_drive_demo_dismissed_v1', true);
    }
    return Promise.resolve(true);
  }
  async emptyTrash(): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const connectedTokens = getAllConnectedGoogleTokens();
    const trashedRemote = all.filter((i) => i.trashed && this.isRemoteGoogleId(i.id));
    if (connectedTokens.length > 0 && trashedRemote.length > 0) {
      const ok = await confirmWorkspaceAction({
        title: 'Esvaziar toda a lixeira do Google Drive?',
        description: `${
          trashedRemote.length === 1
            ? '1 arquivo na lixeira será excluído'
            : `${trashedRemote.length} arquivos na lixeira serão excluídos`
        } permanentemente.`,
        confirmLabel: 'Esvaziar lixeira',
        danger: true,
      });
      if (!ok) return false;
      const targetAccountIds = new Set(
        trashedRemote.map((i) => normalizeAccountId(i.accountId || i.accountEmail || '')).filter(Boolean),
      );
      const tokensToEmpty =
        targetAccountIds.size > 0
          ? connectedTokens.filter((entry) => targetAccountIds.has(entry.accountId))
          : connectedTokens;
      await Promise.allSettled(tokensToEmpty.map((entry) => emptyDriveTrashRemote(entry.token)));
    }
    const next = all.filter((item) => !item.trashed);
    this.writeStore('workspace_drive_items_v2', next);
    if (connectedTokens.length === 0 && next.length === 0) {
      this.writeStoreLocalOnly('workspace_drive_demo_dismissed_v1', true);
    }
    return Promise.resolve(true);
  }
  async setStarredDriveItem(id: string, starred: boolean): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const target = all.find((item) => item.id === id);
    const { token, accountEmail } = this.resolveDriveTokenForItem(target);
    if (token && this.isRemoteGoogleId(id)) {
      const ok = await confirmWorkspaceAction({
        title: starred ? 'Marcar arquivo com estrela no Google Drive?' : 'Remover estrela no Google Drive?',
        description: `"${target?.name || 'Este arquivo'}" será atualizado no Google Drive (${accountEmail || 'sua conta'}).`,
        confirmLabel: 'Confirmar no Drive',
      });
      if (!ok) return false;
      await starDriveFileRemote(token, id, starred);
    }
    const next = all.map((item) => (item.id === id ? { ...item, isStarred: starred } : item));
    this.writeStore('workspace_drive_items_v2', next);
    return Promise.resolve(true);
  }
  async setSpamDriveItem(id: string, spam: boolean): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const actor = this.cloudUser?.name || 'Você';
    const next = all.map((item) =>
      item.id === id
        ? {
            ...item,
            spam,
            trashed: false,
            activityLog: [
              {
                id: `act_${Date.now()}`,
                actor,
                action: spam ? 'Denunciou como spam' : 'Removeu da pasta de spam',
                timestamp: 'Agora',
              },
              ...(item.activityLog || []),
            ],
          }
        : item,
    );
    this.writeStore('workspace_drive_items_v2', next);
    return Promise.resolve(true);
  }
  async duplicateDriveItem(id: string): Promise<EnrichedDriveItem | null> {
    const all = await this.getAllDriveItems();
    const target = all.find((i) => i.id === id);
    if (!target) return Promise.resolve(null);
    const copyName = `Cópia de ${target.name}`;
    const { token, accountId, accountEmail } = this.resolveDriveTokenForItem(target);
    let copy: EnrichedDriveItem = {
      ...target,
      id: `drv_copy_${Date.now()}`,
      name: copyName,
      date: 'Criado agora',
      modifiedIso: new Date().toISOString(),
      accountId: target.accountId || accountId || undefined,
      accountEmail: target.accountEmail || accountEmail || undefined,
    };
    if (token && this.isRemoteGoogleId(id) && target.type !== 'folder') {
      const ok = await confirmWorkspaceAction({
        title: 'Duplicar arquivo no Google Drive?',
        description: `Será criada uma cópia "${copyName}" no Google Drive (${accountEmail || 'sua conta'}).`,
        confirmLabel: 'Criar cópia',
      });
      if (!ok) return null;
      const remoteCopy = await copyDriveFileRemote(token, id, copyName);
      copy = { ...copy, ...remoteCopy, accountId: copy.accountId, accountEmail: copy.accountEmail };
    }
    this.writeStore('workspace_drive_items_v2', [copy, ...all]);
    return Promise.resolve(copy);
  }
  async updateDriveItemMeta(id: string, patch: Partial<EnrichedDriveItem>): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const target = all.find((item) => item.id === id);
    const { token, accountEmail } = this.resolveDriveTokenForItem(target);
    if (
      token &&
      this.isRemoteGoogleId(id) &&
      (patch.description !== undefined || patch.folderColor !== undefined)
    ) {
      const remotePatch: { description?: string; folderColorRgb?: string } = {};
      if (patch.description !== undefined) remotePatch.description = patch.description;
      if (patch.folderColor !== undefined && target?.type === 'folder') {
        remotePatch.folderColorRgb = patch.folderColor;
      }
      if (Object.keys(remotePatch).length > 0) {
        const ok = await confirmWorkspaceAction({
          title: 'Atualizar detalhes no Google Drive?',
          description: `As alterações em "${target?.name || id}" serão salvas no Google Drive (${accountEmail || 'sua conta'}).`,
          confirmLabel: 'Salvar no Drive',
        });
        if (!ok) return false;
        await updateDriveFileMetadataRemote(token, id, remotePatch);
      }
    }
    if (patch.offlineAvailable !== undefined && target) {
      if (patch.offlineAvailable) {
        const fetched = await this.getFileContent(id);
        if (fetched.success && fetched.data) {
          await saveOfflineFile({
            id,
            name: target.name,
            mimeType: target.mimeType || 'text/plain',
            content: fetched.data,
          });
        }
      } else {
        await removeOfflineFile(id);
      }
    }
    const next = all.map((item) => (item.id === id ? { ...item, ...patch } : item));
    this.writeStore('workspace_drive_items_v2', next);
    return Promise.resolve(true);
  }
  async setDriveGeneralAccess(
    fileId: string,
    generalAccess: 'restricted' | 'anyone_with_link',
    generalRole: 'viewer' | 'commenter' | 'editor' = 'viewer',
  ): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const target = all.find((i) => i.id === fileId);
    const { token, accountEmail } = this.resolveDriveTokenForItem(target);
    if (token && this.isRemoteGoogleId(fileId)) {
      const ok = await confirmWorkspaceAction({
        title:
          generalAccess === 'anyone_with_link'
            ? 'Liberar acesso por link no Google Drive?'
            : 'Restringir acesso no Google Drive?',
        description:
          generalAccess === 'anyone_with_link'
            ? `Qualquer pessoa com o link poderá acessar "${target?.name || fileId}" (${accountEmail || 'sua conta'}).`
            : `"${target?.name || fileId}" voltará a ser restrito às pessoas convidadas (${accountEmail || 'sua conta'}).`,
        confirmLabel: 'Confirmar no Drive',
      });
      if (!ok) return false;
      await setDriveAnyonePermissionRemote(
        token,
        fileId,
        generalAccess === 'anyone_with_link',
        generalRole,
      );
    }
    const next = all.map((item) =>
      item.id === fileId ? { ...item, generalAccess, generalRole } : item,
    );
    this.writeStore('workspace_drive_items_v2', next);
    return Promise.resolve(true);
  }
  async getDriveStorageQuota(): Promise<DriveStorageQuota | null> {
    const token = getWorkspaceAccessToken();
    if (token) {
      try {
        const quota = await fetchDriveStorageQuotaRemote(token);
        this.writeStoreLocalOnly('workspace_storage_quota_v1', quota);
        return quota;
      } catch {
        // fallback to cached
      }
    }
    return this.readStore<DriveStorageQuota | null>('workspace_storage_quota_v1', null);
  }
  async uploadFileToDrive(
    data: string,
    name: string,
    mimeType: string,
    parentId: string | null,
    accountId?: string,
  ): Promise<EnrichedDriveItem> {
    const all = await this.getAllDriveItems();
    const actor = this.cloudUser?.name || 'Você';
    const lower = (name || '').toLowerCase();
    const inferredType =
      mimeType?.includes('image') || /\.(png|jpg|jpeg|gif|webp|svg)$/.test(lower)
        ? 'image'
        : mimeType?.includes('pdf') || lower.endsWith('.pdf')
        ? 'pdf'
        : lower.endsWith('.xlsx') || lower.endsWith('.csv')
        ? 'sheet'
        : lower.endsWith('.pptx')
        ? 'slide'
        : mimeType?.startsWith('video/') || /\.(webm|mp4|mov)$/.test(lower)
        ? 'video'
        : 'doc';
    const approxBytes = Math.max(1024, Math.round((data?.length || 1024) * 0.75));
    const sizeLabel = approxBytes < 1024 * 1024 ? `${(approxBytes / 1024).toFixed(1)} KB` : `${(approxBytes / (1024 * 1024)).toFixed(1)} MB`;
    let uploaded: EnrichedDriveItem = {
      id: `up_${Date.now()}`,
      name,
      type: inferredType,
      mimeType,
      owner: 'eu',
      date: 'Enviado agora',
      modifiedIso: new Date().toISOString(),
      size: sizeLabel,
      sizeBytes: approxBytes,
      parentId: parentId || undefined,
      isStarred: false,
      thumbnail:
        inferredType === 'image' && data && isSafeRasterImageMime(mimeType)
          ? `data:${mimeType.split(';')[0].trim().toLowerCase()};base64,${data}`
          : undefined,
      versions: [{ id: `v_${Date.now()}`, date: 'Agora mesmo', author: actor, size: sizeLabel }],
      activityLog: [{ id: `act_${Date.now()}`, actor, action: `Fez upload de "${name}"`, timestamp: 'Agora' }],
    };

    const parentItem = parentId ? all.find((i) => i.id === parentId) : null;
    const resolvedUpload = this.resolveDriveTokenForItem(parentItem, accountId);
    uploaded.accountId = resolvedUpload.accountId || undefined;
    uploaded.accountEmail = resolvedUpload.accountEmail || undefined;

    if (resolvedUpload.token && data) {
      const ok = await confirmWorkspaceAction({
        title: 'Enviar arquivo para o Google Drive?',
        description: `"${name}" (${sizeLabel}) será enviado para o Google Drive (${resolvedUpload.accountEmail || 'sua conta'}).`,
        confirmLabel: 'Enviar ao Drive',
      });
      if (!ok) {
        return uploaded;
      }
      const remote = await uploadDriveFileMultipartRemote(resolvedUpload.token, {
        name,
        mimeType: mimeType || 'application/octet-stream',
        base64Data: data,
        parentId: parentId && this.isRemoteGoogleId(parentId) ? parentId : null,
      });
      uploaded = {
        ...uploaded,
        ...remote,
        accountId: resolvedUpload.accountId || undefined,
        accountEmail: resolvedUpload.accountEmail || undefined,
        thumbnail: uploaded.thumbnail,
      };
    }

    this.writeStore('workspace_drive_items_v2', [uploaded, ...all]);
    const isTextLike =
      mimeType?.startsWith('text/') ||
      mimeType?.includes('json') ||
      /\.(txt|md|csv|json|html|xml)$/i.test(lower);
    if (isTextLike && data && data.length <= 270000) {
      try {
        const binary = atob(data);
        const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
        const decoded = new TextDecoder('utf-8').decode(bytes);
        this.writeStore(`workspace_doc_content_${uploaded.id}`, decoded);
      } catch {
        /* ignore non-utf8 */
      }
    }
    return Promise.resolve(uploaded);
  }

  async getDriveComments(fileId: string, accountId?: string): Promise<DriveCommentItem[]> {
    const all = await this.getAllDriveItems();
    const target = all.find((i) => i.id === fileId);
    const { token } = this.resolveDriveTokenForItem(target, accountId);
    if (!token || !this.isRemoteGoogleId(fileId)) {
      return [];
    }
    try {
      return await fetchDriveCommentsRemote(token, fileId);
    } catch {
      return [];
    }
  }

  async addDriveComment(fileId: string, content: string, accountId?: string): Promise<DriveCommentItem | null> {
    const clean = (content || '').trim();
    if (!clean) return null;
    const all = await this.getAllDriveItems();
    const target = all.find((i) => i.id === fileId);
    const { token } = this.resolveDriveTokenForItem(target, accountId);
    if (!token || !this.isRemoteGoogleId(fileId)) {
      return null;
    }
    return await createDriveCommentRemote(token, fileId, clean);
  }

  async downloadDriveFile(
    item: EnrichedDriveItem,
  ): Promise<{ success: boolean; blob?: Blob; filename: string; message?: string }> {
    const exportTarget = getGoogleWorkspaceExportTarget(item.mimeType || item.type);
    const baseName = item.name || 'arquivo';
    const filename =
      exportTarget && !baseName.toLowerCase().endsWith(exportTarget.extension)
        ? `${baseName}${exportTarget.extension}`
        : baseName;

    const { token } = this.resolveDriveTokenForItem(item);
    if (token && this.isRemoteGoogleId(item.id)) {
      const blob = await downloadDriveFileBlobRemote(token, item.id, {
        exportMimeType: exportTarget?.mimeType,
      });
      return { success: true, blob, filename };
    }

    const content = await this.getFileContent(item.id);
    if (content.success && content.data !== undefined) {
      const blob = new Blob([content.data], { type: content.mimeType || 'text/plain;charset=utf-8' });
      return { success: true, blob, filename };
    }
    return { success: false, filename, message: 'Conteúdo indisponível offline.' };
  }
  async getFileContent(id: string): Promise<FileContentResponse> {
    const runner = this.getGasRunner();
    if (runner) {
      return new Promise((resolve, reject) =>
        runner
          .withSuccessHandler((res: string) => resolve(JSON.parse(res) as FileContentResponse))
          .withFailureHandler(reject)
          .getFileContent(id),
      );
    }
    const items = await this.getAllDriveItems();
    const target = items.find((i) => i.id === id);
    const { token } = this.resolveDriveTokenForItem(target);
    if (token && this.isRemoteGoogleId(id)) {
      try {
        if (target?.mimeType === 'application/vnd.google-apps.document') {
          const html = await fetchGoogleDocHtmlRemote(token, id);
          if (target.offlineAvailable) {
            void saveOfflineFile({ id, name: target.name, mimeType: target.mimeType, content: html });
          }
          return { success: true, data: html, mimeType: target.mimeType, name: target.name };
        }
        if (target?.mimeType === 'application/vnd.google-apps.spreadsheet') {
          const sheetData = await fetchGoogleSheetGridRemote(token, id);
          const payload = JSON.stringify(sheetData);
          if (target.offlineAvailable) {
            void saveOfflineFile({ id, name: target.name, mimeType: target.mimeType, content: payload });
          }
          return {
            success: true,
            data: payload,
            mimeType: target.mimeType,
            name: target.name,
          };
        }
        if (target?.mimeType === 'application/vnd.google-apps.presentation') {
          const slides = await fetchGoogleSlidesRemote(token, id);
          const payload = JSON.stringify(slides);
          if (target.offlineAvailable) {
            void saveOfflineFile({ id, name: target.name, mimeType: target.mimeType, content: payload });
          }
          return {
            success: true,
            data: payload,
            mimeType: target.mimeType,
            name: target.name,
          };
        }
      } catch {
        /* fallback to real offline cache if offline */
      }
    }
    const offline = await getOfflineFile(id);
    if (offline?.content) {
      return { success: true, data: offline.content, mimeType: offline.mimeType, name: offline.name };
    }
    const saved = this.readStore<string>(`workspace_doc_content_${id}`, '');
    return Promise.resolve({ success: Boolean(saved), data: saved });
  }
  async saveFileContent(id: string, content: string): Promise<boolean> {
    const runner = this.getGasRunner();
    if (runner) {
      return new Promise((resolve, reject) =>
        runner
          .withSuccessHandler((res: string) => {
            try {
              resolve(Boolean((JSON.parse(res) as { success?: boolean }).success));
            } catch (err) {
              reject(err);
            }
          })
          .withFailureHandler(reject)
          .saveFileContent(id, content),
      );
    }
    // Autosave persists strictly to local isolated storage so typing never spams remote confirmation dialogs.
    // Explicit remote writes go through syncDocToGoogle / syncSheetToGoogle / syncSlidesToGoogle.
    this.writeStore(`workspace_doc_content_${id}`, content);
    return Promise.resolve(true);
  }
  async syncDocToGoogle(id: string, htmlOrBase64: string, docName?: string): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const target = all.find((i) => i.id === id);
    const { token, accountEmail } = this.resolveDriveTokenForItem(target);
    if (!token || !this.isRemoteGoogleId(id)) return false;
    const ok = await confirmWorkspaceAction({
      title: 'Salvar documento formatado no Google Docs?',
      description: `O conteúdo (com títulos, estilos e listas) de "${docName || target?.name || 'Documento'}" será gravado no Google Docs (${accountEmail || 'sua conta'}).`,
      confirmLabel: 'Salvar no Docs',
    });
    if (!ok) return false;
    await updateGoogleDocRichRemote(token, id, htmlOrBase64);
    return true;
  }
  async syncSheetToGoogle(
    id: string,
    sheetName: string,
    cells: Record<string, { raw?: string } | string>,
    docName?: string,
  ): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const target = all.find((i) => i.id === id);
    const { token, accountEmail } = this.resolveDriveTokenForItem(target);
    if (!token || !this.isRemoteGoogleId(id)) return false;
    const ok = await confirmWorkspaceAction({
      title: 'Salvar planilha no Google Sheets?',
      description: `As células da aba "${sheetName}" de "${docName || target?.name || 'Planilha'}" serão gravadas no Google Sheets (${accountEmail || 'sua conta'}).`,
      confirmLabel: 'Salvar no Sheets',
    });
    if (!ok) return false;
    const matrix = extractMatrixFromSheetCells(cells);
    await updateGoogleSheetValuesRemote(token, id, sheetName || 'Sheet1', matrix);
    return true;
  }
  async syncSpreadsheetTabsToGoogle(
    id: string,
    tabs: SheetTabSyncPayload[],
    docName?: string,
  ): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const target = all.find((i) => i.id === id);
    const { token, accountEmail } = this.resolveDriveTokenForItem(target);
    if (!token || !this.isRemoteGoogleId(id) || tabs.length === 0) return false;
    const ok = await confirmWorkspaceAction({
      title: 'Salvar todas as abas no Google Sheets?',
      description: `${
        tabs.length === 1 ? 'A aba' : `As ${tabs.length} abas`
      } e formatações de "${docName || target?.name || 'Planilha'}" serão gravadas no Google Sheets (${accountEmail || 'sua conta'}).`,
      confirmLabel: 'Salvar no Sheets',
    });
    if (!ok) return false;
    await updateGoogleSpreadsheetMultiTabRemote(token, id, tabs);
    return true;
  }
  async syncSlidesToGoogle(id: string, slides: Slide[], deckName?: string): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const target = all.find((i) => i.id === id);
    const { token, accountEmail } = this.resolveDriveTokenForItem(target);
    if (!token || !this.isRemoteGoogleId(id)) return false;
    const ok = await confirmWorkspaceAction({
      title: 'Salvar apresentação no Google Slides?',
      description: `${
        slides.length === 1 ? 'O slide' : `Os ${slides.length} slides`
      } (incluindo fundos, formas, cores e imagens HTTPS) de "${deckName || target?.name || 'Apresentação'}" serão gravados no Google Slides (${accountEmail || 'sua conta'}).`,
      confirmLabel: 'Salvar no Slides',
    });
    if (!ok) return false;
    await updateGoogleSlidesRemote(token, id, slides);
    return true;
  }
  async moveDriveItem(itemId: string, targetFolderId: string | null): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const targetItem = all.find((i) => i.id === itemId);
    if (!targetItem) return Promise.resolve(false);
    if (targetItem.type === 'folder' && isDescendantFolder(all, itemId, targetFolderId)) {
      return Promise.resolve(false);
    }
    const { token, accountEmail } = this.resolveDriveTokenForItem(targetItem);
    if (token && this.isRemoteGoogleId(itemId)) {
      const targetFolder = targetFolderId ? all.find((i) => i.id === targetFolderId) : null;
      const ok = await confirmWorkspaceAction({
        title: 'Mover arquivo no Google Drive?',
        description: `"${targetItem.name}" será movido para "${targetFolder?.name || 'Meu Drive'}" (${accountEmail || 'sua conta'}).`,
        confirmLabel: 'Mover no Drive',
      });
      if (!ok) return false;
      await moveDriveFileRemote(token, itemId, targetFolderId || 'root', targetItem.parentId);
    }
    const actor = this.cloudUser?.name || 'Você';
    const next = all.map((item) =>
      item.id === itemId
        ? {
            ...item,
            parentId: targetFolderId || undefined,
            activityLog: [
              { id: `act_${Date.now()}`, actor, action: 'Moveu o arquivo de pasta', timestamp: 'Agora' },
              ...(item.activityLog || []),
            ],
          }
        : item,
    );
    this.writeStore('workspace_drive_items_v2', next);
    return Promise.resolve(true);
  }
  async getFilePermissions(fileId: string): Promise<Permission[]> {
    const allInitial = await this.getAllDriveItems();
    const initialTarget = allInitial.find((i) => i.id === fileId);
    const { token } = this.resolveDriveTokenForItem(initialTarget);
    if (token && this.isRemoteGoogleId(fileId)) {
      try {
        const remotePerms = await fetchDrivePermissionsRemote(token, fileId);
        const anyonePerm = remotePerms.find((p) => p.email === 'anyone@link');
        const peoplePerms = remotePerms.filter((p) => p.email !== 'anyone@link' && p.role !== 'owner');
        const generalAccess: 'restricted' | 'anyone_with_link' = anyonePerm ? 'anyone_with_link' : 'restricted';
        const generalRole: 'viewer' | 'commenter' | 'editor' =
          anyonePerm?.role === 'editor' ? 'editor' : 'viewer';
        const all = await this.getAllDriveItems();
        this.writeStoreLocalOnly(
          'workspace_drive_items_v2',
          all.map((i) =>
            i.id === fileId
              ? { ...i, sharedWith: peoplePerms, generalAccess, generalRole }
              : i,
          ),
        );
        return peoplePerms;
      } catch {
        // fallback to cached
      }
    }
    const all = await this.getAllDriveItems();
    const item = all.find((i) => i.id === fileId);
    return Promise.resolve(item?.sharedWith || []);
  }
  async addDrivePermission(
    fileId: string,
    email: string,
    role: 'owner' | 'editor' | 'viewer' = 'editor',
  ): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const targetFile = all.find((i) => i.id === fileId);
    let permId = `perm_${Date.now()}`;
    const { token, accountEmail } = this.resolveDriveTokenForItem(targetFile);
    if (token && this.isRemoteGoogleId(fileId)) {
      const ok = await confirmWorkspaceAction({
        title: 'Compartilhar arquivo no Google Drive?',
        description: `Conceder acesso de ${role === 'editor' ? 'Editor' : 'Leitor'} para ${email} em "${targetFile?.name || fileId}" (${accountEmail || 'sua conta'})?`,
        confirmLabel: 'Compartilhar',
      });
      if (!ok) return false;
      const created = await createDrivePermissionRemote(token, fileId, email, role);
      permId = created.id || permId;
    }
    const nameGuess = email.split('@')[0].replace(/[._]/g, ' ');
    const actor = this.cloudUser?.name || 'Você';
    const next = all.map((item) => {
      if (item.id !== fileId) return item;
      const existing: Permission[] = item.sharedWith || [];
      const filtered = existing.filter((p) => p.email.toLowerCase() !== email.toLowerCase());
      return {
        ...item,
        sharedWith: [...filtered, { id: permId, name: nameGuess, email, role }],
        activityLog: [
          { id: `act_${Date.now()}`, actor, action: `Compartilhou com ${email} (${role})`, timestamp: 'Agora' },
          ...(item.activityLog || []),
        ],
      };
    });
    this.writeStore('workspace_drive_items_v2', next);
    await this.logAudit(
      'DRIVE_PERMISSION_UPDATED',
      `Permissão (${role}) em "${targetFile?.name || fileId}" atribuída para ${email}.`,
    );
    return Promise.resolve(true);
  }
  async removeDrivePermission(fileId: string, email: string): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const targetFile = all.find((i) => i.id === fileId);
    const targetPerm = (targetFile?.sharedWith || []).find((p) => p.email.toLowerCase() === email.toLowerCase());
    const { token, accountEmail } = this.resolveDriveTokenForItem(targetFile);
    if (token && this.isRemoteGoogleId(fileId) && targetPerm?.id && !targetPerm.id.startsWith('perm_')) {
      const ok = await confirmWorkspaceAction({
        title: 'Revogar acesso no Google Drive?',
        description: `Remover o acesso de ${email} ao arquivo "${targetFile?.name || fileId}" (${accountEmail || 'sua conta'})?`,
        confirmLabel: 'Revogar acesso',
        danger: true,
      });
      if (!ok) return false;
      await deleteDrivePermissionRemote(token, fileId, targetPerm.id);
    }
    const next = all.map((item) => {
      if (item.id !== fileId) return item;
      return {
        ...item,
        sharedWith: (item.sharedWith || []).filter((p: Permission) => p.email.toLowerCase() !== email.toLowerCase()),
      };
    });
    this.writeStore('workspace_drive_items_v2', next);
    await this.logAudit(
      'DRIVE_PERMISSION_REVOKED',
      `Acesso de ${email} ao arquivo "${targetFile?.name || fileId}" foi revogado.`,
      'BLOCKED',
    );
    return Promise.resolve(true);
  }
  async getDriveShareLink(fileId: string): Promise<string> {
    const all = await this.getAllDriveItems();
    const item = all.find((i) => i.id === fileId);
    if (item?.webViewLink && /^https?:\/\//i.test(item.webViewLink)) {
      return item.webViewLink;
    }
    if (this.isRemoteGoogleId(fileId)) {
      return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`;
    }
    return `https://drive.google.com/drive/my-drive`;
  }
  async getFileVersions(fileId: string): Promise<FileVersion[]> {
    const all = await this.getAllDriveItems();
    const item = all.find((i) => i.id === fileId);
    const { token } = this.resolveDriveTokenForItem(item);
    if (token && this.isRemoteGoogleId(fileId)) {
      try {
        const revisions = await fetchDriveRevisionsRemote(token, fileId);
        if (revisions.length > 0) return revisions;
      } catch {
        // fallback to cached versions
      }
    }
    return Promise.resolve(
      item?.versions || [
        {
          id: 'v1',
          date: item?.date || 'Hoje',
          author: item?.owner === 'eu' ? this.cloudUser?.name || 'Você' : item?.owner || 'Você',
          size: item?.size || '—',
        },
      ],
    );
  }

  // --- TASKS (Unified Multi-Account) ---
  async syncTasksNow(): Promise<{ lists: TaskList[]; tasks: TaskItem[]; syncedRemote: boolean }> {
    const connectedTokens = getAllConnectedGoogleTokens();
    const fallbackToken = connectedTokens[0]?.token || getWorkspaceAccessToken();
    if (!fallbackToken) {
      const [lists, tasks] = await Promise.all([this.getTaskLists(), this.getTasks('all')]);
      return { lists, tasks, syncedRemote: false };
    }

    const entries =
      connectedTokens.length > 0
        ? connectedTokens
        : [{ accountId: normalizeAccountId(this.cloudUser?.email || 'primary'), email: this.cloudUser?.email || '', token: fallbackToken }];

    const useNamespaces = entries.length > 1;
    const perAccount = await Promise.allSettled(
      entries.map(async (entry) => {
        const res = await fetchTasksAndListsRemote(entry.token);
        const lists: TaskList[] = (res.lists.length > 0 ? res.lists : [{ id: 'default', title: 'Minhas Tarefas' }]).map(
          (lst) => ({
            ...lst,
            id: useNamespaces ? `${entry.accountId}::${lst.id}` : lst.id,
            accountId: entry.accountId,
            accountEmail: entry.email,
          }),
        );
        const tasks: TaskItem[] = res.tasks.map((t) => ({
          ...t,
          listId: useNamespaces ? `${entry.accountId}::${t.listId || 'default'}` : t.listId || 'default',
          accountId: entry.accountId,
          accountEmail: entry.email,
          subtasks: (t.subtasks || []).map((s) => ({
            ...s,
            listId: useNamespaces ? `${entry.accountId}::${s.listId || t.listId || 'default'}` : s.listId || t.listId || 'default',
            accountId: entry.accountId,
            accountEmail: entry.email,
          })),
        }));
        return { lists, tasks };
      }),
    );

    const allLists: TaskList[] = [];
    const allTasks: TaskItem[] = [];
    let anySynced = false;
    for (const settled of perAccount) {
      if (settled.status !== 'fulfilled') continue;
      anySynced = true;
      allLists.push(...settled.value.lists);
      allTasks.push(...settled.value.tasks);
    }

    if (anySynced) {
      const finalLists = allLists.length > 0 ? allLists : [{ id: 'default', title: 'Minhas Tarefas' }];
      this.writeStoreLocalOnly('workspace_task_lists_v2', finalLists);
      this.writeStoreLocalOnly('workspace_tasks_v2', allTasks);
      return { lists: finalLists, tasks: allTasks, syncedRemote: true };
    }

    const [lists, tasks] = await Promise.all([this.getTaskLists(), this.getTasks('all')]);
    return { lists, tasks, syncedRemote: false };
  }
  async getTaskLists(): Promise<TaskList[]> {
    if (this.hasStoreKey('workspace_task_lists_v2')) {
      const saved = this.readStore<TaskList[]>('workspace_task_lists_v2', []);
      if (saved.length > 0) return Promise.resolve(saved);
    }
    return Promise.resolve([{ id: 'default', title: 'Minhas Tarefas' }]);
  }
  async saveTaskLists(lists: TaskList[]): Promise<boolean> {
    this.writeStore('workspace_task_lists_v2', lists);
    return Promise.resolve(true);
  }
  async getTasks(listId?: string): Promise<TaskItem[]> {
    const all = this.readStore<TaskItem[]>('workspace_tasks_v2', []);
    if (!listId || listId === 'all' || listId === '@all') return Promise.resolve(all);
    if (listId === 'starred') return Promise.resolve(all.filter((t) => t.starred));
    const targetId = listId === '@default' ? 'default' : listId;
    return Promise.resolve(all.filter((t) => (t.listId || 'default') === targetId));
  }
  async saveAllTasks(tasks: TaskItem[]): Promise<boolean> {
    this.writeStore('workspace_tasks_v2', tasks);
    return Promise.resolve(true);
  }
  async createTaskList(title: string, accountId?: string): Promise<TaskList | null> {
    const lists = await this.getTaskLists();
    const resolved = this.resolveTaskToken(accountId);
    const useNamespace = getAllConnectedGoogleTokens().length > 1 && Boolean(resolved.accountId);
    let newList: TaskList = {
      id: `list_${Date.now()}`,
      title: title.trim(),
      accountId: resolved.accountId || undefined,
      accountEmail: resolved.accountEmail || undefined,
    };
    if (resolved.token) {
      const ok = await confirmWorkspaceAction({
        title: 'Criar lista no Google Tarefas?',
        description: `A lista "${title.trim()}" será criada no Google Tasks (${resolved.accountEmail || 'sua conta'}).`,
        confirmLabel: 'Criar lista',
      });
      if (!ok) return null;
      const remoteList = await createTaskListRemote(resolved.token, title.trim());
      newList = {
        ...remoteList,
        id: useNamespace && resolved.accountId ? `${resolved.accountId}::${remoteList.id}` : remoteList.id,
        accountId: resolved.accountId || undefined,
        accountEmail: resolved.accountEmail || undefined,
      };
    }
    const updated = [...lists, newList];
    this.writeStore('workspace_task_lists_v2', updated);
    return Promise.resolve(newList);
  }
  async renameTaskList(id: string, title: string): Promise<boolean> {
    const lists = await this.getTaskLists();
    const target = lists.find((l) => l.id === id);
    const resolved = this.resolveTaskToken(target?.accountId, id);
    if (resolved.token && resolved.remoteListId !== '@default' && !resolved.remoteListId.startsWith('list_')) {
      const ok = await confirmWorkspaceAction({
        title: 'Renomear lista no Google Tarefas?',
        description: `A lista será renomeada para "${title.trim()}" (${resolved.accountEmail || 'sua conta'}).`,
        confirmLabel: 'Renomear',
      });
      if (!ok) return false;
      await renameTaskListRemote(resolved.token, resolved.remoteListId, title.trim());
    }
    const updated = lists.map((l) => (l.id === id ? { ...l, title: title.trim() } : l));
    this.writeStore('workspace_task_lists_v2', updated);
    return Promise.resolve(true);
  }
  async deleteTaskList(id: string): Promise<boolean> {
    if (id === 'default') return Promise.resolve(false);
    const lists = await this.getTaskLists();
    const target = lists.find((l) => l.id === id);
    const resolved = this.resolveTaskToken(target?.accountId, id);
    if (resolved.token && resolved.remoteListId !== '@default' && !resolved.remoteListId.startsWith('list_')) {
      const ok = await confirmWorkspaceAction({
        title: 'Excluir lista no Google Tarefas?',
        description: `A lista "${target?.title || id}" e suas tarefas serão removidas (${resolved.accountEmail || 'sua conta'}).`,
        confirmLabel: 'Excluir lista',
        danger: true,
      });
      if (!ok) return false;
      await deleteTaskListRemote(resolved.token, resolved.remoteListId);
    }
    this.writeStore(
      'workspace_task_lists_v2',
      lists.filter((l) => l.id !== id),
    );
    const allTasks = await this.getTasks('all');
    this.writeStore(
      'workspace_tasks_v2',
      allTasks.filter((t) => t.listId !== id),
    );
    return Promise.resolve(true);
  }
  async createTask(
    title: string,
    details?: string,
    listId?: string,
    due?: string,
    parent?: string,
    extra?: Partial<TaskItem>,
  ): Promise<{ success: boolean; task: TaskItem }> {
    const [all, lists] = await Promise.all([this.getTasks('all'), this.getTaskLists()]);
    const defaultList = lists[0]?.id || 'default';
    const resolvedListId = !listId || listId === '@default' || listId === 'all' ? defaultList : listId;
    const ownerList = lists.find((l) => l.id === resolvedListId);
    const resolved = this.resolveTaskToken(extra?.accountId || ownerList?.accountId, resolvedListId);
    let newTask: TaskItem = {
      id: `tk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      title,
      details: details || '',
      completed: false,
      starred: extra?.starred || false,
      date: due,
      time: extra?.time,
      recurrence: extra?.recurrence || 'none',
      linkedSource: extra?.linkedSource,
      listId: resolvedListId,
      accountId: resolved.accountId || undefined,
      accountEmail: resolved.accountEmail || undefined,
      parent,
      subtasks: extra?.subtasks || [],
    };
    if (resolved.token) {
      const ok = await confirmWorkspaceAction({
        title: parent ? 'Criar subtarefa no Google Tarefas?' : 'Criar tarefa no Google Tarefas?',
        description: `A tarefa "${title}" será adicionada ao Google Tasks (${resolved.accountEmail || 'sua conta'}).`,
        confirmLabel: 'Criar tarefa',
      });
      if (!ok) return { success: false, task: newTask };
      const remoteParent = parent && !parent.startsWith('tk_') ? parent : undefined;
      const remoteTask = await createTaskRemote(resolved.token, resolved.remoteListId, {
        title,
        details,
        date: due,
        parent: remoteParent,
      });
      newTask = {
        ...newTask,
        ...remoteTask,
        listId: resolvedListId,
        accountId: resolved.accountId || undefined,
        accountEmail: resolved.accountEmail || undefined,
      };
    }
    if (parent) {
      const updated = all.map((t) =>
        t.id === parent ? { ...t, subtasks: [...(t.subtasks || []), newTask] } : t,
      );
      this.writeStore('workspace_tasks_v2', updated);
    } else {
      this.writeStore('workspace_tasks_v2', [newTask, ...all]);
    }
    return Promise.resolve({ success: true, task: newTask });
  }
  async toggleTask(id: string | number, _listId?: string): Promise<boolean> {
    const all = await this.getTasks('all');
    const target = all.find((t) => t.id === id);
    const resolved = this.resolveTaskToken(target?.accountId, target?.listId || _listId);
    if (resolved.token && target && !String(target.id).startsWith('tk_')) {
      const ok = await confirmWorkspaceAction({
        title: 'Atualizar status no Google Tarefas?',
        description: `Marcar "${target.title}" como ${target.completed ? 'pendente' : 'concluída'} (${resolved.accountEmail || 'sua conta'})?`,
        confirmLabel: 'Atualizar tarefa',
      });
      if (!ok) return false;
      await updateTaskRemote(resolved.token, resolved.remoteListId, String(target.id), { completed: !target.completed });
    }
    const updated = all.map((t) => {
      if (t.id !== id) return t;
      const nextCompleted = !t.completed;
      return {
        ...t,
        completed: nextCompleted,
        completedAt: nextCompleted ? new Date().toISOString() : undefined,
      };
    });
    this.writeStore('workspace_tasks_v2', updated);
    return Promise.resolve(true);
  }
  async updateTask(task: Partial<TaskItem>): Promise<boolean> {
    const all = await this.getTasks('all');
    const existing = all.find((t) => t.id === task.id);
    const resolved = this.resolveTaskToken(task.accountId || existing?.accountId, task.listId || existing?.listId);
    if (resolved.token && task.id && !String(task.id).startsWith('tk_')) {
      const ok = await confirmWorkspaceAction({
        title: 'Salvar alterações no Google Tarefas?',
        description: `Atualizar "${task.title || existing?.title || 'tarefa'}" (${resolved.accountEmail || 'sua conta'})?`,
        confirmLabel: 'Salvar alteração',
      });
      if (!ok) return false;
      await updateTaskRemote(resolved.token, resolved.remoteListId, String(task.id), {
        title: task.title,
        details: task.details,
        completed: task.completed,
        date: task.date,
      });
    }
    const updated = all.map((t) => (t.id === task.id ? { ...t, ...task } : t));
    this.writeStore('workspace_tasks_v2', updated);
    return Promise.resolve(true);
  }
  async deleteTask(id: string | number, _listId?: string): Promise<boolean> {
    const all = await this.getTasks('all');
    const target = all.find((t) => t.id === id);
    const resolved = this.resolveTaskToken(target?.accountId, target?.listId || _listId);
    if (resolved.token && target && !String(target.id).startsWith('tk_')) {
      const ok = await confirmWorkspaceAction({
        title: 'Excluir tarefa do Google Tarefas?',
        description: `A tarefa "${target.title}" será excluída permanentemente (${resolved.accountEmail || 'sua conta'}).`,
        confirmLabel: 'Excluir tarefa',
        danger: true,
      });
      if (!ok) return false;
      await deleteTaskRemote(resolved.token, resolved.remoteListId, String(target.id));
    }
    const updated = all
      .filter((t) => t.id !== id)
      .map((t) => ({
        ...t,
        subtasks: (t.subtasks || []).filter((s) => s.id !== id),
      }));
    this.writeStore('workspace_tasks_v2', updated);
    return Promise.resolve(true);
  }

  // --- KEEP ---
  async getNotes(): Promise<NoteItem[]> {
    return Promise.resolve(this.readStore<NoteItem[]>('workspace_notes_v2', []));
  }
  async saveAllNotes(notes: NoteItem[]): Promise<boolean> {
    this.writeStore('workspace_notes_v2', notes);
    return Promise.resolve(true);
  }
  async getKeepLabels(): Promise<string[]> {
    return Promise.resolve(this.readStore<string[]>('workspace_keep_labels_v2', []));
  }
  async saveKeepLabels(labels: string[]): Promise<boolean> {
    this.writeStore('workspace_keep_labels_v2', labels);
    return Promise.resolve(true);
  }
  async addNote(note: NoteItem): Promise<boolean> {
    const all = await this.getNotes();
    const exists = all.some((n) => n.id === note.id);
    const updated = exists ? all.map((n) => (n.id === note.id ? note : n)) : [note, ...all];
    this.writeStore('workspace_notes_v2', updated);
    return Promise.resolve(true);
  }
  async updateNote(note: Partial<NoteItem>): Promise<boolean> {
    const all = await this.getNotes();
    const updated = all.map((n) => (n.id === note.id ? { ...n, ...note } : n));
    this.writeStore('workspace_notes_v2', updated);
    return Promise.resolve(true);
  }
  async deleteNote(id: number | string): Promise<boolean> {
    const all = await this.getNotes();
    const updated = all.filter((n) => String(n.id) !== String(id));
    this.writeStore('workspace_notes_v2', updated);
    return Promise.resolve(true);
  }
  async copyNoteToDoc(note: NoteItem): Promise<{ success: boolean; doc: EnrichedDriveItem }> {
    const checklistHtml =
      note.checklist && note.checklist.length > 0
        ? `<ul>${note.checklist
            .map((c) => `<li>${c.checked ? '☑' : '☐'} ${escapeHtml(c.text)}</li>`)
            .join('')}</ul>`
        : '';
    const docTitle = `${note.title || 'Nota do Google Keep'} — Documento`;
    const newDoc = await this.createDriveDocument('doc', docTitle);
    const htmlContent = `<h1>${escapeHtml(note.title || 'Nota do Google Keep')}</h1><p>${escapeHtml(note.content || '').replace(/\n/g, '<br/>')}</p>${checklistHtml}`;
    this.writeStore(`workspace_doc_content_${newDoc.id}`, htmlContent);
    return Promise.resolve({ success: true, doc: newDoc });
  }
  async uploadKeepImage(
    base64: string,
    mime: string,
  ): Promise<{ success: boolean; id?: string; url?: string }> {
    const candidateUrl = base64.startsWith('data:')
      ? base64
      : isSafeRasterImageMime(mime || 'image/png')
      ? `data:${(mime || 'image/png').split(';')[0].trim().toLowerCase()};base64,${base64}`
      : '';
    if (!candidateUrl || !isSafeImageUrl(candidateUrl)) {
      return Promise.resolve({ success: false });
    }
    return Promise.resolve({
      success: true,
      id: `img_${Date.now()}`,
      url: candidateUrl,
    });
  }

  // --- SEGURANÇA & AUDITORIA ---
  private hasStoreKey(key: string): boolean {
    if (this.storeCache.has(key)) return true;
    try {
      return localStorage.getItem(key) !== null;
    } catch {
      return false;
    }
  }
  private readStore<T>(key: string, fallback: T): T {
    if (this.storeCache.has(key)) {
      return this.storeCache.get(key) as T;
    }
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as T;
      this.storeCache.set(key, parsed);
      return parsed;
    } catch {
      return fallback;
    }
  }
  private writeStoreLocalOnly<T>(key: string, value: T): void {
    this.storeCache.set(key, value);
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Recover gracefully from QuotaExceededError when email bodies bloat localStorage
      if (key === 'workspace_emails_v2' && Array.isArray(value)) {
        const compacted = compactEmailsForLocalStorage(value as unknown as EmailItem[], {
          keepRecentBodies: 12,
          maxEmails: 160,
        });
        try {
          localStorage.setItem(key, JSON.stringify(compacted));
          for (const accId of this.gmailDiagnostics.keys()) {
            this.recordGmailDiagnostic(accId, { cacheCompacted: true });
          }
        } catch {
          try {
            const ultraCompact = compactEmailsForLocalStorage(value as unknown as EmailItem[], {
              keepRecentBodies: 0,
              maxEmails: 80,
            });
            localStorage.setItem(key, JSON.stringify(ultraCompact));
          } catch {
            /* storage indisponível */
          }
        }
      }
    }
  }
  private writeStore<T>(key: string, value: T): void {
    this.writeStoreLocalOnly(key, value);
    if (this.cloudUser?.uid && CLOUD_SYNC_STORE_KEYS.has(key)) {
      void persistWorkspaceStore(this.cloudUser.uid, key, value);
    }
  }
  persistCloudPreference(key: string, value: unknown): void {
    this.writeStore(key, value);
  }
  async getAuditLogs(): Promise<AuditLog[]> {
    const logs = this.readStore<AuditLog[]>('workspace_audit_logs', []);
    return Promise.resolve(
      [...logs].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()),
    );
  }
  async logAudit(action: string, details: string, status: LogStatus = 'SUCCESS'): Promise<AuditLog> {
    const logs = await this.getAuditLogs();
    const entry: AuditLog = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      action,
      details,
      status,
      timestamp: new Date().toISOString(),
      ipAddress: 'Local',
      device: typeof navigator !== 'undefined' ? navigator.userAgent : 'Desconhecido',
    };
    this.writeStore('workspace_audit_logs', [entry, ...logs].slice(0, 200));
    return Promise.resolve(entry);
  }
  async getSecurityState(): Promise<SecurityState> {
    const stored = this.readStore<{ mfaEnabled?: boolean; mfaSecret?: string }>('workspace_security', {
      mfaEnabled: false,
    });
    // Scrub any legacy plaintext mfaSecret previously persisted in localStorage
    if (stored.mfaSecret) {
      this.writeStore('workspace_security', { mfaEnabled: Boolean(stored.mfaEnabled) });
    }
    return Promise.resolve({
      mfaEnabled: Boolean(stored.mfaEnabled),
      mfaSecret: this.mfaSecretInMemory,
    });
  }
  generateMfaSecret(): string {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const bytes = new Uint8Array(16);
    if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
      throw new Error('Gerador criptográfico seguro indisponível neste ambiente.');
    }
    crypto.getRandomValues(bytes);
    let secret = '';
    for (let i = 0; i < bytes.length; i++) secret += alphabet[bytes[i] % alphabet.length];
    return secret;
  }
  async setMfaEnabled(enabled: boolean, secret?: string): Promise<SecurityState> {
    this.mfaSecretInMemory = enabled ? secret || this.generateMfaSecret() : '';
    // Persist only the boolean flag; never persist the TOTP secret in localStorage.
    this.writeStore('workspace_security', { mfaEnabled: enabled });
    await this.logAudit(
      enabled ? 'MFA_ENABLED' : 'MFA_DISABLED',
      enabled
        ? 'Autenticação de dois fatores (TOTP) ativada para a conta.'
        : 'Autenticação de dois fatores desativada a pedido do usuário.',
    );
    return Promise.resolve({
      mfaEnabled: enabled,
      mfaSecret: this.mfaSecretInMemory,
    });
  }

  // --- PERMISSÕES DE COMPARTILHAMENTO ---
  private resolvePermissionOwnerEmail(email: string): string {
    return (email || '').trim().toLowerCase() || 'visitante@workspace.local';
  }

  async getPermissions(
    currentUserEmail: string,
  ): Promise<{ sharedByMe: SharedPermission[]; sharedWithMe: SharedPermission[] }> {
    const all = this.readStore<SharedPermission[]>('workspace_permissions', []);
    const normalized = this.resolvePermissionOwnerEmail(currentUserEmail);
    return Promise.resolve({
      sharedByMe: all.filter(
        (p) => this.resolvePermissionOwnerEmail(p.ownerEmail) === normalized && p.status === 'ACTIVE',
      ),
      sharedWithMe: all.filter(
        (p) => (p.collaboratorEmail || '').trim().toLowerCase() === normalized && p.status === 'ACTIVE',
      ),
    });
  }
  async createPermission(
    ownerEmail: string,
    collaboratorEmail: string,
    resourceType: ResourceType,
    accessLevel: AccessLevel,
    expiresAt?: string,
  ): Promise<SharedPermission> {
    const all = this.readStore<SharedPermission[]>('workspace_permissions', []);
    const resolvedOwner = this.resolvePermissionOwnerEmail(ownerEmail);
    const perm: SharedPermission = {
      id: `perm_${Date.now()}`,
      ownerEmail: resolvedOwner,
      collaboratorEmail,
      resourceType,
      accessLevel,
      status: 'ACTIVE',
      createdAt: new Date().toISOString(),
      expiresAt: expiresAt || undefined,
    };
    this.writeStore('workspace_permissions', [perm, ...all]);
    this.writeStore('workspace_permissions_initialized', true);
    await this.logAudit(
      'PERMISSION_GRANTED',
      `Compartilhamento (${resourceType}/${accessLevel}) concedido para ${collaboratorEmail}.`,
    );
    return Promise.resolve(perm);
  }
  async updatePermission(id: string, accessLevel: AccessLevel): Promise<boolean> {
    const all = this.readStore<SharedPermission[]>('workspace_permissions', []);
    const perm = all.find((p) => p.id === id);
    if (!perm) return Promise.resolve(false);
    perm.accessLevel = accessLevel;
    this.writeStore('workspace_permissions', all);
    await this.logAudit(
      'PERMISSION_UPDATED',
      `Nível de acesso de ${perm.collaboratorEmail} alterado para ${accessLevel.toUpperCase()}.`,
    );
    return Promise.resolve(true);
  }
  async revokePermission(id: string): Promise<boolean> {
    const all = this.readStore<SharedPermission[]>('workspace_permissions', []);
    const perm = all.find((p) => p.id === id);
    if (!perm) return Promise.resolve(false);
    perm.status = 'REVOKED';
    this.writeStore('workspace_permissions', all);
    await this.logAudit(
      'PERMISSION_REVOKED',
      `Todos os acessos de ${perm.collaboratorEmail} foram revogados.`,
      'BLOCKED',
    );
    return Promise.resolve(true);
  }

  // ============================================================================
  // GOOGLE FORMS
  // ============================================================================

  async getForms(forceRemote = false): Promise<WorkspaceFormItem[]> {
    const connectedTokens = getAllConnectedGoogleTokens();
    const fallbackToken = connectedTokens[0]?.token || getWorkspaceAccessToken();
    const cached = this.readStore<WorkspaceFormItem[]>('workspace_forms_v1', []);

    if (fallbackToken && (forceRemote || cached.every((f) => f.source === 'local'))) {
      const entries =
        connectedTokens.length > 0
          ? connectedTokens
          : [{ accountId: normalizeAccountId(this.cloudUser?.email || 'primary'), email: this.cloudUser?.email || '', token: fallbackToken }];
      const settled = await Promise.allSettled(
        entries.map(async (entry) => {
          const forms = await fetchGoogleFormsListRemote(entry.token, entry.email);
          return forms.map((f) => ({
            ...f,
            accountId: entry.accountId,
            accountEmail: entry.email || f.accountEmail,
          }));
        }),
      );
      const remoteAll: WorkspaceFormItem[] = [];
      for (const res of settled) {
        if (res.status === 'fulfilled') remoteAll.push(...res.value);
      }
      if (remoteAll.length > 0) {
        const localOnly = cached.filter((f) => f.source === 'local');
        const byId = new Map<string, WorkspaceFormItem>();
        for (const item of [...remoteAll, ...localOnly]) {
          byId.set(`${item.accountId || ''}::${item.id}`, item);
        }
        const merged = Array.from(byId.values());
        this.writeStore('workspace_forms_v1', merged);
        return merged;
      }
    }

    const realOnly = cached.filter((f) => !String(f.id).startsWith('demo_'));
    if (realOnly.length !== cached.length) {
      this.writeStoreLocalOnly('workspace_forms_v1', realOnly);
    }
    return realOnly;
  }

  async createForm(title: string, description = '', accountId?: string): Promise<WorkspaceFormItem> {
    const resolved = this.resolveDriveTokenForItem(null, accountId);
    let created: WorkspaceFormItem;

    if (resolved.token) {
      try {
        const remote = await createGoogleFormRemote(resolved.token, title, description, resolved.accountEmail || this.cloudUser?.email);
        created = {
          ...remote,
          accountId: resolved.accountId || undefined,
          accountEmail: resolved.accountEmail || remote.accountEmail,
        };
      } catch {
        created = createEmptyForm(title, description);
      }
    } else {
      created = createEmptyForm(title, description);
    }

    const current = this.readStore<WorkspaceFormItem[]>('workspace_forms_v1', []).filter(
      (f) => !String(f.id).startsWith('demo_'),
    );
    const next = [created, ...current.filter((f) => f.id !== created.id)];
    this.writeStore('workspace_forms_v1', next);
    return created;
  }

  async saveForm(
    form: WorkspaceFormItem,
    options?: { syncRemote?: boolean },
  ): Promise<{ saved: WorkspaceFormItem; syncedRemote: boolean; cancelled?: boolean }> {
    const updatedLocal: WorkspaceFormItem = {
      ...form,
      updatedAt: new Date().toISOString(),
    };

    const resolved = this.resolveDriveTokenForItem({ accountId: form.accountId, accountEmail: form.accountEmail });
    if (options?.syncRemote && resolved.token && form.source === 'google') {
      const confirmed = await confirmWorkspaceAction({
        title: 'Atualizar formulário no Google Forms?',
        description: `As perguntas e informações de "${form.title}" serão atualizadas (${resolved.accountEmail || 'sua conta'}).`,
        confirmLabel: 'Atualizar no Google Forms',
        cancelLabel: 'Cancelar',
      });
      if (!confirmed) {
        return { saved: form, syncedRemote: false, cancelled: true };
      }

      const synced = await syncGoogleFormRemote(resolved.token, updatedLocal);
      const taggedSynced: WorkspaceFormItem = {
        ...synced,
        accountId: form.accountId || resolved.accountId || undefined,
        accountEmail: form.accountEmail || resolved.accountEmail || synced.accountEmail,
      };
      const current = this.readStore<WorkspaceFormItem[]>('workspace_forms_v1', []);
      const next = current.map((f) => (f.id === taggedSynced.id ? taggedSynced : f));
      this.writeStore('workspace_forms_v1', next);
      return { saved: taggedSynced, syncedRemote: true };
    }

    const current = this.readStore<WorkspaceFormItem[]>('workspace_forms_v1', []);
    const exists = current.some((f) => f.id === updatedLocal.id);
    const next = exists
      ? current.map((f) => (f.id === updatedLocal.id ? updatedLocal : f))
      : [updatedLocal, ...current];
    this.writeStore('workspace_forms_v1', next);
    return { saved: updatedLocal, syncedRemote: false };
  }

  async deleteForm(formId: string): Promise<{ deleted: boolean; cancelled?: boolean }> {
    const current = this.readStore<WorkspaceFormItem[]>('workspace_forms_v1', []);
    const target = current.find((f) => f.id === formId);
    if (!target) return { deleted: false };

    const resolved = this.resolveDriveTokenForItem({ accountId: target.accountId, accountEmail: target.accountEmail });
    const confirmed = await confirmWorkspaceAction({
      title: 'Excluir formulário?',
      description:
        target.source === 'google'
          ? `O formulário "${target.title}" será movido para a lixeira do Google Drive (${resolved.accountEmail || 'sua conta'}).`
          : `O formulário local "${target.title}" e suas respostas serão removidos.`,
      confirmLabel: 'Excluir',
      cancelLabel: 'Cancelar',
      danger: true,
    });
    if (!confirmed) return { deleted: false, cancelled: true };

    if (resolved.token && target.source === 'google') {
      try {
        await trashDriveFileRemote(resolved.token, target.id);
      } catch {
        // Ignore remote trash error if already trashed or scope missing
      }
    }

    const next = current.filter((f) => f.id !== formId);
    this.writeStore('workspace_forms_v1', next);
    return { deleted: true };
  }

  async submitFormResponse(
    formId: string,
    answers: Record<string, string | string[]>,
    respondentEmail?: string,
  ): Promise<{ form: WorkspaceFormItem; response: FormResponseItem } | null> {
    const current = this.readStore<WorkspaceFormItem[]>('workspace_forms_v1', []);
    const target = current.find((f) => f.id === formId);
    if (!target) return null;

    const response = buildFormResponse(target, answers, respondentEmail || this.cloudUser?.email);
    const updated: WorkspaceFormItem = {
      ...target,
      updatedAt: new Date().toISOString(),
      responses: [response, ...(target.responses || [])],
    };
    const next = current.map((f) => (f.id === formId ? updated : f));
    this.writeStore('workspace_forms_v1', next);
    return { form: updated, response };
  }

  async refreshFormResponses(formId: string): Promise<WorkspaceFormItem | null> {
    const current = this.readStore<WorkspaceFormItem[]>('workspace_forms_v1', []);
    const target = current.find((f) => f.id === formId);
    if (!target) return null;

    const resolved = this.resolveDriveTokenForItem({ accountId: target.accountId, accountEmail: target.accountEmail });
    if (resolved.token && target.source === 'google') {
      const responses = await fetchGoogleFormResponsesRemote(resolved.token, target.id);
      const updated: WorkspaceFormItem = {
        ...target,
        responses,
        updatedAt: new Date().toISOString(),
      };
      this.writeStore(
        'workspace_forms_v1',
        current.map((f) => (f.id === formId ? updated : f)),
      );
      return updated;
    }
    return target;
  }
}

export const bridge = new GASBridge();