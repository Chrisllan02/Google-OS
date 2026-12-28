import { escapeHtml, isSafeImageUrl, isSafeRasterImageMime } from './sanitize';
import { makeInitialsAvatar } from './avatars';
import {
  getAllConnectedGoogleTokens,
  getConnectedAccountIds,
  getConnectedAccountsWithStatus,
  getDefaultGoogleAccountId,
  getWorkspaceAccessToken,
  hydratePersistentGoogleTokens,
  needsPersistentHydration,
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
  isAccountRemoved,
  withoutRemovedAccounts,
} from './accountsStore';
import { getConnector, listConnectors } from './connectorRegistry';
import {
  deleteAccountFromNeon,
  isDeviceOnlyEmail,
  pullMailSnapshotFromNeon,
  pushMailSnapshotToNeon,
} from './neonPersistence';
import { confirmWorkspaceAction } from './workspaceConfirm';
import {
  mapPickedDocToDriveItem,
  mergePickedDriveItems,
  openGoogleDrivePicker,
} from './googlePicker';
import {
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
  downloadDriveRevisionBlobRemote,
  fetchDriveModifiedTimeRemote,
  exceedsReadWindow,
  updateDriveFileContentRemote,
  type SheetExtent,
  createGoogleMeetSpaceRemote,
  createTaskListRemote,
  createTaskRemote,
  deleteCalendarEventRemote,
  deleteChatMessageRemote,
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
  extractGridFromGoogleSheet,
  fetchCalendarEventsRemote,
  fetchCalendarListRemote,
  createCalendarRemote,
  fetchCalendarEventRemote,
  fetchCalendarInstancesRemote,
  moveCalendarEventRemote,
  parseCalendarEventFromGoogle,
  fetchChatMemberRemote,
  fetchChatMembersRemote,
  fetchChatSpaceMessagesPageRemote,
  addChatMemberRemote,
  CHAT_ATTACHMENT_MAX_BYTES,
  type ChatPersonInfo,
  type RemoteChatMessage,
  deleteChatReactionRemote,
  downloadChatDriveFileRemote,
  downloadChatMediaRemote,
  fetchGoogleUserIdRemote,
  fetchPeopleByIdRemote,
  GoogleApiQuotaError,
  GoogleChatApiError,
  isMissingScopeError,
  listOwnChatReactionsRemote,
  uploadChatAttachmentRemote,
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
  fetchDraftIdMapRemote,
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
  fetchTasksAndListsRemote,
  mapBatchEmailActionToGmailMutation,
  modifyGmailMessageLabelsRemote,
  modifyGmailThreadLabelsRemote,
  moveDriveFileRemote,
  queryCalendarFreeBusyRemote,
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
  starDriveFileRemote,
  trashDriveFileRemote,
  trashGmailMessageRemote,
  trashGmailThreadRemote,
  untrashGmailMessageRemote,
  untrashGmailThreadRemote,
  updateCalendarEventRemote,
  updateChatMessageRemote,
  updateChatSpaceReadStateRemote,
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
  uploadDriveFileMultipartRemote,
  createGoogleFormRemote,
  fetchGoogleFormRemote,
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
  pickSyncedForm,
  restoreSyncedForm,
  hasFormContentChanged,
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
  draftAttachmentsKey,
  draftFilesTooBig,
  keepKnownDraftIds,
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
  findFreeMeetingSlots,
  changedCalendarFields,
  mapHexToGoogleColorId,
  shiftRecurrenceRule,
  getCalendarEventKey,
  mergeTimeIntervals,
  type TimeInterval,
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
  mergeChatMessages,
  normalizeGoogleChatMessage,
  normalizeGoogleChatSpace,
  parseNamespacedChatSpaceId,
  toggleChatMessageReaction,
  type ChatAccountDiagnostics,
  setOwnChatReaction,
  UNNAMED_CHAT_PERSON,
  type ChatMessage as GoogleChatMessage,
  type ChatSpace,
  type ChatSpaceMember,
  type ChatSyncMeta,
} from './chatLogic';
import { applyChatMentions } from './chatFormat';
import { flattenTasks, keepLocalTaskFields } from './tasksLogic';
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
  /** Per account outcome of this run. */
  syncedAccounts?: string[];
  failedAccounts?: string[];
  pausedAccounts?: string[];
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
  claimedAt?: number;
}

interface ScheduledSendEntry {
  id: string;
  emailId: string;
  accountId: string;
  sendAtMs: number;
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  body: string;
  draftId?: string;
  status: 'pending' | 'sending' | 'failed';
  claimedAt?: number;
}

/** A request cut off by timeout or network may still have reached Gmail, so it must not be resent. */
function isUnconfirmedSend(err: unknown): boolean {
  if (err instanceof TypeError || err instanceof SyntaxError) return true;
  const name = (err as { name?: string } | null)?.name;
  return name === 'RequestTimeoutError' || name === 'AbortError' || name === 'TimeoutError';
}

const isWindowedFolder = (folder: string): boolean => folder === 'sent' || folder === 'trash' || folder === 'all';

const UNCONFIRMED_SEND = 'Envio não confirmado. Confira em Enviados.';
const NOT_SENT = 'Não enviado. Reagende.';
const OWN_WRITE_LAG_MS = 60_000;

export interface RemoteBase {
  modifiedTime: string;
  extents: Record<string, SheetExtent>;
}

function computeScheduledTime(time: string): number {
  const at = new Date();
  if (time === 'tomorrow' || time === 'afternoon') {
    at.setDate(at.getDate() + 1);
    at.setHours(time === 'tomorrow' ? 8 : 13, 0, 0, 0);
    return at.getTime();
  }
  if (time === 'monday') {
    at.setDate(at.getDate() + ((8 - at.getDay()) % 7 || 7));
    at.setHours(8, 0, 0, 0);
    return at.getTime();
  }
  return Date.parse(time);
}

const GMAIL_SYNC_STATE_KEY = 'workspace_gmail_sync_state_v1';
const VACATION_BY_ACCOUNT_KEY = 'workspace_mail_vacation_by_account_v1';
const RULES_BY_ACCOUNT_KEY = 'workspace_mail_rules_by_account_v1';
const SCHEDULED_QUEUE_KEY = 'workspace_mail_scheduled_queue_v1';
const CLAIM_STALE_MS = 5 * 60_000;
/** Rascunho mexido há menos que isso ainda pode estar sendo escrito, aqui ou em outra aba. */
const DRAFT_QUIET_MS = 60_000;
const GMAIL_OUTBOX_KEY = 'workspace_mail_outbox_v1';
const GMAIL_DEMO_DISMISSED_KEY = 'workspace_mail_demo_dismissed_v1';
const GMAIL_COUNTS_REFRESH_TTL_MS = 180_000;
const GMAIL_FOLDER_SYNC_TTL_MS = 60_000;
const GMAIL_INBOX_REUSE_TTL_MS = 15_000;
const GMAIL_MIN_FIRST_PAGE_INBOX = 15;

const REAL_ONLY_MIGRATION_KEY = 'workspace_real_only_v1';
/** Unsent Chat text, one key per account (written by components/chat/store.ts). */
export const CHAT_DRAFTS_KEY_PREFIX = 'workspace_chat_drafts_v1::';
const USER_SESSION_STORE_KEYS = [
  'workspace_hub_filter_v1',
  'workspace_hub_notifications_v1',
  'workspace_hub_notify_prefs_v1',
  'workspace_emails_v2',
  'workspace_labels_v2',
  GMAIL_SYNC_STATE_KEY,
  GMAIL_OUTBOX_KEY,
  GMAIL_DEMO_DISMISSED_KEY,
  'workspace_events_v2',
  'workspace_calendars_v2',
  'workspace_calendar_last_sync_v1',
  'workspace_calendar_colors_v1',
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
  VACATION_BY_ACCOUNT_KEY,
  RULES_BY_ACCOUNT_KEY,
  SCHEDULED_QUEUE_KEY,
  'workspace_forms_v1',
  'workspace_mail_sendas_v1',
  'workspace_shared_drives_v1',
  'workspace_storage_quota_by_account_v1',
  'workspace_drive_last_sync_v1',
  'workspace_drive_demo_dismissed_v1',
  'workspace_calendar_demo_dismissed_v1',
  'workspace_chat_space_prefs_v1',
  'workspace_default_account_id_v1',
  'workspace_byok_gemini_key_v1',
  'workspace_ai_provider_config_v1',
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
  RULES_BY_ACCOUNT_KEY,
  'workspace_mail_templates_v1',
  'workspace_mail_snoozed_v1',
  VACATION_BY_ACCOUNT_KEY,
  'workspace_working_locations_v1',
  'workspace_active_sessions_v2',
  'workspace_security',
  'workspace_audit_logs',
  'workspace_permissions',
  'workspace_postit_board_v4',
  'workspace_meet_rooms_v1',
]);

const USER_SESSION_KEY_PREFIXES = [
  CHAT_DRAFTS_KEY_PREFIX,
  'workspace_slides_',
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
  /** The data is a local copy of a Google file and may be out of date. */
  fromCache?: boolean;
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

function findTaskDeep(tasks: TaskItem[], id: string | number): TaskItem | undefined {
  for (const task of tasks) {
    if (task.id === id) return task;
    const nested = findTaskDeep(task.subtasks || [], id);
    if (nested) return nested;
  }
  return undefined;
}

function mapTasksDeep(tasks: TaskItem[], fn: (task: TaskItem) => TaskItem): TaskItem[] {
  return tasks.map((task) => fn(task.subtasks?.length ? { ...task, subtasks: mapTasksDeep(task.subtasks, fn) } : task));
}

/** Label ids and names repeat between accounts, so clean each account's labels separately. */
function sanitizeLabelsPerAccount(labels: MailLabel[]): MailLabel[] {
  const byAccount = new Map<string, MailLabel[]>();
  for (const label of labels || []) {
    const key = normalizeAccountId(label.accountId || '');
    byAccount.set(key, [...(byAccount.get(key) || []), label]);
  }
  return Array.from(byAccount.values()).flatMap((group) => sanitizeSidebarLabels(group));
}

function isSameLabel(label: MailLabel, labelId: string, accountId?: string): boolean {
  if (label.id !== labelId) return false;
  if (!accountId || accountId === 'all') return true;
  return normalizeAccountId(label.accountId || '') === normalizeAccountId(accountId);
}

class GASBridge {
  private cloudUser: CloudUserProfile | null = null;
  private storeCache = new Map<string, unknown>();
  private heldLocks = new Set<string>();
  /** modifiedTime of the Google file as loaded; null when only a cached copy was loaded. */
  private remoteVersions = new Map<string, string | null>();
  private sheetExtents = new Map<string, Record<string, SheetExtent>>();
  private ownWrites = new Map<string, string>();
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
  /** Confirmed Chat user id of each account (digits of users/{id}). */
  private chatUserIds = new Map<string, string>();
  private chatSubIds = new Map<string, string>();
  private chatIdentityLookups = new Map<string, Promise<void>>();
  private chatIdentityRetryAt = new Map<string, number>();
  private chatSearchMessages = new Map<string, GoogleChatMessage[]>();
  private chatSearchLoading = new Map<string, Promise<boolean>>();
  private calendarRangeErrors = new Set<string>();
  private chatReadStateCheckedAt = new Map<string, number>();
  private chatPeople = new Map<string, Map<string, ChatPersonInfo>>();
  private chatMembers = new Map<string, Awaited<ReturnType<typeof fetchChatMembersRemote>>>();
  private chatMissingFeatures = new Map<string, Set<string>>();
  private chatBackoffUntil = new Map<string, number>();
  private chatSyncInFlight = new Map<string, Promise<boolean>>();
  /** Events outside the default sync window stay in memory only (storage quota). */
  private farCalendarEvents: CalendarEvent[] = [];
  private calendarRanges = new Map<string, Array<{ start: number; end: number; at: number }>>();
  private hydrateInFlight: Promise<DashboardData> | null = null;
  private lastHydratedAt = 0;
  private lastHydratedUid = '';
  private lastHydratedAccountsKey = '';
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

  /** Never hands out another account's token: unspecified means the default account. */
  private strictToken(accountId?: string): { token: string | null; accountId: string; accountEmail: string } {
    const explicit = accountId && accountId !== 'all' ? normalizeAccountId(accountId) : '';
    const id =
      explicit ||
      getDefaultGoogleAccountId() ||
      getConnectedAccountIds()[0] ||
      normalizeAccountId(this.cloudUser?.email || '');
    return {
      token: id ? getWorkspaceAccessToken(id) : null,
      accountId: id,
      accountEmail: this.resolveAccountEmail(id) || id,
    };
  }

  private reconnectError(accountEmail: string): Error {
    return new Error(`Reconecte a conta ${accountEmail} para concluir esta ação.`);
  }

  /** Throws when the account is a Google account without a valid token; no account at all is local mode. */
  private requireToken(accountId?: string): string | null {
    const resolved = this.strictToken(accountId);
    if (resolved.token) return resolved.token;
    const id = resolved.accountId;
    if (!id || id === 'local') return null;
    const record = loadStoredAccounts().find((a) => a.id === id);
    const explicit = Boolean(accountId && accountId !== 'all');
    if (record ? record.provider !== 'local' : explicit && id.includes('@')) {
      throw this.reconnectError(resolved.accountEmail);
    }
    return null;
  }

  private requireItemToken(
    item: Pick<EnrichedDriveItem, 'accountId' | 'accountEmail'> | null | undefined,
    id: string,
  ): string | null {
    return this.isRemoteGoogleId(id) ? this.requireToken(item?.accountId || item?.accountEmail) : null;
  }

  private matrixExtent(matrix: string[][]): SheetExtent {
    return { rows: matrix.length, cols: matrix[0]?.length || 0 };
  }

  private resolveDriveTokenForItem(
    item?: Pick<EnrichedDriveItem, 'accountId' | 'accountEmail'> | null,
    explicitAccountId?: string,
  ): { token: string | null; accountId: string; accountEmail: string } {
    return this.strictToken(explicitAccountId || item?.accountId || item?.accountEmail);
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
  ): { token: string | null; accountId: string; accountEmail: string; remoteListId: string } {
    const parsed = this.parseNamespacedTaskListId(rawListId);
    return { ...this.strictToken(accountIdHint || parsed.accountId), remoteListId: parsed.remoteListId };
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
    return this.strictToken(accountId);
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
      this.chatUserIds.delete(norm);
      this.chatSubIds.delete(norm);
      this.chatIdentityRetryAt.delete(norm);
      this.chatSearchMessages.clear();
      this.calendarRangeErrors.delete(norm);
      this.chatPeople.delete(norm);
      this.chatMissingFeatures.delete(norm);
      this.chatBackoffUntil.delete(norm);
      this.chatContactsPhotoCache.delete(norm);
      this.calendarRanges.delete(norm);
      this.farCalendarEvents = this.farCalendarEvents.filter((ev) => normalizeAccountId(ev.accountId || '') !== norm);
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

    try {
      localStorage.removeItem(CHAT_DRAFTS_KEY_PREFIX + norm);
    } catch {
      /* ignore storage errors */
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

    this.writeStoreLocalOnly(
      SCHEDULED_QUEUE_KEY,
      this.readFresh<ScheduledSendEntry[]>(SCHEDULED_QUEUE_KEY, []).filter((q) => q.accountId !== norm),
    );
    for (const key of [
      'workspace_mail_sendas_v1',
      'workspace_storage_quota_by_account_v1',
      VACATION_BY_ACCOUNT_KEY,
      RULES_BY_ACCOUNT_KEY,
    ]) {
      if (!this.hasStoreKey(key)) continue;
      const byAccount = { ...this.readStore<Record<string, unknown>>(key, {}) };
      delete byAccount[norm];
      this.writeStoreLocalOnly(key, byAccount);
    }
    if (this.hasStoreKey('workspace_forms_v1')) {
      this.writeStoreLocalOnly(
        'workspace_forms_v1',
        this.readStore<WorkspaceFormItem[]>('workspace_forms_v1', []).filter(
          (f) => normalizeAccountId(f.accountId || f.accountEmail || '') !== norm,
        ),
      );
    }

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

  /** Muda a cada saída de conta: tela aberta antes disso não grava mais nada neste navegador. */
  sessionEpoch = 0;
  /** Rascunho aberto no editor desta aba. */
  openDraftId: string | null = null;

  clearWorkspaceSessionData(): void {
    this.sessionEpoch += 1;
    this.cloudUser = null;
    this.mfaSecretInMemory = '';
    this.gmailAccountStates.clear();
    this.chatAccountDiagnostics.clear();
    this.chatNextPageTokens.clear();
    this.chatContactsPhotoCache.clear();
    this.chatUserIds.clear();
    this.chatSubIds.clear();
    this.chatIdentityRetryAt.clear();
    this.chatSearchMessages.clear();
    this.calendarRangeErrors.clear();
    this.chatReadStateCheckedAt.clear();
    this.chatPeople.clear();
    this.chatMembers.clear();
    this.chatMissingFeatures.clear();
    this.chatBackoffUntil.clear();
    this.farCalendarEvents = [];
    this.calendarRanges.clear();
    this.remoteVersions.clear();
    this.sheetExtents.clear();
    this.ownWrites.clear();
    this.gmailSyncInFlight = null;
    this.hydrateInFlight = null;
    this.lastHydratedAt = 0;
    this.lastHydratedUid = '';
    this.lastHydratedAccountsKey = '';
    this.neonMirrorTimers.forEach((timer) => clearTimeout(timer));
    this.neonMirrorTimers.clear();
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
    if (needsPersistentHydration()) {
      await hydratePersistentGoogleTokens().catch(() => 0);
    }
    const primaryAccountId = normalizeAccountId(user.email || '');
    const accountsKey = (entries: Array<{ accountId: string }>) =>
      entries.map((t) => t.accountId).sort().join('|');
    // A run started before this caller had its token would return empty data, so wait and compare.
    while (this.hydrateInFlight) {
      await this.hydrateInFlight.catch(() => undefined);
    }
    if (
      this.lastHydratedUid === user.uid &&
      this.lastHydratedAccountsKey === accountsKey(getAllConnectedGoogleTokens()) &&
      Date.now() - this.lastHydratedAt < 6_000
    ) {
      this.cloudUser = user;
      return this.getInitialData();
    }

    const run = (async (): Promise<DashboardData> => {
      this.cloudUser = user;
      if (user.email && !isAccountRemoved(user.email)) {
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
            saveStoredAccounts(withoutRemovedAccounts(merged));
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
        // A removed account still present in the mirror means its deletion was never confirmed: retry it.
        const mirrored = [
          ...snap.accounts.map((acc) => acc.id || acc.email),
          ...snap.threads.map((t) => this.resolveEmailAccountId(t)),
          ...snap.labels.map((l) => l.accountId || ''),
          ...Object.keys(snap.syncStates),
        ].map((id) => normalizeAccountId(id || ''));
        for (const accountId of new Set(mirrored)) {
          if (accountId && isAccountRemoved(accountId)) void deleteAccountFromNeon(accountId);
        }
        const kept = (accountId?: string) => !accountId || !isAccountRemoved(accountId);
        if (snap.accounts.length > 0) {
          const mergedAccounts = mergeConnectedAccounts(loadStoredAccounts(), snap.accounts);
          saveStoredAccounts(withoutRemovedAccounts(mergedAccounts));
        }
        if (snap.labels.length > 0) {
          const localLabels = this.readStore<MailLabel[]>('workspace_labels_v2', []);
          if (localLabels.length === 0) {
            this.writeStoreLocalOnly('workspace_labels_v2', sanitizeLabelsPerAccount(snap.labels.filter((l) => kept(l.accountId))));
          }
        }
        if (snap.threads.length > 0) {
          const localEmails = this.readStore<EmailItem[]>('workspace_emails_v2', []).filter((e) => !e.isDemo);
          const cachedAccounts = new Set(localEmails.map((e) => this.resolveEmailAccountId(e)));
          const restored = snap.threads.filter((t) => {
            const accountId = this.resolveEmailAccountId(t);
            return !cachedAccounts.has(accountId) && kept(accountId) && !isDeviceOnlyEmail(t);
          });
          const mergedEmails = deduplicateAndGroupEmailsByThread([...localEmails, ...restored]);
          this.writeStoreLocalOnly('workspace_emails_v2', mergedEmails);
        }
        for (const [accId, syncState] of Object.entries(snap.syncStates)) {
          const normAcc = normalizeAccountId(accId);
          if (!normAcc || !kept(normAcc)) continue;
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
      this.lastHydratedAccountsKey = accountsKey(liveTokens);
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
    const resolved = this.strictToken(options?.accountId);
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
    if (!spaceName) return false;
    const token = this.requireToken(accountId);
    if (!token) return false;
    await updateGoogleMeetSpaceConfigRemote(token, spaceName, config);
    return true;
  }

  async endRealMeetConference(spaceName: string, accountId?: string): Promise<boolean> {
    if (!spaceName) return false;
    const token = this.requireToken(accountId);
    if (!token) return false;
    const ok = await confirmWorkspaceAction({
      title: 'Encerrar videoconferência ativa para todos?',
      description: 'Todos os participantes conectados nesta sala do Google Meet serão desconectados.',
      confirmLabel: 'Encerrar sala',
      danger: true,
    });
    if (!ok) return false;
    await endActiveMeetConferenceRemote(token, spaceName);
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
    rangeErrors: Array<{ accountId: string; accountEmail: string }>;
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
      rangeErrors: Array.from(this.calendarRangeErrors, (accountId) => ({
        accountId,
        accountEmail: this.resolveAccountEmail(accountId) || accountId,
      })),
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
    const resolved = this.strictToken(preferredAccountId || parsed.accountId);
    const matched = accounts.find((a) => a.id === resolved.accountId);
    return {
      accountId: resolved.accountId,
      accountEmail: matched?.email || resolved.accountEmail,
      accountColor: matched?.color || '#039BE5',
      rawCalendarId: parsed.rawCalendarId || 'primary',
      token: resolved.token,
    };
  }

  async syncCalendarNow(targetAccountId?: string): Promise<{
    calendars: CalendarListEntry[];
    events: CalendarEvent[];
    syncedAt: number;
    connected: boolean;
    syncedAccounts?: string[];
    failedAccounts?: string[];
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
    const checkedByCalId = new Map(
      this.readStore<CalendarListEntry[]>('workspace_calendars_v2', []).map((c) => [c.id, c.checked]),
    );

    const syncedAccountSet = new Set<string>();
    const failedCalendars = new Set<string>();
    const collectedAccountCalendars: Array<{
      accId: string;
      token: string;
      accountEmail: string;
      accountColor: string;
      rawCals: CalendarListEntry[];
      taggedCals: CalendarListEntry[];
    }> = [];

    const localColors = this.readStore<Record<string, string>>('workspace_calendar_colors_v1', {});
    await Promise.all(accountsToSync.map(async (accId) => {
      const token = getWorkspaceAccessToken(accId);
      if (!token) return;
      const rec = storedAccounts.find((a) => a.id === accId);
      const accountEmail = rec?.email || accId;
      const accountColor = rec?.color || pickAccountColor(accId, storedAccounts);

      const remoteCalendars = await fetchCalendarListRemote(token).catch(() => null);
      if (!remoteCalendars) return;
      syncedAccountSet.add(accId);
      const rawCals: CalendarListEntry[] =
        remoteCalendars.length > 0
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
        const base = tagCalendarWithAccount(cal, { accountId: accId, accountEmail, accountColor });
        const tagged = localColors[base.id] ? { ...base, color: localColors[base.id] } : base;
        const prevChecked = checkedByCalId.get(tagged.id);
        return prevChecked !== undefined ? { ...tagged, checked: prevChecked } : tagged;
      });
      collectedAccountCalendars.push({
        accId,
        token,
        accountEmail,
        accountColor,
        rawCals,
        taggedCals,
      });
    }));

    const allFetchedTagged = collectedAccountCalendars.flatMap((entry) => entry.taggedCals);
    const winningIds = new Set(deduplicateCrossAccountCalendars(allFetchedTagged).map((c) => c.id));

    const freshEvents: CalendarEvent[] = [];
    await Promise.all(collectedAccountCalendars.map(async (entry) => {
      const winningRawCalIds = new Set(
        entry.taggedCals
          .filter((tc) => winningIds.has(tc.id))
          .map((tc) => tc.rawCalendarId || parseNamespacedCalendarId(tc.id).rawCalendarId),
      );
      const calsToFetch = entry.rawCals.filter((c) => winningRawCalIds.has(c.id));
      if (calsToFetch.length === 0) return;
      const remoteEvents = await fetchCalendarEventsRemote(
        entry.token,
        calsToFetch.map((c) => ({ ...c, checked: true })),
        { onCalendarError: (calId) => failedCalendars.add(`${entry.accId}::${calId}`) },
      ).catch(() => {
        syncedAccountSet.delete(entry.accId);
        return [] as CalendarEvent[];
      });
      const taggedEvents = remoteEvents.map((ev) =>
        tagEventWithAccount(ev, {
          accountId: entry.accId,
          accountEmail: entry.accountEmail,
          accountColor: entry.accountColor,
        }),
      );
      freshEvents.push(...taggedEvents);
    }));

    // An account may have been removed while its requests were in flight.
    const stillConnected = (item: { accountId?: string }) => !item.accountId || !isAccountRemoved(item.accountId);

    // Read the cache again: it may have changed while the requests were in flight.
    const currentCalendars = this.readStore<CalendarListEntry[]>('workspace_calendars_v2', []);
    const preservedCalendars = currentCalendars.filter((c) => {
      const parsed = parseNamespacedCalendarId(c.id);
      if (parsed.rawCalendarId.startsWith('cal_')) return true;
      const acc = normalizeAccountId(c.accountId || c.accountEmail || parsed.accountId);
      return Boolean(acc) && !syncedAccountSet.has(acc) && !isAccountRemoved(acc);
    });
    const preservedEvents = this.readStore<CalendarEvent[]>('workspace_events_v2', []).filter((ev) => {
      if (ev.isDemo) return false;
      const parsed = parseNamespacedCalendarId(ev.calendarId);
      const acc = normalizeAccountId(ev.accountId || ev.accountEmail || parsed.accountId);
      if (acc && isAccountRemoved(acc)) return false;
      if (ev.id.startsWith('ev_') || parsed.rawCalendarId.startsWith('cal_')) return true;
      return Boolean(acc) && (!syncedAccountSet.has(acc) || failedCalendars.has(`${acc}::${parsed.rawCalendarId}`));
    });
    const mergedCalendars = deduplicateCrossAccountCalendars([
      ...allFetchedTagged.filter(stillConnected),
      ...preservedCalendars,
    ]);
    const mergedEvents = deduplicateCalendarEvents([...freshEvents.filter(stillConnected), ...preservedEvents]);
    const syncedAt = Date.now();
    this.writeStoreLocalOnly('workspace_calendars_v2', mergedCalendars);
    this.writeStoreLocalOnly('workspace_events_v2', mergedEvents);
    this.writeStoreLocalOnly('workspace_calendar_last_sync_v1', syncedAt);
    const window = this.calendarWindow();
    const freshKeys = new Set(freshEvents.map((ev) => getCalendarEventKey(ev)));
    this.farCalendarEvents = this.farCalendarEvents.filter((ev) => {
      const accId = this.eventAccountId(ev);
      if (!syncedAccountSet.has(accId)) return true;
      if (freshKeys.has(getCalendarEventKey(ev))) return false;
      const failed = failedCalendars.has(`${accId}::${parseNamespacedCalendarId(ev.calendarId).rawCalendarId}`);
      return failed || !(Date.parse(ev.start) < window.end && Date.parse(ev.end) > window.start);
    });
    for (const accId of syncedAccountSet) {
      if (!Array.from(failedCalendars).some((key) => key.startsWith(`${accId}::`))) {
        this.rememberCalendarRange(accId, window.start, window.end);
      }
    }
    return {
      calendars: mergedCalendars,
      events: await this.getAllEvents(),
      syncedAt,
      connected: true,
      syncedAccounts: Array.from(syncedAccountSet),
      failedAccounts: accountsToSync.filter((id) => !syncedAccountSet.has(id)),
    };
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
  private calendarWindow(): { start: number; end: number } {
    return { start: Date.now() - 30 * 86400000, end: Date.now() + 90 * 86400000 };
  }
  private storeCalendarEvents(events: CalendarEvent[], localOnly = false): void {
    const window = this.calendarWindow();
    const persisted: CalendarEvent[] = [];
    const far: CalendarEvent[] = [];
    for (const ev of deduplicateCalendarEvents(events)) {
      const outside = Date.parse(ev.end) < window.start || Date.parse(ev.start) > window.end;
      (outside && ev.accountId && !ev.id.startsWith('ev_') ? far : persisted).push(ev);
    }
    this.farCalendarEvents = far;
    if (localOnly) this.writeStoreLocalOnly('workspace_events_v2', persisted);
    else this.writeStore('workspace_events_v2', persisted);
  }
  private rememberCalendarRange(accId: string, start: number, end: number): void {
    const fresh = (this.calendarRanges.get(accId) || []).filter((r) => Date.now() - r.at < 5 * 60_000);
    this.calendarRanges.set(accId, [...fresh, { start, end, at: Date.now() }]);
  }
  /** Synchronous so a writer can re-read and store with no await in between. */
  private currentCalendarEvents(): CalendarEvent[] {
    if (this.hasStoreKey('workspace_events_v2')) {
      const stored = this.readStore<CalendarEvent[]>('workspace_events_v2', []);
      const realOnly = stored.filter(
        (ev) => !Boolean((ev as { isDemo?: boolean }).isDemo) && !String(ev.id).startsWith('demo_'),
      );
      if (realOnly.length !== stored.length) {
        this.writeStoreLocalOnly('workspace_events_v2', realOnly);
      }
      return deduplicateCalendarEvents([...realOnly, ...this.farCalendarEvents]);
    }
    return this.farCalendarEvents;
  }
  async getAllEvents(): Promise<CalendarEvent[]> {
    return this.currentCalendarEvents();
  }
  async saveAllEvents(events: CalendarEvent[]): Promise<boolean> {
    this.storeCalendarEvents(events);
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
    const isLocalCalendar = ctx.rawCalendarId.startsWith('cal_');
    if (!isLocalCalendar) this.requireToken(data.accountId || data.accountEmail || parseNamespacedCalendarId(data.calendarId).accountId);
    delete newEvent.alsoInAccounts;
    delete newEvent.recurringEventId;
    if (ctx.token && !isLocalCalendar) {
      if (this.hasOtherGuests(newEvent.guests, ctx.accountEmail)) {
        const sendUpdates = data.sendUpdates || 'all';
        if (!(await this.confirmGuestWrite('Criar', newEvent.title, ctx.accountEmail, sendUpdates))) return { success: false };
        newEvent.sendUpdates = sendUpdates;
      }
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
    const repeats = Boolean(newEvent.recurrence?.length) || Boolean(data.recurrenceRule && data.recurrenceRule !== 'none');
    if (ctx.token && !isLocalCalendar && repeats) {
      // The series itself is not an event on screen: only its occurrences are kept.
      const instances = await this.reloadSeries(ctx.token, ctx, ctx.rawCalendarId, newEvent.id, newEvent.color);
      const first = instances.find((ev) => Date.parse(ev.start) >= Date.parse(newEvent.start)) || instances[0];
      return { success: true, id: newEvent.id, meetLink: newEvent.meetLink, event: first || newEvent };
    }
    this.storeCalendarEvents([newEvent, ...this.currentCalendarEvents().filter((e) => !(e.id === newEvent.id && this.sameEventAccount(e, newEvent)))]);
    return { success: true, id: newEvent.id, meetLink: newEvent.meetLink, event: newEvent };
  }
  private isSeriesMaster(ev: CalendarEvent): boolean {
    return !this.isLocalEvent(ev) && Boolean(ev.recurrence?.length) && !ev.recurringEventId;
  }
  /** Replaces whatever is cached of a series with its occurrences as Google has them now. */
  private async reloadSeries(
    token: string,
    account: { accountId: string; accountEmail: string; accountColor?: string },
    calendarId: string,
    seriesId: string,
    color?: string,
  ): Promise<CalendarEvent[]> {
    const accId = normalizeAccountId(account.accountId);
    this.calendarRanges.delete(accId);
    const window = this.calendarWindow();
    const found = await fetchCalendarInstancesRemote(
      token,
      calendarId,
      seriesId,
      new Date(window.start).toISOString(),
      new Date(window.end).toISOString(),
      color,
    ).catch(() => null);
    if (isAccountRemoved(accId)) return [];
    const instances = (found || []).map((ev) => tagEventWithAccount(ev, account));
    this.storeCalendarEvents([
      ...instances,
      ...this.currentCalendarEvents().filter(
        (ev) =>
          this.eventAccountId(ev) !== accId || (ev.id !== seriesId && !(found && ev.recurringEventId === seriesId)),
      ),
    ]);
    return instances;
  }
  /** "Only this one" on a series held as one event means the occurrence on the date shown. */
  private async occurrenceOfMaster(token: string, master: CalendarEvent, calendarId: string): Promise<CalendarEvent> {
    const start = Date.parse(master.start);
    const found = await fetchCalendarInstancesRemote(
      token,
      calendarId,
      master.id,
      new Date(start - 60_000).toISOString(),
      new Date(Date.parse(master.end) + 60_000).toISOString(),
    );
    const match = found.find((ev) => Date.parse(ev.start) === start);
    if (!match) throw new Error('Atualize a agenda e escolha a repetição de novo.');
    return {
      ...match,
      recurringEventId: master.id,
      calendarId: master.calendarId,
      rawCalendarId: calendarId,
      accountId: master.accountId,
      accountEmail: master.accountEmail,
      accountColor: master.accountColor,
    };
  }
  private sameEventAccount(a: CalendarEvent, b: CalendarEvent): boolean {
    return this.eventAccountId(a) === this.eventAccountId(b);
  }
  private eventAccountId(ev: Pick<CalendarEvent, 'accountId' | 'accountEmail' | 'calendarId'>): string {
    return normalizeAccountId(ev.accountId || ev.accountEmail || parseNamespacedCalendarId(ev.calendarId).accountId);
  }
  /** The same Google id exists in every invited account: the account decides which copy is meant. */
  private findCalendarEvent(
    all: CalendarEvent[],
    id: string,
    accountId?: string,
    calendarId?: string,
  ): CalendarEvent | undefined {
    const baseId = getBaseCalendarEventId(id);
    const parsed = parseNamespacedCalendarId(calendarId);
    const account = accountId && accountId !== 'all' ? normalizeAccountId(accountId) : parsed.accountId;
    let matches = all.filter((ev) => ev.id === id || ev.id === baseId);
    if (account) matches = matches.filter((ev) => !this.eventAccountId(ev) || this.eventAccountId(ev) === account);
    const inCalendar = calendarId
      ? matches.find((ev) => parseNamespacedCalendarId(ev.calendarId).rawCalendarId === parsed.rawCalendarId)
      : undefined;
    const preferred = normalizeAccountId(getDefaultGoogleAccountId() || '');
    return inCalendar || matches.find((ev) => this.eventAccountId(ev) === preferred) || matches[0];
  }
  private isLocalEvent(ev: CalendarEvent): boolean {
    return (
      Boolean(ev.isDemo) ||
      ev.id.startsWith('ev_') ||
      ev.id.startsWith('demo_') ||
      parseNamespacedCalendarId(ev.calendarId).rawCalendarId.startsWith('cal_')
    );
  }
  private hasOtherGuests(guests: CalendarEvent['guests'], ownEmail?: string): boolean {
    const own = (ownEmail || '').toLowerCase();
    return (guests || []).some((g) => g.email?.includes('@') && g.email.toLowerCase() !== own);
  }
  private confirmGuestWrite(
    verb: string,
    title: string,
    accountEmail: string,
    sendUpdates: CalendarEvent['sendUpdates'],
  ): Promise<boolean> {
    return confirmWorkspaceAction({
      title: `${verb} evento com convidados?`,
      description: `"${title}" na conta ${accountEmail}. ${
        sendUpdates === 'none' ? 'Nenhum convite será enviado.' : 'Os convidados receberão convites por e-mail.'
      }`,
      confirmLabel: `${verb} evento`,
    });
  }

  /** Loads what is missing for the visible period and returns its events. */
  async ensureCalendarRange(startIso: string, endIso: string, accountId?: string): Promise<CalendarEvent[]> {
    const start = Date.parse(startIso);
    const end = Date.parse(endIso);
    if (!(end > start)) return [];
    const norm = accountId && accountId !== 'all' ? normalizeAccountId(accountId) : '';
    const accounts = (norm ? [norm] : getConnectedAccountIds()).filter((id) => getWorkspaceAccessToken(id));
    const storedAccounts = this.getConnectedAccounts({ capability: 'calendar' });
    const missing = accounts.filter((accId) => {
      const fresh = (this.calendarRanges.get(accId) || []).filter((r) => Date.now() - r.at < 5 * 60_000);
      return !mergeTimeIntervals(fresh).some((r) => r.start <= start && r.end >= end);
    });
    let failures = 0;
    let lastError: unknown;

    await Promise.all(
      missing.map(async (accId) => {
        const token = getWorkspaceAccessToken(accId)!;
        const rec = storedAccounts.find((a) => a.id === accId);
        const account = {
          accountId: accId,
          accountEmail: rec?.email || accId,
          accountColor: rec?.color || pickAccountColor(accId, storedAccounts),
        };
        try {
          const own = this.readStore<CalendarListEntry[]>('workspace_calendars_v2', []).filter(
            (c) => normalizeAccountId(c.accountId || parseNamespacedCalendarId(c.id).accountId) === accId,
          );
          const calendars = own.length
            ? own.map((c) => ({ ...c, id: c.rawCalendarId || parseNamespacedCalendarId(c.id).rawCalendarId }))
            : await fetchCalendarListRemote(token);
          const failed = new Set<string>();
          const remote = await fetchCalendarEventsRemote(
            token,
            calendars.filter((c) => !c.id.startsWith('cal_')).map((c) => ({ ...c, checked: true })),
            { timeMin: startIso, timeMax: endIso, maxPages: 40, onCalendarError: (id) => failed.add(id) },
          );
          if (isAccountRemoved(accId)) return;
          const fetched = remote.map((ev) => tagEventWithAccount(ev, account));
          const reloaded = new Set(
            calendars.filter((c) => !failed.has(c.id) && !c.id.startsWith('cal_')).map((c) => c.id),
          );
          const fetchedKeys = new Set(fetched.map((ev) => getCalendarEventKey(ev)));
          const kept = this.currentCalendarEvents().filter((ev) => !fetchedKeys.has(getCalendarEventKey(ev))).filter(
            (ev) =>
              this.eventAccountId(ev) !== accId ||
              ev.id.startsWith('ev_') ||
              !reloaded.has(parseNamespacedCalendarId(ev.calendarId).rawCalendarId) ||
              !(Date.parse(ev.start) < end && Date.parse(ev.end) > start),
          );
          this.storeCalendarEvents([...fetched, ...kept], true);
          if (failed.size === 0) {
            this.calendarRangeErrors.delete(accId);
            this.rememberCalendarRange(accId, start, end);
          } else {
            this.calendarRangeErrors.add(accId);
            if (failed.size === calendars.length) failures += 1;
          }
        } catch (err) {
          this.calendarRangeErrors.add(accId);
          failures += 1;
          lastError = err;
        }
      }),
    );

    if (missing.length > 0 && failures === accounts.length) {
      throw lastError instanceof Error ? lastError : new Error('Não foi possível carregar a agenda deste período.');
    }
    return (await this.getAllEvents()).filter(
      (ev) => (!norm || this.eventAccountId(ev) === norm) && Date.parse(ev.start) < end && Date.parse(ev.end) > start,
    );
  }

  /** Free/busy seen by any own account. An address nobody could read is unknown, never free. */
  private async readFreeBusy(
    start: string,
    end: string,
    emails: string[],
  ): Promise<{ busy: Map<string, TimeInterval[]>; unknown: string[]; queried: boolean }> {
    const busy = new Map<string, TimeInterval[]>();
    let queried = false;
    await Promise.all(
      getAllConnectedGoogleTokens().map(async (entry) => {
        for (let i = 0; i < emails.length; i += 50) {
          const chunk = emails.slice(i, i + 50);
          const result = await queryCalendarFreeBusyRemote(entry.token, start, end, chunk).catch(() => null);
          if (!result) continue;
          queried = true;
          for (const email of chunk) {
            const calendar = result.calendars?.[email] as
              | { busy?: Array<{ start: string; end: string }>; errors?: unknown[] }
              | undefined;
            if (!calendar || calendar.errors?.length) continue;
            const intervals = (calendar.busy || []).map((b) => ({ start: Date.parse(b.start), end: Date.parse(b.end) }));
            busy.set(email, mergeTimeIntervals([...(busy.get(email) || []), ...intervals]));
          }
        }
      }),
    );
    return { busy, unknown: emails.filter((e) => !busy.has(e)), queried };
  }

  async checkFreeBusy(
    start: string,
    end: string,
    emails: string[],
  ): Promise<{
    success: boolean;
    busyByEmail: Record<string, Array<{ start: string; end: string }>>;
    hasConflicts: boolean;
    unknown: string[];
  }> {
    const cleanEmails = Array.from(new Set(emails.map((e) => e.trim()).filter((e) => e.includes('@'))));
    const busyByEmail: Record<string, Array<{ start: string; end: string }>> = {};
    const iso = (i: TimeInterval) => ({ start: new Date(i.start).toISOString(), end: new Date(i.end).toISOString() });
    let hasConflicts = false;

    if (getAllConnectedGoogleTokens().length > 0 && cleanEmails.length > 0) {
      const { busy, unknown, queried } = await this.readFreeBusy(start, end, cleanEmails);
      for (const [email, intervals] of busy) {
        busyByEmail[email] = intervals.map(iso);
        if (intervals.length > 0) hasConflicts = true;
      }
      return { success: queried, busyByEmail, hasConflicts, unknown };
    }

    const all = await this.getAllEvents();
    const sMs = new Date(start).getTime();
    const eMs = new Date(end).getTime();
    const unknown: string[] = [];
    for (const email of cleanEmails) {
      const lower = email.toLowerCase();
      const own = lower === (this.cloudUser?.email || '').toLowerCase();
      const overlaps = all
        .filter((ev) => {
          if (ev.busyStatus === 'free') return false;
          const overlapsTime = new Date(ev.start).getTime() < eMs && new Date(ev.end).getTime() > sMs;
          const involvesGuest =
            own ||
            lower === (ev.accountEmail || '').toLowerCase() ||
            (ev.guests || []).some((g) => g.email?.toLowerCase() === lower);
          return overlapsTime && involvesGuest;
        })
        .map((ev) => ({ start: ev.start, end: ev.end }));
      // Without a connection only what is already on this device is known.
      if (!own) unknown.push(email);
      busyByEmail[email] = overlaps;
      if (overlaps.length > 0) hasConflicts = true;
    }
    return { success: true, busyByEmail, hasConflicts, unknown };
  }

  async suggestMeetingTimes(input: {
    emails: string[];
    durationMin: number;
    fromIso: string;
    toIso: string;
    workHours?: { start: number; end: number };
    includeWeekends?: boolean;
  }): Promise<{ slots: Array<{ start: string; end: string }>; unknown: string[] }> {
    const guests = input.emails.map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@'));
    const own = getAllConnectedGoogleTokens().map((t) => (t.email || '').toLowerCase()).filter((e) => e.includes('@'));
    const { busy, unknown, queried } = await this.readFreeBusy(
      input.fromIso,
      input.toIso,
      Array.from(new Set([...own, ...guests])),
    );
    if (!queried) throw new Error('Não foi possível consultar as agendas. Reconecte a conta e tente de novo.');
    const slots = findFreeMeetingSlots(
      Array.from(busy.values()).flat(),
      Math.max(Date.parse(input.fromIso), Date.now()),
      Date.parse(input.toIso),
      Math.max(5, input.durationMin) * 60_000,
      20,
      { workHours: input.workHours, includeWeekends: input.includeWeekends },
    );
    return {
      slots: slots.map((s) => ({ start: new Date(s.start).toISOString(), end: new Date(s.end).toISOString() })),
      unknown,
    };
  }

  async updateCalendarEvent(
    data: Partial<CalendarEvent>,
    opts?: { scope?: 'this' | 'all' },
  ): Promise<{ success: boolean; event?: CalendarEvent }> {
    const all = await this.getAllEvents();
    let target = data.id ? this.findCalendarEvent(all, data.id, data.accountId, data.calendarId) : undefined;
    if (!target) throw new Error('Evento não encontrado nesta conta. Atualize a agenda.');
    const accId = this.eventAccountId(target);
    const ctx = this.resolveCalendarAccountContext(accId || undefined, target.calendarId);
    const isLocalOnly = this.isLocalEvent(target);
    if (!isLocalOnly) this.requireToken(ctx.accountId);
    const calendarId = target.rawCalendarId || ctx.rawCalendarId;
    const master = this.isSeriesMaster(target) ? target : undefined;
    if (master && opts?.scope !== 'all' && ctx.token) {
      target = await this.occurrenceOfMaster(ctx.token, master, calendarId);
    }
    const changed = changedCalendarFields(target, data);
    const updatedEvent: CalendarEvent = {
      ...target,
      ...data,
      // Identity never changes here: moveEvent changes account or calendar.
      id: target.id,
      accountId: target.accountId,
      accountEmail: target.accountEmail,
      accountColor: target.accountColor,
      calendarId: target.calendarId,
      rawCalendarId: target.rawCalendarId,
      recurringEventId: target.recurringEventId,
      start: data.start ? new Date(data.start).toISOString() : target.start,
      end: data.end ? new Date(data.end).toISOString() : target.end,
    };
    // A new colour wins over the id the event carried.
    if (changed.has('color') && !changed.has('colorId')) updatedEvent.colorId = mapHexToGoogleColorId(updatedEvent.color);
    const seriesId = opts?.scope === 'all' ? target.recurringEventId || master?.id : undefined;
    const startShift = Date.parse(updatedEvent.start) - Date.parse(target.start);
    const endShift = Date.parse(updatedEvent.end) - Date.parse(target.end);
    let ruleChanged = ['recurrence', 'recurrenceRule', 'recurrenceUntil'].some((key) => changed.has(key));

    if (ctx.token && !isLocalOnly && changed.size > 0) {
      let remote: CalendarEvent = {
        ...updatedEvent,
        calendarId,
        guests: changed.has('guests') ? updatedEvent.guests : undefined,
      };
      if (seriesId) {
        // Start from the series itself so the clicked occurrence's date never replaces it.
        const series = parseCalendarEventFromGoogle(
          await fetchCalendarEventRemote(ctx.token, calendarId, seriesId),
          calendarId,
        );
        remote = {
          ...series,
          ...data,
          id: seriesId,
          calendarId,
          guests: remote.guests,
          colorId: updatedEvent.colorId,
          timeZone: data.timeZone || series.timeZone,
          start: new Date(Date.parse(series.start) + startShift).toISOString(),
          end: new Date(Date.parse(series.end) + endShift).toISOString(),
        } as CalendarEvent;
        if (!ruleChanged && startShift !== 0) {
          const rewritten = shiftRecurrenceRule(series.recurrence, series.start, remote.start, series.timeZone);
          if (rewritten) {
            remote.recurrence = rewritten;
            changed.add('recurrence');
            ruleChanged = true;
          } else {
            remote.recurrence = undefined;
            remote.recurrenceRule = undefined;
          }
        }
      }
      if (!ruleChanged) {
        remote.recurrence = undefined;
        remote.recurrenceRule = undefined;
      }
      remote.sendUpdates = data.sendUpdates;
      if (this.hasOtherGuests(updatedEvent.guests, ctx.accountEmail)) {
        remote.sendUpdates = data.sendUpdates || 'all';
        if (!(await this.confirmGuestWrite('Atualizar', updatedEvent.title, ctx.accountEmail, remote.sendUpdates))) {
          return { success: false };
        }
      }
      await updateCalendarEventRemote(ctx.token, remote, changed);
    }

    const { id: _id, start: _start, end: _end, calendarId: _cal, accountId: _acc, ...shared } = data;
    const next = this.currentCalendarEvents().map((ev) => {
      if (this.eventAccountId(ev) !== accId) return ev;
      if (ev.id === target.id) return updatedEvent;
      if (!seriesId || ev.recurringEventId !== seriesId) return ev;
      return {
        ...ev,
        ...shared,
        start: new Date(Date.parse(ev.start) + startShift).toISOString(),
        end: new Date(Date.parse(ev.end) + endShift).toISOString(),
      };
    });
    this.storeCalendarEvents(next);
    if (ctx.token && !isLocalOnly && (master || (seriesId && ruleChanged))) {
      await this.reloadSeries(ctx.token, ctx, calendarId, seriesId || master!.id, target.color);
    } else if (seriesId || ruleChanged) {
      this.calendarRanges.delete(accId);
    }
    return { success: true, event: updatedEvent };
  }

  async deleteCalendarEvent(
    id: string,
    calendarId?: string,
    opts?: { accountId?: string; scope?: 'this' | 'all' },
  ): Promise<boolean> {
    const all = await this.getAllEvents();
    let target = this.findCalendarEvent(all, id, opts?.accountId, calendarId);
    if (!target) return false;
    const accId = this.eventAccountId(target);
    const ctx = this.resolveCalendarAccountContext(accId || undefined, target.calendarId);
    const isLocalOnly = this.isLocalEvent(target);
    if (!isLocalOnly) this.requireToken(ctx.accountId);
    const master = this.isSeriesMaster(target) ? target : undefined;
    if (master && opts?.scope !== 'all' && ctx.token) {
      target = await this.occurrenceOfMaster(ctx.token, master, target.rawCalendarId || ctx.rawCalendarId);
    }
    const seriesId = opts?.scope === 'all' ? target.recurringEventId || master?.id : undefined;
    if (ctx.token && !isLocalOnly) {
      const invited = this.hasOtherGuests(target.guests, ctx.accountEmail);
      const ok = await confirmWorkspaceAction({
        title: 'Excluir evento da Google Agenda?',
        description: `${seriesId ? 'Todas as repetições de' : 'O evento'} "${target.title}" na conta ${
          ctx.accountEmail || 'Google Calendar'
        }.${invited ? ' Os convidados serão avisados.' : ''}`,
        confirmLabel: 'Excluir evento',
        danger: true,
      });
      if (!ok) return false;
      await deleteCalendarEventRemote(
        ctx.token,
        seriesId || target.id,
        target.rawCalendarId || ctx.rawCalendarId,
        invited ? 'all' : undefined,
      );
    }
    const next = this.currentCalendarEvents().filter(
      (ev) =>
        this.eventAccountId(ev) !== accId ||
        (ev.id !== target.id && !(seriesId && (ev.id === seriesId || ev.recurringEventId === seriesId))),
    );
    if (next.length === 0 && !ctx.token) {
      this.writeStoreLocalOnly('workspace_calendar_demo_dismissed_v1', true);
    }
    this.storeCalendarEvents(next);
    if (master && !seriesId && ctx.token) {
      await this.reloadSeries(ctx.token, ctx, target.rawCalendarId || ctx.rawCalendarId, master.id, master.color);
    }
    return true;
  }

  async moveEvent(
    event: CalendarEvent,
    destination: { accountId: string; calendarId: string },
  ): Promise<{ success: boolean; event?: CalendarEvent }> {
    const all = await this.getAllEvents();
    const source = this.findCalendarEvent(all, event.id, event.accountId, event.calendarId);
    if (!source) throw new Error('Evento não encontrado nesta conta. Atualize a agenda.');
    const fromAcc = this.eventAccountId(source);
    const toAcc = normalizeAccountId(destination.accountId) || fromAcc;
    const fromCal = source.rawCalendarId || parseNamespacedCalendarId(source.calendarId).rawCalendarId;
    const toCal = parseNamespacedCalendarId(destination.calendarId).rawCalendarId || 'primary';
    if (toAcc === fromAcc && toCal === fromCal) return { success: true, event: source };
    if (this.isLocalEvent(source) || toCal.startsWith('cal_')) {
      throw new Error('Só eventos do Google Agenda podem ser movidos.');
    }
    const from = this.resolveCalendarAccountContext(fromAcc, source.calendarId);
    const to = this.resolveCalendarAccountContext(toAcc, `${toAcc}::${toCal}`);
    if (!from.token) throw this.reconnectError(from.accountEmail);
    if (!to.token) throw this.reconnectError(to.accountEmail);

    const invited = this.hasOtherGuests(source.guests, from.accountEmail);
    const organizer = source.guests?.find((g) => g.organizer)?.email;
    const ownsGuestList = !organizer || organizer.toLowerCase() === from.accountEmail.toLowerCase();
    const sameAccount = toAcc === fromAcc;
    const series = this.isSeriesMaster(source);
    const notes = [
      (sameAccount && source.recurringEventId) || series ? 'A série inteira será movida.' : '',
      !sameAccount && series ? 'Alterações feitas em repetições isoladas se perdem.' : '',
      !sameAccount ? 'Uma cópia será criada e o original excluído.' : '',
      !sameAccount && source.meetLink ? 'O link do Meet muda.' : '',
      invited && ownsGuestList ? 'Os convidados serão avisados por e-mail.' : '',
      invited && !ownsGuestList && !sameAccount ? 'A cópia fica sem convidados.' : '',
    ].filter(Boolean);
    const ok = await confirmWorkspaceAction({
      title: 'Mover evento?',
      description: `"${source.title}" vai de ${from.accountEmail} para ${to.accountEmail}. ${notes.join(' ')}`,
      confirmLabel: 'Mover evento',
    });
    if (!ok) return { success: false };
    const target = { accountId: toAcc, accountEmail: to.accountEmail, accountColor: to.accountColor };
    const sendUpdates = invited && ownsGuestList ? 'all' : 'none';

    if (sameAccount) {
      const moveId = source.recurringEventId || source.id;
      await moveCalendarEventRemote(from.token, fromCal, moveId, toCal, sendUpdates);
      const moved = (ev: CalendarEvent) =>
        this.eventAccountId(ev) === fromAcc && (ev.id === source.id || ev.id === moveId || ev.recurringEventId === moveId);
      const next = this.currentCalendarEvents().map((ev) => (moved(ev) ? { ...ev, calendarId: `${toAcc}::${toCal}`, rawCalendarId: toCal } : ev));
      this.storeCalendarEvents(next);
      if (series) await this.reloadSeries(to.token, target, toCal, moveId, source.color);
      return { success: true, event: next.find((ev) => ev.id === source.id && moved(ev)) };
    }

    const copy: CalendarEvent = {
      ...source,
      calendarId: toCal,
      guests: ownsGuestList ? source.guests?.filter((g) => g.email.toLowerCase() !== to.accountEmail.toLowerCase()) : [],
      recurrence: undefined,
      recurrenceRule: undefined,
      recurringEventId: undefined,
      iCalUID: undefined,
      alsoInAccounts: undefined,
      sendUpdates,
    };
    if (series) {
      const original = parseCalendarEventFromGoogle(
        await fetchCalendarEventRemote(from.token, fromCal, source.id),
        fromCal,
      );
      Object.assign(copy, {
        start: original.start,
        end: original.end,
        timeZone: original.timeZone,
        recurrence: original.recurrence,
      });
    }
    const remote = await createCalendarEventRemote(to.token, copy);
    const created = tagEventWithAccount({ ...copy, ...remote, rawCalendarId: toCal }, target);
    try {
      await deleteCalendarEventRemote(from.token, source.id, fromCal, invited ? sendUpdates : undefined);
    } catch (err) {
      this.storeCalendarEvents([created, ...this.currentCalendarEvents()]);
      throw new Error(
        `Cópia criada em ${to.accountEmail}, mas o original continua em ${from.accountEmail}. ${
          err instanceof Error ? err.message : ''
        }`.trim(),
      );
    }
    const others = this.currentCalendarEvents().filter(
      (ev) =>
        this.eventAccountId(ev) !== fromAcc ||
        (ev.id !== source.id && !(series && ev.recurringEventId === source.id)),
    );
    this.storeCalendarEvents(series ? others : [created, ...others]);
    if (!series) return { success: true, event: created };
    const instances = await this.reloadSeries(to.token, target, toCal, created.id, created.color);
    return { success: true, event: instances[0] || created };
  }

  async rsvpEvent(
    eventId: string,
    status: 'accepted' | 'declined' | 'tentative',
    opts?: { accountId?: string; allAccounts?: boolean; scope?: 'this' | 'all' },
  ): Promise<boolean> {
    const all = await this.getAllEvents();
    const baseId = getBaseCalendarEventId(eventId);
    const isSelfGuest = (ev: CalendarEvent) =>
      (ev.guests || []).some((g) => g.email?.toLowerCase() === (ev.accountEmail || '').toLowerCase());
    const copies = all.filter((ev) => ev.id === eventId || ev.id === baseId);
    const picked = opts?.accountId
      ? this.findCalendarEvent(all, eventId, opts.accountId)
      : this.findCalendarEvent(copies.some(isSelfGuest) ? copies.filter(isSelfGuest) : copies, eventId);
    // An answer only ever goes out as the account that was asked for.
    if (picked && opts?.accountId && this.eventAccountId(picked) && this.eventAccountId(picked) !== normalizeAccountId(opts.accountId)) {
      return false;
    }
    let targets = picked ? [picked] : [];
    if (opts?.allAccounts && picked) {
      const byAccount = new Map([[this.eventAccountId(picked), picked]]);
      for (const ev of copies) {
        const acc = this.eventAccountId(ev);
        if (!byAccount.has(acc) && isSelfGuest(ev)) byAccount.set(acc, ev);
      }
      targets = Array.from(byAccount.values());
    }
    if (targets.length === 0) return false;

    const remote = targets.filter((ev) => !this.isLocalEvent(ev));
    const contexts = remote.map((ev) => {
      const ctx = this.resolveCalendarAccountContext(this.eventAccountId(ev) || undefined, ev.calendarId);
      this.requireToken(ctx.accountId);
      return { ev, ctx };
    });
    const connected = contexts.filter((c) => c.ctx.token);
    if (connected.length > 0) {
      const label = status === 'accepted' ? 'Sim' : status === 'declined' ? 'Não' : 'Talvez';
      const ok = await confirmWorkspaceAction({
        title: `Responder "${label}" no Google Agenda?`,
        description: `Sua confirmação para "${connected[0].ev.title}" será enviada por ${connected
          .map((c) => c.ctx.accountEmail)
          .join(', ')}.${
          opts?.scope === 'all' && connected.some((c) => c.ev.recurringEventId || this.isSeriesMaster(c.ev))
            ? ' Vale para toda a série.'
            : ''
        }`,
        confirmLabel: 'Enviar resposta',
      });
      if (!ok) return false;
    }

    const failed: string[] = [];
    const done = new Map<string, string>();
    const answered: Array<{ accId: string; email: string; seriesId: string; calendarId: string; token: string; color?: string }> = [];
    for (const ev of targets) {
      const ctx = contexts.find((c) => c.ev === ev)?.ctx;
      const email = ctx?.accountEmail || ev.accountEmail || this.cloudUser?.email || '';
      try {
        const calendarId = ev.rawCalendarId || ctx?.rawCalendarId || 'primary';
        const master = this.isSeriesMaster(ev);
        const seriesId = opts?.scope === 'all' ? ev.recurringEventId || (master ? ev.id : undefined) : undefined;
        let remoteId = seriesId || ev.id;
        if (ctx?.token && email) {
          if (master && !seriesId) remoteId = (await this.occurrenceOfMaster(ctx.token, ev, calendarId)).id;
          await rsvpCalendarEventRemote(ctx.token, calendarId, remoteId, email, status);
          if (seriesId || master) {
            answered.push({
              accId: this.eventAccountId(ev),
              email,
              seriesId: seriesId || ev.id,
              calendarId,
              token: ctx.token,
              color: ev.color,
            });
          }
        }
        if (!master) done.set(getCalendarEventKey(ev), email);
      } catch (err) {
        if (targets.length === 1) throw err;
        failed.push(email);
      }
    }

    const next = this.currentCalendarEvents().map((ev) => {
      const series = opts?.scope === 'all'
        ? answered.find((a) => a.accId === this.eventAccountId(ev) && ev.recurringEventId === a.seriesId)
        : undefined;
      const email = done.get(getCalendarEventKey(ev)) ?? series?.email;
      if (email === undefined) return ev;
      const guests = ev.guests || [];
      const lower = email.toLowerCase();
      const mine = email ? guests.some((g) => g.email?.toLowerCase() === lower) : false;
      return {
        ...ev,
        guests: mine
          ? guests.map((g) => (g.email?.toLowerCase() === lower ? { ...g, responseStatus: status } : g))
          : [
              { name: this.cloudUser?.name || 'Você', email: email || 'voce@workspace.local', responseStatus: status },
              ...guests,
            ],
      };
    });
    this.storeCalendarEvents(next);
    await Promise.all(
      answered.map((a) =>
        this.reloadSeries(
          a.token,
          { accountId: a.accId, accountEmail: a.email },
          a.calendarId,
          a.seriesId,
          a.color,
        ),
      ),
    );
    if (failed.length > 0) throw new Error(`Resposta não enviada por ${failed.join(', ')}.`);
    return true;
  }

  async createCalendar(input: { name: string; accountId: string; color?: string }): Promise<CalendarListEntry> {
    const name = (input.name || '').trim();
    if (!name) throw new Error('Informe o nome da agenda.');
    const resolved = this.strictToken(input.accountId);
    if (!resolved.token) throw this.reconnectError(resolved.accountEmail);
    let created: { id: string; summary?: string };
    try {
      created = await createCalendarRemote(resolved.token, name);
    } catch (err) {
      if (isMissingScopeError(err)) {
        throw new Error(`Autorize novamente a conta ${resolved.accountEmail} para criar agendas.`);
      }
      throw err;
    }
    const account = this.getConnectedAccounts({ capability: 'calendar' }).find((a) => a.id === resolved.accountId);
    const color = input.color || account?.color || '#039BE5';
    const entry = tagCalendarWithAccount(
      { id: created.id, rawCalendarId: created.id, name: created.summary || name, color, checked: true, accessRole: 'owner' },
      { accountId: resolved.accountId, accountEmail: resolved.accountEmail, accountColor: account?.color || color },
    );
    if (input.color) {
      const colors = this.readStore<Record<string, string>>('workspace_calendar_colors_v1', {});
      this.writeStoreLocalOnly('workspace_calendar_colors_v1', { ...colors, [entry.id]: input.color });
    }
    this.writeStore('workspace_calendars_v2', [
      ...this.readStore<CalendarListEntry[]>('workspace_calendars_v2', []),
      entry,
    ]);
    return entry;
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
    let failed = 0;
    for (let i = 0; i < holds.length; i += 1) {
      const hold = holds[i];
      const resolved = this.resolveAccountTokenStrict(hold.accountId);
      let persistedHold: CalendarEvent = {
        ...hold,
        id: `ev_hold_${Date.now()}_${i}`,
      };
      try {
        const token = this.requireToken(hold.accountId);
        if (token) {
          const remote = await createCalendarEventRemote(token, { ...hold, calendarId: 'primary' });
          persistedHold = tagEventWithAccount(
            { ...persistedHold, ...remote },
            {
              accountId: resolved.accountId || hold.accountId,
              accountEmail: resolved.accountEmail || hold.accountEmail,
              accountColor: hold.accountColor,
            },
          );
        }
      } catch {
        failed += 1;
        continue;
      }
      createdHolds.push(persistedHold);
    }

    if (createdHolds.length > 0) {
      this.storeCalendarEvents([...createdHolds, ...this.currentCalendarEvents()]);
    }
    return {
      created: createdHolds,
      skipped: Math.max(0, totalOtherAccounts - holds.length) + failed,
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
      const missing = Array.from(this.chatMissingFeatures.get(acc.id) || []);
      const extra = missing.length > 0 ? { missingFeatures: missing } : {};
      if (recorded) return { ...recorded, ...extra };
      if (acc.status !== 'connected') {
        return {
          accountId: acc.id,
          accountEmail: acc.email,
          status: 'disconnected',
          message: 'Reconecte esta conta Google para atualizar conversas.',
        };
      }
      return { accountId: acc.id, accountEmail: acc.email, status: 'connected', ...extra };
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

  private chatSession(spaceId: string): { accountId: string; spaceName: string; token: string } | null {
    const { accountId, spaceName } = parseNamespacedChatSpaceId(spaceId);
    if (!accountId || !spaceName || spaceName.includes('demo_') || spaceName.includes('local_')) return null;
    const token = getWorkspaceAccessToken(accountId);
    return token ? { accountId, spaceName, token } : null;
  }

  private markChatFeatureMissing(accId: string, feature: 'names' | 'members' | 'readState'): void {
    const set = this.chatMissingFeatures.get(accId) || new Set<string>();
    set.add(feature);
    this.chatMissingFeatures.set(accId, set);
  }

  private confirmChatUserId(accId: string, userName: string): void {
    const id = userName.startsWith('users/') ? userName.slice('users/'.length) : '';
    if (!id || this.chatUserIds.get(accId) === id) return;
    this.chatUserIds.set(accId, id);
    // Messages cached before the id was known were guessed by name.
    const map = this.getStoredChatMessagesMap();
    let changed = false;
    for (const [spaceId, list] of Object.entries(map)) {
      if (parseNamespacedChatSpaceId(spaceId).accountId !== accId) continue;
      map[spaceId] = list.map((m) => {
        if (!m.senderUserId || m.isFromMe === (m.senderUserId === userName)) return m;
        changed = true;
        return { ...m, isFromMe: m.senderUserId === userName };
      });
    }
    if (changed) this.writeStoreLocalOnly('workspace_chat_messages_v1', map);
  }

  /**
   * The account's own id in Chat ('' until proven): asked by e-mail as a member of a space;
   * userinfo.sub only counts after it shows up among members or senders.
   */
  private async chatUserId(accId: string, token: string, spaceName: string, seen: string[] = []): Promise<string> {
    const known = () => this.chatUserIds.get(accId) || '';
    if (known()) return known();
    let lookup = this.chatIdentityLookups.get(accId);
    if (!lookup && (this.chatIdentityRetryAt.get(accId) || 0) <= Date.now()) {
      const email = this.resolveAccountEmail(accId) || accId;
      lookup = fetchChatMemberRemote(token, spaceName, email)
        .then((membership) => this.confirmChatUserId(accId, membership.member?.name || ''))
        .catch(() => undefined)
        .finally(() => {
          this.chatIdentityLookups.delete(accId);
          if (!known()) this.chatIdentityRetryAt.set(accId, Date.now() + 5 * 60_000);
        });
      this.chatIdentityLookups.set(accId, lookup);
    }
    await lookup;
    if (known()) return known();

    let sub = this.chatSubIds.get(accId);
    if (!sub) {
      sub = await fetchGoogleUserIdRemote(token).catch(() => '');
      if (sub) this.chatSubIds.set(accId, sub);
    }
    const candidate = `users/${sub}`;
    const proven =
      Boolean(sub) &&
      (seen.includes(candidate) ||
        Array.from(this.chatMembers).some(
          ([spaceId, members]) =>
            parseNamespacedChatSpaceId(spaceId).accountId === accId && members.some((m) => m.member?.name === candidate),
        ));
    if (proven) this.confirmChatUserId(accId, candidate);
    return known();
  }

  private async resolveChatPeople(accId: string, token: string, userNames: string[]): Promise<Map<string, ChatPersonInfo>> {
    const cache = this.chatPeople.get(accId) || new Map<string, ChatPersonInfo>();
    this.chatPeople.set(accId, cache);
    const missing = Array.from(new Set(userNames))
      .filter((n) => n.startsWith('users/') && !cache.has(n))
      .map((n) => n.slice('users/'.length))
      .filter((id) => /^\d+$/.test(id));
    if (missing.length > 0) {
      try {
        const found = await fetchPeopleByIdRemote(token, missing);
        for (const id of missing) cache.set(`users/${id}`, found.get(id) || {});
      } catch (err) {
        if (isMissingScopeError(err) || /\(403\)/.test(err instanceof Error ? err.message : '')) {
          this.markChatFeatureMissing(accId, 'names');
        }
      }
    }
    return cache;
  }

  private async chatSpaceMembersRaw(spaceId: string, token: string, spaceName: string) {
    const cached = this.chatMembers.get(spaceId);
    if (cached) return cached;
    const members = await fetchChatMembersRemote(token, spaceName);
    this.chatMembers.set(spaceId, members);
    return members;
  }

  private async normalizeChatMessages(
    accId: string,
    token: string,
    spaceId: string,
    spaceName: string,
    raws: RemoteChatMessage[],
  ): Promise<GoogleChatMessage[]> {
    const rec = this.getConnectedAccounts({ capability: 'chat' }).find((a) => a.id === accId);
    const [userId, avatarMap] = await Promise.all([
      this.chatUserId(accId, token, spaceName, raws.map((m) => m.sender?.name || '')),
      this.ensureChatAvatarMap(accId, token),
    ]);
    const people = await this.resolveChatPeople(
      accId,
      token,
      raws.map((m) => m.sender?.name || ''),
    );
    const memberNameByUserId = new Map<string, string>();
    for (const m of this.chatMembers.get(spaceId) || []) {
      if (m.member?.name && m.member.displayName) memberNameByUserId.set(m.member.name, m.member.displayName);
    }
    for (const [name, info] of people) if (info.name) memberNameByUserId.set(name, info.name);
    if (userId && rec?.name) memberNameByUserId.set(`users/${userId}`, rec.name);
    return raws.map((m) =>
      normalizeGoogleChatMessage(m, spaceId, spaceName, {
        accountId: accId,
        accountEmail: rec?.email || accId,
        accountColor: rec?.color || pickAccountColor(accId),
        currentUserId: userId || undefined,
        currentUserName: rec?.name,
        currentUserAvatar: isSafeImageUrl(rec?.avatar) ? rec?.avatar : undefined,
        memberNameByUserId,
        avatarLookup: (nameOrId) =>
          nameOrId ? people.get(nameOrId)?.avatar || avatarMap.get(nameOrId.trim().toLowerCase()) : undefined,
      }),
    );
  }

  /** Reloads the open conversation: new, edited and deleted messages. */
  async getChatMessages(spaceId: string): Promise<GoogleChatMessage[]> {
    const local = this.getStoredChatMessagesMap()[spaceId] || [];
    const session = this.chatSession(spaceId);
    if (!session) return local;
    const { accountId, spaceName, token } = session;
    try {
      const page = await fetchChatSpaceMessagesPageRemote(token, spaceName, 50, undefined, { showDeleted: true });
      if (!this.chatNextPageTokens.has(spaceId)) this.chatNextPageTokens.set(spaceId, page.nextPageToken);
      const live = await this.normalizeChatMessages(
        accountId,
        token,
        spaceId,
        spaceName,
        page.messages.filter((m) => !m.deleteTime),
      );
      if (isAccountRemoved(accountId)) return [];
      const times = page.messages.map((m) => Date.parse(m.createTime || '')).filter(Number.isFinite);
      const oldest = page.nextPageToken && times.length ? Math.min(...times) : -Infinity;
      const newest = times.length ? Math.max(...times) : -Infinity;
      const liveIds = new Set(live.map((m) => m.id));
      const map = this.getStoredChatMessagesMap();
      const kept = (map[spaceId] || []).filter(
        (m) => liveIds.has(m.id) || m.timestampMs < oldest || m.timestampMs > newest,
      );
      map[spaceId] = mergeChatMessages(kept, live);
      this.writeStoreLocalOnly('workspace_chat_messages_v1', map);
      return map[spaceId];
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
    const local = this.getStoredChatMessagesMap()[spaceId] || [];
    const pageToken = this.chatNextPageTokens.get(spaceId);
    const session = this.chatSession(spaceId);
    if (!pageToken || !session) {
      return { messages: local, hasMore: false };
    }
    const { accountId, spaceName, token } = session;
    const page = await fetchChatSpaceMessagesPageRemote(token, spaceName, 30, pageToken, { showDeleted: true });
    this.chatNextPageTokens.set(spaceId, page.nextPageToken);
    const older = await this.normalizeChatMessages(
      accountId,
      token,
      spaceId,
      spaceName,
      page.messages.filter((m) => !m.deleteTime),
    );
    if (isAccountRemoved(accountId)) {
      this.chatNextPageTokens.delete(spaceId);
      return { messages: [], hasMore: false };
    }
    const map = this.getStoredChatMessagesMap();
    map[spaceId] = mergeChatMessages(map[spaceId] || [], older);
    this.writeStoreLocalOnly('workspace_chat_messages_v1', map);
    return { messages: map[spaceId], hasMore: Boolean(page.nextPageToken) };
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
    const session = this.chatSession(spaceId);
    if (!session) return [];
    const { accountId, spaceName, token } = session;
    try {
      this.chatMembers.delete(spaceId);
      const [remote, avatarMap] = await Promise.all([
        this.chatSpaceMembersRaw(spaceId, token, spaceName),
        this.ensureChatAvatarMap(accountId, token),
      ]);
      const people = await this.resolveChatPeople(accountId, token, remote.map((m) => m.member?.name || ''));
      return remote.map((m, idx) => {
        const person = people.get(m.member?.name || '');
        const displayName = m.member?.displayName?.trim() || person?.name || UNNAMED_CHAT_PERSON;
        const avatar = person?.avatar || avatarMap.get(displayName.toLowerCase());
        return {
          id: m.member?.name || m.name || `member_${idx}`,
          displayName,
          ...(avatar ? { avatar } : {}),
          ...(person?.email ? { email: person.email } : {}),
          type: m.member?.type,
          role: m.role,
        };
      });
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
    const local = target?.isDemo || !parsed.accountId || !parsed.spaceName || /demo_|local_/.test(parsed.spaceName);
    if (!target || local) return next;
    const token = getWorkspaceAccessToken(parsed.accountId);
    const ok = token
      ? await updateChatSpaceReadStateRemote(token, parsed.spaceName, new Date(readAtMs).toISOString()).catch(() => false)
      : false;
    if (ok) return next;
    this.writeStoreLocalOnly(
      'workspace_chat_spaces_v1',
      (await this.getChatSpaces()).map((sp) =>
        sp.id === spaceId ? { ...sp, unreadCount: target.unreadCount, lastReadTimeMs: target.lastReadTimeMs } : sp,
      ),
    );
    if (!token) throw this.reconnectError(target.accountEmail || parsed.accountId);
    throw new Error('O Google não marcou a conversa como lida. Tente novamente.');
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

    const failed = new Map<string, ChatSpace>();
    await mapWithConcurrency(toSyncRemote, 4, async (sp) => {
      const session = this.chatSession(sp.id);
      const readAtIso = new Date(Math.max(nowMs, (sp.lastMessageTimeMs || 0) + 1000)).toISOString();
      const ok = session
        ? await updateChatSpaceReadStateRemote(session.token, session.spaceName, readAtIso).catch(() => false)
        : false;
      if (!ok) failed.set(sp.id, sp);
    });
    if (failed.size === 0) return next;
    this.writeStoreLocalOnly(
      'workspace_chat_spaces_v1',
      (await this.getChatSpaces()).map((sp) => {
        const before = failed.get(sp.id);
        return before ? { ...sp, unreadCount: before.unreadCount, lastReadTimeMs: before.lastReadTimeMs } : sp;
      }),
    );
    throw new Error(`${failed.size} de ${toSyncRemote.length} conversas não foram marcadas como lidas.`);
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
    const local = !parsed.accountId || !parsed.spaceName || /demo_|local_/.test(parsed.spaceName);
    if (!target || target.isDemo || local) return next;
    const ok = token
      ? await updateChatSpaceReadStateRemote(token, parsed.spaceName, new Date(nextReadMs).toISOString()).catch(() => false)
      : false;
    if (ok) return next;
    this.writeStoreLocalOnly(
      'workspace_chat_spaces_v1',
      (await this.getChatSpaces()).map((sp) =>
        sp.id === spaceId ? { ...sp, unreadCount: target.unreadCount, lastReadTimeMs: target.lastReadTimeMs } : sp,
      ),
    );
    if (!token) throw this.reconnectError(target.accountEmail || parsed.accountId);
    throw new Error('O Google não alterou o status de leitura. Tente novamente.');
  }

  /** pt-BR message for a failed Chat action, keeping Google's own text when it helps. */
  private chatActionError(err: unknown, accountEmail: string): Error {
    if (err instanceof GoogleChatPermissionError) {
      return new Error(`Autorize novamente a conta ${accountEmail} para fazer isso no Chat. ${err.message}`);
    }
    if (err instanceof GoogleChatSetupError) {
      return new Error(`Chat API desativada ou app de Chat não configurado no Google Cloud. Google: ${err.message}`);
    }
    if (err instanceof GoogleChatUnsupportedAccountError) {
      return new Error(`O Google não liberou o Chat para ${accountEmail}. Google: ${err.message}`);
    }
    if (err instanceof GoogleApiQuotaError) return new Error('O Google limitou as ações. Tente em um minuto.');
    if (err instanceof Error && (err.name === 'TypeError' || err.name === 'RequestTimeoutError' || err.name === 'AbortError')) {
      return new Error('Sem resposta do Google. Verifique a conexão e confira a conversa antes de repetir.');
    }
    return err instanceof Error ? err : new Error('Falha no Google Chat.');
  }

  private storeChatSpace(space: ChatSpace): Promise<ChatSpace[]> {
    return this.getChatSpaces().then((current) => {
      const next = deduplicateChatSpaces([space, ...current.filter((s) => s.id !== space.id)]);
      this.writeStoreLocalOnly('workspace_chat_spaces_v1', next);
      return next;
    });
  }

  async createChatSpace(input: {
    displayName: string;
    spaceType: 'SPACE' | 'GROUP_CHAT' | 'DIRECT_MESSAGE';
    accountId?: string;
    recipientEmail?: string;
    memberEmails?: string[];
  }): Promise<{ space: ChatSpace; spaces: ChatSpace[] }> {
    const memberEmails = Array.from(new Set((input.memberEmails || []).map((e) => e.trim()).filter(Boolean)));
    const cleanName = (input.displayName || input.recipientEmail || memberEmails.join(', ')).trim();
    if (!cleanName) throw new Error('Informe um nome ou e-mail para a conversa.');
    if (input.spaceType === 'DIRECT_MESSAGE' && !input.recipientEmail?.trim()) {
      throw new Error('Informe o e-mail de quem vai receber a mensagem.');
    }
    const resolved = this.strictToken(input.accountId);
    if (!resolved.accountId) throw new Error('Conecte uma conta Google para criar conversas.');
    if (!resolved.token) throw this.reconnectError(resolved.accountEmail);
    const account = this.getConnectedAccounts().find((a) => normalizeAccountId(a.id || a.email) === resolved.accountId);
    let remote;
    try {
      remote = await createChatSpaceRemote(resolved.token, {
        displayName: cleanName,
        spaceType: input.spaceType,
        recipientEmail: input.recipientEmail,
        memberEmails,
      });
    } catch (err) {
      throw this.chatActionError(err, resolved.accountEmail);
    }
    const createdSpace = normalizeGoogleChatSpace(
      remote,
      { accountId: resolved.accountId, accountEmail: resolved.accountEmail, accountColor: account?.color || '#059669' },
      cleanName,
    );
    const spaces = await this.storeChatSpace(createdSpace);
    return { space: createdSpace, spaces };
  }

  async addChatMembers(
    spaceId: string,
    emails: string[],
  ): Promise<{ added: string[]; failed: Array<{ email: string; reason: string }> }> {
    const { accountId } = parseNamespacedChatSpaceId(spaceId);
    const session = this.chatSession(spaceId);
    if (!session) throw this.reconnectError(this.resolveAccountEmail(accountId) || accountId);
    const added: string[] = [];
    const failed: Array<{ email: string; reason: string }> = [];
    for (const email of Array.from(new Set(emails.map((e) => e.trim()).filter(Boolean)))) {
      try {
        await addChatMemberRemote(session.token, session.spaceName, email);
        added.push(email);
      } catch (err) {
        let reason = this.chatActionError(err, this.resolveAccountEmail(accountId) || accountId).message;
        if (isMissingScopeError(err)) this.markChatFeatureMissing(accountId, 'members');
        if (/\(409\)/.test(reason)) reason = 'Já participa da conversa.';
        failed.push({ email, reason });
      }
    }
    if (added.length > 0) this.chatMembers.delete(spaceId);
    return { added, failed };
  }

  /** Connected accounts that see the same Google space. */
  getSpaceIdentities(spaceId: string): Array<{ accountId: string; accountEmail: string; accountColor: string; spaceId: string }> {
    const { spaceName } = parseNamespacedChatSpaceId(spaceId);
    return this.readStore<ChatSpace[]>('workspace_chat_spaces_v1', [])
      .filter((s) => s.spaceName === spaceName && !isAccountRemoved(s.accountId))
      .map((s) => ({ accountId: s.accountId, accountEmail: s.accountEmail, accountColor: s.accountColor, spaceId: s.id }));
  }

  /** Google Chat has no search API: looks at loaded messages; deep also reads back the 10 most recent spaces per account. */
  async searchChat(
    query: string,
    accountId?: string,
    opts?: { deep?: boolean; onProgress?: (done: number, total: number, failed: number) => void },
  ): Promise<Array<{ message: GoogleChatMessage; space: ChatSpace }>> {
    const needle = (query || '').trim().toLowerCase();
    if (!needle) return [];
    const norm = accountId && accountId !== 'all' ? normalizeAccountId(accountId) : '';
    const spaces = (await this.getChatSpaces()).filter((s) => !norm || normalizeAccountId(s.accountId) === norm);
    if (opts?.deep) await this.loadChatSearchHistory(spaces, opts.onProgress);
    const messages = this.getStoredChatMessagesMap();
    const hits: Array<{ message: GoogleChatMessage; space: ChatSpace }> = [];
    for (const space of spaces) {
      for (const message of mergeChatMessages(this.chatSearchMessages.get(space.id) || [], messages[space.id] || [])) {
        const haystack = [message.text, message.senderName, ...(message.attachments || []).map((a) => a.name)];
        if (haystack.some((v) => v?.toLowerCase().includes(needle))) hits.push({ message, space });
      }
    }
    return hits.sort((a, b) => b.message.timestampMs - a.message.timestampMs).slice(0, 200);
  }

  /** At most 2 pages of 100 per space, kept in memory only. */
  private async loadChatSearchHistory(
    spaces: ChatSpace[],
    onProgress?: (done: number, total: number, failed: number) => void,
  ): Promise<void> {
    const byAccount = new Map<string, ChatSpace[]>();
    for (const space of [...spaces].sort((a, b) => b.lastMessageTimeMs - a.lastMessageTimeMs)) {
      const list = byAccount.get(space.accountId) || [];
      if (list.length < 10) byAccount.set(space.accountId, [...list, space]);
    }
    const total = Array.from(byAccount.values()).reduce((n, list) => n + list.length, 0);
    let done = 0;
    let failed = 0;
    onProgress?.(0, total, 0);
    const load = async (space: ChatSpace): Promise<boolean> => {
      const session = this.chatSession(space.id);
      if (!session) return false;
      try {
        const raws: RemoteChatMessage[] = [];
        let pageToken: string | undefined;
        for (let n = 0; n < 2; n += 1) {
          const page = await fetchChatSpaceMessagesPageRemote(session.token, session.spaceName, 100, pageToken);
          raws.push(...page.messages);
          pageToken = page.nextPageToken;
          if (!pageToken) break;
        }
        const found = await this.normalizeChatMessages(
          session.accountId,
          session.token,
          space.id,
          session.spaceName,
          raws,
        );
        if (isAccountRemoved(session.accountId)) return false;
        this.chatSearchMessages.set(space.id, found);
        return true;
      } catch {
        return false; // the loaded messages of this space are still searched
      }
    };
    await Promise.all(
      Array.from(byAccount.values()).map((list) =>
        mapWithConcurrency(list, 4, async (space) => {
          if (!this.chatSearchMessages.has(space.id)) {
            let running = this.chatSearchLoading.get(space.id);
            if (!running) {
              running = load(space).finally(() => this.chatSearchLoading.delete(space.id));
              this.chatSearchLoading.set(space.id, running);
            }
            if (!(await running)) failed += 1;
          }
          done += 1;
          onProgress?.(done, total, failed);
        }),
      ),
    );
  }

  async downloadChatAttachment(spaceId: string, messageId: string, attachmentName: string): Promise<Blob> {
    const { accountId } = parseNamespacedChatSpaceId(spaceId);
    const session = this.chatSession(spaceId);
    if (!session) throw this.reconnectError(this.resolveAccountEmail(accountId) || accountId);
    const message =
      (this.getStoredChatMessagesMap()[spaceId] || []).find((m) => m.id === messageId) ||
      this.chatSearchMessages.get(spaceId)?.find((m) => m.id === messageId);
    const attachment = message?.attachments?.find(
      (a) => a.resourceName === attachmentName || a.name === attachmentName,
    );
    if (attachment?.driveFileId) return downloadChatDriveFileRemote(session.token, attachment.driveFileId);
    if (!attachment?.mediaResourceName) throw new Error('Anexo indisponível. Abra a conversa de novo e repita.');
    try {
      return await downloadChatMediaRemote(session.token, attachment.mediaResourceName);
    } catch (err) {
      throw this.chatActionError(err, this.resolveAccountEmail(accountId) || accountId);
    }
  }

  async syncChatNow(
    targetAccountId?: string,
    opts?: { full?: boolean },
  ): Promise<{
    spaces: ChatSpace[];
    messagesBySpace: Record<string, GoogleChatMessage[]>;
    meta: ChatSyncMeta;
    syncedAccounts?: string[];
    failedAccounts?: string[];
  }> {
    const connectedIds = getConnectedAccountIds();
    const normTarget = targetAccountId && targetAccountId !== 'all' ? normalizeAccountId(targetAccountId) : '';
    const accountsToSync = normTarget
      ? connectedIds.includes(normTarget) || Boolean(getWorkspaceAccessToken(normTarget))
        ? [normTarget]
        : []
      : connectedIds;

    const outcomes = await Promise.all(
      accountsToSync.map((accId) => {
        let running = this.chatSyncInFlight.get(accId);
        if (!running) {
          running = this.syncChatAccount(accId, Boolean(opts?.full)).finally(() => this.chatSyncInFlight.delete(accId));
          this.chatSyncInFlight.set(accId, running);
        }
        return running;
      }),
    );
    return {
      spaces: await this.getChatSpaces(),
      messagesBySpace: this.getStoredChatMessagesMap(),
      meta: this.getChatSyncMeta(),
      syncedAccounts: accountsToSync.filter((_, i) => outcomes[i]),
      failedAccounts: accountsToSync.filter((_, i) => !outcomes[i]),
    };
  }

  /** True when the account was read (or the Google account simply has no Chat). */
  private async syncChatAccount(accId: string, full: boolean): Promise<boolean> {
    const token = getWorkspaceAccessToken(accId);
    if (!token) return false;
    const storedAccounts = this.getConnectedAccounts({ capability: 'chat' });
    const rec = storedAccounts.find((a) => a.id === accId);
    const accountEmail = rec?.email || accId;
    const accountColor = rec?.color || pickAccountColor(accId, storedAccounts);
    const diagnose = (status: ChatAccountDiagnostics['status'], message?: string, setupUrl?: string) =>
      this.chatAccountDiagnostics.set(accId, {
        accountId: accId,
        accountEmail,
        status,
        ...(message ? { message } : {}),
        ...(setupUrl ? { setupUrl } : {}),
      });

    if ((this.chatBackoffUntil.get(accId) || 0) > Date.now()) return false;

    try {
      const { spaces: remoteSpaces, truncated } = await fetchChatSpacesRemote(token);
      const avatarMap = await this.ensureChatAvatarMap(accId, token);
      const existing = new Map(
        this.readStore<ChatSpace[]>('workspace_chat_spaces_v1', [])
          .filter((s) => !s.isDemo && normalizeAccountId(s.accountId) === accId)
          .map((s) => [s.id, s]),
      );
      const cachedMessages = this.getStoredChatMessagesMap();
      const sorted = [...remoteSpaces].sort(
        (a, b) => (Date.parse(b.lastActiveTime || '') || 0) - (Date.parse(a.lastActiveTime || '') || 0),
      );

      let budget = 60;
      let quotaHit: GoogleApiQuotaError | null = null;
      let permissionError: GoogleChatPermissionError | null = null;
      const fetched = new Map<string, { messages: GoogleChatMessage[]; replace: boolean }>();

      // At most 10 read states per account per cycle: changed spaces, then the longest unchecked ones.
      const idOf = (raw: (typeof sorted)[number]) =>
        normalizeGoogleChatSpace(raw, { accountId: accId, accountEmail, accountColor }).id;
      const isChanged = (id: string, activity?: string) =>
        full || !existing.has(id) || !cachedMessages[id] || existing.get(id)!.lastActiveTime !== activity;
      const changedIds = sorted.filter((raw) => isChanged(idOf(raw), raw.lastActiveTime)).map(idOf);
      const changedSet = new Set(changedIds);
      const waitingIds = sorted
        .map(idOf)
        .filter((id) => !changedSet.has(id))
        .filter((id) => (existing.get(id)?.unreadCount || 0) > 0 || !this.chatReadStateCheckedAt.has(id))
        .sort((a, b) => (this.chatReadStateCheckedAt.get(a) || 0) - (this.chatReadStateCheckedAt.get(b) || 0));
      const readTargets = new Set([...changedIds, ...waitingIds].slice(0, 10));

      const hydrated = await mapWithConcurrency(sorted, 4, async (raw) => {
        const space = normalizeGoogleChatSpace(raw, { accountId: accId, accountEmail, accountColor });
        const prev = existing.get(space.id);
        const cached = cachedMessages[space.id];
        const hydrate = changedSet.has(space.id) && !quotaHit && budget > 0;
        if (hydrate) budget -= 1;

        space.lastMessageTimeMs = Math.max(
          Date.parse(raw.lastActiveTime || '') || 0,
          prev?.lastMessageTimeMs || 0,
        );
        space.lastMessageText = prev?.lastMessageText;
        space.lastMessageSender = prev?.lastMessageSender;
        space.lastActiveTime = prev?.lastActiveTime;
        space.avatar = prev?.avatar;
        const unnamed = !raw.displayName;
        if (unnamed && prev?.displayName) space.displayName = prev.displayName;
        let remoteLastReadTimeIso: string | null | undefined;
        let hasRemoteReadState = false;

        const readState = async () => {
          if (!readTargets.has(space.id) || quotaHit) return;
          try {
            const state = await fetchChatSpaceReadStateRemote(token, space.spaceName);
            this.chatReadStateCheckedAt.set(space.id, Date.now());
            if (state) {
              hasRemoteReadState = true;
              remoteLastReadTimeIso = state.lastReadTime ?? null;
            }
          } catch (err) {
            if (err instanceof GoogleApiQuotaError) quotaHit = err;
            else if (err instanceof GoogleChatPermissionError) this.markChatFeatureMissing(accId, 'readState');
          }
        };

        if (hydrate) {
          try {
            if (unnamed && (!prev || !prev.lastActiveTime || prev.displayName.includes(UNNAMED_CHAT_PERSON))) {
              const members = await this.chatSpaceMembersRaw(space.id, token, space.spaceName);
              const userId = await this.chatUserId(accId, token, space.spaceName);
              const others = members.filter((m) => m.member?.name && m.member.name !== `users/${userId}`);
              const people = await this.resolveChatPeople(accId, token, others.map((m) => m.member!.name!));
              const named = others.map((m) => ({
                name: m.member?.displayName?.trim() || people.get(m.member!.name!)?.name || UNNAMED_CHAT_PERSON,
                avatar: people.get(m.member!.name!)?.avatar,
              }));
              const visible = userId ? named : named.filter((n) => n.name !== rec?.name);
              if (visible.length > 0) {
                space.displayName = visible.slice(0, 3).map((n) => n.name).join(', ');
                space.avatar = visible[0].avatar || avatarMap.get(visible[0].name.toLowerCase()) || space.avatar;
              }
            }

            // From the activity already loaded, not the last cached message: an own send would skip older replies.
            const seenMs = Date.parse(prev?.lastActiveTime || '');
            const since = cached?.length && seenMs ? new Date(seenMs - 60_000).toISOString() : undefined;
            let raws: RemoteChatMessage[] = [];
            // Without a known starting point the cache cannot be joined to the newest page.
            let replace = Boolean(cached?.length) && !since;
            if (since) {
              let pageToken: string | undefined;
              for (let n = 0; n < 5; n += 1) {
                const page = await fetchChatSpaceMessagesPageRemote(token, space.spaceName, 100, pageToken, {
                  createdAfter: since,
                });
                raws.push(...page.messages);
                pageToken = page.nextPageToken;
                if (!pageToken) break;
              }
              // Gap too large: drop the cache so older pages refill it from the newest message.
              replace = Boolean(pageToken);
            }
            if (!since || replace) {
              const page = await fetchChatSpaceMessagesPageRemote(token, space.spaceName, 30);
              raws = page.messages;
              this.chatNextPageTokens.set(space.id, page.nextPageToken);
            }
            const messages = await this.normalizeChatMessages(accId, token, space.id, space.spaceName, raws);
            fetched.set(space.id, { messages, replace });
            space.lastActiveTime = raw.lastActiveTime;
            await readState();
          } catch (err) {
            if (err instanceof GoogleApiQuotaError) quotaHit = err;
            else if (err instanceof GoogleChatPermissionError) permissionError = err;
          }
        } else {
          // Read elsewhere does not move lastActiveTime.
          await readState();
        }

        const next = fetched.get(space.id);
        const messages = next
          ? next.replace
            ? next.messages
            : mergeChatMessages(cached || [], next.messages)
          : cached || [];
        const latest = messages[messages.length - 1];
        if (latest) {
          space.lastMessageText = latest.text || latest.attachments?.[0]?.name || (latest.gifUrls ? 'GIF' : '');
          space.lastMessageSender = latest.isFromMe ? 'Você' : latest.senderName;
          space.lastMessageTimeMs = latest.timestampMs;
        }
        const unread = computeChatSpaceUnreadCount({
          messages,
          spaceLastActiveMs: space.lastMessageTimeMs,
          remoteLastReadTimeIso,
          hasRemoteReadState,
          existingUnreadCount: prev?.unreadCount ?? 0,
          existingLastMessageMs: prev?.lastMessageTimeMs ?? 0,
        });
        space.unreadCount = unread.unreadCount;
        space.lastReadTimeMs = unread.lastReadTimeMs ?? prev?.lastReadTimeMs;
        return space;
      });

      if (isAccountRemoved(accId)) return false;

      // Re-read after the requests: the user may have sent or read something meanwhile.
      const messagesMap = this.getStoredChatMessagesMap();
      for (const [spaceId, next] of fetched) {
        messagesMap[spaceId] = next.replace ? next.messages : mergeChatMessages(messagesMap[spaceId] || [], next.messages);
      }
      const current = this.readStore<ChatSpace[]>('workspace_chat_spaces_v1', []).filter((s) => !s.isDemo);
      const currentById = new Map(current.map((s) => [s.id, s]));
      const freshIds = new Set(hydrated.map((s) => s.id));
      const merged = hydrated.map((s) => {
        const now = currentById.get(s.id);
        return now?.lastReadTimeMs && now.lastReadTimeMs > (s.lastReadTimeMs || 0) && now.lastReadTimeMs >= s.lastMessageTimeMs
          ? { ...s, lastReadTimeMs: now.lastReadTimeMs, unreadCount: 0 }
          : s;
      });
      const others = current.filter(
        (s) => !isAccountRemoved(s.accountId) && (normalizeAccountId(s.accountId) !== accId || (truncated && !freshIds.has(s.id))),
      );
      merged.forEach((s, idx) => {
        if (idx >= 40 && (messagesMap[s.id]?.length || 0) > 30) messagesMap[s.id] = messagesMap[s.id].slice(-30);
      });
      const saved = this.writeStoreLocalOnly('workspace_chat_messages_v1', messagesMap);
      // Activity may only advance for messages that really reached the device.
      const coherent = saved
        ? merged
        : merged.map((s) => (fetched.has(s.id) ? { ...s, lastActiveTime: existing.get(s.id)?.lastActiveTime } : s));
      this.writeStoreLocalOnly('workspace_chat_spaces_v1', deduplicateChatSpaces([...coherent, ...others]));
      this.writeStoreLocalOnly('workspace_chat_last_sync_v1', Date.now());

      const denied = permissionError as GoogleChatPermissionError | null;
      const limited = quotaHit as GoogleApiQuotaError | null;
      if (limited) this.chatBackoffUntil.set(accId, Date.now() + (limited.retryAfterSec || 30) * 1000);
      if (denied) {
        diagnose('needs_chat_permission', denied.message, denied.setupUrl);
      } else if (this.chatMissingFeatures.get(accId)?.has('readState')) {
        diagnose('needs_readstate_permission', 'Autorize novamente para sincronizar as conversas não lidas.');
      } else {
        diagnose('connected', limited ? 'O Google limitou as consultas. O restante chega em instantes.' : undefined);
      }
      return !denied;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha ao sincronizar o Google Chat.';
      if (err instanceof GoogleChatSetupError) {
        diagnose('needs_chat_config', message, err.setupUrl);
      } else if (err instanceof GoogleChatPermissionError) {
        diagnose('needs_chat_permission', message, err.setupUrl);
      } else if (err instanceof GoogleChatUnsupportedAccountError) {
        diagnose('consumer_account_unsupported', `O Google não liberou o Chat para esta conta: ${message}`);
      } else if (err instanceof GoogleApiAuthError) {
        diagnose('disconnected', 'Reconecte esta conta Google para atualizar conversas.');
      } else {
        if (err instanceof GoogleApiQuotaError) {
          this.chatBackoffUntil.set(accId, Date.now() + (err.retryAfterSec || 30) * 1000);
        }
        diagnose(
          'network_error',
          err instanceof GoogleChatApiError || err instanceof GoogleApiQuotaError
            ? message
            : 'Sem conexão com o Google. Nova tentativa em instantes.',
        );
      }
      return err instanceof GoogleChatUnsupportedAccountError;
    }
  }

  async sendChatMessage(
    spaceId: string,
    text: string,
    options?: { threadName?: string; attachments?: File[]; requestId?: string },
  ): Promise<{ success: boolean; message?: GoogleChatMessage; spaces: ChatSpace[]; messages: GoogleChatMessage[] }> {
    const cleanText = (text || '').trim();
    const files = options?.attachments || [];
    const spaces = await this.getChatSpaces();
    const existingList = this.getStoredChatMessagesMap()[spaceId] || [];
    const targetSpace = spaces.find((s) => s.id === spaceId);
    if (!cleanText && files.length === 0) return { success: false, spaces, messages: existingList };
    if (!targetSpace) throw new Error('Conversa não encontrada. Atualize o Chat.');

    const created: GoogleChatMessage[] = [];
    const persist = async (): Promise<{ spaces: ChatSpace[]; messages: GoogleChatMessage[] }> => {
      // The account may have been removed while the message was on its way.
      const owner = normalizeAccountId(targetSpace.accountId);
      if (owner && !targetSpace.isDemo && isAccountRemoved(owner)) {
        return { spaces: await this.getChatSpaces(), messages: [] };
      }
      const map = this.getStoredChatMessagesMap();
      map[spaceId] = mergeChatMessages(map[spaceId] || [], created);
      this.writeStoreLocalOnly('workspace_chat_messages_v1', map);
      const last = created[created.length - 1];
      const next = (await this.getChatSpaces()).map((sp) =>
        sp.id === spaceId && last
          ? {
              ...sp,
              lastMessageText: last.text || last.attachments?.[0]?.name || '',
              lastMessageSender: 'Você',
              lastMessageTimeMs: last.timestampMs,
              unreadCount: 0,
            }
          : sp,
      );
      this.writeStoreLocalOnly('workspace_chat_spaces_v1', next);
      return { spaces: next, messages: map[spaceId] };
    };

    if (targetSpace.isDemo) {
      const now = Date.now();
      created.push({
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
        ...(options?.threadName ? { threadName: options.threadName } : {}),
        createTimeIso: new Date(now).toISOString(),
        timestampMs: now,
        isDemo: true,
      });
    } else {
      const session = this.chatSession(spaceId);
      if (!session) throw this.reconnectError(targetSpace.accountEmail);
      const big = files.find((f) => f.size > CHAT_ATTACHMENT_MAX_BYTES);
      if (big) throw new Error(`"${big.name}" passa do limite de 200 MB.`);
      try {
        const uploaded = [];
        for (const file of files) uploaded.push(await uploadChatAttachmentRemote(session.token, session.spaceName, file));
        const outgoing = applyChatMentions(cleanText, this.mentionablePeople(spaceId, session.accountId));
        // Google Chat takes one file per message.
        for (let i = 0; i < Math.max(1, uploaded.length); i += 1) {
          const remote = await sendChatMessageRemote(session.token, session.spaceName, i === 0 ? outgoing : '', {
            threadName: options?.threadName,
            attachment: uploaded[i],
            requestId: options?.requestId && (i ? `${options.requestId}-${i}` : options.requestId),
          });
          this.confirmChatUserId(session.accountId, remote.sender?.name || '');
          const [message] = await this.normalizeChatMessages(
            session.accountId,
            session.token,
            spaceId,
            session.spaceName,
            [remote],
          );
          message.isFromMe = true;
          created.push(message);
        }
      } catch (err) {
        const failure = this.chatActionError(err, targetSpace.accountEmail);
        if (created.length === 0) throw failure;
        await persist();
        throw new Error(`Só ${created.length} de ${files.length} anexos foram enviados. ${failure.message}`);
      }
    }

    const saved = await persist();
    return { success: true, message: created[0], ...saved };
  }

  /** Token for a write on a real Google Chat message; null for demo and local-only messages. */
  private async chatWriteToken(spaceId: string, messageId: string): Promise<string | null> {
    if (!messageId.startsWith('spaces/')) return null;
    const space = (await this.getChatSpaces()).find((s) => s.id === spaceId);
    if (space?.isDemo) return null;
    const { accountId } = parseNamespacedChatSpaceId(spaceId);
    if (!accountId) return null;
    const token = getWorkspaceAccessToken(accountId);
    if (!token) throw this.reconnectError(space?.accountEmail || accountId);
    return token;
  }

  async toggleChatReaction(
    spaceId: string,
    messageId: string,
    emoji: string,
  ): Promise<GoogleChatMessage[]> {
    const token = await this.chatWriteToken(spaceId, messageId);
    if (!token) {
      const map = this.getStoredChatMessagesMap();
      map[spaceId] = toggleChatMessageReaction(map[spaceId] || [], messageId, emoji);
      this.writeStoreLocalOnly('workspace_chat_messages_v1', map);
      return map[spaceId];
    }
    const { accountId } = parseNamespacedChatSpaceId(spaceId);
    const accountEmail = this.resolveAccountEmail(accountId) || accountId;
    let added: boolean;
    try {
      const { spaceName } = parseNamespacedChatSpaceId(spaceId);
      let userId = await this.chatUserId(accountId, token, spaceName);
      if (!userId) {
        await this.chatSpaceMembersRaw(spaceId, token, spaceName);
        userId = await this.chatUserId(accountId, token, spaceName);
      }
      if (!userId) throw new Error(`Não foi possível identificar a conta ${accountEmail} no Chat. Autorize novamente.`);
      const own = await listOwnChatReactionsRemote(token, messageId, userId, emoji);
      added = own.length === 0;
      if (added) await createChatReactionRemote(token, messageId, emoji);
      else for (const name of own) await deleteChatReactionRemote(token, name);
    } catch (err) {
      throw this.chatActionError(err, accountEmail);
    }
    const map = this.getStoredChatMessagesMap();
    map[spaceId] = setOwnChatReaction(map[spaceId] || [], messageId, emoji, added);
    this.writeStoreLocalOnly('workspace_chat_messages_v1', map);
    return map[spaceId];
  }

  private mentionablePeople(spaceId: string, accountId: string): Array<{ userName: string; displayName: string }> {
    return (this.chatMembers.get(spaceId) || []).map((m) => ({
      userName: m.member?.name || '',
      displayName: m.member?.displayName || this.chatPeople.get(accountId)?.get(m.member?.name || '')?.name || '',
    }));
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

    const token = await this.chatWriteToken(spaceId, messageId);
    if (token) {
      const people = this.mentionablePeople(spaceId, this.chatSession(spaceId)?.accountId || '');
      await updateChatMessageRemote(token, messageId, applyChatMentions(cleanText, people)).catch((err) => {
        throw this.chatActionError(err, this.resolveAccountEmail(parseNamespacedChatSpaceId(spaceId).accountId));
      });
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
    const token = await this.chatWriteToken(spaceId, messageId);
    if (token) {
      const ok = await confirmWorkspaceAction({
        title: 'Excluir mensagem no Google Chat?',
        description: 'A mensagem será removida permanentemente da conversa no Google Chat.',
        confirmLabel: 'Excluir mensagem',
      });
      if (!ok) return { success: false, spaces, messages: current };
      await deleteChatMessageRemote(token, messageId).catch((err) => {
        throw this.chatActionError(err, this.resolveAccountEmail(parseNamespacedChatSpaceId(spaceId).accountId));
      });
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

  private isLocalOnlyEmail(e: EmailItem): boolean {
    return Boolean(e.queuedForSend || e.localPendingSync) || !this.isRemoteGoogleId(String(e.id));
  }

  private wasDeletedRemotely(e: EmailItem, deletedMessageIds: Set<string>): boolean {
    if (deletedMessageIds.size === 0 || this.isLocalOnlyEmail(e)) return false;
    return (e.messageIds?.length ? e.messageIds : [e.id]).every((id) => deletedMessageIds.has(String(id)));
  }

  /** Cached items inside the fetched window that Gmail no longer lists were deleted or moved there. */
  private missingFromWindow(folder: string, fetched: EmailItem[], complete: boolean): (e: EmailItem) => boolean {
    const listed = new Set(fetched.map((e) => e.threadId || e.id));
    const times = fetched.map((e) => e.timestampMs || 0).filter(Boolean);
    const oldest = complete ? -Infinity : times.length ? Math.min(...times) : Infinity;
    return (e) =>
      !this.isLocalOnlyEmail(e) &&
      emailBelongsToFolder(e, folder) &&
      !listed.has(e.threadId || e.id) &&
      (e.timestampMs || 0) > oldest;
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

    // Only one flush at a time, across tabs where the browser supports it.
    return this.withTabLock(`gos-mail-outbox-${norm}`, false, () => this.flushQueuedMail(norm, accountEmail, token));
  }

  private async withTabLock<T>(name: string, busy: T, run: () => Promise<T>): Promise<T> {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (locks) return (await locks.request(name, { ifAvailable: true }, async (lock) => (lock ? run() : busy))) as T;
    if (this.heldLocks.has(name)) return busy;
    this.heldLocks.add(name);
    try {
      return await run();
    } finally {
      this.heldLocks.delete(name);
    }
  }

  /** Re-reads from localStorage, where another tab may have written. */
  private readFresh<T>(key: string, fallback: T): T {
    try {
      if (localStorage.getItem(key) !== null) this.storeCache.delete(key);
    } catch {
      /* keep the cached copy */
    }
    return this.readStore<T>(key, fallback);
  }

  private updateOutboxEntry(clientQueueId: string, patch: Partial<PendingOutboxEntry> | null): void {
    const next = this.readFresh<PendingOutboxEntry[]>(GMAIL_OUTBOX_KEY, []).flatMap((entry) =>
      entry.clientQueueId !== clientQueueId ? [entry] : patch ? [{ ...entry, ...patch }] : [],
    );
    this.writePendingOutbox(next);
  }

  private async flushQueuedMail(norm: string, accountEmail: string, token: string): Promise<boolean> {
    let anySynced = false;
    const epoch = this.sessionEpoch;
    // Entries with no account go out only through the default account.
    const isDefault = this.strictToken().accountId === norm;
    const belongs = (raw: string): boolean => {
      const acc = normalizeAccountId(raw);
      return acc === norm || (isDefault && (!acc || acc === 'local'));
    };
    const matching = this.readFresh<PendingOutboxEntry[]>(GMAIL_OUTBOX_KEY, []).filter((entry) =>
      belongs(entry.accountId || entry.accountEmail || ''),
    );
    const isEntryEmail = (em: EmailItem, entry: PendingOutboxEntry): boolean =>
      em.clientQueueId === entry.clientQueueId || String(em.id) === String(entry.localEmailId);
    const patchEmail = (entry: PendingOutboxEntry, patch: (em: EmailItem) => EmailItem): void => {
      const stored = this.readStore<EmailItem[]>('workspace_emails_v2', []);
      this.writeStoreLocalOnly(
        'workspace_emails_v2',
        deduplicateAndGroupEmailsByThread(stored.map((em) => (isEntryEmail(em, entry) ? patch(em) : em))),
      );
    };

    // Unconfirmed sends leave the automatic queue as a flagged draft.
    const flagUnconfirmed = (entry: PendingOutboxEntry): void => {
      const stored = this.readStore<EmailItem[]>('workspace_emails_v2', []);
      const target = stored.find((em) => isEntryEmail(em, entry));
      const isThread = (target?.messageCount || 1) > 1;
      const draftId = `draft_unconfirmed_${entry.clientQueueId}`;
      const senderName = target?.sender || entry.accountEmail || 'Você';
      const draft: EmailItem = {
        id: draftId,
        threadId: draftId,
        messageIds: [draftId],
        messageCount: 1,
        accountId: norm,
        accountEmail,
        sender: senderName,
        senderInit: senderName[0]?.toUpperCase() || 'V',
        senderEmail: entry.fromAlias || entry.accountEmail || accountEmail,
        to: entry.to,
        cc: entry.cc,
        bcc: entry.bcc,
        subject: `[Confira em Enviados] ${entry.subject || '(Sem assunto)'}`,
        preview: UNCONFIRMED_SEND,
        body: entry.body,
        time: formatEmailDateTime(entry.createdAt),
        timestampMs: entry.createdAt,
        folder: 'drafts',
        category: 'primary',
        read: true,
        hasAttachment: Boolean(entry.attachments?.length),
      };
      const rest = stored.flatMap((em) => {
        if (!isEntryEmail(em, entry)) return [em];
        return isThread ? [{ ...em, queuedForSend: false, localPendingSync: false, clientQueueId: undefined }] : [];
      });
      this.writeStoreLocalOnly('workspace_emails_v2', deduplicateAndGroupEmailsByThread([draft, ...rest]));
      this.updateOutboxEntry(entry.clientQueueId, null);
    };

    for (const queued of matching) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) break;
      const entry = this.readFresh<PendingOutboxEntry[]>(GMAIL_OUTBOX_KEY, []).find(
        (o) => o.clientQueueId === queued.clientQueueId,
      );
      if (!entry) continue;
      if (entry.claimedAt) {
        // An earlier attempt never reported back: hand it to the user instead of risking a duplicate.
        if (Date.now() - entry.claimedAt >= CLAIM_STALE_MS) flagUnconfirmed(entry);
        continue;
      }
      this.updateOutboxEntry(entry.clientQueueId, { claimedAt: Date.now() });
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
        this.updateOutboxEntry(entry.clientQueueId, null);
        patchEmail(entry, (em) => ({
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
        }));
        anySynced = true;
        if (entry.draftId && this.isRemoteGoogleId(entry.draftId)) {
          await deleteGmailDraftRemote(token, entry.draftId).catch(() => undefined);
        }
      } catch (err) {
        if (isUnconfirmedSend(err)) flagUnconfirmed(entry);
        else this.updateOutboxEntry(entry.clientQueueId, { claimedAt: undefined });
        if (isGoogleApiQuotaError(err)) {
          this.recordGmailQuotaBackoff(norm, err);
          break;
        }
      }
    }

    // 2. Sync local offline drafts belonging to this account without duplicating
    if (!this.isGmailInBackoff(norm)) {
      const storedEmails = this.readStore<EmailItem[]>('workspace_emails_v2', []);
      const pendingDrafts = storedEmails.filter((e) => {
        if (e.folder !== 'drafts' || !e.localPendingSync) return false;
        if (Date.now() - (e.timestampMs || 0) < DRAFT_QUIET_MS) return false;
        const eAcc = normalizeAccountId(e.accountId || e.accountEmail || '');
        return belongs(eAcc);
      });

      if (pendingDrafts.length > 0) {
        for (const draft of pendingDrafts) {
          const localId = String(draft.draftId || draft.id);
          // O envio troca o código do rascunho: em edição, cada envio criaria outra cópia no Gmail.
          if (this.openDraftId && [localId, String(draft.id)].includes(this.openDraftId)) continue;
          try {
            const files = await getOfflineFile(draftAttachmentsKey(localId), { fresh: true });
            if (epoch !== this.sessionEpoch) return anySynced;
            const attachments = files ? (JSON.parse(files.content) as EmailAttachment[]) : undefined;
            if (attachments && draftFilesTooBig(attachments)) continue;
            const remote = await saveGmailDraftRemote(token, {
              draftId: draft.draftId && this.isRemoteGoogleId(draft.draftId) ? draft.draftId : undefined,
              to: draft.to || '',
              subject: draft.subject || '(Sem assunto)',
              body: draft.body || '',
              cc: draft.cc,
              bcc: draft.bcc,
              threadId: draft.threadId && this.isRemoteGoogleId(draft.threadId) ? draft.threadId : undefined,
              attachments,
            });
            if (epoch !== this.sessionEpoch) return anySynced;
            const newDraftId = remote.id || draft.draftId || draft.id;
            const newMsgId = remote.message?.id || newDraftId;
            const newThreadId = remote.message?.threadId || draft.threadId || newDraftId;
            const nextEmails = this.readStore<EmailItem[]>('workspace_emails_v2', []).map((em): EmailItem =>
              String(em.id) === String(draft.id)
                ? {
                    ...em,
                    id: newMsgId,
                    threadId: newThreadId,
                    draftId: newDraftId,
                    messageIds: [newMsgId],
                    accountId: norm,
                    accountEmail,
                    // Texto salvo enquanto este envio corria ainda precisa ir.
                    localPendingSync: em.timestampMs !== draft.timestampMs,
                    isDemo: false,
                    hasAttachment: Boolean(files || em.hasAttachment),
                    rawLabelIds: ['DRAFT'],
                  }
                : em,
            );
            this.writeStoreLocalOnly('workspace_emails_v2', deduplicateAndGroupEmailsByThread(nextEmails));
            anySynced = true;
            if (files && newDraftId !== localId) {
              // Relê: a lista pode ter mudado durante o envio.
              const current = await getOfflineFile(draftAttachmentsKey(localId), { fresh: true });
              if (epoch !== this.sessionEpoch) return anySynced;
              if (current) await saveOfflineFile({ ...current, id: draftAttachmentsKey(newDraftId) });
              await removeOfflineFile(draftAttachmentsKey(localId));
            }
          } catch (err) {
            if (isGoogleApiQuotaError(err)) {
              this.recordGmailQuotaBackoff(norm, err);
              break;
            }
          }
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
  ): Promise<{ changed: boolean; paused: boolean; failed?: boolean }> {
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

      const readSplit = () => {
        const stored = this.readStore<EmailItem[]>('workspace_emails_v2', []).filter((e) => !e.isDemo);
        return {
          mine: stored
            .filter(belongsToThisAccount)
            .map((e) => this.tagEmailWithAccount(e, norm, st.accountEmail || norm)),
          others: stored.filter((e) => !belongsToThisAccount(e)),
        };
      };
      const latestAccountEmails = readSplit().mine;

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

      let historyOverflow = false;
      let deletedRemote = new Set<string>();

      // 1. Incremental sync via historyId ONLY when inbox cache is complete and not forceFull
      if (!options?.forceFull && st.historyId && !isInboxCacheIncomplete) {
        const history = await fetchGmailHistoryRemote(token, st.historyId);
        deletedRemote = new Set(history.deletedMessageIds);
        // Too many changes for one pass: fall through to a full sync without advancing the cursor.
        historyOverflow = !history.expired && (Boolean(history.truncated) || history.changedThreadIds.length > 30);
        if (!history.expired && !historyOverflow) {
          this.clearGmailQuotaBackoff(norm);
          const hasDelta =
            history.changedThreadIds.length > 0 ||
            history.deletedMessageIds.length > 0 ||
            snoozeChanged ||
            queueFlushed;

          if (hasDelta) {
            const affectedEntries = history.changedThreadIds.map((id) => ({ id }));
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
            if (isAccountRemoved(norm)) return { changed: false, paused: false };
            // Read again: the cache may have changed while the requests were in flight.
            const current = readSplit();
            const keptThisAccount = current.mine.filter((e) => {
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
              deduplicateAndGroupEmailsByThread([
                ...keepKnownDraftIds(updatedThreads, current.mine),
                ...keptThisAccount,
                ...current.others,
              ]),
            );
            this.writeStoreLocalOnly('workspace_emails_v2', merged);
            st.historyId = history.historyId || st.historyId;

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

          st.historyId = history.historyId || st.historyId;
          st.lastSyncAt = Date.now();
          this.persistGmailSyncState();
          return { changed: false, paused: false };
        }
      }

      // 2. First-page full metadata sync (initial load, incomplete cache recovery, forceFull, or expired historyId)
      const profile = await fetchGmailProfileRemote(token);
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
        forceRefresh: Boolean(options?.forceFull || isInboxCacheIncomplete || historyOverflow),
        expectedInboxTotal: st.folderCounts?.inboxTotal,
        onDiagnostics: (diag) => {
          fetchDiag = diag;
        },
        onNextPageToken: (tok) => {
          st.folderPageTokens.set('inbox', tok);
        },
      });

      const extraPage =
        options?.activeFolder &&
        !['inbox', 'all', 'snoozed', 'scheduled'].includes(options.activeFolder)
          ? await fetchGmailFolderMessagesPagedRemote(token, options.activeFolder, 25, { cachedByThreadId })
              .then((res) => {
                st.folderPageTokens.set(options.activeFolder!, res.nextPageToken);
                return res;
              })
              .catch((err) => {
                if (isGoogleApiQuotaError(err)) throw err;
                return null;
              })
          : null;
      const rawExtraEmails = extraPage?.emails || [];

      const baseEmails = rawBaseEmails.map((e) => this.tagEmailWithAccount(e, norm, resolvedEmail));
      const extraEmails = rawExtraEmails.map((e) => this.tagEmailWithAccount(e, norm, resolvedEmail));

      // Guard against overwriting a healthy cached inbox with an unexpectedly tiny/empty response
      const remoteSaysInboxHasMore = (st.folderCounts?.inboxTotal ?? 0) > 1;
      const suspiciouslyIncompleteFetch =
        baseEmails.length <= 1 && cachedInboxCount > baseEmails.length && remoteSaysInboxHasMore;

      if (isAccountRemoved(norm)) return { changed: false, paused: false };
      const current = readSplit();
      const activeFolder = options?.activeFolder;
      const goneFromActive =
        activeFolder && extraPage && isWindowedFolder(activeFolder)
          ? this.missingFromWindow(activeFolder, extraEmails, !extraPage.nextPageToken)
          : null;
      const fetchedThreads = new Set(extraEmails.map((e) => e.threadId || e.id));
      const alive = current.mine.filter((e) => !this.wasDeletedRemotely(e, deletedRemote));
      const preservedAccountEmails = suspiciouslyIncompleteFetch
        ? alive
        : alive.filter((e) => {
            if (e.queuedForSend || e.localPendingSync) return true;
            if (emailBelongsToFolder(e, 'inbox')) return false;
            if (goneFromActive) return !fetchedThreads.has(e.threadId || e.id) && !goneFromActive(e);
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
          ...keepKnownDraftIds([...extraEmails, ...baseEmails], current.mine),
          ...preservedAccountEmails,
          ...current.others,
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
      if (profile?.historyId && !suspiciouslyIncompleteFetch) st.historyId = profile.historyId;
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
        return { changed: queueFlushed, paused: false, failed: true };
      }
      this.recordGmailDiagnostic(norm, {
        lastError: err instanceof Error ? err.message.slice(0, 120) : 'sync_error',
      });
      return { changed: queueFlushed, paused: false, failed: true };
    }
  }

  private mergeAccountLabels(accountId: string, fetchedLabels: MailLabel[]): void {
    if (isAccountRemoved(normalizeAccountId(accountId))) return;
    const norm = normalizeAccountId(accountId);
    const existing = this.readStore<MailLabel[]>('workspace_labels_v2', []);
    const otherLabels = existing.filter((l) => l.accountId && normalizeAccountId(l.accountId) !== norm);
    const tagged = sanitizeSidebarLabels(fetchedLabels).map((l) => this.tagLabelWithAccount(l, norm));
    this.writeStoreLocalOnly('workspace_labels_v2', [...tagged, ...otherLabels]);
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
      const syncedAccounts: string[] = [];
      const failedAccounts: string[] = [];
      const pausedAccounts: string[] = [];
      for (const accId of targetIds) {
        const token = getWorkspaceAccessToken(accId);
        if (!token) {
          failedAccounts.push(accId);
          continue;
        }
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
          syncedAccounts.push(accId);
          continue;
        }
        const res = await this.syncAccountGmail(accId, token, {
          forceFull: wantsForceFull || cacheLooksIncomplete,
          activeFolder: options?.activeFolder,
          manualRetry: options?.manualRetry,
        });
        if (res.changed) anyChanged = true;
        if (res.paused) {
          anyPaused = true;
          pausedAccounts.push(accId);
        } else if (res.failed) failedAccounts.push(accId);
        else syncedAccounts.push(accId);
      }

      const [emails, labels] = await Promise.all([this.getEmails(), this.getLabels()]);
      return {
        emails,
        labels,
        meta: this.getGmailSyncMeta(options?.targetAccountId),
        changed: anyChanged,
        paused: anyPaused,
        syncedAccounts,
        failedAccounts,
        pausedAccounts,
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
    const pruned: Array<{ accountId: string; gone: (e: EmailItem) => boolean }> = [];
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
        if (isWindowedFolder(folder)) {
          pruned.push({
            accountId: normalizeAccountId(accId),
            gone: this.missingFromWindow(folder, pageRes.emails, !pageRes.nextPageToken),
          });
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

    if (fetchedAll.length > 0 || pruned.length > 0) {
      const fresh = fetchedAll.filter((e) => !isAccountRemoved(this.resolveEmailAccountId(e)));
      const fetchedKeys = new Set(fresh.map((e) => `${this.resolveEmailAccountId(e)}:${e.threadId || e.id}`));
      const current = (await this.getEmails()).filter((e) => {
        if (e.isDemo) return false;
        const acc = this.resolveEmailAccountId(e);
        if (fetchedKeys.has(`${acc}:${e.threadId || e.id}`)) return true;
        return !pruned.some((p) => p.accountId === acc && p.gone(e));
      });
      const merged = this.applySnoozeMetadata(deduplicateAndGroupEmailsByThread([...fresh, ...current]));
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
      const current = (await this.getEmails()).filter((e) => !e.isDemo);
      const fresh = fetchedAll.filter((e) => !isAccountRemoved(this.resolveEmailAccountId(e)));
      const merged = this.applySnoozeMetadata(deduplicateAndGroupEmailsByThread([...current, ...fresh]));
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
      const current = (await this.getEmails()).filter((e) => !e.isDemo);
      const fresh = collected.filter((e) => !isAccountRemoved(this.resolveEmailAccountId(e)));
      const merged = this.applySnoozeMetadata(deduplicateAndGroupEmailsByThread([...fresh, ...current]));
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
      return Promise.resolve(sanitizeLabelsPerAccount(realOnly));
    }
    return Promise.resolve([]);
  }
  async saveLabels(labels: MailLabel[]): Promise<boolean> {
    this.writeStore('workspace_labels_v2', sanitizeLabelsPerAccount(labels));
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
    const resolved = this.resolveAccountTokenStrict(accountId);
    const token = this.requireToken(accountId);
    let newLabel: MailLabel = {
      id: `label_${Date.now()}`,
      name: name.trim(),
      colorClass,
      accountId: resolved.accountId || undefined,
    };
    if (token) {
      const ok = await confirmWorkspaceAction({
        title: 'Criar marcador no Gmail?',
        description: `O marcador "${name.trim()}" será criado na conta ${resolved.accountEmail || 'Google'}.`,
        confirmLabel: 'Criar marcador',
      });
      if (!ok) throw new Error('Criação do marcador cancelada.');
      const remote = await createGmailLabelRemote(token, name.trim(), colorClass);
      newLabel = { ...remote, colorClass, accountId: resolved.accountId || undefined };
    }
    this.writeStore('workspace_labels_v2', [...(await this.getLabels()), newLabel]);
    return newLabel;
  }
  async deleteLabel(labelId: string, accountId?: string): Promise<boolean> {
    const target = this.findLabel(await this.getLabels(), labelId, accountId);
    const owner = target?.accountId || accountId;
    const resolved = this.resolveAccountTokenStrict(owner);
    const isRemote = !labelId.startsWith('label_') && !labelId.startsWith('demo_');
    const token = isRemote ? this.requireToken(owner) : null;
    if (token) {
      const ok = await confirmWorkspaceAction({
        title: 'Excluir marcador no Gmail?',
        description: `O marcador "${target?.name || labelId}" será excluído da conta ${resolved.accountEmail || 'Google'}.`,
        confirmLabel: 'Excluir marcador',
        danger: true,
      });
      if (!ok) return false;
      await deleteGmailLabelRemote(token, labelId);
    }
    this.writeStore(
      'workspace_labels_v2',
      (await this.getLabels()).filter((l) => !isSameLabel(l, labelId, target?.accountId || accountId)),
    );
    return true;
  }

  private findLabel(labels: MailLabel[], labelId: string, accountId?: string): MailLabel | undefined {
    const matches = labels.filter((l) => isSameLabel(l, labelId, accountId));
    if (matches.length <= 1) return matches[0];
    const preferred = this.strictToken().accountId;
    return matches.find((l) => normalizeAccountId(l.accountId || '') === preferred) || matches[0];
  }
  async updateLabel(
    labelId: string,
    name: string,
    colorClass = 'text-blue-400',
    accountId?: string,
  ): Promise<MailLabel | null> {
    const cleanName = name.trim();
    if (!cleanName) return null;
    const target = this.findLabel(await this.getLabels(), labelId, accountId);
    if (!target) return null;
    let nextLabel: MailLabel = { ...target, name: cleanName, colorClass };
    const isRemote = !labelId.startsWith('label_') && !labelId.startsWith('demo_');
    const token = isRemote ? this.requireToken(target.accountId) : null;
    if (token) {
      const remote = await updateGmailLabelRemote(token, labelId, cleanName, colorClass);
      nextLabel = { ...nextLabel, ...remote, colorClass };
    }
    this.writeStore(
      'workspace_labels_v2',
      (await this.getLabels()).map((l) => (isSameLabel(l, labelId, target.accountId) ? nextLabel : l)),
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
    this.requireToken(normAcc || undefined);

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
  private readByAccount<T>(key: string, accountId: string, fallback: T): T {
    return this.readStore<Record<string, T>>(key, {})[accountId || 'local'] ?? fallback;
  }

  private writeByAccount<T>(key: string, accountId: string, value: T): void {
    this.writeStore(key, { ...this.readStore<Record<string, T>>(key, {}), [accountId || 'local']: value });
  }

  async getMailVacationSettings(accountId?: string): Promise<GmailVacationSettings> {
    const resolved = this.resolveAccountTokenStrict(accountId);
    if (resolved.token) {
      try {
        const remote = await fetchGmailVacationRemote(resolved.token);
        this.writeByAccount(VACATION_BY_ACCOUNT_KEY, resolved.accountId, remote);
        return remote;
      } catch {
        // fallback to cached
      }
    }
    return this.readByAccount<GmailVacationSettings>(VACATION_BY_ACCOUNT_KEY, resolved.accountId, {
      enableAutoReply: false,
      responseSubject: '',
      responseBodyPlainText: '',
    });
  }
  async saveMailVacationSettings(settings: GmailVacationSettings, accountId?: string): Promise<boolean> {
    const resolved = this.resolveAccountTokenStrict(accountId);
    this.requireToken(accountId);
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
    this.writeByAccount(VACATION_BY_ACCOUNT_KEY, resolved.accountId, settings);
    return true;
  }
  async getMailAutoFilters(accountId?: string): Promise<MailAutoFilterRule[]> {
    const resolved = this.resolveAccountTokenStrict(accountId);
    const cached = this.readByAccount<MailAutoFilterRule[]>(RULES_BY_ACCOUNT_KEY, resolved.accountId, []);
    if (resolved.token) {
      try {
        const remote = await fetchGmailFiltersRemote(resolved.token);
        const merged = [...remote, ...cached.filter((r) => r.id.startsWith('rule_'))];
        this.writeByAccount(RULES_BY_ACCOUNT_KEY, resolved.accountId, merged);
        return merged;
      } catch {
        // fallback to cached rules
      }
    }
    return cached;
  }
  async createMailAutoFilter(rule: Omit<MailAutoFilterRule, 'id'>, accountId?: string): Promise<MailAutoFilterRule | null> {
    const resolved = this.resolveAccountTokenStrict(accountId);
    this.requireToken(accountId);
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
    const existing = this.readByAccount<MailAutoFilterRule[]>(RULES_BY_ACCOUNT_KEY, resolved.accountId, []);
    this.writeByAccount(RULES_BY_ACCOUNT_KEY, resolved.accountId, [created, ...existing]);
    return created;
  }
  async saveAttachmentToDrive(
    attachment: { name: string; mimeType?: string; size?: string; data?: string },
    sourceEmail?: { subject?: string; sender?: string },
    accountId?: string,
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
    const actor = this.cloudUser?.name || 'Você';
    const size = attachment.size || '';
    let item: EnrichedDriveItem = {
      id: `up_${Date.now()}`,
      name: safeName,
      type: fileType,
      owner: 'eu',
      date: 'Salvo agora',
      modifiedIso: new Date().toISOString(),
      size,
      sizeBytes: 0,
      isStarred: false,
      versions: [{ id: `v_${Date.now()}`, date: 'Agora mesmo', author: actor, size }],
      activityLog: [
        {
          id: `act_${Date.now()}`,
          actor,
          action: `Salvou anexo do Gmail${sourceEmail?.subject ? ` (${sourceEmail.subject})` : ''}`,
          timestamp: 'Agora',
        },
      ],
    };

    const resolved = this.resolveAccountTokenStrict(accountId);
    const token = this.requireToken(accountId);
    if (!token || !attachment.data) return { success: false, item };
    const ok = await confirmWorkspaceAction({
      title: 'Salvar anexo no Google Drive?',
      description: `O anexo "${safeName}" será enviado ao Drive da conta ${resolved.accountEmail}.`,
      confirmLabel: 'Salvar no Drive',
    });
    if (!ok) return { success: false, item };
    // Gmail hands out base64url; Drive expects standard base64 of the same bytes.
    const base64Data = attachment.data.startsWith('data:')
      ? attachment.data
      : attachment.data.replace(/-/g, '+').replace(/_/g, '/');
    const remote = await uploadDriveFileMultipartRemote(token, {
      name: safeName,
      mimeType: attachment.mimeType || 'application/octet-stream',
      base64Data,
    });
    item = { ...item, ...remote, accountId: resolved.accountId, accountEmail: resolved.accountEmail };
    this.writeStore('workspace_drive_items_v2', [item, ...(await this.getAllDriveItems())]);
    return { success: true, item };
  }
  async deleteMailAutoFilter(filterId: string, accountId?: string): Promise<boolean> {
    const resolved = this.resolveAccountTokenStrict(accountId);
    const token = filterId.startsWith('rule_') ? null : this.requireToken(accountId);
    if (token) {
      const ok = await confirmWorkspaceAction({
        title: 'Remover filtro do Gmail?',
        description: `Essa regra automática será removida permanentemente da conta ${resolved.accountEmail || 'Google'}.`,
        confirmLabel: 'Remover filtro',
        danger: true,
      });
      if (!ok) return false;
      await deleteGmailFilterRemote(token, filterId);
    }
    const existing = this.readByAccount<MailAutoFilterRule[]>(RULES_BY_ACCOUNT_KEY, resolved.accountId, []);
    this.writeByAccount(
      RULES_BY_ACCOUNT_KEY,
      resolved.accountId,
      existing.filter((r) => r.id !== filterId),
    );
    return true;
  }
  private isRemoteGoogleId(id: string): boolean {
    const clean = String(id || '').trim();
    if (clean.length < 6) return false;
    return !/^(t_|msg_|fld_|doc_|sheet_|slide_|up_|drv_|f\d|em_|draft_|ev_|tk_|note_|local_|demo_|eml_)/.test(clean);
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

    // Every owning account needs its own token before anything changes, locally or remotely.
    if (mutation.kind !== 'noop') {
      for (const item of matchedItems) {
        if (item.isDemo || !this.isRemoteGoogleId(String(item.threadId || item.id))) continue;
        this.requireToken(this.resolveEmailAccountId(item) || undefined);
      }
    }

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
                untrashGmailMessageRemote(group.token, threadId),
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

    let updated = applyBatchEmailAction(
      await this.getEmails(),
      ids.map(String),
      action as Parameters<typeof applyBatchEmailAction>[2],
      structuredPayload,
    );
    if (action === 'trash' || action === 'delete_forever') {
      this.cancelPendingSends(matchedItems);
      const cancelled = new Set(matchedItems.map((e) => String(e.id)));
      updated = updated.map((e) =>
        cancelled.has(String(e.id))
          ? { ...e, scheduledFor: undefined, queuedForSend: false, localPendingSync: false }
          : e,
      );
    }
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
    if (!target?.isDemo && this.isRemoteGoogleId(threadId)) this.requireToken(emailAcc || undefined);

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

    const updated = (await this.getEmails()).map((e) => {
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
    if (!target?.isDemo && this.isRemoteGoogleId(threadId)) this.requireToken(emailAcc || undefined);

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

    const updated = (await this.getEmails()).map((e) => {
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
    const knownDraftId = email.draftId && this.isRemoteGoogleId(email.draftId) ? email.draftId : '';
    // Rascunho que só existe aqui pode ser resposta numa conversa do Gmail: a conversa não é dele.
    const isRemote = !email.isDemo && (Boolean(knownDraftId) || (!email.draftId && this.isRemoteGoogleId(String(email.id))));
    if (isRemote) this.requireToken(emailAcc || undefined);

    if (resolved.token && isRemote) {
      const epoch = this.sessionEpoch;
      const ok = await confirmWorkspaceAction({
        title: 'Descartar rascunho no Gmail?',
        description: `O rascunho "${email.subject || '(Sem assunto)'}" será removido da conta ${resolved.accountEmail || 'Google'}.`,
        confirmLabel: 'Descartar rascunho',
        danger: true,
      });
      if (!ok) return false;
      const remoteDraftId = knownDraftId || (await fetchDraftIdMapRemote(resolved.token, 500)).get(String(email.id));
      if (!remoteDraftId) throw new Error('Este rascunho não foi encontrado no Gmail. Sincronize e tente novamente.');
      if (epoch !== this.sessionEpoch) return false;
      await deleteGmailDraftRemote(resolved.token, remoteDraftId).catch((err) => {
        // Já apagado no Gmail: falta só tirar daqui.
        if (!/Google API \(404\)/.test(String(err))) throw err;
      });
      if (epoch !== this.sessionEpoch) return false;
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

    const current = (await this.getEmails()).filter(
      (e) => !meta?.draftId || (String(e.id) !== String(meta.draftId) && e.draftId !== meta.draftId),
    );
    const merged = deduplicateAndGroupEmailsByThread([sentItem, ...current]);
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
    if (attachments.length > 0) throw new Error('O envio agendado ainda não aceita anexos.');
    const sendAtMs = computeScheduledTime(time);
    if (!Number.isFinite(sendAtMs)) throw new Error('Escolha uma data e hora válidas.');
    const resolved = this.resolveAccountTokenStrict(meta?.accountId);
    if (!resolved.accountId) throw new Error('Conecte uma conta Google para agendar envios.');
    if (!resolved.token) throw this.reconnectError(resolved.accountEmail);

    const all = await this.getEmails();
    const cleaned = meta?.draftId
      ? all.filter((e) => String(e.id) !== String(meta.draftId) && e.draftId !== meta.draftId)
      : all;
    const nowMs = Date.now();
    const scheduledFor = formatEmailFullDateTime(sendAtMs);
    const plainPreview = cleanEmailSnippet('', body, '');
    const accountRecord = loadStoredAccounts().find((a) => a.id === resolved.accountId);
    const senderName = accountRecord?.name || this.cloudUser?.name || 'Você';
    const senderEmail = resolved.accountEmail;
    const suffix = `${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
    const scheduledItem: EmailItem = {
      id: `em_sched_${suffix}`,
      threadId: `t_sched_${suffix}`,
      accountId: resolved.accountId,
      accountEmail: senderEmail || undefined,
      messageIds: [`em_sched_${suffix}`],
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
    this.writeStoreLocalOnly<ScheduledSendEntry[]>(SCHEDULED_QUEUE_KEY, [
      ...this.readFresh<ScheduledSendEntry[]>(SCHEDULED_QUEUE_KEY, []),
      {
        id: `sched_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
        emailId: String(scheduledItem.id),
        accountId: resolved.accountId,
        sendAtMs,
        to,
        cc: meta?.cc?.trim() || undefined,
        bcc: meta?.bcc?.trim() || undefined,
        subject: scheduledItem.subject,
        body,
        draftId: meta?.draftId,
        status: 'pending',
      },
    ]);
    return { success: true, email: scheduledItem };
  }

  /** Scheduled and offline sends still waiting on this device; sign-out discards them. */
  countPendingSends(): number {
    const scheduled = this.readFresh<ScheduledSendEntry[]>(SCHEDULED_QUEUE_KEY, []).filter((q) => q.status !== 'failed');
    return scheduled.length + this.readFresh<PendingOutboxEntry[]>(GMAIL_OUTBOX_KEY, []).length;
  }

  private scheduledEmailFromEntry(entry: ScheduledSendEntry, scheduledFor: string): EmailItem {
    const accountEmail = this.resolveAccountEmail(entry.accountId);
    const createdMs = Date.now();
    return {
      id: entry.emailId,
      threadId: entry.emailId,
      accountId: entry.accountId,
      accountEmail: accountEmail || undefined,
      messageIds: [entry.emailId],
      messageCount: 1,
      sender: accountEmail || 'Você',
      senderInit: (accountEmail || 'V')[0].toUpperCase(),
      senderEmail: accountEmail,
      to: entry.to,
      cc: entry.cc,
      bcc: entry.bcc,
      subject: entry.subject,
      preview: cleanEmailSnippet('', entry.body, ''),
      body: entry.body,
      time: formatEmailDateTime(createdMs),
      timestampMs: createdMs,
      scheduledFor,
      folder: 'scheduled',
      category: 'primary',
      read: true,
    };
  }

  /** Moving a pending e-mail to the trash cancels its send. */
  private cancelPendingSends(items: EmailItem[]): void {
    const emailIds = new Set(items.map((e) => String(e.id)));
    const queueIds = new Set(items.map((e) => e.clientQueueId).filter(Boolean));
    const scheduled = this.readFresh<ScheduledSendEntry[]>(SCHEDULED_QUEUE_KEY, []);
    const keptScheduled = scheduled.filter((q) => !emailIds.has(q.emailId));
    if (keptScheduled.length !== scheduled.length) this.writeStoreLocalOnly(SCHEDULED_QUEUE_KEY, keptScheduled);
    const outbox = this.readFresh<PendingOutboxEntry[]>(GMAIL_OUTBOX_KEY, []);
    const keptOutbox = outbox.filter((o) => !queueIds.has(o.clientQueueId) && !emailIds.has(String(o.localEmailId)));
    if (keptOutbox.length !== outbox.length) this.writePendingOutbox(keptOutbox);
  }

  /** Sends due scheduled e-mails, each at most once. Resolves to the number actually sent. */
  async flushScheduledEmails(): Promise<number> {
    return this.withTabLock('gos-mail-scheduled', 0, () => this.sendDueScheduledEmails());
  }

  private async sendDueScheduledEmails(): Promise<number> {
    const readQueue = () => this.readFresh<ScheduledSendEntry[]>(SCHEDULED_QUEUE_KEY, []);
    const update = (id: string, patch: Partial<ScheduledSendEntry> | null) =>
      this.writeStoreLocalOnly(
        SCHEDULED_QUEUE_KEY,
        readQueue().flatMap((q) => (q.id !== id ? [q] : patch ? [{ ...q, ...patch }] : [])),
      );
    const readEmails = () => this.readStore<EmailItem[]>('workspace_emails_v2', []);
    const patchEmail = (emailId: string, patch: Partial<EmailItem>) => {
      const stored = readEmails();
      const target = stored.find((e) => String(e.id) === emailId);
      if (!target || Object.entries(patch).every(([k, v]) => target[k as keyof EmailItem] === v)) return;
      this.writeStore(
        'workspace_emails_v2',
        stored.map((e) => (e === target ? { ...e, ...patch } : e)),
      );
    };

    // Items scheduled before the send queue existed were never going to leave: say so.
    const queuedIds = new Set(readQueue().map((q) => q.emailId));
    for (const email of readEmails()) {
      if (email.folder === 'scheduled' && String(email.id).startsWith('em_sched_') && !queuedIds.has(String(email.id))) {
        patchEmail(String(email.id), { scheduledFor: NOT_SENT });
      }
    }

    let sent = 0;
    for (const { id } of readQueue()) {
      const entry = readQueue().find((q) => q.id === id);
      if (!entry || entry.status === 'failed') continue;
      const email = readEmails().find((e) => String(e.id) === entry.emailId);
      if (!email) {
        // The local copy is gone without a cancel: bring it back flagged, never drop it silently.
        this.writeStore('workspace_emails_v2', [this.scheduledEmailFromEntry(entry, NOT_SENT), ...readEmails()]);
        update(id, { status: 'failed' });
        continue;
      }
      if (email.folder !== 'scheduled') {
        // Moved to drafts, trash or spam is the user cancelling; anywhere else gets flagged.
        if (!['drafts', 'trash', 'spam'].includes(email.folder)) patchEmail(entry.emailId, { scheduledFor: NOT_SENT });
        update(id, null);
        continue;
      }
      if (entry.status === 'sending') {
        if (Date.now() - (entry.claimedAt || 0) >= CLAIM_STALE_MS) {
          update(id, { status: 'failed' });
          patchEmail(entry.emailId, { scheduledFor: UNCONFIRMED_SEND });
        }
        continue;
      }
      if (entry.sendAtMs > Date.now()) continue;
      const token = getWorkspaceAccessToken(entry.accountId);
      if (!token) {
        patchEmail(entry.emailId, {
          scheduledFor: `Aguardando reconectar ${this.resolveAccountEmail(entry.accountId)}`,
        });
        continue;
      }
      if (this.isGmailInBackoff(entry.accountId)) continue;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) continue;

      update(id, { status: 'sending', claimedAt: Date.now() });
      // Never send unless the claim really reached storage.
      let persisted = false;
      try {
        const raw = JSON.parse(localStorage.getItem(SCHEDULED_QUEUE_KEY) || '[]') as ScheduledSendEntry[];
        persisted = raw.some((q) => q.id === id && q.status === 'sending');
      } catch {
        persisted = false;
      }
      if (!persisted) continue;

      try {
        const remote = await sendGmailMessageRemote(token, {
          to: entry.to,
          subject: entry.subject,
          body: entry.body,
          cc: entry.cc,
          bcc: entry.bcc,
          attachments: [],
        });
        update(id, null);
        patchEmail(entry.emailId, {
          id: remote.id || entry.emailId,
          threadId: remote.threadId || email.threadId,
          messageIds: [remote.id || entry.emailId],
          folder: 'sent',
          scheduledFor: undefined,
          rawLabelIds: ['SENT'],
          timestampMs: Date.now(),
          time: formatEmailDateTime(Date.now()),
          dateIso: new Date().toISOString(),
        });
        sent += 1;
        if (entry.draftId && this.isRemoteGoogleId(entry.draftId)) {
          await deleteGmailDraftRemote(token, entry.draftId).catch(() => undefined);
        }
      } catch (err) {
        if (isGoogleApiQuotaError(err)) {
          this.recordGmailQuotaBackoff(entry.accountId, err);
          update(id, { status: 'pending', claimedAt: undefined });
        } else {
          update(id, { status: 'failed' });
          patchEmail(entry.emailId, {
            scheduledFor: isUnconfirmedSend(err) ? UNCONFIRMED_SEND : 'Falha no envio. Reagende.',
          });
        }
      }
    }
    if (sent > 0) this.scheduleNeonMailMirror();
    return sent;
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
      senderEmail: meta?.fromAlias?.trim() || senderEmail,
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
    const current = (await this.getEmails()).filter(
      (e) => !meta?.draftId || (String(e.id) !== String(meta.draftId) && e.draftId !== meta.draftId),
    );
    this.writeStore('workspace_emails_v2', deduplicateAndGroupEmailsByThread([draftItem, ...current]));
    this.scheduleNeonMailMirror(targetAccountId !== 'local' ? targetAccountId : undefined);
    return Promise.resolve({ success: true, email: draftItem, syncedRemote });
  }

  /**
   * O que está no aparelho pode ser só um trecho, sem o Cco ou sem o código do rascunho. Regravar isso
   * cortaria a mensagem no Gmail, então o rascunho já sincronizado é sempre buscado inteiro.
   */
  async loadFullDraft(draft: EmailItem): Promise<EmailItem> {
    if (draft.localPendingSync || draft.isDemo || !this.isRemoteGoogleId(String(draft.id))) return draft;
    const token = this.requireToken(draft.accountId || draft.accountEmail);
    if (!token || !draft.threadId) throw new Error('Entre com a conta Google deste rascunho para abrir.');
    const epoch = this.sessionEpoch;
    const [full, draftIds] = await Promise.all([
      fetchGmailThreadFullEmailItemRemote(token, draft.threadId),
      fetchDraftIdMapRemote(token, 500),
    ]);
    if (epoch !== this.sessionEpoch) throw new Error('A sessão terminou. Entre novamente para abrir o rascunho.');
    const drafts = (full?.messages || []).filter((m) => m.labelIds?.includes('DRAFT'));
    const message = drafts.find((m) => String(m.id) === String(draft.id)) ?? (drafts.length === 1 ? drafts[0] : null);
    if (!message) throw new Error('Este rascunho não foi encontrado no Gmail. Sincronize e tente novamente.');
    // Há rascunho na conversa, então lista vazia é falha da busca.
    if (draftIds.size === 0) throw new Error('O Gmail não respondeu. Tente abrir o rascunho novamente.');
    const sameMessage = String(message.id) === String(draft.id);
    const draftId = draftIds.get(String(message.id)) ?? (sameMessage ? draft.draftId : undefined);
    // Sem o código na lista, salvar deixaria duas cópias e descartar não acharia o rascunho.
    this.writeStoreLocalOnly(
      'workspace_emails_v2',
      this.readStore<EmailItem[]>('workspace_emails_v2', []).map((e) =>
        String(e.id) === String(draft.id) && String(e.threadId) === String(draft.threadId) ? { ...e, draftId } : e,
      ),
    );
    return {
      ...draft,
      draftId,
      to: message.to,
      cc: message.cc,
      bcc: message.bcc,
      body: message.body,
      attachments: message.attachments,
      hasAttachment: Boolean(message.attachments?.length),
      bodyLoaded: true,
    };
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

    // A failing account falls back to the contacts seen in e-mails and events.
    const remote = await Promise.allSettled(
      getAllConnectedGoogleTokens().map((entry) => fetchGoogleContactsRemote(entry.token, query)),
    );
    for (const res of remote) {
      if (res.status === 'fulfilled') res.value.forEach(addContact);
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
    const fallback = this.strictToken();
    if (connectedTokens.length === 0 && !fallback.token) {
      const [items, quota] = await Promise.all([
        this.getAllDriveItems(),
        this.getDriveStorageQuota(),
      ]);
      return { items, quota, syncedRemote: false };
    }

    const entries =
      connectedTokens.length > 0
        ? connectedTokens
        : [{ accountId: fallback.accountId, email: fallback.accountEmail, token: fallback.token! }];

    const connectedAccountsMeta = this.getConnectedAccounts({ capability: 'drive' });
    const offlineIds = await listOfflineFileIds()
      .then((ids) => new Set(ids))
      .catch(() => new Set<string>());
    const perAccount = await Promise.allSettled(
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
            sharedDrives: sharedDrivesRes.status === 'fulfilled' ? sharedDrivesRes.value : null,
          };
        }),
    );

    const mergedItems: EnrichedDriveItem[] = [];
    const freshSharedDrives: SharedDriveItem[] = [];
    const freshQuota: ReturnType<GASBridge['getDriveStorageQuotaByAccount']> = {};
    const syncedFiles = new Set<string>();
    const syncedSharedDrives = new Set<string>();

    for (const settled of perAccount) {
      if (settled.status !== 'fulfilled' || isAccountRemoved(settled.value.accountId)) continue;
      const { accountId, email, color, files, sharedDrives, quota } = settled.value;
      if (files) {
        syncedFiles.add(accountId);
        mergedItems.push(...files);
      }
      if (sharedDrives) {
        syncedSharedDrives.add(accountId);
        freshSharedDrives.push(...sharedDrives);
      }
      if (quota) freshQuota[accountId] = { ...quota, accountId, email: email || accountId, color };
    }

    // Accounts that failed or have no token keep what was cached for them.
    const keepCached = (entry: { accountId?: string; accountEmail?: string }, synced: Set<string>): boolean => {
      const acc = normalizeAccountId(entry.accountId || entry.accountEmail || '');
      if (!acc) return synced.size < entries.length;
      return !synced.has(acc) && !isAccountRemoved(acc);
    };

    const current = await this.getAllDriveItems();
    let items = current;
    if (syncedFiles.size > 0) {
      const kept = current.filter((i) => !this.isRemoteGoogleId(i.id) || keepCached(i, syncedFiles));
      items = deduplicateDriveItems([...mergedItems, ...kept]);
      this.writeStoreLocalOnly('workspace_drive_items_v2', items);
      this.writeStoreLocalOnly('workspace_drive_last_sync_v1', Date.now());
    }
    if (syncedSharedDrives.size > 0) {
      this.writeStoreLocalOnly('workspace_shared_drives_v1', [
        ...freshSharedDrives,
        ...this.getSharedDrives().filter((sd) => keepCached(sd, syncedSharedDrives)),
      ]);
    }

    let quota = this.readStore<DriveStorageQuota | null>('workspace_storage_quota_v1', null);
    if (Object.keys(freshQuota).length > 0) {
      const byAccount = {
        ...Object.fromEntries(
          Object.entries(this.getDriveStorageQuotaByAccount()).filter(([acc]) => !isAccountRemoved(acc)),
        ),
        ...freshQuota,
      };
      const all = Object.values(byAccount);
      quota = {
        usageBytes: all.reduce((n, q) => n + (q.usageBytes || 0), 0),
        limitBytes: all.reduce((n, q) => n + (q.limitBytes || 0), 0),
        usageInDriveBytes: all.reduce((n, q) => n + (q.usageInDriveBytes || 0), 0),
        usageInDriveTrashBytes: all.reduce((n, q) => n + (q.usageInDriveTrashBytes || 0), 0),
      };
      this.writeStoreLocalOnly('workspace_storage_quota_v1', quota);
      this.writeStoreLocalOnly('workspace_storage_quota_by_account_v1', byAccount);
    }

    return { items, quota, syncedRemote: syncedFiles.size > 0 };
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
    const resolved = this.strictToken(options?.accountId);
    const token = resolved.token;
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
      .filter((item): item is EnrichedDriveItem => Boolean(item))
      .map((item) => ({ ...item, accountId: resolved.accountId, accountEmail: resolved.accountEmail }));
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
  ): Promise<EnrichedDriveItem | null> {
    const all = await this.getAllDriveItems();
    const parentItem = parentId ? all.find((i) => i.id === parentId) : null;
    const resolved = this.resolveDriveTokenForItem(parentItem, accountId);
    this.requireToken(accountId || parentItem?.accountId || parentItem?.accountEmail);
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
      if (!ok) return null;
      const remote = await createDriveFileRemote(resolved.token, { name: name.trim(), type: 'folder', parentId });
      newFolder = {
        ...newFolder,
        ...remote,
        folderColor: color,
        accountId: resolved.accountId || undefined,
        accountEmail: resolved.accountEmail || undefined,
      };
    }
    this.writeStore('workspace_drive_items_v2', [newFolder, ...(await this.getAllDriveItems())]);
    return Promise.resolve(newFolder);
  }
  async createDriveDocument(
    docType: 'doc' | 'sheet' | 'slide',
    name: string,
    parentId: string | null = null,
    accountId?: string,
  ): Promise<EnrichedDriveItem | null> {
    const all = await this.getAllDriveItems();
    const parentItem = parentId ? all.find((i) => i.id === parentId) : null;
    const resolved = this.resolveDriveTokenForItem(parentItem, accountId);
    this.requireToken(accountId || parentItem?.accountId || parentItem?.accountEmail);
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
      if (!ok) return null;
      const remote = await createDriveFileRemote(resolved.token, { name: name.trim(), type: docType, parentId });
      newDoc = {
        ...newDoc,
        ...remote,
        accountId: resolved.accountId || undefined,
        accountEmail: resolved.accountEmail || undefined,
      };
    }
    this.writeStore('workspace_drive_items_v2', [newDoc, ...(await this.getAllDriveItems())]);
    return Promise.resolve(newDoc);
  }
  async renameDriveItem(id: string, name: string): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const target = all.find((i) => i.id === id);
    const { token, accountEmail } = this.resolveDriveTokenForItem(target);
    this.requireItemToken(target, id);
    if (token && this.isRemoteGoogleId(id)) {
      const ok = await confirmWorkspaceAction({
        title: 'Renomear arquivo no Google Drive?',
        description: `O item será renomeado para "${name.trim()}" no Google Drive (${accountEmail || 'sua conta'}).`,
        confirmLabel: 'Renomear',
      });
      if (!ok) return false;
      const known = this.remoteVersions.get(id);
      const unchanged =
        Boolean(known) &&
        (await fetchDriveModifiedTimeRemote(token, id).catch(() => null))?.modifiedTime === known;
      await renameDriveFileRemote(token, id, name.trim());
      // Renaming bumps modifiedTime; keep the open copy considered current unless it already was not.
      if (unchanged) await this.rememberRemoteVersion(token, id, true);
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
    this.requireItemToken(target, id);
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
    this.requireItemToken(target, id);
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
    this.requireItemToken(target, id);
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
    const trashedRemote = all.filter((i) => i.trashed && this.isRemoteGoogleId(i.id));
    const ownerOf = (i: EnrichedDriveItem) => this.strictToken(i.accountId || i.accountEmail).accountId;
    const tokens = new Map<string, string>();
    for (const item of trashedRemote) {
      const token = this.requireToken(item.accountId || item.accountEmail);
      if (token) tokens.set(ownerOf(item), token);
    }
    const emptied = new Set<string>();
    const failed: string[] = [];
    if (tokens.size > 0) {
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
      await Promise.all(
        Array.from(tokens, ([accountId, token]) =>
          emptyDriveTrashRemote(token).then(
            () => void emptied.add(accountId),
            () => void failed.push(this.resolveAccountEmail(accountId)),
          ),
        ),
      );
    }
    const next = (await this.getAllDriveItems()).filter(
      (item) => !item.trashed || (this.isRemoteGoogleId(item.id) && tokens.size > 0 && !emptied.has(ownerOf(item))),
    );
    this.writeStore('workspace_drive_items_v2', next);
    if (failed.length > 0) throw new Error(`Não foi possível esvaziar a lixeira de ${failed.join(', ')}.`);
    if (tokens.size === 0 && next.length === 0) {
      this.writeStoreLocalOnly('workspace_drive_demo_dismissed_v1', true);
    }
    return true;
  }
  async setStarredDriveItem(id: string, starred: boolean): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const target = all.find((item) => item.id === id);
    const { token, accountEmail } = this.resolveDriveTokenForItem(target);
    this.requireItemToken(target, id);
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
    this.requireItemToken(target, id);
    let copy: EnrichedDriveItem = {
      ...target,
      id: `drv_copy_${Date.now()}`,
      name: copyName,
      date: 'Criado agora',
      modifiedIso: new Date().toISOString(),
      accountId: target.accountId || accountId || undefined,
      accountEmail: target.accountEmail || accountEmail || undefined,
    };
    if (token && this.isRemoteGoogleId(id) && target.type === 'folder') {
      throw new Error('O Google Drive não permite duplicar pastas.');
    }
    if (token && this.isRemoteGoogleId(id)) {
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
    if (patch.description !== undefined || patch.folderColor !== undefined) this.requireItemToken(target, id);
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
    this.requireItemToken(target, fileId);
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
    const { token } = this.strictToken();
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
  ): Promise<EnrichedDriveItem | null> {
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
    this.requireToken(accountId || parentItem?.accountId || parentItem?.accountEmail);
    uploaded.accountId = resolvedUpload.accountId || undefined;
    uploaded.accountEmail = resolvedUpload.accountEmail || undefined;

    if (resolvedUpload.token && data) {
      const ok = await confirmWorkspaceAction({
        title: 'Enviar arquivo para o Google Drive?',
        description: `"${name}" (${sizeLabel}) será enviado para o Google Drive (${resolvedUpload.accountEmail || 'sua conta'}).`,
        confirmLabel: 'Enviar ao Drive',
      });
      if (!ok) return null;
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

    this.writeStore('workspace_drive_items_v2', [uploaded, ...(await this.getAllDriveItems())]);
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
    this.requireItemToken(target, fileId);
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
  /** Only the editor's opening read passes trackVersion: it is what later saves are checked against. */
  async getFileContent(id: string, options?: { trackVersion?: boolean }): Promise<FileContentResponse> {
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
    const { token, accountEmail } = this.resolveDriveTokenForItem(target);
    const isRemote = this.isRemoteGoogleId(id);
    let failure = '';
    if (token && isRemote) {
      try {
        const data = await this.fetchRemoteContent(token, id, target?.mimeType, options?.trackVersion);
        if (data !== null) {
          if (target!.offlineAvailable) {
            void saveOfflineFile({ id, name: target!.name, mimeType: target!.mimeType!, content: data });
          }
          if (options?.trackVersion) await this.rememberRemoteVersion(token, id);
          return { success: true, data, mimeType: target!.mimeType, name: target!.name };
        }
        failure = 'Este tipo de arquivo não pode ser aberto aqui.';
      } catch (err) {
        failure = err instanceof Error ? err.message : 'Não foi possível abrir o arquivo no Google Drive.';
      }
    } else if (isRemote) {
      failure = this.reconnectError(accountEmail || '').message;
    }
    const offline = await getOfflineFile(id);
    const saved = offline?.content || this.readStore<string>(`workspace_doc_content_${id}`, '');
    if (!saved) return { success: false, error: failure || 'Conteúdo indisponível.' };
    // A cached copy of a remote file may be stale: the sync functions refuse to write it back.
    if (isRemote && options?.trackVersion) this.remoteVersions.set(id, null);
    return {
      success: true,
      data: saved,
      mimeType: offline?.mimeType,
      name: offline?.name,
      ...(isRemote ? { fromCache: true } : {}),
    };
  }

  /** Version the open copy is based on, to be stored next to a dirty local copy. */
  getRemoteBase(id: string): RemoteBase | null {
    const modifiedTime = this.remoteVersions.get(id);
    return modifiedTime ? { modifiedTime, extents: this.sheetExtents.get(id) || {} } : null;
  }

  setRemoteBase(id: string, base: RemoteBase): void {
    if (!base?.modifiedTime) return;
    this.remoteVersions.set(id, base.modifiedTime);
    this.sheetExtents.set(id, base.extents || {});
  }

  private async fetchRemoteContent(
    token: string,
    id: string,
    mimeType?: string,
    trackVersion?: boolean,
  ): Promise<string | null> {
    if (mimeType === 'application/vnd.google-apps.document') return fetchGoogleDocHtmlRemote(token, id);
    if (mimeType === 'application/vnd.google-apps.spreadsheet') {
      const sheet = await fetchGoogleSheetGridRemote(token, id);
      const extents: Record<string, SheetExtent> = {};
      for (const tab of sheet.tabs || []) if (tab.extent) extents[tab.name] = { ...tab.extent, grid: tab.grid };
      if (trackVersion) this.sheetExtents.set(id, extents);
      return JSON.stringify(sheet);
    }
    if (mimeType === 'application/vnd.google-apps.presentation') {
      return JSON.stringify(await fetchGoogleSlidesRemote(token, id));
    }
    return null;
  }

  private async rememberRemoteVersion(token: string, id: string, ownWrite = false): Promise<void> {
    const modified = (await fetchDriveModifiedTimeRemote(token, id).catch(() => null))?.modifiedTime;
    if (modified) this.remoteVersions.set(id, modified);
    else this.remoteVersions.delete(id);
    if (modified && ownWrite) this.ownWrites.set(id, modified);
    else this.ownWrites.delete(id);
  }

  /** Refuses to overwrite a Google file with a cached copy or over changes made elsewhere. */
  private async assertNotStale(token: string, id: string): Promise<void> {
    const known = this.remoteVersions.get(id);
    if (known === undefined) return;
    if (known === null) {
      throw new Error('Esta é uma cópia offline. Reabra o arquivo conectado antes de salvar.');
    }
    const { modifiedTime: current, byMe } = await fetchDriveModifiedTimeRemote(token, id);
    if (current && current !== known) {
      // Google may bump modifiedTime a few seconds after our own write.
      const lag = Date.parse(current) - Date.parse(known);
      if (byMe && this.ownWrites.get(id) === known && lag > 0 && lag <= OWN_WRITE_LAG_MS) return;
      throw new Error('O arquivo mudou no Google depois que foi aberto. Reabra antes de salvar.');
    }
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
    this.requireItemToken(target, id);
    if (!token || !this.isRemoteGoogleId(id)) return false;
    const ok = await confirmWorkspaceAction({
      title: 'Salvar documento formatado no Google Docs?',
      description: `O conteúdo (com títulos, estilos e listas) de "${docName || target?.name || 'Documento'}" será gravado no Google Docs (${accountEmail || 'sua conta'}).`,
      confirmLabel: 'Salvar no Docs',
    });
    if (!ok) return false;
    await this.assertNotStale(token, id);
    await updateGoogleDocRichRemote(token, id, htmlOrBase64);
    await this.rememberRemoteVersion(token, id, true);
    return true;
  }
  private assertWithinReadWindow(
    id: string,
    tabs: Array<{ name: string; cells: Record<string, { raw?: string } | string> }>,
  ): void {
    const tab = tabs.find((t) => exceedsReadWindow(t.cells, this.sheetExtents.get(id)?.[t.name]));
    if (tab) {
      throw new Error(
        `A aba "${tab.name}" é maior do que o app carrega. Edite essas linhas ou colunas no Google Sheets.`,
      );
    }
  }

  /** What the tab holds after a write: the base for the next diff. */
  private writtenExtent(id: string, tabName: string, matrix: string[][]): SheetExtent {
    const { grid } = extractGridFromGoogleSheet(tabName, matrix);
    return { ...this.sheetExtents.get(id)?.[tabName], ...this.matrixExtent(matrix), grid };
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
    this.requireItemToken(target, id);
    if (!token || !this.isRemoteGoogleId(id)) return false;
    this.assertWithinReadWindow(id, [{ name: sheetName || 'Sheet1', cells }]);
    const ok = await confirmWorkspaceAction({
      title: 'Salvar planilha no Google Sheets?',
      description: `As células da aba "${sheetName}" de "${docName || target?.name || 'Planilha'}" serão gravadas no Google Sheets (${accountEmail || 'sua conta'}).`,
      confirmLabel: 'Salvar no Sheets',
    });
    if (!ok) return false;
    const matrix = extractMatrixFromSheetCells(cells);
    const tabName = sheetName || 'Sheet1';
    await this.assertNotStale(token, id);
    await updateGoogleSheetValuesRemote(token, id, tabName, matrix, this.sheetExtents.get(id)?.[tabName]);
    this.sheetExtents.set(id, { ...this.sheetExtents.get(id), [tabName]: this.writtenExtent(id, tabName, matrix) });
    await this.rememberRemoteVersion(token, id, true);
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
    this.requireItemToken(target, id);
    if (!token || !this.isRemoteGoogleId(id) || tabs.length === 0) return false;
    this.assertWithinReadWindow(id, tabs);
    const ok = await confirmWorkspaceAction({
      title: 'Salvar todas as abas no Google Sheets?',
      description: `${
        tabs.length === 1 ? 'A aba' : `As ${tabs.length} abas`
      } e formatações de "${docName || target?.name || 'Planilha'}" serão gravadas no Google Sheets (${accountEmail || 'sua conta'}).`,
      confirmLabel: 'Salvar no Sheets',
    });
    if (!ok) return false;
    await this.assertNotStale(token, id);
    await updateGoogleSpreadsheetMultiTabRemote(token, id, tabs, this.sheetExtents.get(id));
    this.sheetExtents.set(
      id,
      Object.fromEntries(
        tabs.map((t) => [t.name, this.writtenExtent(id, t.name, extractMatrixFromSheetCells(t.cells))]),
      ),
    );
    await this.rememberRemoteVersion(token, id, true);
    return true;
  }
  async syncSlidesToGoogle(id: string, slides: Slide[], deckName?: string): Promise<boolean> {
    const all = await this.getAllDriveItems();
    const target = all.find((i) => i.id === id);
    const { token, accountEmail } = this.resolveDriveTokenForItem(target);
    this.requireItemToken(target, id);
    if (!token || !this.isRemoteGoogleId(id)) return false;
    const ok = await confirmWorkspaceAction({
      title: 'Salvar apresentação no Google Slides?',
      description: `${
        slides.length === 1 ? 'O slide' : `Os ${slides.length} slides`
      } (incluindo fundos, formas, cores e imagens HTTPS) de "${deckName || target?.name || 'Apresentação'}" serão gravados no Google Slides (${accountEmail || 'sua conta'}).`,
      confirmLabel: 'Salvar no Slides',
    });
    if (!ok) return false;
    await this.assertNotStale(token, id);
    await updateGoogleSlidesRemote(token, id, slides);
    await this.rememberRemoteVersion(token, id, true);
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
    this.requireItemToken(targetItem, itemId);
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
    this.requireItemToken(targetFile, fileId);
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
    this.requireItemToken(targetFile, fileId);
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

  async uploadDriveFileVersion(id: string, file: File): Promise<boolean> {
    const target = (await this.getAllDriveItems()).find((i) => i.id === id);
    const token = this.requireItemToken(target, id);
    if (!token) return false;
    if (target?.mimeType?.startsWith('application/vnd.google-apps')) {
      throw new Error('Arquivos do Google não recebem novas versões por upload.');
    }
    const ok = await confirmWorkspaceAction({
      title: 'Enviar nova versão?',
      description: `"${file.name}" substituirá o conteúdo de "${target?.name || id}" no Google Drive.`,
      confirmLabel: 'Enviar versão',
    });
    if (!ok) return false;
    await updateDriveFileContentRemote(token, id, file);
    return true;
  }

  async restoreDriveFileVersion(id: string, revisionId: string): Promise<boolean> {
    const target = (await this.getAllDriveItems()).find((i) => i.id === id);
    const token = this.requireItemToken(target, id);
    if (!token) return false;
    if (target?.mimeType?.startsWith('application/vnd.google-apps')) {
      throw new Error('Restaure versões de arquivos do Google direto no Google.');
    }
    const ok = await confirmWorkspaceAction({
      title: 'Restaurar essa versão?',
      description: `O conteúdo atual de "${target?.name || id}" será substituído pela versão escolhida.`,
      confirmLabel: 'Restaurar',
    });
    if (!ok) return false;
    await updateDriveFileContentRemote(token, id, await downloadDriveRevisionBlobRemote(token, id, revisionId));
    return true;
  }

  // --- TASKS (Unified Multi-Account) ---
  async syncTasksNow(): Promise<{
    lists: TaskList[];
    tasks: TaskItem[];
    syncedRemote: boolean;
    syncedAccounts?: string[];
    failedAccounts?: string[];
  }> {
    const connectedTokens = getAllConnectedGoogleTokens();
    const fallback = this.strictToken();
    if (connectedTokens.length === 0 && !fallback.token) {
      const [lists, tasks] = await Promise.all([this.getTaskLists(), this.getTasks('all')]);
      return { lists, tasks, syncedRemote: false };
    }

    const entries =
      connectedTokens.length > 0
        ? connectedTokens
        : [{ accountId: fallback.accountId, email: fallback.accountEmail, token: fallback.token! }];

    const useNamespaces = entries.length > 1;
    const namespaced = (accountId: string, listId: string) => (useNamespaces ? `${accountId}::${listId}` : listId);
    const perAccount = await Promise.allSettled(
      entries.map(async (entry) => {
        const res = await fetchTasksAndListsRemote(entry.token);
        const lists: TaskList[] = (res.lists.length > 0 ? res.lists : [{ id: 'default', title: 'Minhas Tarefas' }]).map(
          (lst) => ({
            ...lst,
            id: namespaced(entry.accountId, lst.id),
            accountId: entry.accountId,
            accountEmail: entry.email,
          }),
        );
        const tag = (t: TaskItem, listId: string): TaskItem => ({
          ...t,
          listId: namespaced(entry.accountId, listId),
          accountId: entry.accountId,
          accountEmail: entry.email,
        });
        const tasks: TaskItem[] = res.tasks.map((t) => ({
          ...tag(t, t.listId || 'default'),
          subtasks: (t.subtasks || []).map((s) => tag(s, s.listId || t.listId || 'default')),
        }));
        return { accountId: entry.accountId, lists, tasks, failedListIds: res.failedListIds || [] };
      }),
    );

    const allLists: TaskList[] = [];
    const allTasks: TaskItem[] = [];
    const synced = new Set<string>();
    const failedLists = new Set<string>();
    for (const settled of perAccount) {
      if (settled.status !== 'fulfilled' || isAccountRemoved(settled.value.accountId)) continue;
      const { accountId, lists, tasks, failedListIds } = settled.value;
      synced.add(accountId);
      allLists.push(...lists);
      allTasks.push(...tasks);
      for (const listId of failedListIds) failedLists.add(`${accountId}::${listId}`);
    }

    if (synced.size === 0) {
      const [lists, tasks] = await Promise.all([this.getTaskLists(), this.getTasks('all')]);
      return { lists, tasks, syncedRemote: false };
    }

    const accountOf = (e: { accountId?: string; accountEmail?: string }) =>
      normalizeAccountId(e.accountId || e.accountEmail || '');
    const unsynced = (acc: string) => (acc ? !synced.has(acc) && !isAccountRemoved(acc) : synced.size < entries.length);

    // Read after the requests, so edits made while syncing are not lost.
    const cachedTasks = await this.getTasks('all');
    const merged = keepLocalTaskFields(allTasks, cachedTasks, (t) => `${accountOf(t)}:${t.id}`);
    const mergedIds = new Set(flattenTasks(merged).map((t) => String(t.id)));
    const keptTasks = cachedTasks.filter((t) => {
      if (mergedIds.has(String(t.id))) return false;
      const acc = accountOf(t);
      if (acc && isAccountRemoved(acc)) return false;
      if (String(t.id).startsWith('tk_')) return true;
      const rawList = this.parseNamespacedTaskListId(t.listId).remoteListId;
      return unsynced(acc) || failedLists.has(`${acc}::${rawList}`);
    });

    const listIds = new Set(allLists.map((l) => l.id));
    const keptLists = (await this.getTaskLists()).filter((l) => {
      if (listIds.has(l.id)) return false;
      const acc = accountOf(l);
      if (l.id.startsWith('list_')) return !acc || !isAccountRemoved(acc);
      return Boolean(acc) && unsynced(acc);
    });

    const finalLists = [...allLists, ...keptLists];
    const finalTasks = [...merged, ...keptTasks];
    this.writeStoreLocalOnly('workspace_task_lists_v2', finalLists);
    this.writeStoreLocalOnly('workspace_tasks_v2', finalTasks);
    return { lists: finalLists, tasks: finalTasks, syncedRemote: true,
      syncedAccounts: Array.from(synced),
      failedAccounts: entries.map((e) => e.accountId).filter((id) => !synced.has(id)) };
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
    this.requireToken(accountId);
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
    if (!resolved.remoteListId.startsWith('list_')) this.requireToken(target?.accountId || resolved.accountId);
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
    if (!resolved.remoteListId.startsWith('list_')) this.requireToken(target?.accountId || resolved.accountId);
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
    options?: { skipConfirm?: boolean },
  ): Promise<{ success: boolean; task: TaskItem }> {
    const [all, lists] = await Promise.all([this.getTasks('all'), this.getTaskLists()]);
    const defaultList = lists[0]?.id || 'default';
    const resolvedListId = !listId || listId === '@default' || listId === 'all' ? defaultList : listId;
    const ownerList = lists.find((l) => l.id === resolvedListId);
    const resolved = this.resolveTaskToken(extra?.accountId || ownerList?.accountId, resolvedListId);
    const isLocalList = resolved.remoteListId.startsWith('list_');
    if (!isLocalList) {
      this.requireToken(extra?.accountId || ownerList?.accountId || this.parseNamespacedTaskListId(resolvedListId).accountId);
    }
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
    if (resolved.token && !isLocalList) {
      const ok =
        options?.skipConfirm ||
        (await confirmWorkspaceAction({
          title: parent ? 'Criar subtarefa no Google Tarefas?' : 'Criar tarefa no Google Tarefas?',
          description: `A tarefa "${title}" será adicionada ao Google Tasks (${resolved.accountEmail || 'sua conta'}).`,
          confirmLabel: 'Criar tarefa',
        }));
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
    const current = await this.getTasks('all');
    this.writeStore(
      'workspace_tasks_v2',
      parent
        ? mapTasksDeep(current, (t) => (t.id === parent ? { ...t, subtasks: [...(t.subtasks || []), newTask] } : t))
        : [newTask, ...current],
    );
    return Promise.resolve({ success: true, task: newTask });
  }
  async toggleTask(id: string | number, _listId?: string): Promise<boolean> {
    const target = findTaskDeep(await this.getTasks('all'), id);
    const resolved = this.resolveTaskToken(target?.accountId, target?.listId || _listId);
    const isRemote = Boolean(target) && !String(target!.id).startsWith('tk_');
    if (isRemote) this.requireToken(target!.accountId || this.parseNamespacedTaskListId(target!.listId).accountId);
    if (resolved.token && target && isRemote) {
      const ok = await confirmWorkspaceAction({
        title: 'Atualizar status no Google Tarefas?',
        description: `Marcar "${target.title}" como ${target.completed ? 'pendente' : 'concluída'} (${resolved.accountEmail || 'sua conta'})?`,
        confirmLabel: 'Atualizar tarefa',
      });
      if (!ok) return false;
      await updateTaskRemote(resolved.token, resolved.remoteListId, String(target.id), { completed: !target.completed });
    }
    const updated = mapTasksDeep(await this.getTasks('all'), (t) =>
      t.id !== id
        ? t
        : { ...t, completed: !t.completed, completedAt: !t.completed ? new Date().toISOString() : undefined },
    );
    this.writeStore('workspace_tasks_v2', updated);
    return true;
  }
  async updateTask(task: Partial<TaskItem>, options?: { skipConfirm?: boolean }): Promise<boolean> {
    const existing = findTaskDeep(await this.getTasks('all'), task.id!);
    const resolved = this.resolveTaskToken(task.accountId || existing?.accountId, task.listId || existing?.listId);
    const isRemote = Boolean(task.id) && !String(task.id).startsWith('tk_');
    if (isRemote) {
      this.requireToken(
        existing?.accountId || task.accountId || this.parseNamespacedTaskListId(existing?.listId || task.listId).accountId,
      );
    }
    if (resolved.token && isRemote) {
      const ok =
        options?.skipConfirm ||
        (await confirmWorkspaceAction({
          title: 'Salvar alterações no Google Tarefas?',
          description: `Atualizar "${task.title || existing?.title || 'tarefa'}" (${resolved.accountEmail || 'sua conta'})?`,
          confirmLabel: 'Salvar alteração',
        }));
      if (!ok) return false;
      await updateTaskRemote(resolved.token, resolved.remoteListId, String(task.id), {
        title: task.title,
        details: task.details,
        completed: task.completed,
        date: task.date,
      });
    }
    const updated = mapTasksDeep(await this.getTasks('all'), (t) => (t.id === task.id ? { ...t, ...task } : t));
    this.writeStore('workspace_tasks_v2', updated);
    return true;
  }
  async deleteTask(id: string | number, _listId?: string, options?: { skipConfirm?: boolean }): Promise<boolean> {
    const all = await this.getTasks('all');
    const target = findTaskDeep(all, id);
    const owner = all.find((t) => t === target || Boolean(findTaskDeep(t.subtasks || [], id)));
    const accountId = target?.accountId || owner?.accountId;
    const listId = target?.listId || owner?.listId || _listId;
    const resolved = this.resolveTaskToken(accountId, listId);
    const isRemote = Boolean(target) && !String(target!.id).startsWith('tk_');
    if (isRemote) this.requireToken(accountId || this.parseNamespacedTaskListId(listId).accountId);
    if (resolved.token && target && isRemote) {
      const ok =
        options?.skipConfirm ||
        (await confirmWorkspaceAction({
          title: 'Excluir tarefa do Google Tarefas?',
          description: `A tarefa "${target.title}" será excluída permanentemente (${resolved.accountEmail || 'sua conta'}).`,
          confirmLabel: 'Excluir tarefa',
          danger: true,
        }));
      if (!ok) return false;
      await deleteTaskRemote(resolved.token, resolved.remoteListId, String(target.id));
    }
    const drop = (tasks: TaskItem[]): TaskItem[] =>
      tasks
        .filter((t) => t.id !== id)
        .map((t) => (t.subtasks?.length ? { ...t, subtasks: drop(t.subtasks) } : t));
    this.writeStore('workspace_tasks_v2', drop(await this.getTasks('all')));
    return true;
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
    if (!newDoc) return { success: false, doc: undefined };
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
  /** false when nothing could be written to the device. */
  private writeStoreLocalOnly<T>(key: string, value: T): boolean {
    this.storeCache.set(key, value);
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      if (key === 'workspace_chat_messages_v1') {
        return this.writeTrimmedChatMessages(value as unknown as Record<string, GoogleChatMessage[]>);
      }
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
            return false;
          }
        }
        return true;
      }
      return false;
    }
    return true;
  }
  /** Keeps the newest messages of each conversation; older ones are read again on demand. */
  private writeTrimmedChatMessages(all: Record<string, GoogleChatMessage[]>): boolean {
    for (const keep of [50, 20, 5, 1]) {
      const trimmed = Object.fromEntries(Object.entries(all).map(([id, list]) => [id, list.slice(-keep)]));
      try {
        localStorage.setItem('workspace_chat_messages_v1', JSON.stringify(trimmed));
      } catch {
        continue;
      }
      this.storeCache.set('workspace_chat_messages_v1', trimmed);
      for (const [id, list] of Object.entries(all)) {
        if (list.length > keep) this.chatNextPageTokens.delete(id);
      }
      return true;
    }
    return false;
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
        ? 'Demonstração local de 2FA (TOTP) ativada só neste dispositivo; a conta Google não muda.'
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
    const fallback = this.strictToken();
    const initial = this.readStore<WorkspaceFormItem[]>('workspace_forms_v1', []);

    if ((connectedTokens.length > 0 || fallback.token) && (forceRemote || initial.every((f) => f.source === 'local'))) {
      const entries =
        connectedTokens.length > 0
          ? connectedTokens
          : [{ accountId: fallback.accountId, email: fallback.accountEmail, token: fallback.token! }];
      const settled = await Promise.allSettled(
        entries.map(async (entry) => {
          const forms = await fetchGoogleFormsListRemote(entry.token, entry.email);
          return {
            accountId: entry.accountId,
            forms: forms.map((f) => ({ ...f, accountId: entry.accountId, accountEmail: entry.email || f.accountEmail })),
          };
        }),
      );
      const synced = new Set<string>();
      const remoteAll: WorkspaceFormItem[] = [];
      for (const res of settled) {
        if (res.status !== 'fulfilled' || isAccountRemoved(res.value.accountId)) continue;
        synced.add(res.value.accountId);
        remoteAll.push(...res.value.forms);
      }
      if (synced.size > 0) {
        const cached = this.readStore<WorkspaceFormItem[]>('workspace_forms_v1', []);
        const keyOf = (f: WorkspaceFormItem) => `${f.accountId || ''}::${f.id}`;
        const cachedByKey = new Map(cached.map((f) => [keyOf(f), f]));
        const kept = cached.filter((f) => {
          const acc = normalizeAccountId(f.accountId || f.accountEmail || '');
          if (f.source === 'local') return true;
          return acc ? !synced.has(acc) && !isAccountRemoved(acc) : synced.size < entries.length;
        });
        // A form that could not be loaded keeps the complete cached copy.
        const fresh = remoteAll.map((f) => pickSyncedForm(f, cachedByKey.get(keyOf(f))));
        const merged = Array.from(new Map([...fresh, ...kept].map((f) => [keyOf(f), f])).values());
        this.writeStore('workspace_forms_v1', merged);
        return merged;
      }
    }

    const realOnly = initial.filter((f) => !String(f.id).startsWith('demo_'));
    if (realOnly.length !== initial.length) {
      this.writeStoreLocalOnly('workspace_forms_v1', realOnly);
    }
    return realOnly;
  }

  async createForm(title: string, description = '', accountId?: string): Promise<WorkspaceFormItem> {
    const resolved = this.resolveDriveTokenForItem(null, accountId);
    const token = this.requireToken(accountId);
    let created: WorkspaceFormItem;

    if (token) {
      const remote = await createGoogleFormRemote(token, title, description, resolved.accountEmail || this.cloudUser?.email);
      created = {
        ...remote,
        accountId: resolved.accountId || undefined,
        accountEmail: resolved.accountEmail || remote.accountEmail,
      };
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
    if (options?.syncRemote && form.source === 'google') {
      this.requireToken(form.accountId || form.accountEmail);
      if (form.incomplete) {
        throw new Error('Este formulário não foi carregado por completo. Sincronize antes de salvar.');
      }
    }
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
        localPending: false,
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
    const stored = current.find((f) => f.id === updatedLocal.id);
    if (updatedLocal.source === 'google' && stored && hasFormContentChanged(stored, updatedLocal)) {
      updatedLocal.localPending = true;
    }
    const next = exists
      ? current.map((f) => (f.id === updatedLocal.id ? updatedLocal : f))
      : [updatedLocal, ...current];
    this.writeStore('workspace_forms_v1', next);
    return { saved: updatedLocal, syncedRemote: false };
  }

  /** Troca as edições não enviadas pelo que está no Google Forms. Sem resposta do Google, nada muda aqui. */
  async discardFormEdits(formId: string): Promise<WorkspaceFormItem | null> {
    const readForms = () => this.readStore<WorkspaceFormItem[]>('workspace_forms_v1', []);
    const target = readForms().find((f) => f.id === formId);
    if (!target) return null;
    const token = this.requireToken(target.accountId || target.accountEmail);
    if (!token) throw new Error('Entre com a conta Google deste formulário para descartar as edições.');
    const epoch = this.sessionEpoch;
    const confirmed = await confirmWorkspaceAction({
      title: 'Descartar as edições não enviadas?',
      description: `"${target.title}" volta a ficar como está no Google Forms.`,
      confirmLabel: 'Descartar edições',
      cancelLabel: 'Cancelar',
    });
    if (!confirmed || epoch !== this.sessionEpoch) return null;
    const remote = await fetchGoogleFormRemote(token, target.id, target.updatedAt, target.accountEmail);
    if (epoch !== this.sessionEpoch) return null;
    const restored = restoreSyncedForm(target, remote);
    this.writeStore(
      'workspace_forms_v1',
      readForms().map((f) => (f.id === formId ? restored : f)),
    );
    return restored;
  }

  async deleteForm(formId: string): Promise<{ deleted: boolean; cancelled?: boolean }> {
    const current = this.readStore<WorkspaceFormItem[]>('workspace_forms_v1', []);
    const target = current.find((f) => f.id === formId);
    if (!target) return { deleted: false };

    const resolved = this.resolveDriveTokenForItem({ accountId: target.accountId, accountEmail: target.accountEmail });
    if (target.source === 'google') this.requireToken(target.accountId || target.accountEmail);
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
      } catch (err) {
        // Already gone is fine; anything else means the form is still there.
        if (!(err instanceof Error && err.message.includes('(404)'))) throw err;
      }
    }

    const next = this.readStore<WorkspaceFormItem[]>('workspace_forms_v1', []).filter((f) => f.id !== formId);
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
    if (target.source === 'google') this.requireToken(target.accountId || target.accountEmail);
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