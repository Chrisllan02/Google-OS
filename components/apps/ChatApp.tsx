import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  AtSign,
  BellOff,
  Bold,
  Calendar,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Code2,
  Copy,
  CornerDownRight,
  ExternalLink,
  Eye,
  FileText,
  Forward,
  HardDrive,
  Hash,
  Image as ImageIcon,
  Italic,
  Layers,
  Link2,
  List,
  ListOrdered,
  Loader2,
  MailOpen,
  MessageSquare,
  Paperclip,
  Pencil,
  Pin,
  Plus,
  Quote,
  RefreshCw,
  RemoveFormatting,
  Search,
  Send,
  Settings,
  Smile,
  SquareCode,
  Strikethrough,
  Trash2,
  Upload,
  UserMinus,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { GoogleIcons } from '../GoogleIcons';
import AccountSwitcherBar from '../AccountSwitcherBar';
import {
  bridge,
  type AppOpenPayload,
  type ChatSpace,
  type ChatSpaceMember,
  type ChatSyncMeta,
  type DashboardData,
  type GoogleChatMessage,
} from '../../utils/GASBridge';
import {
  ACCOUNT_COLOR_PALETTE,
  formatShortAccountTag,
  normalizeAccountId,
  pickAccountColor,
  type ConnectedAccountRecord,
} from '../../utils/accountsStore';
import {
  buildChatThreadSummaries,
  CHAT_SLASH_COMMANDS,
  detectInlineMentionQuery,
  extractSharedChatResources,
  filterChatMessagesByQuery,
  filterChatSpaces,
  findMatchingMessageSnippet,
  formatChatDateDivider,
  formatChatTimeShort,
  groupChatSpacesByAccount,
  isConsumerGmailAddress,
  isSameChatCalendarDay,
  parseChatSlashCommand,
  type ChatSharedResource,
  type ChatSlashCommandKind,
} from '../../utils/chatLogic';
import {
  applyCodeBlock,
  applyInlineWrap,
  applyLinePrefix,
  CHAT_REACTION_GIFS,
  clearChatFormatting,
  extractChatRichPreviews,
  insertFormattedLink,
  insertTextAtCursor,
  parseChatMessageBlocks,
  resolveDirectGifOrImageUrl,
  stripChatMarkupForPreview,
  type ChatFormatSelectionResult,
  type ChatInlineToken,
} from '../../utils/chatFormat';
import { isPhotoUrl } from '../../utils/avatars';
import {
  extractAccountOrganization,
  formatUnifiedAccountPillLabel,
} from '../../utils/multiAccountLogic';
import { GOOGLE_CHAT_CONSOLE_CONFIG_URL } from '../../utils/googleWorkspaceApi';
import { buildOfficialMeetUrl, generateMeetingCode } from '../../utils/meetLogic';

interface ChatAppProps {
  onClose: () => void;
  data: DashboardData;
  onOpenApp?: (type: string, fileData?: AppOpenPayload) => void;
  onUpdateChatSpaces?: (spaces: ChatSpace[]) => void;
  onRefreshDashboard?: () => Promise<void> | void;
  showToast?: (msg: string) => void;
  isDarkMode?: boolean;
}

type SpaceTab = 'all' | 'unread' | 'direct' | 'spaces';

interface ChatSpacePrefs {
  pinnedIds: string[];
  mutedIds: string[];
}

const CHAT_SPACE_PREFS_STORAGE_KEY = 'workspace_chat_space_prefs_v1';
const CHAT_PRESENCE_STORAGE_KEY = 'google_os_chat_presence_v1';

type ChatPresenceStatus = 'active' | 'dnd' | 'away';

const CHAT_PRESENCE_OPTIONS: Array<{
  id: ChatPresenceStatus;
  label: string;
  shortLabel: string;
  dotColor: string;
  description: string;
}> = [
  { id: 'active', label: 'Ativo', shortLabel: 'Ativo', dotColor: '#16a34a', description: 'Disponível para mensagens' },
  { id: 'dnd', label: 'Não perturbe', shortLabel: 'Não perturbe', dotColor: '#dc2626', description: 'Silencia alertas visuais' },
  { id: 'away', label: 'Ausente', shortLabel: 'Ausente', dotColor: '#d97706', description: 'Exibir como ausente' },
];

function loadChatPresence(): ChatPresenceStatus {
  if (typeof window === 'undefined') return 'active';
  try {
    const raw = window.localStorage.getItem(CHAT_PRESENCE_STORAGE_KEY);
    if (raw === 'active' || raw === 'dnd' || raw === 'away') return raw;
  } catch {
    // ignore storage errors
  }
  return 'active';
}

function renderHighlightedText(
  text: string,
  highlightQuery: string | undefined,
  keyPrefix: string,
  isFromMe: boolean,
): React.ReactNode {
  const q = (highlightQuery || '').trim();
  if (!q || !text) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);
  if (parts.length <= 1) return text;
  const lowerQ = q.toLowerCase();
  return parts.map((part, idx) =>
    part.toLowerCase() === lowerQ ? (
      <mark
        key={`${keyPrefix}_hl_${idx}`}
        className={`rounded px-0.5 font-semibold ${
          isFromMe
            ? 'bg-amber-300 text-[#1f1f1f]'
            : 'bg-amber-200 dark:bg-amber-400/35 text-[#1f1f1f] dark:text-amber-100'
        }`}
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={`${keyPrefix}_tx_${idx}`}>{part}</React.Fragment>
    ),
  );
}

interface PendingChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  previewDataUrl?: string;
  bytes: Uint8Array;
}

const MAX_CHAT_ATTACHMENTS = 5;
const MAX_CHAT_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_CHAT_PREVIEW_DATA_URL_LEN = 220_000;

function formatFileSizeCompact(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsBytes(file: File): Promise<Uint8Array> {
  return file.arrayBuffer().then((buf) => new Uint8Array(buf));
}

function readImagePreviewDataUrl(file: File): Promise<string | undefined> {
  if (!file.type.startsWith('image/')) return Promise.resolve(undefined);
  if (file.size > 2_000_000) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (result.startsWith('data:image/') && result.length <= MAX_CHAT_PREVIEW_DATA_URL_LEN) {
        resolve(result);
      } else {
        resolve(undefined);
      }
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

const CHAT_COMPOSER_EMOJIS = [
  '👍', '✅', '🙏', '🚀', '👏', '🎉',
  '❤️', '🔥', '👀', '💡', '⚡', '🎯',
  '😊', '😅', '🤝', '📌', '🗓️', '📎',
  '📊', '🛠️', '⚠️', '🕒', '✨', '👌',
];

function loadChatSpacePrefs(): ChatSpacePrefs {
  if (typeof window === 'undefined') return { pinnedIds: [], mutedIds: [] };
  try {
    const raw = window.localStorage.getItem(CHAT_SPACE_PREFS_STORAGE_KEY);
    if (!raw) return { pinnedIds: [], mutedIds: [] };
    const parsed = JSON.parse(raw) as Partial<ChatSpacePrefs>;
    return {
      pinnedIds: Array.isArray(parsed.pinnedIds)
        ? parsed.pinnedIds.filter((id): id is string => typeof id === 'string')
        : [],
      mutedIds: Array.isArray(parsed.mutedIds)
        ? parsed.mutedIds.filter((id): id is string => typeof id === 'string')
        : [],
    };
  } catch {
    return { pinnedIds: [], mutedIds: [] };
  }
}

function saveChatSpacePrefs(prefs: ChatSpacePrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CHAT_SPACE_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

function renderChatInlineTokens(
  tokens: ChatInlineToken[],
  keyPrefix: string,
  options: { isFromMe: boolean; isDarkMode: boolean; highlightQuery?: string },
): React.ReactNode[] {
  const { isFromMe, isDarkMode, highlightQuery } = options;
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}_${idx}`;
    switch (token.type) {
      case 'text':
        return (
          <React.Fragment key={key}>
            {renderHighlightedText(token.text, highlightQuery, key, isFromMe)}
          </React.Fragment>
        );
      case 'bold':
        return (
          <strong key={key} className="font-semibold">
            {renderChatInlineTokens(token.children, key, options)}
          </strong>
        );
      case 'italic':
        return (
          <em key={key} className="italic">
            {renderChatInlineTokens(token.children, key, options)}
          </em>
        );
      case 'strike':
        return (
          <del key={key} className="line-through opacity-80">
            {renderChatInlineTokens(token.children, key, options)}
          </del>
        );
      case 'code':
        return (
          <code
            key={key}
            className={`px-1.5 py-0.5 rounded-md font-mono text-[12px] border ${
              isFromMe
                ? 'bg-black/20 border-white/20 text-white'
                : isDarkMode
                  ? 'bg-black/35 border-white/10 text-[#93c5fd]'
                  : 'bg-black/[0.06] border-black/10 text-[#b91c1c]'
            }`}
          >
            {token.text}
          </code>
        );
      case 'link':
        return (
          <a
            key={key}
            href={token.url}
            target="_blank"
            rel="noopener noreferrer"
            className={`underline underline-offset-2 font-medium break-all ${
              isFromMe
                ? 'text-white hover:text-white/85'
                : isDarkMode
                  ? 'text-[#8ab4f8] hover:text-[#aecbfa]'
                  : 'text-[#1a73e8] hover:text-[#1557b0]'
            }`}
          >
            {token.label}
          </a>
        );
      case 'mention':
        return (
          <span
            key={key}
            className={`inline-block px-1.5 py-0.5 rounded-md font-medium ${
              isFromMe
                ? 'bg-white/20 text-white'
                : isDarkMode
                  ? 'bg-[#8ab4f8]/20 text-[#aecbfa]'
                  : 'bg-[#e8f0fe] text-[#174ea6]'
            }`}
          >
            {token.text}
          </span>
        );
      default:
        return null;
    }
  });
}

function ChatAvatar({
  src,
  name,
  initials,
  color,
  sizeClass = 'w-8 h-8 text-xs',
}: {
  src?: string | null;
  name: string;
  initials?: string;
  color: string;
  sizeClass?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const cleanSrc = typeof src === 'string' && isPhotoUrl(src) ? src.trim() : '';
  if (cleanSrc && !imgFailed) {
    return (
      <img
        src={cleanSrc}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} rounded-full object-cover shrink-0 ring-1 ring-black/10 dark:ring-white/15`}
      />
    );
  }
  const fallbackText =
    initials ||
    (name || 'U')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0])
      .join('')
      .toUpperCase() ||
    'U';

  return (
    <div
      className={`${sizeClass} rounded-full flex items-center justify-center font-semibold text-white shrink-0`}
      style={{ backgroundColor: color }}
      aria-hidden="true"
    >
      {fallbackText}
    </div>
  );
}

function ChatFormattedMessageBody({
  text,
  attachments,
  messageId,
  isFromMe,
  isDarkMode,
  copiedCodeKey,
  onCopyCode,
  highlightQuery,
}: {
  text: string;
  attachments?: GoogleChatMessage['attachments'];
  messageId: string;
  isFromMe: boolean;
  isDarkMode: boolean;
  copiedCodeKey: string | null;
  onCopyCode: (codeKey: string, code: string) => void;
  highlightQuery?: string;
}) {
  const blocks = useMemo(() => parseChatMessageBlocks(text), [text]);
  const rich = useMemo(() => extractChatRichPreviews(text, attachments), [text, attachments]);
  const [brokenMediaUrls, setBrokenMediaUrls] = useState<Record<string, boolean>>({});
  if (blocks.length === 0 && rich.media.length === 0 && rich.links.length === 0) return null;

  return (
    <div className="space-y-2 text-sm leading-relaxed break-words">
      {!rich.isMediaOnlyMessage && blocks.length > 0 && (
        <div className="space-y-1.5">
          {blocks.map((block, bIdx) => {
            const key = `${messageId}_b_${bIdx}`;
            if (block.type === 'codeblock') {
              const codeKey = `${messageId}_code_${bIdx}`;
              const isCopied = copiedCodeKey === codeKey;
              return (
                <div
                  key={key}
                  className={`rounded-xl border overflow-hidden my-1 ${
                    isFromMe
                      ? 'bg-black/25 border-white/20 text-white'
                      : isDarkMode
                        ? 'bg-[#0d1117] border-white/10 text-[#e6edf3]'
                        : 'bg-[#f6f8fa] border-black/10 text-[#24292f]'
                  }`}
                >
                  <div
                    className={`flex items-center justify-between px-2.5 py-1 text-[10px] border-b ${
                      isFromMe
                        ? 'border-white/15 text-white/80'
                        : isDarkMode
                          ? 'border-white/10 text-white/60'
                          : 'border-black/10 text-black/60'
                    }`}
                  >
                    <span className="font-mono">{block.language || 'código'}</span>
                    <button
                      type="button"
                      onClick={() => onCopyCode(codeKey, block.code)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                    >
                      {isCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{isCopied ? 'Copiado' : 'Copiar'}</span>
                    </button>
                  </div>
                  <pre className="p-2.5 overflow-x-auto text-xs font-mono leading-snug whitespace-pre">
                    <code>{block.code}</code>
                  </pre>
                </div>
              );
            }

            if (block.type === 'quote') {
              return (
                <blockquote
                  key={key}
                  className={`pl-2.5 border-l-2 space-y-0.5 ${
                    isFromMe
                      ? 'border-white/55 text-white/90'
                      : isDarkMode
                        ? 'border-white/30 text-white/80'
                        : 'border-black/25 text-black/75'
                  }`}
                >
                  {block.lines.map((tokens, lIdx) => (
                    <div key={`${key}_ql_${lIdx}`}>
                      {tokens.length > 0
                        ? renderChatInlineTokens(tokens, `${key}_ql_${lIdx}`, { isFromMe, isDarkMode, highlightQuery })
                        : '\u00A0'}
                    </div>
                  ))}
                </blockquote>
              );
            }

            if (block.type === 'ul') {
              return (
                <ul key={key} className="list-disc pl-5 space-y-0.5">
                  {block.items.map((tokens, iIdx) => (
                    <li key={`${key}_li_${iIdx}`}>
                      {renderChatInlineTokens(tokens, `${key}_li_${iIdx}`, { isFromMe, isDarkMode, highlightQuery })}
                    </li>
                  ))}
                </ul>
              );
            }

            if (block.type === 'ol') {
              return (
                <ol key={key} className="list-decimal pl-5 space-y-0.5">
                  {block.items.map((tokens, iIdx) => (
                    <li key={`${key}_oli_${iIdx}`}>
                      {renderChatInlineTokens(tokens, `${key}_oli_${iIdx}`, { isFromMe, isDarkMode, highlightQuery })}
                    </li>
                  ))}
                </ol>
              );
            }

            return (
              <div key={key} className="space-y-0.5">
                {block.lines.map((tokens, lIdx) => (
                  <p key={`${key}_pl_${lIdx}`} className="whitespace-pre-wrap break-words">
                    {renderChatInlineTokens(tokens, `${key}_pl_${lIdx}`, { isFromMe, isDarkMode, highlightQuery })}
                  </p>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {/* Inline GIF & Image Previews */}
      {rich.media.length > 0 && (
        <div className="flex flex-col gap-1.5 pt-0.5">
          {rich.media.map((mediaItem, mIdx) => {
            if (brokenMediaUrls[mediaItem.url]) {
              return (
                <a
                  key={`${messageId}_media_fb_${mIdx}`}
                  href={mediaItem.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center gap-1.5 text-xs underline break-all ${
                    isFromMe ? 'text-white' : 'text-[#1a73e8] dark:text-[#8ab4f8]'
                  }`}
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span>{mediaItem.alt || mediaItem.url}</span>
                </a>
              );
            }
            return (
              <a
                key={`${messageId}_media_${mIdx}`}
                href={mediaItem.url}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="chat-media-preview"
                className={`relative block overflow-hidden rounded-xl border max-w-[280px] ${
                  isFromMe
                    ? 'border-white/25 bg-black/15'
                    : isDarkMode
                      ? 'border-white/10 bg-black/30'
                      : 'border-black/10 bg-black/[0.04]'
                }`}
              >
                <img
                  src={mediaItem.url}
                  alt={mediaItem.alt}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={() => setBrokenMediaUrls((prev) => ({ ...prev, [mediaItem.url]: true }))}
                  className="w-full max-h-[220px] object-cover block"
                />
                {mediaItem.kind === 'gif' && (
                  <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-black/65 text-white text-[10px] font-semibold">
                    GIF
                  </span>
                )}
              </a>
            );
          })}
        </div>
      )}

      {/* Rich Link Preview Cards */}
      {rich.links.length > 0 && (
        <div className="flex flex-col gap-1.5 pt-0.5">
          {rich.links.map((linkMeta, lIdx) => (
            <a
              key={`${messageId}_linkcard_${lIdx}`}
              href={linkMeta.url}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="chat-link-preview-card"
              className={`block rounded-xl border overflow-hidden transition-colors ${
                isFromMe
                  ? 'bg-white/12 hover:bg-white/18 border-white/25 text-white'
                  : isDarkMode
                    ? 'bg-[#131822] hover:bg-[#19202d] border-white/12 text-white'
                    : 'bg-[#f8f9fa] hover:bg-[#eef1f5] border-black/10 text-[#1f1f1f]'
              }`}
            >
              {linkMeta.thumbnailUrl && (
                <img
                  src={linkMeta.thumbnailUrl}
                  alt={linkMeta.title}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="w-full max-h-[150px] object-cover block border-b border-black/10 dark:border-white/10"
                />
              )}
              <div className="px-3 py-2 flex items-center gap-2.5 min-w-0">
                <img
                  src={linkMeta.faviconUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-4 h-4 rounded-sm shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-semibold truncate">{linkMeta.title}</div>
                  <div
                    className={`text-[10px] truncate flex items-center gap-1.5 ${
                      isFromMe ? 'text-white/75' : 'text-[#5f6368] dark:text-[#9aa0a6]'
                    }`}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: linkMeta.accentColor }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{linkMeta.provider}</span>
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
              </div>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ChatApp({
  onClose,
  data,
  onOpenApp,
  onUpdateChatSpaces,
  onRefreshDashboard,
  showToast,
  isDarkMode = false,
}: ChatAppProps) {
  const [accounts, setAccounts] = useState<ConnectedAccountRecord[]>(() =>
    bridge.getConnectedAccounts({ capability: 'chat' }),
  );
  const [selectedAccountId, setSelectedAccountId] = useState<'all' | string>('all');
  const [spaces, setSpaces] = useState<ChatSpace[]>(() => data.chatSpaces || []);
  const [messagesBySpace, setMessagesBySpace] = useState<Record<string, GoogleChatMessage[]>>(
    () => data.chatMessages || {},
  );
  const [syncMeta, setSyncMeta] = useState<ChatSyncMeta>(() => bridge.getChatSyncMeta());
  const [activeSpaceId, setActiveSpaceId] = useState<string | null>(() => {
    const first = (data.chatSpaces || [])[0];
    return first ? first.id : null;
  });
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [spaceTab, setSpaceTab] = useState<SpaceTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [groupByAccount, setGroupByAccount] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('workspace_chat_group_by_account_v1') === 'true';
    } catch {
      return false;
    }
  });
  const [collapsedAccountGroups, setCollapsedAccountGroups] = useState<Record<string, boolean>>({});
  const [draftBySpaceId, setDraftBySpaceId] = useState<Record<string, string>>({});
  const [spacePrefs, setSpacePrefs] = useState<ChatSpacePrefs>(() => loadChatSpacePrefs());
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isAddingAccount, setIsAddingAccount] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [replyThread, setReplyThread] = useState<{ threadName: string; preview: string; senderName: string } | null>(null);
  const [showMembersPopover, setShowMembersPopover] = useState(false);
  const [spaceMembers, setSpaceMembers] = useState<ChatSpaceMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [showSettingsPopover, setShowSettingsPopover] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showGifPicker, setShowGifPicker] = useState(false);
  const [gifSearchQuery, setGifSearchQuery] = useState('');
  const [gifCategory, setGifCategory] = useState<'Todas' | 'Aprovado' | 'Festa' | 'Obrigado' | 'Rindo' | 'Foco'>('Todas');
  const [customGifUrl, setCustomGifUrl] = useState('');
  const [gifUrlError, setGifUrlError] = useState('');
  const [showFormatToolbar, setShowFormatToolbar] = useState(true);
  const [showDraftPreview, setShowDraftPreview] = useState(false);
  const [showLinkPopover, setShowLinkPopover] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [linkLabelInput, setLinkLabelInput] = useState('');
  const [linkError, setLinkError] = useState('');
  const [showMentionPopover, setShowMentionPopover] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');
  const [openingDrivePicker, setOpeningDrivePicker] = useState(false);
  const [threadSearchOpen, setThreadSearchOpen] = useState(false);
  const [threadSearchQuery, setThreadSearchQuery] = useState('');
  const [showNewConversationModal, setShowNewConversationModal] = useState(false);
  const [newConvType, setNewConvType] = useState<'DIRECT_MESSAGE' | 'SPACE'>('DIRECT_MESSAGE');
  const [newConvTitle, setNewConvTitle] = useState('');
  const [newConvDescription, setNewConvDescription] = useState('');
  const [newConvMemberInput, setNewConvMemberInput] = useState('');
  const [newConvMembers, setNewConvMembers] = useState<string[]>([]);
  const [newConvAccountId, setNewConvAccountId] = useState('');
  const [creatingConversation, setCreatingConversation] = useState(false);
  const [contactSuggestions, setContactSuggestions] = useState<Array<{ name: string; email: string }>>([]);
  const [presenceStatus, setPresenceStatus] = useState<ChatPresenceStatus>(() => loadChatPresence());
  const [showPresencePopover, setShowPresencePopover] = useState(false);
  const [activeViewTab, setActiveViewTab] = useState<'chat' | 'shared'>('chat');
  const [sharedFilter, setSharedFilter] = useState<'all' | 'file' | 'media' | 'link'>('all');
  const [openedLastReadTimeMs, setOpenedLastReadTimeMs] = useState<number | null>(null);
  const [editingSpaceDetails, setEditingSpaceDetails] = useState(false);
  const [spaceNameDraft, setSpaceNameDraft] = useState('');
  const [spaceDescDraft, setSpaceDescDraft] = useState('');
  const [savingSpaceDetails, setSavingSpaceDetails] = useState(false);
  const [newMemberEmailInput, setNewMemberEmailInput] = useState('');
  const [memberContactSuggestions, setMemberContactSuggestions] = useState<Array<{ name: string; email: string }>>([]);
  const [mutatingMember, setMutatingMember] = useState(false);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingMessageText, setEditingMessageText] = useState('');
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [copiedCodeKey, setCopiedCodeKey] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<PendingChatAttachment[]>([]);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [inlineMention, setInlineMention] = useState<{ start: number; end: number; query: string } | null>(null);
  const [slashQuery, setSlashQuery] = useState<string | null>(null);
  const [openThreadDrawerName, setOpenThreadDrawerName] = useState<string | null>(null);
  const [threadDrawerDraft, setThreadDrawerDraft] = useState('');
  const [reactionPickerMsgId, setReactionPickerMsgId] = useState<string | null>(null);
  const [forwardMsgTarget, setForwardMsgTarget] = useState<GoogleChatMessage | null>(null);
  const [forwardSearchQuery, setForwardSearchQuery] = useState('');
  const [forwardNote, setForwardNote] = useState('');
  const [forwardingBusy, setForwardingBusy] = useState(false);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [previewModalImage, setPreviewModalImage] = useState<{ src: string; alt: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editTextareaRef = useRef<HTMLTextAreaElement>(null);
  const settingsPopoverRef = useRef<HTMLDivElement>(null);
  const presencePopoverRef = useRef<HTMLDivElement>(null);
  const newConvPopoverRef = useRef<HTMLDivElement>(null);
  const membersPopoverRef = useRef<HTMLDivElement>(null);
  const emojiPopoverRef = useRef<HTMLDivElement>(null);
  const gifPopoverRef = useRef<HTMLDivElement>(null);
  const linkPopoverRef = useRef<HTMLDivElement>(null);
  const mentionPopoverRef = useRef<HTMLDivElement>(null);
  const pendingThreadSearchRef = useRef<string | null>(null);
  const initialSpacesFetchedRef = useRef(false);
  const pollInFlightRef = useRef(false);
  const activeSpaceIdRef = useRef<string | null>(activeSpaceId);
  activeSpaceIdRef.current = activeSpaceId;
  const selectedAccountRef = useRef<'all' | string>(selectedAccountId);
  selectedAccountRef.current = selectedAccountId;
  const onUpdateChatSpacesRef = useRef(onUpdateChatSpaces);
  onUpdateChatSpacesRef.current = onUpdateChatSpaces;

  useEffect(() => {
    const unsubscribe = bridge.subscribeConnectedAccounts((all) => {
      setAccounts(all.filter((a) => a.capabilities.includes('chat')));
    });
    const onOutside = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (settingsPopoverRef.current && !settingsPopoverRef.current.contains(target)) {
        setShowSettingsPopover(false);
      }
      if (presencePopoverRef.current && !presencePopoverRef.current.contains(target)) {
        setShowPresencePopover(false);
      }
      if (newConvPopoverRef.current && !newConvPopoverRef.current.contains(target)) {
        setShowNewConversationModal(false);
      }
      if (membersPopoverRef.current && !membersPopoverRef.current.contains(target)) {
        setShowMembersPopover(false);
      }
      if (emojiPopoverRef.current && !emojiPopoverRef.current.contains(target)) {
        setShowEmojiPicker(false);
      }
      if (gifPopoverRef.current && !gifPopoverRef.current.contains(target)) {
        setShowGifPicker(false);
      }
      if (linkPopoverRef.current && !linkPopoverRef.current.contains(target)) {
        setShowLinkPopover(false);
      }
      if (mentionPopoverRef.current && !mentionPopoverRef.current.contains(target)) {
        setShowMentionPopover(false);
      }
      if (!(target instanceof Element) || !target.closest('[data-chat-msg-popover="true"]')) {
        setReactionPickerMsgId(null);
        setForwardMsgTarget(null);
      }
    };
    const onEscape = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      setShowPresencePopover(false);
      setShowNewConversationModal(false);
      setShowSettingsPopover(false);
      setShowMembersPopover(false);
      setReactionPickerMsgId(null);
      setForwardMsgTarget(null);
      setInlineMention(null);
      setSlashQuery(null);
      setPreviewModalImage(null);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEscape);
    return () => {
      unsubscribe();
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEscape);
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(CHAT_PRESENCE_STORAGE_KEY, presenceStatus);
    } catch {
      // ignore storage errors
    }
  }, [presenceStatus]);

  useEffect(() => {
    if (!showNewConversationModal) {
      setContactSuggestions([]);
      return;
    }
    const q = (newConvType === 'DIRECT_MESSAGE' ? newConvTitle : newConvMemberInput).trim();
    if (q.length < 2) {
      setContactSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void bridge
        .searchContacts(q)
        .then((list) => {
          if (cancelled) return;
          setContactSuggestions(
            list
              .filter((c) => Boolean(c.email))
              .slice(0, 5)
              .map((c) => ({ name: c.name || c.email, email: c.email })),
          );
        })
        .catch(() => {
          if (!cancelled) setContactSuggestions([]);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showNewConversationModal, newConvType, newConvTitle, newConvMemberInput]);

  useEffect(() => {
    if (!showMembersPopover) {
      setMemberContactSuggestions([]);
      return;
    }
    const q = newMemberEmailInput.trim();
    if (q.length < 2) {
      setMemberContactSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void bridge
        .searchContacts(q)
        .then((list) => {
          if (cancelled) return;
          setMemberContactSuggestions(
            list
              .filter((c) => Boolean(c.email))
              .slice(0, 5)
              .map((c) => ({ name: c.name || c.email, email: c.email })),
          );
        })
        .catch(() => {
          if (!cancelled) setMemberContactSuggestions([]);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showMembersPopover, newMemberEmailInput]);

  useEffect(() => {
    const incoming = data.chatSpaces || [];
    if (incoming.length > 0) {
      setSpaces(incoming);
      setSyncMeta(bridge.getChatSyncMeta());
      setActiveSpaceId((prev) => {
        if (prev && incoming.some((s) => s.id === prev)) return prev;
        return incoming[0]?.id ?? null;
      });
      return;
    }
    if (initialSpacesFetchedRef.current) return;
    initialSpacesFetchedRef.current = true;
    let mounted = true;
    bridge.getChatSpaces().then((loaded) => {
      if (!mounted) return;
      setSpaces(loaded);
      setSyncMeta(bridge.getChatSyncMeta());
      setActiveSpaceId((prev) => {
        if (prev && loaded.some((s) => s.id === prev)) return prev;
        return loaded[0]?.id ?? null;
      });
    });
    return () => {
      mounted = false;
    };
  }, [data.chatSpaces]);

  const hasConnectedChatAccount = useMemo(
    () => accounts.some((a) => a.provider !== 'local' && a.status === 'connected'),
    [accounts],
  );

  useEffect(() => {
    if (!hasConnectedChatAccount) return;
    let cancelled = false;
    const runPoll = async () => {
      if (cancelled || pollInFlightRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      pollInFlightRef.current = true;
      try {
        const result = await bridge.syncChatNow(selectedAccountRef.current);
        if (cancelled) return;
        setSpaces(result.spaces);
        setMessagesBySpace((prev) => ({ ...prev, ...result.messagesBySpace }));
        setSyncMeta(result.meta);
        onUpdateChatSpacesRef.current?.(result.spaces);
        const currentActiveId = activeSpaceIdRef.current;
        if (currentActiveId && !result.messagesBySpace[currentActiveId]) {
          const activeMsgs = await bridge.getChatMessages(currentActiveId);
          if (!cancelled) {
            setMessagesBySpace((prev) => ({ ...prev, [currentActiveId]: activeMsgs }));
          }
        }
      } catch {
        // silent background poll
      } finally {
        pollInFlightRef.current = false;
      }
    };
    const interval = setInterval(() => {
      void runPoll();
    }, 25_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [hasConnectedChatAccount]);

  useEffect(() => {
    if (!activeSpaceId) return;
    let cancelled = false;
    setLoadingMessages(true);
    setReplyThread(null);
    setShowMembersPopover(false);
    setShowLinkPopover(false);
    setShowMentionPopover(false);
    setShowEmojiPicker(false);
    setShowGifPicker(false);
    setActiveViewTab('chat');
    setSharedFilter('all');
    setEditingSpaceDetails(false);
    setNewMemberEmailInput('');
    setPendingAttachments([]);
    setInlineMention(null);
    setSlashQuery(null);
    setOpenThreadDrawerName(null);
    setThreadDrawerDraft('');
    setReactionPickerMsgId(null);
    setForwardMsgTarget(null);
    setIsDraggingFiles(false);
    const pendingSearch = pendingThreadSearchRef.current;
    if (pendingSearch && pendingSearch.trim()) {
      setThreadSearchOpen(true);
      setThreadSearchQuery(pendingSearch.trim());
      pendingThreadSearchRef.current = null;
    } else {
      setThreadSearchOpen(false);
      setThreadSearchQuery('');
    }
    setEditingMessageId(null);
    setEditingMessageText('');
    setSpaceMembers([]);
    setShowScrollBottom(false);
    bridge
      .getChatMessages(activeSpaceId)
      .then((msgs) => {
        if (cancelled) return;
        setMessagesBySpace((prev) => ({ ...prev, [activeSpaceId]: msgs }));
        setHasOlderMessages(bridge.hasOlderChatMessages(activeSpaceId));
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSpaceId]);

  const effectiveAccounts = useMemo<ConnectedAccountRecord[]>(() => {
    if (accounts.length > 0) return accounts;
    const seen = new Map<string, ConnectedAccountRecord>();
    for (const sp of spaces) {
      const accKey = normalizeAccountId(sp.accountId || sp.accountEmail);
      if (!accKey || seen.has(accKey)) continue;
      seen.set(accKey, {
        id: accKey,
        provider: 'local',
        identifier: sp.accountEmail || accKey,
        email: sp.accountEmail || accKey,
        name: (sp.accountEmail || accKey).split('@')[0],
        avatar: '',
        color: sp.accountColor || pickAccountColor(accKey, Array.from(seen.values())),
        addedAt: 0,
        status: 'connected',
        capabilities: ['mail', 'calendar', 'chat'],
      });
    }
    return Array.from(seen.values());
  }, [accounts, spaces]);

  const chatEligibleAccounts = useMemo(
    () => effectiveAccounts.filter((acc) => !isConsumerGmailAddress(acc.email || acc.id)),
    [effectiveAccounts],
  );

  const allAccountEmails = useMemo(
    () => effectiveAccounts.map((acc) => acc.email || acc.id).filter(Boolean),
    [effectiveAccounts],
  );

  // Ensure every account/project gets a visually distinct palette color (never all the same green).
  const accountColorMap = useMemo(() => {
    const map = new Map<string, string>();
    const used = new Set<string>();
    const register = (rawId?: string | null, preferredColor?: string | null) => {
      const norm = normalizeAccountId(rawId);
      if (!norm || map.has(norm)) return;
      const cleanPref = (preferredColor || '').trim();
      const canKeepPreferred = Boolean(cleanPref) && !used.has(cleanPref.toLowerCase());
      const resolved = canKeepPreferred
        ? cleanPref
        : ACCOUNT_COLOR_PALETTE.find((c) => !used.has(c.toLowerCase())) ||
          pickAccountColor(norm, []);
      used.add(resolved.toLowerCase());
      map.set(norm, resolved);
    };
    for (const acc of effectiveAccounts) {
      register(acc.id || acc.email, acc.color);
    }
    for (const sp of spaces) {
      register(sp.accountId || sp.accountEmail, sp.accountColor);
    }
    return map;
  }, [effectiveAccounts, spaces]);

  const pinnedSet = useMemo(() => new Set(spacePrefs.pinnedIds), [spacePrefs.pinnedIds]);
  const mutedSet = useMemo(() => new Set(spacePrefs.mutedIds), [spacePrefs.mutedIds]);

  const totalUnreadChats = useMemo(
    () =>
      spaces.filter(
        (sp) =>
          (sp.unreadCount || 0) > 0 &&
          !mutedSet.has(sp.id) &&
          (selectedAccountId === 'all' || normalizeAccountId(sp.accountId) === normalizeAccountId(selectedAccountId)),
      ).length,
    [spaces, selectedAccountId, mutedSet],
  );

  const accountById = useMemo(() => {
    const map = new Map<string, ConnectedAccountRecord>();
    for (const acc of effectiveAccounts) {
      map.set(normalizeAccountId(acc.id || acc.email), acc);
    }
    return map;
  }, [effectiveAccounts]);

  const contactAvatarMap = useMemo(() => {
    const map = new Map<string, string>();
    const add = (key?: string | null, avatar?: string | null) => {
      const cleanKey = (key || '').trim().toLowerCase();
      const cleanAvatar = (avatar || '').trim();
      if (cleanKey && isPhotoUrl(cleanAvatar) && !map.has(cleanKey)) {
        map.set(cleanKey, cleanAvatar);
      }
    };
    if (data.user) {
      add(data.user.email, data.user.avatar);
      add(data.user.name, data.user.avatar);
    }
    for (const acc of effectiveAccounts) {
      add(acc.email, acc.avatar);
      add(acc.id, acc.avatar);
      add(acc.name, acc.avatar);
    }
    for (const sp of spaces) {
      if (sp.spaceType === 'DIRECT_MESSAGE') {
        add(sp.displayName, sp.avatar);
      }
    }
    for (const m of spaceMembers) {
      add(m.displayName, m.avatar);
      add(m.id, m.avatar);
    }
    for (const msgs of Object.values(messagesBySpace)) {
      for (const m of msgs) {
        add(m.senderName, m.senderAvatar);
        add(m.senderEmail, m.senderAvatar);
        add(m.senderUserId, m.senderAvatar);
      }
    }
    return map;
  }, [data.user, effectiveAccounts, spaceMembers, spaces, messagesBySpace]);

  const resolveAvatarFor = useCallback(
    (...candidates: Array<string | null | undefined>): string | undefined => {
      for (const c of candidates) {
        const clean = (c || '').trim();
        if (!clean) continue;
        if (isPhotoUrl(clean)) return clean;
        const found = contactAvatarMap.get(clean.toLowerCase());
        if (found) return found;
      }
      return undefined;
    },
    [contactAvatarMap],
  );

  const formatCorporateAccountLabel = useCallback(
    (
      email: string,
      colorHint?: string,
    ): { orgLabel: string; email: string; color: string } => {
      const cleanEmail = (email || '').trim();
      const norm = normalizeAccountId(cleanEmail);
      const record = accountById.get(norm);
      const identity = extractAccountOrganization(cleanEmail);
      const localPart = cleanEmail.split('@')[0] || cleanEmail;
      const orgLabel = identity.kind === 'workspace' ? `${identity.label} (${localPart})` : cleanEmail;
      const color =
        accountColorMap.get(norm) ||
        record?.color ||
        colorHint ||
        ACCOUNT_COLOR_PALETTE[0];
      return { orgLabel, email: cleanEmail, color };
    },
    [accountById, accountColorMap],
  );

  const unreadByAccount = useMemo(() => {
    const map: Record<string, number> = {};
    for (const sp of spaces) {
      if (mutedSet.has(sp.id)) continue;
      const key = normalizeAccountId(sp.accountId || sp.accountEmail);
      if (!key) continue;
      if ((sp.unreadCount || 0) > 0) {
        map[key] = (map[key] || 0) + 1;
      }
    }
    return map;
  }, [spaces, mutedSet]);

  const filteredSpaces = useMemo(
    () =>
      filterChatSpaces(spaces, {
        accountId: selectedAccountId,
        query: searchQuery,
        unreadOnly: spaceTab === 'unread',
        pinnedIds: pinnedSet,
        mutedIds: mutedSet,
        messagesBySpace,
        spaceType:
          spaceTab === 'direct'
            ? 'DIRECT_MESSAGE'
            : spaceTab === 'spaces'
              ? 'SPACE'
              : 'all',
      }),
    [spaces, selectedAccountId, searchQuery, spaceTab, pinnedSet, mutedSet, messagesBySpace],
  );

  const groupedSpaces = useMemo(
    () => groupChatSpacesByAccount(filteredSpaces),
    [filteredSpaces],
  );

  useEffect(() => {
    try {
      window.localStorage.setItem('workspace_chat_group_by_account_v1', groupByAccount ? 'true' : 'false');
    } catch {
      // ignore storage errors
    }
  }, [groupByAccount]);

  const activeSpace = useMemo(
    () =>
      spaces.find((s) => s.id === activeSpaceId) ??
      filteredSpaces[0] ??
      null,
    [filteredSpaces, spaces, activeSpaceId],
  );

  const activeSpaceColor = useMemo(() => {
    if (!activeSpace) return ACCOUNT_COLOR_PALETTE[0];
    return formatCorporateAccountLabel(activeSpace.accountEmail || activeSpace.accountId, activeSpace.accountColor).color;
  }, [activeSpace, formatCorporateAccountLabel]);

  const activeMessages = activeSpace ? messagesBySpace[activeSpace.id] || [] : [];
  const threadSummaries = useMemo(
    () => buildChatThreadSummaries(activeMessages),
    [activeMessages],
  );
  const activeThreadDrawerSummary = useMemo(
    () => (openThreadDrawerName ? threadSummaries.get(openThreadDrawerName) || null : null),
    [openThreadDrawerName, threadSummaries],
  );
  const activeThreadDrawerMessages = useMemo(() => {
    if (!openThreadDrawerName) return [] as GoogleChatMessage[];
    if (activeThreadDrawerSummary) return activeThreadDrawerSummary.messages;
    return activeMessages.filter(
      (m) => m.threadName === openThreadDrawerName || m.id === openThreadDrawerName,
    );
  }, [openThreadDrawerName, activeThreadDrawerSummary, activeMessages]);
  const sharedResources = useMemo(
    () => extractSharedChatResources(activeMessages),
    [activeMessages],
  );
  const filteredSharedResources = useMemo(
    () =>
      sharedFilter === 'all'
        ? sharedResources
        : sharedResources.filter((r) => r.kind === sharedFilter),
    [sharedResources, sharedFilter],
  );
  const visibleMessages = useMemo(
    () => (threadSearchQuery.trim() ? filterChatMessagesByQuery(activeMessages, threadSearchQuery) : activeMessages),
    [activeMessages, threadSearchQuery],
  );
  const firstUnreadMessageId = useMemo(() => {
    if (openedLastReadTimeMs === null || threadSearchQuery.trim()) return null;
    const hit = visibleMessages.find((m) => !m.isFromMe && m.timestampMs > openedLastReadTimeMs);
    return hit ? hit.id : null;
  }, [visibleMessages, openedLastReadTimeMs, threadSearchQuery]);
  const activeDraftText = activeSpace ? draftBySpaceId[activeSpace.id] || '' : '';

  // Auto-grow composer textarea smoothly up to 180px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(180, Math.max(48, el.scrollHeight));
    el.style.height = `${nextHeight}px`;
  }, [activeDraftText, activeSpace?.id, showDraftPreview]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeSpace?.id, activeMessages.length]);

  const setDraftText = useCallback((spaceId: string, value: string) => {
    setDraftBySpaceId((prev) => ({ ...prev, [spaceId]: value }));
  }, []);

  const applyFormatToDraft = useCallback(
    (
      transform: (
        text: string,
        selectionStart: number,
        selectionEnd: number,
      ) => ChatFormatSelectionResult | null,
    ) => {
      if (!activeSpace) return;
      const el = textareaRef.current;
      const currentText = draftBySpaceId[activeSpace.id] || '';
      const start = el ? el.selectionStart : currentText.length;
      const end = el ? el.selectionEnd : currentText.length;
      const res = transform(currentText, start, end);
      if (!res) return;
      setDraftText(activeSpace.id, res.text);
      if (typeof window !== 'undefined') {
        window.requestAnimationFrame(() => {
          const target = textareaRef.current;
          if (!target) return;
          target.focus();
          target.setSelectionRange(res.selectionStart, res.selectionEnd);
        });
      }
    },
    [activeSpace, draftBySpaceId, setDraftText],
  );

  const togglePinSpace = useCallback((spaceId: string) => {
    setSpacePrefs((prev) => {
      const exists = prev.pinnedIds.includes(spaceId);
      const next: ChatSpacePrefs = {
        ...prev,
        pinnedIds: exists
          ? prev.pinnedIds.filter((id) => id !== spaceId)
          : [spaceId, ...prev.pinnedIds],
      };
      saveChatSpacePrefs(next);
      showToast?.(exists ? 'Conversa desafixada.' : 'Conversa fixada no topo.');
      return next;
    });
  }, [showToast]);

  const toggleMuteSpace = useCallback((spaceId: string) => {
    setSpacePrefs((prev) => {
      const exists = prev.mutedIds.includes(spaceId);
      const next: ChatSpacePrefs = {
        ...prev,
        mutedIds: exists
          ? prev.mutedIds.filter((id) => id !== spaceId)
          : [...prev.mutedIds, spaceId],
      };
      saveChatSpacePrefs(next);
      showToast?.(exists ? 'Notificações da conversa ativadas.' : 'Conversa silenciada.');
      return next;
    });
  }, [showToast]);

  const handleSelectSpace = async (space: ChatSpace) => {
    const trimmedSearch = searchQuery.trim();
    if (trimmedSearch) {
      const hit = findMatchingMessageSnippet(messagesBySpace[space.id], trimmedSearch);
      pendingThreadSearchRef.current = hit ? trimmedSearch : null;
    } else {
      pendingThreadSearchRef.current = null;
    }
    if (space.unreadCount > 0) {
      setOpenedLastReadTimeMs(typeof space.lastReadTimeMs === 'number' ? space.lastReadTimeMs : 0);
    } else {
      setOpenedLastReadTimeMs(null);
    }
    setActiveSpaceId(space.id);
    setMobileShowThread(true);
    if (space.unreadCount > 0) {
      const updated = await bridge.markChatSpaceRead(space.id);
      setSpaces(updated);
      onUpdateChatSpaces?.(updated);
    }
  };

  const handleJumpToNextUnread = useCallback(async () => {
    const candidates = spaces.filter(
      (sp) =>
        (sp.unreadCount || 0) > 0 &&
        !mutedSet.has(sp.id) &&
        (selectedAccountId === 'all' || normalizeAccountId(sp.accountId) === normalizeAccountId(selectedAccountId)),
    );
    if (candidates.length === 0) return;
    const currentIdx = candidates.findIndex((sp) => sp.id === activeSpaceId);
    const nextSpace = candidates[(currentIdx + 1) % candidates.length] || candidates[0];
    if (!nextSpace) return;
    setOpenedLastReadTimeMs(
      nextSpace.unreadCount > 0 && typeof nextSpace.lastReadTimeMs === 'number'
        ? nextSpace.lastReadTimeMs
        : null,
    );
    setActiveSpaceId(nextSpace.id);
    setMobileShowThread(true);
    if (nextSpace.unreadCount > 0) {
      const updated = await bridge.markChatSpaceRead(nextSpace.id);
      setSpaces(updated);
      onUpdateChatSpaces?.(updated);
    }
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => textareaRef.current?.focus());
    }
  }, [spaces, selectedAccountId, activeSpaceId, mutedSet, onUpdateChatSpaces]);

  const handleScheduleMeetingFromChat = useCallback(
    (msg?: GoogleChatMessage) => {
      if (!activeSpace) return;
      if (!onOpenApp) {
        showToast?.('Abra o Google Agenda para criar a reunião.');
        return;
      }
      const title = msg
        ? `Conversa: ${activeSpace.displayName}`
        : `Reunião: ${activeSpace.displayName}`;
      const snippet = msg?.text ? `\n\nContexto:\n${stripChatMarkupForPreview(msg.text).slice(0, 280)}` : '';
      const guestEmails =
        msg?.senderEmail && msg.senderEmail.includes('@') && !msg.isFromMe
          ? [msg.senderEmail]
          : undefined;
      onOpenApp('calendar', {
        eventDraft: {
          title,
          description: `Agendado a partir do Google Chat (${activeSpace.displayName}).${snippet}`,
          accountId: activeSpace.accountId,
          accountEmail: activeSpace.accountEmail,
          guestEmails,
        },
      });
    },
    [activeSpace, onOpenApp, showToast],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      if (key === 'u') {
        e.preventDefault();
        void handleJumpToNextUnread();
        return;
      }
      if (key === 'arrowdown' || key === 'arrowup') {
        if (filteredSpaces.length === 0) return;
        e.preventDefault();
        const curIdx = filteredSpaces.findIndex((s) => s.id === activeSpaceId);
        const delta = key === 'arrowdown' ? 1 : -1;
        const nextIdx =
          curIdx === -1 ? 0 : (curIdx + delta + filteredSpaces.length) % filteredSpaces.length;
        const next = filteredSpaces[nextIdx];
        if (next) void handleSelectSpace(next);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [filteredSpaces, activeSpaceId, handleJumpToNextUnread]);

  const handleMarkAllRead = async () => {
    const updated = await bridge.markAllChatSpacesRead(selectedAccountId);
    setSpaces(updated);
    onUpdateChatSpaces?.(updated);
    showToast?.('Todas as conversas visíveis foram marcadas como lidas.');
  };

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      const result = await bridge.syncChatNow(selectedAccountId);
      setSpaces(result.spaces);
      setMessagesBySpace(result.messagesBySpace);
      setSyncMeta(result.meta);
      onUpdateChatSpaces?.(result.spaces);
      showToast?.('Google Chat sincronizado.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Falha ao sincronizar Google Chat.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleAddAccount = async (loginHint?: string, options?: { forceConsent?: boolean }) => {
    setIsAddingAccount(true);
    try {
      const res = await bridge.addGoogleAccount(loginHint, options);
      const chatResult = await bridge.syncChatNow();
      setSpaces(chatResult.spaces);
      setMessagesBySpace(chatResult.messagesBySpace);
      setSyncMeta(chatResult.meta);
      onUpdateChatSpaces?.(chatResult.spaces);
      await onRefreshDashboard?.();
      showToast?.(
        res.account?.email
          ? `Conta ${res.account.email} conectada e sincronizada.`
          : 'Conta Google conectada.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg && !msg.toLowerCase().includes('popup-closed')) {
        showToast?.(msg);
      }
    } finally {
      setIsAddingAccount(false);
    }
  };

  const handleRemoveAccount = async (accountId: string) => {
    await bridge.disconnectAccount(accountId);
    const loaded = await bridge.getChatSpaces();
    setSpaces(loaded);
    setSyncMeta(bridge.getChatSyncMeta());
    onUpdateChatSpaces?.(loaded);
    if (selectedAccountId === accountId) {
      setSelectedAccountId('all');
    }
    await onRefreshDashboard?.();
    showToast?.('Conta removida da visão unificada.');
  };

  const submitDirectMessageText = async (rawText: string) => {
    if (!activeSpace || !rawText.trim() || isSending) return;
    const targetSpaceId = activeSpace.id;
    const targetThreadName = replyThread?.threadName;
    setIsSending(true);
    try {
      const result = await bridge.sendChatMessage(targetSpaceId, rawText, {
        threadName: targetThreadName,
      });
      if (result.success) {
        setReplyThread(null);
        setShowGifPicker(false);
        setSpaces(result.spaces);
        setMessagesBySpace((prev) => ({ ...prev, [targetSpaceId]: result.messages }));
        onUpdateChatSpaces?.(result.spaces);
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Não foi possível enviar a mensagem.');
    } finally {
      setIsSending(false);
    }
  };

  const ingestAttachmentFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files || []);
      if (list.length === 0) return;
      const room = Math.max(0, MAX_CHAT_ATTACHMENTS - pendingAttachments.length);
      if (room <= 0) {
        showToast?.(`Limite de ${MAX_CHAT_ATTACHMENTS} anexos por mensagem atingido.`);
        return;
      }
      const nextItems: PendingChatAttachment[] = [];
      for (const file of list.slice(0, room)) {
        if (file.size > MAX_CHAT_ATTACHMENT_BYTES) {
          showToast?.(`"${file.name}" excede o limite de 10 MB.`);
          continue;
        }
        try {
          const [bytes, previewDataUrl] = await Promise.all([
            readFileAsBytes(file),
            readImagePreviewDataUrl(file),
          ]);
          nextItems.push({
            id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: file.name || `anexo-${Date.now()}.png`,
            mimeType: file.type || 'application/octet-stream',
            sizeBytes: file.size,
            previewDataUrl,
            bytes,
          });
        } catch {
          showToast?.(`Não foi possível ler "${file.name}".`);
        }
      }
      if (nextItems.length > 0) {
        setPendingAttachments((prev) => [...prev, ...nextItems].slice(0, MAX_CHAT_ATTACHMENTS));
      }
    },
    [pendingAttachments.length, showToast],
  );

  const handlePasteInComposer = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imageFiles = items
      .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
      .map((it) => it.getAsFile())
      .filter((f): f is File => Boolean(f));
    if (imageFiles.length > 0) {
      e.preventDefault();
      void ingestAttachmentFiles(imageFiles);
      showToast?.('Imagem colada como anexo.');
    }
  };

  const executeSlashCommand = useCallback(
    async (command: ChatSlashCommandKind, args: string) => {
      if (!activeSpace) return;
      setDraftText(activeSpace.id, '');
      setSlashQuery(null);
      if (command === 'meet') {
        handleStartMeetCall();
        return;
      }
      if (command === 'agendar') {
        if (onOpenApp) {
          onOpenApp('calendar', {
            eventDraft: {
              title: args || `Reunião: ${activeSpace.displayName}`,
              description: `Agendado via /agendar no Google Chat (${activeSpace.displayName}).`,
              accountId: activeSpace.accountId,
              accountEmail: activeSpace.accountEmail,
            },
          });
        } else {
          showToast?.('Abra o Google Agenda para criar o evento.');
        }
        return;
      }
      if (command === 'tarefa') {
        const title = args || `Tarefa de ${activeSpace.displayName}`;
        try {
          const [tasks, lists] = await Promise.all([bridge.getTasks('all'), bridge.getTaskLists()]);
          const targetList =
            lists.find((l) => normalizeAccountId(l.accountId || '') === normalizeAccountId(activeSpace.accountId)) ||
            lists[0];
          const newTask = {
            id: `t_chat_${Date.now()}`,
            listId: targetList?.id || 'default',
            title: title.slice(0, 120),
            details: `Criada via /tarefa em ${activeSpace.displayName} (${activeSpace.accountEmail})`,
            completed: false,
            date: new Date().toISOString().split('T')[0],
            accountId: activeSpace.accountId,
            accountEmail: activeSpace.accountEmail,
          };
          await bridge.saveAllTasks([newTask, ...tasks]);
          await onRefreshDashboard?.();
          showToast?.(`Tarefa "${title}" criada.`);
        } catch {
          showToast?.('Não foi possível criar a tarefa agora.');
        }
        return;
      }
      if (command === 'gif') {
        setShowGifPicker(true);
        setGifCategory('Todas');
        setGifSearchQuery(args);
      }
    },
    [activeSpace, setDraftText, onOpenApp, onRefreshDashboard, showToast],
  );

  const handleComposerChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    if (!activeSpace) return;
    const val = e.target.value;
    const cursor = e.target.selectionStart ?? val.length;
    setDraftText(activeSpace.id, val);
    const mentionHit = detectInlineMentionQuery(val, cursor);
    if (mentionHit) {
      setInlineMention(mentionHit);
      setSlashQuery(null);
      if (spaceMembers.length === 0) void ensureMembersLoaded(activeSpace.id);
      return;
    }
    setInlineMention(null);
    const slashMatch = val.match(/^\/([a-z]*)$/i);
    if (slashMatch) {
      setSlashQuery(slashMatch[1].toLowerCase());
    } else {
      setSlashQuery(null);
    }
  };

  const applyInlineMentionCandidate = (handle: string) => {
    if (!activeSpace || !inlineMention) return;
    const current = draftBySpaceId[activeSpace.id] || '';
    const before = current.slice(0, inlineMention.start);
    const after = current.slice(inlineMention.end);
    const inserted = `${handle} `;
    const nextText = `${before}${inserted}${after}`;
    setDraftText(activeSpace.id, nextText);
    setInlineMention(null);
    const nextPos = before.length + inserted.length;
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(nextPos, nextPos);
    });
  };

  const submitThreadDrawerReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSpace || !openThreadDrawerName || !threadDrawerDraft.trim() || isSending) return;
    setIsSending(true);
    try {
      const res = await bridge.sendChatMessage(activeSpace.id, threadDrawerDraft, {
        threadName: openThreadDrawerName,
      });
      if (res.success) {
        setThreadDrawerDraft('');
        setSpaces(res.spaces);
        setMessagesBySpace((prev) => ({ ...prev, [activeSpace.id]: res.messages }));
        onUpdateChatSpaces?.(res.spaces);
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Falha ao responder no tópico.');
    } finally {
      setIsSending(false);
    }
  };

  const handleConfirmForwardMessage = async (targetSpace: ChatSpace) => {
    if (!forwardMsgTarget || forwardingBusy) return;
    setForwardingBusy(true);
    try {
      const res = await bridge.forwardChatMessage(forwardMsgTarget, targetSpace.id, forwardNote);
      if (res.success) {
        setSpaces(res.spaces);
        setMessagesBySpace((prev) => ({ ...prev, [targetSpace.id]: res.messages }));
        onUpdateChatSpaces?.(res.spaces);
        setForwardMsgTarget(null);
        setForwardSearchQuery('');
        setForwardNote('');
        showToast?.(`Mensagem encaminhada para ${targetSpace.displayName}.`);
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Falha ao encaminhar mensagem.');
    } finally {
      setForwardingBusy(false);
    }
  };

  const jumpToSharedMessage = (messageId: string) => {
    setActiveViewTab('chat');
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        const el = messagesContainerRef.current?.querySelector<HTMLElement>(
          `[data-message-id="${CSS.escape(messageId)}"]`,
        );
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setHighlightedMessageId(messageId);
          window.setTimeout(() => {
            setHighlightedMessageId((cur) => (cur === messageId ? null : cur));
          }, 1800);
        }
      }, 60);
    });
  };

  const submitChatMessage = async () => {
    if (!activeSpace || (!activeDraftText.trim() && pendingAttachments.length === 0) || isSending) return;
    if (pendingAttachments.length === 0) {
      const slash = parseChatSlashCommand(activeDraftText);
      if (slash) {
        await executeSlashCommand(slash.command, slash.args);
        return;
      }
    }
    const targetSpaceId = activeSpace.id;
    const textToSend = activeDraftText;
    const attsToSend = pendingAttachments;
    const targetThreadName = replyThread?.threadName;
    setIsSending(true);
    try {
      const result = await bridge.sendChatMessage(targetSpaceId, textToSend, {
        threadName: targetThreadName,
        ...(attsToSend.length > 0
          ? {
              attachments: attsToSend.map((a) => ({
                name: a.name,
                mimeType: a.mimeType,
                sizeBytes: a.sizeBytes,
                previewDataUrl: a.previewDataUrl,
                bytes: a.bytes,
              })),
            }
          : {}),
      });
      if (result.success) {
        setDraftBySpaceId((prev) => {
          const next = { ...prev };
          delete next[targetSpaceId];
          return next;
        });
        setPendingAttachments([]);
        setInlineMention(null);
        setSlashQuery(null);
        setReplyThread(null);
        setShowDraftPreview(false);
        setShowLinkPopover(false);
        setShowMentionPopover(false);
        setShowEmojiPicker(false);
        setShowGifPicker(false);
        setSpaces(result.spaces);
        setMessagesBySpace((prev) => ({ ...prev, [targetSpaceId]: result.messages }));
        onUpdateChatSpaces?.(result.spaces);
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Não foi possível enviar a mensagem.');
    } finally {
      setIsSending(false);
    }
  };

  const handleSendMessage = async (event: React.FormEvent) => {
    event.preventDefault();
    await submitChatMessage();
  };

  const handleLoadOlderMessages = async () => {
    if (!activeSpace || loadingOlderMessages) return;
    setLoadingOlderMessages(true);
    try {
      const res = await bridge.loadOlderChatMessages(activeSpace.id);
      setMessagesBySpace((prev) => ({ ...prev, [activeSpace.id]: res.messages }));
      setHasOlderMessages(res.hasMore);
    } finally {
      setLoadingOlderMessages(false);
    }
  };

  const ensureMembersLoaded = async (spaceId: string) => {
    if (spaceMembers.length > 0 || loadingMembers) return;
    setLoadingMembers(true);
    try {
      const list = await bridge.getChatSpaceMembers(spaceId);
      setSpaceMembers(list);
    } finally {
      setLoadingMembers(false);
    }
  };

  const handleToggleMembersPopover = async () => {
    if (!activeSpace) return;
    const nextOpen = !showMembersPopover;
    setShowMembersPopover(nextOpen);
    if (nextOpen) {
      await ensureMembersLoaded(activeSpace.id);
    }
  };

  const handleOpenMentionPopover = () => {
    if (!activeSpace) return;
    const next = !showMentionPopover;
    setShowMentionPopover(next);
    setShowLinkPopover(false);
    setShowEmojiPicker(false);
    setMentionQuery('');
    if (next) {
      void ensureMembersLoaded(activeSpace.id);
    }
  };

  const handleOpenLinkPopover = () => {
    if (!activeSpace) return;
    const el = textareaRef.current;
    const selectedText =
      el && el.selectionEnd > el.selectionStart
        ? activeDraftText.slice(el.selectionStart, el.selectionEnd)
        : '';
    setLinkLabelInput(selectedText);
    setLinkUrlInput('');
    setLinkError('');
    setShowMentionPopover(false);
    setShowEmojiPicker(false);
    setShowLinkPopover((v) => !v);
  };

  const handleConfirmLinkInsert = (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeSpace) return;
    const res = insertFormattedLink(
      activeDraftText,
      textareaRef.current?.selectionStart ?? activeDraftText.length,
      textareaRef.current?.selectionEnd ?? activeDraftText.length,
      linkUrlInput,
      linkLabelInput,
    );
    if (!res) {
      setLinkError('Informe uma URL válida (https://...).');
      return;
    }
    setDraftText(activeSpace.id, res.text);
    setShowLinkPopover(false);
    setLinkUrlInput('');
    setLinkLabelInput('');
    setLinkError('');
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        const target = textareaRef.current;
        if (!target) return;
        target.focus();
        target.setSelectionRange(res.selectionStart, res.selectionEnd);
      });
    }
  };

  const handleInsertDriveLink = async () => {
    if (!activeSpace || openingDrivePicker) return;
    setOpeningDrivePicker(true);
    try {
      const picked = await bridge.openDrivePicker({
        accountId: activeSpace.accountId,
        multiSelect: true,
        title: 'Anexar link do Google Drive no Chat',
      });
      if (picked.requiresAuth) {
        showToast?.('Conecte uma conta Google para abrir o Google Picker.');
        return;
      }
      if (picked.cancelled || picked.pickedItems.length === 0) return;
      const snippet = picked.pickedItems
        .map((item) => {
          const url = item.webViewLink || item.url || `https://drive.google.com/file/d/${encodeURIComponent(item.id)}/view`;
          return `<${url}|${item.name}>`;
        })
        .join('\n');
      applyFormatToDraft((text, start, end) =>
        insertTextAtCursor(text, start, end, text && start > 0 && text[start - 1] !== '\n' ? `\n${snippet}` : snippet),
      );
    } finally {
      setOpeningDrivePicker(false);
    }
  };

  const handleToggleUnreadSpace = async (spaceId?: string) => {
    const targetId = spaceId || activeSpace?.id;
    if (!targetId) return;
    const updated = await bridge.toggleChatSpaceUnread(targetId);
    setSpaces(updated);
    onUpdateChatSpaces?.(updated);
    const updatedSpace = updated.find((s) => s.id === targetId);
    showToast?.(updatedSpace && updatedSpace.unreadCount > 0 ? 'Marcada como não lida.' : 'Marcada como lida.');
  };

  const handleStartMeetCall = () => {
    if (!activeSpace) return;
    const code = generateMeetingCode();
    const meetUrl = buildOfficialMeetUrl(code);
    if (!meetUrl) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(meetUrl).catch(() => {});
    }
    const invite = `Reunião Google Meet: <${meetUrl}|Entrar na chamada>`;
    applyFormatToDraft((text, start, end) =>
      insertTextAtCursor(text, start, end, text && start > 0 && text[start - 1] !== '\n' ? `\n${invite}` : invite),
    );
    showToast?.('Link do Google Meet copiado e inserido na conversa.');
  };

  const handleCreateConversation = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanTitle = newConvTitle.trim();
    if (!cleanTitle || creatingConversation) return;
    setCreatingConversation(true);
    try {
      const pool = chatEligibleAccounts.length > 0 ? chatEligibleAccounts : effectiveAccounts;
      const targetAccount =
        newConvAccountId ||
        (selectedAccountId !== 'all' ? selectedAccountId : pool[0]?.id);
      const res = await bridge.createChatSpace({
        displayName: cleanTitle,
        spaceType: newConvType,
        accountId: targetAccount,
        recipientEmail: newConvType === 'DIRECT_MESSAGE' && cleanTitle.includes('@') ? cleanTitle : undefined,
        description: newConvType === 'SPACE' && newConvDescription.trim() ? newConvDescription.trim() : undefined,
        memberEmails: newConvType === 'SPACE' && newConvMembers.length > 0 ? newConvMembers : undefined,
      });
      setSpaces(res.spaces);
      setMessagesBySpace((prev) => ({ ...prev, [res.space.id]: prev[res.space.id] || [] }));
      setActiveSpaceId(res.space.id);
      setMobileShowThread(true);
      onUpdateChatSpaces?.(res.spaces);
      setShowNewConversationModal(false);
      setNewConvTitle('');
      setNewConvDescription('');
      setNewConvMemberInput('');
      setNewConvMembers([]);
      if (res.remoteError) {
        showToast?.(`Conversa criada localmente (${res.remoteError}).`);
      } else {
        showToast?.(
          newConvType === 'DIRECT_MESSAGE'
            ? `Conversa com "${res.space.displayName}" iniciada.`
            : `Espaço "${res.space.displayName}" criado.`,
        );
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Não foi possível criar a conversa.');
    } finally {
      setCreatingConversation(false);
    }
  };

  const handleSaveSpaceDetails = async () => {
    if (!activeSpace || savingSpaceDetails) return;
    const nextName = spaceNameDraft.trim();
    if (!nextName) return;
    setSavingSpaceDetails(true);
    try {
      const res = await bridge.renameChatSpace(activeSpace.id, {
        displayName: nextName,
        description: spaceDescDraft,
      });
      if (res.success) {
        setSpaces(res.spaces);
        onUpdateChatSpaces?.(res.spaces);
        setEditingSpaceDetails(false);
        showToast?.('Espaço atualizado.');
      } else {
        showToast?.(res.error || 'Não foi possível atualizar o espaço.');
      }
    } finally {
      setSavingSpaceDetails(false);
    }
  };

  const handleAddMemberToSpace = async (emailOverride?: string) => {
    if (!activeSpace || mutatingMember) return;
    const email = (emailOverride ?? newMemberEmailInput).trim().toLowerCase();
    if (!email.includes('@')) {
      showToast?.('Informe um e-mail válido para adicionar.');
      return;
    }
    setMutatingMember(true);
    try {
      const res = await bridge.addChatSpaceMember(activeSpace.id, email);
      if (res.success) {
        setSpaceMembers(res.members);
        setNewMemberEmailInput('');
        setMemberContactSuggestions([]);
        const refreshed = await bridge.getChatSpaces();
        setSpaces(refreshed);
        onUpdateChatSpaces?.(refreshed);
        showToast?.(`${email} adicionado ao espaço.`);
      } else {
        showToast?.(res.error || 'Não foi possível adicionar o participante.');
      }
    } finally {
      setMutatingMember(false);
    }
  };

  const handleRemoveMemberFromSpace = async (member: ChatSpaceMember) => {
    if (!activeSpace || !member.membershipName || mutatingMember) return;
    setMutatingMember(true);
    try {
      const res = await bridge.removeChatSpaceMember(activeSpace.id, member.membershipName);
      if (res.success) {
        setSpaceMembers(res.members);
        const refreshed = await bridge.getChatSpaces();
        setSpaces(refreshed);
        onUpdateChatSpaces?.(refreshed);
        showToast?.(`${member.displayName} removido do espaço.`);
      } else {
        showToast?.(res.error || 'Não foi possível remover o participante.');
      }
    } finally {
      setMutatingMember(false);
    }
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    if (!activeSpace) return;
    const updatedMessages = await bridge.toggleChatReaction(activeSpace.id, messageId, emoji);
    setMessagesBySpace((prev) => ({ ...prev, [activeSpace.id]: updatedMessages }));
  };

  const handleSaveEditedMessage = async (messageId: string) => {
    if (!activeSpace || !editingMessageText.trim()) return;
    try {
      const res = await bridge.editChatMessage(activeSpace.id, messageId, editingMessageText);
      if (res.success) {
        setSpaces(res.spaces);
        setMessagesBySpace((prev) => ({ ...prev, [activeSpace.id]: res.messages }));
        onUpdateChatSpaces?.(res.spaces);
        setEditingMessageId(null);
        setEditingMessageText('');
        showToast?.('Mensagem editada.');
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Falha ao editar mensagem.');
    }
  };

  const handleDeleteMessage = async (messageId: string) => {
    if (!activeSpace) return;
    try {
      const res = await bridge.deleteChatMessage(activeSpace.id, messageId);
      if (res.success) {
        setSpaces(res.spaces);
        setMessagesBySpace((prev) => ({ ...prev, [activeSpace.id]: res.messages }));
        onUpdateChatSpaces?.(res.spaces);
        showToast?.('Mensagem removida.');
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Falha ao remover mensagem.');
    }
  };

  const handleCopyMessageText = async (msgId: string, text: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedMessageId(msgId);
    window.setTimeout(() => {
      setCopiedMessageId((cur) => (cur === msgId ? null : cur));
    }, 1800);
    showToast?.('Texto copiado.');
  };

  const handleCopyCodeSnippet = async (codeKey: string, code: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedCodeKey(codeKey);
    window.setTimeout(() => {
      setCopiedCodeKey((cur) => (cur === codeKey ? null : cur));
    }, 1800);
  };

  const handleCreateTaskFromMessage = async (msg: GoogleChatMessage) => {
    try {
      const [tasks, lists] = await Promise.all([bridge.getTasks('all'), bridge.getTaskLists()]);
      const cleanPreview = stripChatMarkupForPreview(msg.text) || 'Mensagem do Google Chat';
      const targetList =
        lists.find((l) => normalizeAccountId(l.accountId || '') === normalizeAccountId(msg.accountId)) ||
        lists[0];
      const newTask = {
        id: `t_chat_${Date.now()}`,
        listId: targetList?.id || 'default',
        title: cleanPreview.slice(0, 120),
        details: `Origem: ${msg.senderName} (${msg.accountEmail})`,
        completed: false,
        date: new Date().toISOString().split('T')[0],
        accountId: msg.accountId,
        accountEmail: msg.accountEmail,
      };
      await bridge.saveAllTasks([newTask, ...tasks]);
      await onRefreshDashboard?.();
      showToast?.('Tarefa criada a partir da mensagem.');
    } catch {
      showToast?.('Não foi possível criar a tarefa agora.');
    }
  };

  const handleQuoteOrReplyMessage = (msg: GoogleChatMessage) => {
    if (msg.threadName) {
      setReplyThread({
        threadName: msg.threadName,
        senderName: msg.senderName,
        preview: stripChatMarkupForPreview(msg.text).slice(0, 70),
      });
      textareaRef.current?.focus();
      return;
    }
    const clean = stripChatMarkupForPreview(msg.text).slice(0, 140);
    const quoteLine = `> *${msg.senderName}*: ${clean}\n`;
    applyFormatToDraft((text, start, end) => insertTextAtCursor(text, start, end, quoteLine));
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod) {
      const key = e.key.toLowerCase();
      if (key === 'b') {
        e.preventDefault();
        applyFormatToDraft((t, s, end) => applyInlineWrap(t, s, end, '*', 'negrito'));
        return;
      }
      if (key === 'i') {
        e.preventDefault();
        applyFormatToDraft((t, s, end) => applyInlineWrap(t, s, end, '_', 'itálico'));
        return;
      }
      if (key === 'e') {
        e.preventDefault();
        applyFormatToDraft((t, s, end) => applyInlineWrap(t, s, end, '`', 'código'));
        return;
      }
      if (key === 'k') {
        e.preventDefault();
        handleOpenLinkPopover();
        return;
      }
      if (e.shiftKey && key === 'x') {
        e.preventDefault();
        applyFormatToDraft((t, s, end) => applyInlineWrap(t, s, end, '~', 'tachado'));
        return;
      }
      if (e.shiftKey && (e.key === '8' || e.code === 'Digit8')) {
        e.preventDefault();
        applyFormatToDraft((t, s, end) => applyLinePrefix(t, s, end, 'bullet'));
        return;
      }
      if (e.shiftKey && (e.key === '7' || e.code === 'Digit7')) {
        e.preventDefault();
        applyFormatToDraft((t, s, end) => applyLinePrefix(t, s, end, 'ordered'));
        return;
      }
    }

    if (e.key === 'Escape') {
      if (inlineMention || slashQuery !== null) {
        e.preventDefault();
        setInlineMention(null);
        setSlashQuery(null);
        return;
      }
    }

    if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) {
      if (inlineMention && inlineMentionCandidates.length > 0) {
        e.preventDefault();
        applyInlineMentionCandidate(inlineMentionCandidates[0].handle);
        return;
      }
      if (slashQuery !== null && filteredSlashCommands.length > 0 && e.key === 'Enter') {
        e.preventDefault();
        void executeSlashCommand(filteredSlashCommands[0].command, '');
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitChatMessage();
    }
  };

  const hasWorkspaceCorporateAccount = useMemo(
    () =>
      effectiveAccounts.some(
        (acc) => acc.provider === 'google' && !isConsumerGmailAddress(acc.email),
      ),
    [effectiveAccounts],
  );

  const chatConfigAlerts = useMemo(
    () =>
      syncMeta.accountDiagnostics.filter((d) => {
        if (selectedAccountId !== 'all' && d.accountId !== selectedAccountId) return false;
        if (
          d.status === 'needs_chat_config' ||
          d.status === 'needs_chat_permission' ||
          d.status === 'needs_readstate_permission'
        ) {
          return true;
        }
        if (d.status === 'consumer_account_unsupported') {
          return !hasWorkspaceCorporateAccount || selectedAccountId === d.accountId;
        }
        return false;
      }),
    [syncMeta.accountDiagnostics, selectedAccountId, hasWorkspaceCorporateAccount],
  );

  const disconnectedCorporateAccounts = useMemo(() => {
    const covered = new Set(chatConfigAlerts.map((a) => normalizeAccountId(a.accountId || a.accountEmail)));
    return accounts.filter((acc) => {
      if (acc.provider !== 'google') return false;
      if (isConsumerGmailAddress(acc.email || acc.id)) return false;
      if (acc.status !== 'disconnected' && acc.status !== 'permission_needed') return false;
      const norm = normalizeAccountId(acc.id || acc.email);
      if (selectedAccountId !== 'all' && norm !== normalizeAccountId(selectedAccountId)) return false;
      return !covered.has(norm);
    });
  }, [accounts, chatConfigAlerts, selectedAccountId]);

  const filteredReactionGifs = useMemo(() => {
    const q = gifSearchQuery.trim().toLowerCase();
    return CHAT_REACTION_GIFS.filter((gif) => {
      if (gifCategory !== 'Todas' && gif.category !== gifCategory) return false;
      if (q) {
        return `${gif.title} ${gif.tags} ${gif.category}`.toLowerCase().includes(q);
      }
      return true;
    });
  }, [gifSearchQuery, gifCategory]);

  const mentionCandidates = useMemo(() => {
    const items: Array<{ label: string; handle: string; role?: string }> = [
      { label: 'Todos do espaço', handle: '@todos', role: 'Notifica o grupo' },
    ];
    for (const m of spaceMembers) {
      const cleanName = (m.displayName || '').split('·')[0].trim();
      if (!cleanName || cleanName.toLowerCase().startsWith('você')) continue;
      const handle = `@${cleanName.replace(/\s+/g, '.')}`;
      items.push({ label: cleanName, handle, role: m.role });
    }
    const q = mentionQuery.trim().toLowerCase();
    return q ? items.filter((it) => `${it.label} ${it.handle}`.toLowerCase().includes(q)) : items;
  }, [spaceMembers, mentionQuery]);

  const inlineMentionCandidates = useMemo(() => {
    if (!inlineMention) return [];
    const items: Array<{ label: string; handle: string; role?: string }> = [
      { label: 'Todos do espaço', handle: '@todos', role: 'Notifica o grupo' },
    ];
    for (const m of spaceMembers) {
      const cleanName = (m.displayName || '').split('·')[0].trim();
      if (!cleanName || cleanName.toLowerCase().startsWith('você')) continue;
      const handle = `@${cleanName.replace(/\s+/g, '.')}`;
      items.push({ label: cleanName, handle, role: m.role });
    }
    const q = inlineMention.query.trim().toLowerCase();
    return q ? items.filter((it) => `${it.label} ${it.handle}`.toLowerCase().includes(q)) : items;
  }, [spaceMembers, inlineMention]);

  const filteredSlashCommands = useMemo(() => {
    if (slashQuery === null) return [];
    const q = slashQuery.trim().toLowerCase();
    return q
      ? CHAT_SLASH_COMMANDS.filter((c) => c.command.includes(q) || c.description.toLowerCase().includes(q))
      : [...CHAT_SLASH_COMMANDS];
  }, [slashQuery]);

  const activeSpaceAccountAlert = useMemo(() => {
    if (!activeSpace) return null;
    const normAcc = normalizeAccountId(activeSpace.accountId || activeSpace.accountEmail);
    const diag = syncMeta.accountDiagnostics.find(
      (d) =>
        normalizeAccountId(d.accountId || d.accountEmail) === normAcc &&
        (d.status === 'disconnected' ||
          d.status === 'needs_chat_permission' ||
          d.status === 'needs_readstate_permission'),
    );
    if (diag) return { email: diag.accountEmail, message: diag.message };
    const accRec = accounts.find((a) => normalizeAccountId(a.id || a.email) === normAcc);
    if (accRec && accRec.provider === 'google' && (accRec.status === 'disconnected' || accRec.status === 'permission_needed')) {
      return { email: accRec.email, message: 'Sessão expirada nesta conta. Reconecte para enviar mensagens.' };
    }
    return null;
  }, [activeSpace, syncMeta.accountDiagnostics, accounts]);

  const surfaceBg = isDarkMode ? 'bg-[#12161e] text-[#e8eaed]' : 'bg-[#f8fafd] text-[#1f1f1f]';
  const cardBg = isDarkMode ? 'bg-[#191f2a] border-white/10' : 'bg-white border-black/10';
  const mutedText = isDarkMode ? 'text-[#9aa0a6]' : 'text-[#5f6368]';
  const borderClass = isDarkMode ? 'border-white/10' : 'border-black/10';
  const formatBtnClass = `w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
    isDarkMode ? 'text-white/75 hover:bg-white/10 hover:text-white' : 'text-[#444746] hover:bg-black/[0.06] hover:text-[#1f1f1f]'
  }`;

  return (
    <div className={`flex flex-col h-full w-full overflow-hidden ${surfaceBg}`}>
      {/* Header */}
      <header
        className={`flex items-center justify-between gap-2 px-3 sm:px-5 py-2.5 border-b shrink-0 relative z-40 ${borderClass} ${
          isDarkMode ? 'bg-[#161b24]' : 'bg-white/95'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {mobileShowThread && (
            <button
              type="button"
              onClick={() => setMobileShowThread(false)}
              aria-label="Voltar para a lista de conversas"
              className={`md:hidden w-9 h-9 rounded-full flex items-center justify-center cursor-pointer ${
                isDarkMode ? 'hover:bg-white/10' : 'hover:bg-black/5'
              }`}
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <GoogleIcons.Chat className="w-7 h-7 shrink-0" />
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-base sm:text-lg font-semibold leading-tight truncate">
              Google Chat
            </h1>
            {totalUnreadChats > 0 && (
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
                  isDarkMode ? 'bg-[#8ab4f8]/20 text-[#8ab4f8]' : 'bg-[#e8f0fe] text-[#1967d2]'
                }`}
              >
                {totalUnreadChats} não {totalUnreadChats === 1 ? 'lida' : 'lidas'}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div ref={presencePopoverRef} className="relative">
            {(() => {
              const current = CHAT_PRESENCE_OPTIONS.find((p) => p.id === presenceStatus) || CHAT_PRESENCE_OPTIONS[0];
              return (
                <>
                  <button
                    type="button"
                    data-testid="chat-presence-selector"
                    onClick={() => setShowPresencePopover((v) => !v)}
                    aria-label={`Status de presença: ${current.label}`}
                    title={`Presença: ${current.label}`}
                    className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                      isDarkMode
                        ? 'border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-white'
                        : 'border-black/10 bg-gray-100 hover:bg-gray-200 text-[#1f1f1f]'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: current.dotColor }}
                      aria-hidden="true"
                    />
                    <span className="hidden sm:inline">{current.shortLabel}</span>
                    <ChevronDown className="w-3.5 h-3.5 opacity-65 shrink-0" aria-hidden="true" />
                  </button>
                  {showPresencePopover && (
                    <div
                      data-testid="chat-presence-popover"
                      className={`absolute right-0 top-full mt-2 w-56 rounded-2xl border shadow-2xl z-50 p-1.5 space-y-0.5 ${
                        isDarkMode ? 'bg-[#191f2a] border-white/15 text-white' : 'bg-white border-black/10 text-[#1f1f1f]'
                      }`}
                    >
                      {CHAT_PRESENCE_OPTIONS.map((opt) => {
                        const active = opt.id === presenceStatus;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setPresenceStatus(opt.id);
                              setShowPresencePopover(false);
                              showToast?.(`Status alterado para ${opt.label}.`);
                            }}
                            className={`w-full text-left px-2.5 py-2 rounded-xl flex items-start gap-2.5 transition-colors cursor-pointer ${
                              active
                                ? isDarkMode
                                  ? 'bg-white/12'
                                  : 'bg-[#e8f0fe]'
                                : isDarkMode
                                  ? 'hover:bg-white/[0.06]'
                                  : 'hover:bg-black/[0.04]'
                            }`}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full mt-1 shrink-0"
                              style={{ backgroundColor: opt.dotColor }}
                              aria-hidden="true"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block text-xs font-semibold leading-tight">{opt.label}</span>
                              <span className={`block text-[10px] leading-tight mt-0.5 ${mutedText}`}>{opt.description}</span>
                            </span>
                            {active && <Check className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#1a73e8] dark:text-[#8ab4f8]" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          <button
            type="button"
            onClick={handleSync}
            disabled={isSyncing}
            title="Sincronizar conversas"
            aria-label="Sincronizar conversas do Google Chat"
            className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 ${
              isDarkMode
                ? 'border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-white'
                : 'border-black/10 bg-gray-100 hover:bg-gray-200 text-[#1f1f1f]'
            }`}
          >
            <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>

          <div ref={settingsPopoverRef} className="relative">
            <button
              type="button"
              onClick={() => setShowSettingsPopover((v) => !v)}
              aria-label="Configurações e contas do Chat"
              title="Contas e configurações"
              className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                showSettingsPopover
                  ? isDarkMode
                    ? 'bg-[#8ab4f8]/20 border-[#8ab4f8]/50 text-[#8ab4f8]'
                    : 'bg-[#e8f0fe] border-[#1a73e8]/40 text-[#1967d2]'
                  : isDarkMode
                  ? 'border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-white'
                  : 'border-black/10 bg-gray-100 hover:bg-gray-200 text-[#1f1f1f]'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>

            {showSettingsPopover && (
              <div
                className={`absolute right-0 top-full mt-2 w-72 sm:w-80 rounded-2xl border shadow-2xl z-50 p-3 space-y-3 ${
                  isDarkMode ? 'bg-[#191f2a] border-white/15 text-white' : 'bg-white border-black/10 text-[#1f1f1f]'
                }`}
              >
                <div className="space-y-2">
                  <div className={`text-xs font-semibold ${mutedText}`}>Contas corporativas</div>
                  <AccountSwitcherBar
                    accounts={effectiveAccounts}
                    selectedAccountId={selectedAccountId}
                    onSelectAccount={(accId) => {
                      setSelectedAccountId(accId);
                      setShowSettingsPopover(false);
                    }}
                    onAddAccount={() => handleAddAccount()}
                    onReconnectAccount={(acc) => handleAddAccount(acc.email)}
                    onRemoveAccount={handleRemoveAccount}
                    countsByAccount={unreadByAccount}
                    isDarkMode={isDarkMode}
                    busy={isAddingAccount}
                    compact
                    alignRight={false}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleAddAccount()}
                  disabled={isAddingAccount}
                  data-testid="chat-add-workspace-account-btn"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{isAddingAccount ? 'Conectando...' : 'Conectar conta Workspace'}</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar Google Chat"
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              isDarkMode ? 'hover:bg-white/10 text-white/80' : 'hover:bg-black/5 text-[#5f6368]'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Prerequisite & diagnostic alerts */}
      {(chatConfigAlerts.length > 0 || disconnectedCorporateAccounts.length > 0) && (
        <div
          className={`px-3 sm:px-5 py-2.5 border-b space-y-2 shrink-0 ${borderClass} ${
            isDarkMode ? 'bg-amber-500/10' : 'bg-amber-50'
          }`}
        >
          {disconnectedCorporateAccounts.map((acc) => (
            <div
              key={`disc_${acc.id}`}
              data-testid={`chat-disconnected-alert-${acc.id}`}
              className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm"
            >
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertTriangle
                  className="w-4 h-4 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400"
                  aria-hidden="true"
                />
                <p className="min-w-0">
                  <span className="font-semibold">{acc.email}: </span>
                  Sessão expirada ou desconectada. Reconecte para voltar a receber e enviar mensagens desta conta.
                </p>
              </div>
              <button
                type="button"
                disabled={isAddingAccount}
                onClick={() => handleAddAccount(acc.email)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-full bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium cursor-pointer disabled:opacity-50 shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Reconectar
              </button>
            </div>
          ))}
          {chatConfigAlerts.map((alert) => (
            <div
              key={alert.accountId}
              className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm"
            >
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertTriangle
                  className="w-4 h-4 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400"
                  aria-hidden="true"
                />
                <p className="min-w-0">
                  <span className="font-semibold">{alert.accountEmail}: </span>
                  {alert.status === 'needs_chat_config'
                    ? 'A API do Google Chat exige uma configuração única do app de Chat no Google Cloud Console.'
                    : alert.status === 'needs_chat_permission'
                      ? alert.message || 'Reconecte esta conta corporativa autorizando as permissões do Google Chat.'
                      : alert.status === 'needs_readstate_permission'
                        ? alert.message || 'Autorize o acesso de leitura para sincronizar conversas não lidas direto do Google Chat.'
                        : 'Contas pessoais @gmail.com não têm acesso à API do Google Chat. Sua conta pessoal continua conectada; adicione sua conta corporativa do Google Workspace para usar o Chat.'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0 ml-auto">
                {alert.status === 'consumer_account_unsupported' && (
                  <button
                    type="button"
                    disabled={isAddingAccount}
                    onClick={() => handleAddAccount()}
                    data-testid="chat-alert-add-workspace-btn"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Conectar conta Workspace
                  </button>
                )}
                {alert.status === 'needs_chat_permission' && (
                  <button
                    type="button"
                    disabled={isAddingAccount}
                    onClick={() => handleAddAccount(alert.accountEmail)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-full bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Reconectar permissões
                  </button>
                )}
                {alert.status === 'needs_readstate_permission' && (
                  <button
                    type="button"
                    disabled={isAddingAccount}
                    onClick={() => handleAddAccount(alert.accountEmail, { forceConsent: true })}
                    data-testid="chat-alert-authorize-readstate-btn"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Autorizar status de leitura
                  </button>
                )}
                {alert.status === 'needs_chat_config' && (
                  <a
                    href={alert.setupUrl || GOOGLE_CHAT_CONSOLE_CONFIG_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-full bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium shrink-0"
                  >
                    Configurar no Google Cloud
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Body */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Spaces Sidebar */}
        <aside
          className={`${
            mobileShowThread ? 'hidden md:flex' : 'flex'
          } w-full md:w-[328px] lg:w-[360px] shrink-0 flex-col border-r ${borderClass} ${
            isDarkMode ? 'bg-[#151a23]' : 'bg-white'
          }`}
        >
          <div className="p-3 space-y-2.5 border-b border-inherit">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search
                  className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${mutedText}`}
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar conversas"
                  aria-label="Buscar conversas no Chat"
                  className={`w-full pl-9 pr-3 h-9 text-xs rounded-full border outline-none transition-colors ${
                    isDarkMode
                      ? 'bg-white/[0.06] border-white/10 text-white placeholder:text-[#9aa0a6] focus:border-[#8ab4f8]'
                      : 'bg-[#f1f3f4] border-transparent text-[#1f1f1f] placeholder:text-[#5f6368] focus:bg-white focus:border-[#1a73e8]'
                  }`}
                />
              </div>
              <div ref={newConvPopoverRef} className="relative shrink-0">
                <button
                  type="button"
                  data-testid="chat-new-conversation-btn"
                  aria-expanded={showNewConversationModal}
                  onClick={() => {
                    const pool = chatEligibleAccounts.length > 0 ? chatEligibleAccounts : effectiveAccounts;
                    setNewConvAccountId(
                      selectedAccountId !== 'all' ? selectedAccountId : pool[0]?.id || '',
                    );
                    setShowNewConversationModal((v) => !v);
                  }}
                  aria-label="Nova conversa"
                  title="Nova conversa ou espaço"
                  className="w-9 h-9 rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer shadow-xs"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                </button>

                {showNewConversationModal && (
                  <form
                    data-testid="chat-new-conversation-popover"
                    onSubmit={handleCreateConversation}
                    className={`absolute right-0 top-full mt-2 w-[310px] sm:w-[330px] rounded-2xl border shadow-2xl z-50 p-4 space-y-3 ${cardBg}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">Nova conversa</h3>
                      <button
                        type="button"
                        aria-label="Fechar nova conversa"
                        onClick={() => setShowNewConversationModal(false)}
                        className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-black/[0.04] dark:bg-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => {
                          setNewConvType('DIRECT_MESSAGE');
                          setContactSuggestions([]);
                        }}
                        className={`py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                          newConvType === 'DIRECT_MESSAGE'
                            ? isDarkMode
                              ? 'bg-white/15 text-white'
                              : 'bg-white text-[#1a73e8] shadow-xs'
                            : mutedText
                        }`}
                      >
                        Mensagem direta
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setNewConvType('SPACE');
                          setContactSuggestions([]);
                        }}
                        className={`py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                          newConvType === 'SPACE'
                            ? isDarkMode
                              ? 'bg-white/15 text-white'
                              : 'bg-white text-[#1a73e8] shadow-xs'
                            : mutedText
                        }`}
                      >
                        Novo espaço
                      </button>
                    </div>

                    {(chatEligibleAccounts.length > 0 ? chatEligibleAccounts : effectiveAccounts).length > 0 && (
                      <div className="space-y-1.5">
                        <span className={`text-[11px] font-medium ${mutedText}`}>Conta de origem</span>
                        <div className="flex flex-wrap gap-1.5">
                          {(chatEligibleAccounts.length > 0 ? chatEligibleAccounts : effectiveAccounts).map((acc) => {
                            const pool = chatEligibleAccounts.length > 0 ? chatEligibleAccounts : effectiveAccounts;
                            const active = (newConvAccountId || pool[0]?.id) === acc.id;
                            const corpColor = formatCorporateAccountLabel(acc.email || acc.id, acc.color).color;
                            return (
                              <button
                                key={acc.id}
                                type="button"
                                onClick={() => setNewConvAccountId(acc.id)}
                                style={
                                  active
                                    ? {
                                        backgroundColor: `${corpColor}20`,
                                        borderColor: corpColor,
                                        color: isDarkMode ? '#ffffff' : corpColor,
                                      }
                                    : undefined
                                }
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer ${
                                  active
                                    ? ''
                                    : isDarkMode
                                      ? 'border-white/15 text-white/80'
                                      : 'border-gray-200 text-gray-700'
                                }`}
                              >
                                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: corpColor }} />
                                <span>{formatUnifiedAccountPillLabel(acc.email || acc.id, allAccountEmails)}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="space-y-1 relative">
                      <label className={`text-[11px] font-medium block ${mutedText}`}>
                        {newConvType === 'DIRECT_MESSAGE' ? 'E-mail ou nome do contato' : 'Nome do espaço'}
                      </label>
                      <input
                        type="text"
                        autoFocus
                        required
                        value={newConvTitle}
                        onChange={(e) => setNewConvTitle(e.target.value)}
                        placeholder={
                          newConvType === 'DIRECT_MESSAGE'
                            ? 'camila@empresa.com'
                            : 'Ex: Projeto Lançamento'
                        }
                        className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${
                          isDarkMode
                            ? 'bg-white/5 border-white/15 text-white focus:border-[#8ab4f8]'
                            : 'bg-gray-50 border-gray-200 text-[#1f1f1f] focus:bg-white focus:border-[#1a73e8]'
                        }`}
                      />
                      {newConvType === 'DIRECT_MESSAGE' && contactSuggestions.length > 0 && (
                        <div
                          className={`rounded-xl border p-1 space-y-0.5 max-h-36 overflow-y-auto ${
                            isDarkMode ? 'bg-[#12161e] border-white/15' : 'bg-white border-black/10'
                          }`}
                        >
                          {contactSuggestions.map((c) => (
                            <button
                              key={c.email}
                              type="button"
                              onClick={() => {
                                setNewConvTitle(c.email);
                                setContactSuggestions([]);
                              }}
                              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                            >
                              <div className="text-xs font-medium truncate">{c.name}</div>
                              <div className={`text-[10px] truncate ${mutedText}`}>{c.email}</div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {newConvType === 'SPACE' && (
                      <>
                        <div className="space-y-1">
                          <label className={`text-[11px] font-medium block ${mutedText}`}>
                            Descrição (opcional)
                          </label>
                          <input
                            type="text"
                            value={newConvDescription}
                            onChange={(e) => setNewConvDescription(e.target.value)}
                            placeholder="Objetivo ou regras do espaço"
                            className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${
                              isDarkMode
                                ? 'bg-white/5 border-white/15 text-white focus:border-[#8ab4f8]'
                                : 'bg-gray-50 border-gray-200 text-[#1f1f1f] focus:bg-white focus:border-[#1a73e8]'
                            }`}
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className={`text-[11px] font-medium block ${mutedText}`}>
                            Adicionar participantes (opcional)
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="email"
                              value={newConvMemberInput}
                              onChange={(e) => setNewConvMemberInput(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const clean = newConvMemberInput.trim().toLowerCase();
                                  if (clean.includes('@') && !newConvMembers.includes(clean)) {
                                    setNewConvMembers((prev) => [...prev, clean]);
                                    setNewConvMemberInput('');
                                    setContactSuggestions([]);
                                  }
                                }
                              }}
                              placeholder="nome@empresa.com"
                              className={`flex-1 min-w-0 px-3 py-1.5 rounded-xl border text-xs outline-none ${
                                isDarkMode
                                  ? 'bg-white/5 border-white/15 text-white'
                                  : 'bg-gray-50 border-gray-200 text-[#1f1f1f]'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const clean = newConvMemberInput.trim().toLowerCase();
                                if (clean.includes('@') && !newConvMembers.includes(clean)) {
                                  setNewConvMembers((prev) => [...prev, clean]);
                                  setNewConvMemberInput('');
                                  setContactSuggestions([]);
                                }
                              }}
                              aria-label="Adicionar e-mail à lista"
                              className="w-8 h-8 rounded-full border border-black/10 dark:border-white/15 flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {contactSuggestions.length > 0 && (
                            <div
                              className={`rounded-xl border p-1 space-y-0.5 max-h-28 overflow-y-auto ${
                                isDarkMode ? 'bg-[#12161e] border-white/15' : 'bg-white border-black/10'
                              }`}
                            >
                              {contactSuggestions.map((c) => (
                                <button
                                  key={c.email}
                                  type="button"
                                  onClick={() => {
                                    const lower = c.email.toLowerCase();
                                    if (!newConvMembers.includes(lower)) {
                                      setNewConvMembers((prev) => [...prev, lower]);
                                    }
                                    setNewConvMemberInput('');
                                    setContactSuggestions([]);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                                >
                                  <div className="text-xs font-medium truncate">{c.name}</div>
                                  <div className={`text-[10px] truncate ${mutedText}`}>{c.email}</div>
                                </button>
                              ))}
                            </div>
                          )}
                          {newConvMembers.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {newConvMembers.map((email) => (
                                <span
                                  key={email}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                                    isDarkMode ? 'bg-white/10 border-white/15' : 'bg-gray-100 border-black/10'
                                  }`}
                                >
                                  <span className="truncate max-w-[160px]">{email}</span>
                                  <button
                                    type="button"
                                    aria-label={`Remover ${email}`}
                                    onClick={() =>
                                      setNewConvMembers((prev) => prev.filter((item) => item !== email))
                                    }
                                    className="opacity-65 hover:opacity-100 cursor-pointer"
                                  >
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setShowNewConversationModal(false)}
                        className={`px-3 py-1.5 rounded-full text-xs font-medium ${mutedText} hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer`}
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={!newConvTitle.trim() || creatingConversation}
                        className="px-4 py-1.5 rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                      >
                        {creatingConversation
                          ? 'Criando...'
                          : newConvType === 'DIRECT_MESSAGE'
                            ? 'Iniciar chat'
                            : 'Criar espaço'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>

            {/* 4 Filter Tabs: Todos, Não lidos, Diretas, Espaços */}
            <div className="grid grid-cols-4 gap-1 p-1 rounded-full bg-black/[0.04] dark:bg-white/[0.05]">
              {(
                [
                  { id: 'all', label: 'Todos', testId: 'chat-filter-all' },
                  { id: 'unread', label: 'Não lidos', testId: 'chat-filter-unread', badge: totalUnreadChats },
                  { id: 'direct', label: 'Diretas', testId: 'chat-filter-direct' },
                  { id: 'spaces', label: 'Espaços', testId: 'chat-filter-spaces' },
                ] as Array<{ id: SpaceTab; label: string; testId: string; badge?: number }>
              ).map((tab) => {
                const active = spaceTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-testid={tab.testId}
                    onClick={() => setSpaceTab(tab.id)}
                    className={`py-1.5 px-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer inline-flex items-center justify-center gap-1 min-w-0 ${
                      active
                        ? isDarkMode
                          ? 'bg-white/15 text-white'
                          : 'bg-white text-[#1967d2] shadow-xs'
                        : mutedText
                    }`}
                  >
                    <span className="truncate">{tab.label}</span>
                    {typeof tab.badge === 'number' && tab.badge > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                          active
                            ? 'bg-[#1a73e8] text-white'
                            : isDarkMode
                              ? 'bg-white/15 text-white'
                              : 'bg-[#1a73e8]/15 text-[#1a73e8]'
                        }`}
                      >
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Distinct colored project/account pills (Workspace accounts only) */}
            {chatEligibleAccounts.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5" data-testid="chat-account-pills">
                <button
                  type="button"
                  onClick={() => setSelectedAccountId('all')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                    selectedAccountId === 'all'
                      ? isDarkMode
                        ? 'bg-[#8ab4f8]/20 border-[#8ab4f8]/50 text-[#8ab4f8]'
                        : 'bg-[#e8f0fe] border-[#1a73e8]/40 text-[#1967d2]'
                      : isDarkMode
                        ? 'border-white/10 text-white/75 hover:bg-white/[0.06]'
                        : 'border-gray-200 text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  Todas
                </button>
                {chatEligibleAccounts.map((acc) => {
                  const corp = formatCorporateAccountLabel(acc.email || acc.id, acc.color);
                  const normAcc = normalizeAccountId(acc.id || acc.email);
                  const isSel = selectedAccountId === normAcc;
                  const accUnread = unreadByAccount[normAcc] || 0;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => setSelectedAccountId(isSel ? 'all' : normAcc)}
                      title={corp.email}
                      style={
                        isSel
                          ? { backgroundColor: `${corp.color}22`, borderColor: corp.color, color: isDarkMode ? '#ffffff' : corp.color }
                          : undefined
                      }
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                        isSel
                          ? ''
                          : isDarkMode
                            ? 'border-white/10 text-white/80 hover:bg-white/[0.06]'
                            : 'border-gray-200 text-gray-700 hover:bg-gray-100'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: corp.color }} />
                      <span className="truncate max-w-[130px]">
                        {formatUnifiedAccountPillLabel(corp.email, allAccountEmails)}
                      </span>
                      {accUnread > 0 && (
                        <span
                          className="px-1.5 rounded-full text-[10px] font-bold text-white tabular-nums"
                          style={{ backgroundColor: corp.color }}
                        >
                          {accUnread}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Quick actions row: group toggle, next unread jump, mark all read */}
            {(totalUnreadChats > 0 || chatEligibleAccounts.length > 1 || (effectiveAccounts.length <= 1 && selectedAccountId !== 'all')) && (
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  {chatEligibleAccounts.length > 1 && (
                    <button
                      type="button"
                      data-testid="chat-group-by-account-toggle"
                      aria-pressed={groupByAccount}
                      onClick={() => setGroupByAccount((v) => !v)}
                      title={groupByAccount ? 'Voltar para linha do tempo unificada' : 'Agrupar conversas por empresa'}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                        groupByAccount
                          ? isDarkMode
                            ? 'bg-[#8ab4f8]/20 border-[#8ab4f8]/50 text-[#8ab4f8]'
                            : 'bg-[#e8f0fe] border-[#1a73e8]/40 text-[#1967d2]'
                          : isDarkMode
                            ? 'border-white/10 text-white/75 hover:bg-white/[0.06]'
                            : 'border-gray-200 text-gray-600 hover:bg-gray-100'
                      }`}
                    >
                      <Layers className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{groupByAccount ? 'Por empresa' : 'Unificado'}</span>
                    </button>
                  )}

                  {selectedAccountId !== 'all' && effectiveAccounts.length <= 1 && (() => {
                    const selAcc = effectiveAccounts.find((a) => a.id === selectedAccountId);
                    if (!selAcc) return null;
                    const corp = formatCorporateAccountLabel(selAcc.email, selAcc.color);
                    return (
                      <button
                        type="button"
                        onClick={() => setSelectedAccountId('all')}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                          isDarkMode
                            ? 'bg-white/10 hover:bg-white/15 border-white/20 text-white'
                            : 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-800'
                        }`}
                      >
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: corp.color }} />
                        <span className="truncate max-w-[120px]">{formatShortAccountTag(corp.email)}</span>
                        <X className="w-3 h-3 opacity-70 shrink-0" />
                      </button>
                    );
                  })()}
                </div>

                {totalUnreadChats > 0 && (
                  <div className="flex items-center gap-2 ml-auto">
                    <button
                      type="button"
                      data-testid="chat-next-unread-btn"
                      onClick={() => void handleJumpToNextUnread()}
                      title="Ir para próxima conversa não lida (Alt+U)"
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                        isDarkMode
                          ? 'bg-[#8ab4f8]/15 border-[#8ab4f8]/40 text-[#8ab4f8] hover:bg-[#8ab4f8]/25'
                          : 'bg-[#e8f0fe] border-[#1a73e8]/30 text-[#1967d2] hover:bg-[#d2e3fc]'
                      }`}
                    >
                      <span>Próxima</span>
                      <span className="tabular-nums font-bold">{totalUnreadChats}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="chat-mark-all-read"
                      onClick={() => void handleMarkAllRead()}
                      className={`text-[11px] font-medium hover:underline cursor-pointer ${
                        isDarkMode ? 'text-[#8ab4f8]' : 'text-[#1a73e8]'
                      }`}
                    >
                      Ler todas
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {(() => {
              const renderSpaceRow = (space: ChatSpace) => {
                const isActive = activeSpace?.id === space.id;
                const corp = formatCorporateAccountLabel(space.accountEmail || space.accountId, space.accountColor);
                const unread = space.unreadCount > 0;
                const isPinned = pinnedSet.has(space.id);
                const isMuted = mutedSet.has(space.id);
                const qTrim = searchQuery.trim().toLowerCase();
                const baseMatches =
                  !qTrim ||
                  `${space.displayName} ${space.lastMessageText || ''} ${space.lastMessageSender || ''}`
                    .toLowerCase()
                    .includes(qTrim);
                const historyHit = !baseMatches
                  ? findMatchingMessageSnippet(messagesBySpace[space.id], searchQuery)
                  : null;
                const previewSender = historyHit
                  ? historyHit.isFromMe
                    ? 'Você'
                    : historyHit.senderName
                  : space.lastMessageSender;
                const previewText = historyHit
                  ? stripChatMarkupForPreview(historyHit.text)
                  : stripChatMarkupForPreview(space.lastMessageText) || 'Sem mensagens recentes';

                return (
                  <div
                    key={space.id}
                    className={`group relative rounded-2xl transition-colors flex items-center gap-2.5 px-2.5 py-2.5 ${
                      isActive
                        ? isDarkMode
                          ? 'bg-white/[0.1] text-white'
                          : 'bg-[#e8f0fe] text-[#1f1f1f]'
                        : isDarkMode
                          ? 'hover:bg-white/[0.05]'
                          : 'hover:bg-black/[0.035]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleSelectSpace(space)}
                      className="flex-1 min-w-0 text-left flex items-center gap-3 cursor-pointer"
                    >
                      {space.spaceType === 'DIRECT_MESSAGE' ? (
                        <ChatAvatar
                          src={resolveAvatarFor(space.avatar, space.displayName)}
                          name={space.displayName}
                          color={corp.color}
                          sizeClass="w-10 h-10 text-sm"
                        />
                      ) : (
                        <div
                          className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 font-semibold text-sm"
                          style={{ backgroundColor: `${corp.color}22`, color: corp.color }}
                          aria-hidden="true"
                        >
                          <Hash className="w-4 h-4" />
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-[13px] truncate flex items-center gap-1 ${unread ? 'font-bold' : 'font-semibold'}`}>
                            <span className="truncate">{space.displayName}</span>
                            {isPinned && <Pin className="w-3 h-3 shrink-0 opacity-70" aria-label="Fixada" />}
                            {isMuted && <BellOff className="w-3 h-3 shrink-0 opacity-60" aria-label="Silenciada" />}
                          </span>
                          <span className={`text-[11px] tabular-nums shrink-0 ${mutedText}`}>
                            {formatChatTimeShort(space.lastMessageTimeMs)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <p className={`text-xs truncate flex-1 ${unread ? (isDarkMode ? 'text-white/95 font-medium' : 'text-[#1f1f1f] font-medium') : mutedText}`}>
                            {historyHit && (
                              <span className="text-[#1a73e8] dark:text-[#8ab4f8] font-medium mr-1">
                                Na conversa:{' '}
                              </span>
                            )}
                            {previewSender ? `${previewSender}: ` : ''}
                            {previewText}
                          </p>

                          {unread && (
                            <span
                              className="min-w-[22px] h-[22px] px-1.5 flex items-center justify-center text-[10px] font-bold tabular-nums rounded-full text-white shrink-0"
                              style={{ backgroundColor: isMuted ? '#6b7280' : corp.color }}
                              aria-label={`${space.unreadCount} ${space.unreadCount === 1 ? 'mensagem não lida' : 'mensagens não lidas'}`}
                            >
                              {space.unreadCount}
                            </span>
                          )}
                        </div>

                        {!groupByAccount && (
                          <div className="flex items-center gap-1.5 mt-1">
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border truncate max-w-full"
                              style={{
                                backgroundColor: `${corp.color}16`,
                                borderColor: `${corp.color}40`,
                                color: isDarkMode ? '#e8eaed' : corp.color,
                              }}
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: corp.color }}
                                aria-hidden="true"
                              />
                              <span className="truncate">
                            {formatUnifiedAccountPillLabel(corp.email, allAccountEmails)}
                          </span>
                            </span>
                          </div>
                        )}
                      </div>
                    </button>

                    {/* Hover quick-actions (Pin, Toggle Unread) */}
                    <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 flex items-center gap-0.5 shrink-0 transition-opacity">
                      <button
                        type="button"
                        onClick={() => togglePinSpace(space.id)}
                        aria-label={isPinned ? 'Desafixar conversa' : 'Fixar conversa'}
                        title={isPinned ? 'Desafixar' : 'Fixar no topo'}
                        className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer ${
                          isPinned
                            ? 'text-[#1a73e8] dark:text-[#8ab4f8] bg-[#1a73e8]/10'
                            : isDarkMode
                              ? 'text-white/60 hover:bg-white/10'
                              : 'text-black/50 hover:bg-black/5'
                        }`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleUnreadSpace(space.id)}
                        aria-label={unread ? 'Marcar como lida' : 'Marcar como não lida'}
                        title={unread ? 'Marcar como lida' : 'Marcar como não lida'}
                        className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer ${
                          isDarkMode ? 'text-white/60 hover:bg-white/10' : 'text-black/50 hover:bg-black/5'
                        }`}
                      >
                        <MailOpen className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              };

              if (groupByAccount && groupedSpaces.length > 0) {
                return groupedSpaces.map((group) => {
                  const corp = formatCorporateAccountLabel(group.accountEmail, group.accountColor);
                  const isCollapsed = Boolean(collapsedAccountGroups[group.accountId]);
                  return (
                    <div key={group.accountId} className="space-y-1 mb-2" data-testid={`chat-account-group-${group.accountId}`}>
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedAccountGroups((prev) => ({
                            ...prev,
                            [group.accountId]: !prev[group.accountId],
                          }))
                        }
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                          isDarkMode ? 'hover:bg-white/[0.06]' : 'hover:bg-black/[0.04]'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          {isCollapsed ? (
                            <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-65" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-65" />
                          )}
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: corp.color }}
                            aria-hidden="true"
                          />
                          <span className="truncate">
                            {formatUnifiedAccountPillLabel(corp.email, allAccountEmails)}
                          </span>
                        </span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          {group.unreadSpacesCount > 0 && (
                            <span
                              className="px-1.5 py-0.2 rounded-full text-[10px] font-bold text-white tabular-nums"
                              style={{ backgroundColor: corp.color }}
                            >
                              {group.unreadSpacesCount}
                            </span>
                          )}
                          <span className={`text-[10px] tabular-nums ${mutedText}`}>
                            {group.spaces.length}
                          </span>
                        </span>
                      </button>
                      {!isCollapsed && (
                        <div className="space-y-1 pl-1">
                          {group.spaces.map(renderSpaceRow)}
                        </div>
                      )}
                    </div>
                  );
                });
              }

              return filteredSpaces.map(renderSpaceRow);
            })()}

            {filteredSpaces.length === 0 && (
              <div className={`px-4 py-10 text-center text-sm space-y-3 ${mutedText}`}>
                <MessageSquare className="w-8 h-8 mx-auto opacity-50" />
                <p>
                  {spaceTab === 'unread'
                    ? 'Nenhuma conversa não lida no momento.'
                    : hasWorkspaceCorporateAccount
                      ? 'Nenhuma conversa encontrada para o filtro atual.'
                      : 'Conecte uma conta corporativa do Google Workspace para sincronizar espaços e mensagens diretas.'}
                </p>
                {spaceTab === 'unread' && (
                  <button
                    type="button"
                    onClick={() => setSpaceTab('all')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[32px] rounded-full border border-[#1a73e8]/35 text-[#1a73e8] dark:text-[#8ab4f8] text-xs font-medium cursor-pointer hover:bg-[#1a73e8]/10"
                  >
                    Ver todas as conversas
                  </button>
                )}
                {spaceTab !== 'unread' && !hasWorkspaceCorporateAccount && (
                  <button
                    type="button"
                    disabled={isAddingAccount}
                    onClick={() => handleAddAccount()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[36px] rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    {isAddingAccount ? 'Conectando…' : 'Adicionar conta Google Workspace'}
                  </button>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* Active Conversation Thread */}
        <section
          onDragOver={(e) => {
            if (!activeSpace || !e.dataTransfer?.types?.includes('Files')) return;
            e.preventDefault();
            if (!isDraggingFiles) setIsDraggingFiles(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setIsDraggingFiles(false);
            }
          }}
          onDrop={(e) => {
            if (!activeSpace) return;
            e.preventDefault();
            setIsDraggingFiles(false);
            if (e.dataTransfer?.files?.length) {
              void ingestAttachmentFiles(e.dataTransfer.files);
            }
          }}
          className={`${
            mobileShowThread ? 'flex' : 'hidden md:flex'
          } flex-1 min-w-0 flex-col overflow-hidden relative`}
        >
          {isDraggingFiles && activeSpace && (
            <div
              data-testid="chat-drag-drop-overlay"
              className="absolute inset-0 z-50 bg-[#1a73e8]/12 backdrop-blur-xs border-2 border-dashed border-[#1a73e8] rounded-xl flex items-center justify-center p-6 pointer-events-none"
            >
              <div className={`px-5 py-3.5 rounded-2xl border shadow-xl flex items-center gap-2.5 text-sm font-semibold ${cardBg}`}>
                <Upload className="w-5 h-5 text-[#1a73e8] dark:text-[#8ab4f8]" />
                <span>Solte para anexar em {activeSpace.displayName}</span>
              </div>
            </div>
          )}
          {activeSpace ? (
            <>
              <div
                className={`px-4 py-3 border-b flex items-center justify-between gap-3 shrink-0 ${borderClass} ${
                  isDarkMode ? 'bg-[#161b24]' : 'bg-white'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {activeSpace.spaceType === 'DIRECT_MESSAGE' ? (
                    <ChatAvatar
                      src={resolveAvatarFor(activeSpace.avatar, activeSpace.displayName)}
                      name={activeSpace.displayName}
                      color={activeSpaceColor}
                      sizeClass="w-9 h-9 text-xs"
                    />
                  ) : (
                    <div
                      className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 font-semibold text-xs"
                      style={{ backgroundColor: `${activeSpaceColor}20`, color: activeSpaceColor }}
                      aria-hidden="true"
                    >
                      <Hash className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-semibold truncate">
                      {activeSpace.displayName}
                    </h2>
                    <div className="flex items-center gap-2 mt-0.5">
                      {(() => {
                        const corp = formatCorporateAccountLabel(activeSpace.accountEmail || activeSpace.accountId, activeSpace.accountColor);
                        return (
                          <span
                            title={corp.email}
                            style={{
                              backgroundColor: `${corp.color}16`,
                              borderColor: `${corp.color}40`,
                              color: isDarkMode ? '#e8eaed' : corp.color,
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-medium"
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: corp.color }}
                              aria-hidden="true"
                            />
                            <span className="truncate max-w-[180px]">{formatShortAccountTag(corp.email)}</span>
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    data-testid="chat-thread-search-btn"
                    onClick={() => {
                      setThreadSearchOpen((v) => !v);
                      if (threadSearchOpen) setThreadSearchQuery('');
                    }}
                    aria-label="Buscar nesta conversa"
                    title="Buscar nesta conversa"
                    className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                      threadSearchOpen
                        ? 'bg-[#1a73e8]/15 border-[#1a73e8]/40 text-[#1a73e8]'
                        : isDarkMode
                        ? 'bg-white/[0.05] hover:bg-white/10 border-white/10 text-white/80'
                        : 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-700'
                    }`}
                  >
                    <Search className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => togglePinSpace(activeSpace.id)}
                    aria-label={pinnedSet.has(activeSpace.id) ? 'Desafixar conversa' : 'Fixar conversa'}
                    title={pinnedSet.has(activeSpace.id) ? 'Desafixar conversa' : 'Fixar conversa'}
                    className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                      pinnedSet.has(activeSpace.id)
                        ? 'bg-[#1a73e8]/15 border-[#1a73e8]/40 text-[#1a73e8] dark:text-[#8ab4f8]'
                        : isDarkMode
                        ? 'bg-white/[0.05] hover:bg-white/10 border-white/10 text-white/80'
                        : 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-700'
                    }`}
                  >
                    <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleMuteSpace(activeSpace.id)}
                    aria-label={mutedSet.has(activeSpace.id) ? 'Ativar notificações' : 'Silenciar conversa'}
                    title={mutedSet.has(activeSpace.id) ? 'Ativar notificações' : 'Silenciar conversa'}
                    className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                      mutedSet.has(activeSpace.id)
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-600 dark:text-amber-400'
                        : isDarkMode
                        ? 'bg-white/[0.05] hover:bg-white/10 border-white/10 text-white/80'
                        : 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-700'
                    }`}
                  >
                    <BellOff className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    data-testid="chat-toggle-unread-btn"
                    onClick={() => void handleToggleUnreadSpace()}
                    aria-label={activeSpace.unreadCount > 0 ? 'Marcar conversa como lida' : 'Marcar conversa como não lida'}
                    title={activeSpace.unreadCount > 0 ? 'Marcar como lida' : 'Marcar como não lida'}
                    className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                      activeSpace.unreadCount > 0
                        ? 'bg-[#1a73e8]/15 border-[#1a73e8]/40 text-[#1a73e8] dark:text-[#8ab4f8]'
                        : isDarkMode
                        ? 'bg-white/[0.05] hover:bg-white/10 border-white/10 text-white/80'
                        : 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-700'
                    }`}
                  >
                    <MailOpen className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    data-testid="chat-schedule-meeting-btn"
                    onClick={() => handleScheduleMeetingFromChat()}
                    aria-label="Agendar reunião desta conversa"
                    title="Agendar reunião na Agenda"
                    className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                      isDarkMode
                        ? 'bg-white/[0.05] hover:bg-white/10 border-white/10 text-white/80'
                        : 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-700'
                    }`}
                  >
                    <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    data-testid="chat-start-meet-btn"
                    onClick={handleStartMeetCall}
                    aria-label="Iniciar chamada no Google Meet"
                    title="Criar chamada do Google Meet"
                    className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                      isDarkMode
                        ? 'bg-white/[0.05] hover:bg-white/10 border-white/10 text-white/80'
                        : 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-700'
                    }`}
                  >
                    <Video className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>

                  <div ref={membersPopoverRef} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleMembersPopover()}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                        isDarkMode
                          ? 'bg-white/[0.05] hover:bg-white/10 border-white/10 text-white/85'
                          : 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-700'
                      }`}
                    >
                      <Users className="w-3.5 h-3.5" aria-hidden="true" />
                      <span className="hidden sm:inline">
                        {typeof activeSpace.memberCount === 'number' && activeSpace.memberCount > 0
                          ? `${activeSpace.memberCount} participantes`
                          : 'Participantes'}
                      </span>
                    </button>

                    {showMembersPopover && (
                      <div
                        data-testid="chat-members-popover"
                        className={`absolute right-0 top-full mt-1.5 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border shadow-2xl z-40 p-3 space-y-2.5 ${
                          isDarkMode ? 'bg-[#191f2a] border-white/15 text-white' : 'bg-white border-black/10 text-[#1f1f1f]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold">Detalhes e participantes</span>
                          <div className="flex items-center gap-1">
                            {activeSpace.spaceType === 'SPACE' && !editingSpaceDetails && (
                              <button
                                type="button"
                                aria-label="Editar nome e descrição do espaço"
                                title="Editar espaço"
                                onClick={() => {
                                  setSpaceNameDraft(activeSpace.displayName);
                                  setSpaceDescDraft(activeSpace.description || '');
                                  setEditingSpaceDetails(true);
                                }}
                                className="w-7 h-7 rounded-full flex items-center justify-center opacity-70 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label="Fechar participantes"
                              onClick={() => setShowMembersPopover(false)}
                              className="w-7 h-7 rounded-full flex items-center justify-center opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {activeSpace.spaceType === 'SPACE' && editingSpaceDetails && (
                          <div className="p-2 rounded-xl border border-black/10 dark:border-white/10 space-y-2">
                            <input
                              type="text"
                              value={spaceNameDraft}
                              onChange={(e) => setSpaceNameDraft(e.target.value)}
                              placeholder="Nome do espaço"
                              aria-label="Nome do espaço"
                              className={`w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none ${
                                isDarkMode ? 'bg-white/5 border-white/15 text-white' : 'bg-gray-50 border-gray-200 text-[#1f1f1f]'
                              }`}
                            />
                            <input
                              type="text"
                              value={spaceDescDraft}
                              onChange={(e) => setSpaceDescDraft(e.target.value)}
                              placeholder="Descrição (opcional)"
                              aria-label="Descrição do espaço"
                              className={`w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none ${
                                isDarkMode ? 'bg-white/5 border-white/15 text-white' : 'bg-gray-50 border-gray-200 text-[#1f1f1f]'
                              }`}
                            />
                            <div className="flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingSpaceDetails(false)}
                                className={`px-2.5 py-1 rounded-full text-[11px] ${mutedText} hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer`}
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                disabled={!spaceNameDraft.trim() || savingSpaceDetails}
                                onClick={() => void handleSaveSpaceDetails()}
                                className="px-3 py-1 rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
                              >
                                {savingSpaceDetails ? 'Salvando...' : 'Salvar'}
                              </button>
                            </div>
                          </div>
                        )}

                        {activeSpace.description && !editingSpaceDetails && (
                          <p className={`text-[11px] px-1 ${mutedText}`}>{activeSpace.description}</p>
                        )}

                        {activeSpace.spaceType === 'SPACE' && (
                          <div className="space-y-1.5 pt-1 border-t border-black/10 dark:border-white/10">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="email"
                                value={newMemberEmailInput}
                                onChange={(e) => setNewMemberEmailInput(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleAddMemberToSpace();
                                  }
                                }}
                                placeholder="Adicionar por e-mail..."
                                aria-label="Adicionar participante por e-mail"
                                className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-full border text-xs outline-none ${
                                  isDarkMode ? 'bg-white/5 border-white/15 text-white' : 'bg-gray-50 border-gray-200 text-[#1f1f1f]'
                                }`}
                              />
                              <button
                                type="button"
                                disabled={!newMemberEmailInput.trim() || mutatingMember}
                                onClick={() => void handleAddMemberToSpace()}
                                aria-label="Adicionar participante"
                                title="Adicionar participante"
                                className="w-8 h-8 rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white flex items-center justify-center shrink-0 disabled:opacity-45 cursor-pointer"
                              >
                                <UserPlus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            {memberContactSuggestions.length > 0 && (
                              <div
                                className={`rounded-xl border p-1 space-y-0.5 max-h-28 overflow-y-auto ${
                                  isDarkMode ? 'bg-[#12161e] border-white/15' : 'bg-white border-black/10'
                                }`}
                              >
                                {memberContactSuggestions.map((c) => (
                                  <button
                                    key={c.email}
                                    type="button"
                                    onClick={() => void handleAddMemberToSpace(c.email)}
                                    className="w-full text-left px-2 py-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                                  >
                                    <div className="text-[11px] font-medium truncate">{c.name}</div>
                                    <div className={`text-[10px] truncate ${mutedText}`}>{c.email}</div>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {loadingMembers ? (
                          <div className="py-3 flex justify-center">
                            <Loader2 className="w-4 h-4 animate-spin opacity-60" />
                          </div>
                        ) : spaceMembers.length > 0 ? (
                          <div className="max-h-52 overflow-y-auto space-y-1">
                            {spaceMembers.map((m) => (
                              <div
                                key={m.id}
                                className="group/member flex items-center gap-2 px-2 py-1 rounded-full text-xs hover:bg-black/[0.03] dark:hover:bg-white/[0.05]"
                              >
                                <ChatAvatar
                                  src={resolveAvatarFor(m.avatar, m.displayName, m.id)}
                                  name={m.displayName}
                                  color={activeSpaceColor}
                                  sizeClass="w-6 h-6 text-[10px]"
                                />
                                <span className="truncate flex-1">{m.displayName}</span>
                                {activeSpace.spaceType === 'SPACE' && m.membershipName && (
                                  <button
                                    type="button"
                                    disabled={mutatingMember}
                                    onClick={() => void handleRemoveMemberFromSpace(m)}
                                    aria-label={`Remover ${m.displayName}`}
                                    title="Remover do espaço"
                                    className="opacity-0 group-hover/member:opacity-100 focus:opacity-100 w-6 h-6 rounded-full flex items-center justify-center text-rose-500 hover:bg-rose-500/15 transition-opacity cursor-pointer disabled:opacity-40"
                                  >
                                    <UserMinus className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className={`text-[11px] px-1 py-2 ${mutedText}`}>
                            Nenhum participante listado neste espaço.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Conversation View Tabs: Chat | Compartilhados */}
              <div
                className={`px-4 border-b flex items-center justify-between gap-2 shrink-0 ${borderClass} ${
                  isDarkMode ? 'bg-[#161b24]' : 'bg-white'
                }`}
              >
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="chat-view-tab-chat"
                    onClick={() => setActiveViewTab('chat')}
                    className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                      activeViewTab === 'chat'
                        ? 'border-[#1a73e8] text-[#1a73e8] dark:border-[#8ab4f8] dark:text-[#8ab4f8]'
                        : `border-transparent ${mutedText} hover:opacity-90`
                    }`}
                  >
                    Chat
                  </button>
                  <button
                    type="button"
                    data-testid="chat-view-tab-shared"
                    onClick={() => setActiveViewTab('shared')}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                      activeViewTab === 'shared'
                        ? 'border-[#1a73e8] text-[#1a73e8] dark:border-[#8ab4f8] dark:text-[#8ab4f8]'
                        : `border-transparent ${mutedText} hover:opacity-90`
                    }`}
                  >
                    <span>Compartilhados</span>
                    {sharedResources.length > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums ${
                          isDarkMode ? 'bg-white/12 text-white/85' : 'bg-black/[0.06] text-[#444746]'
                        }`}
                      >
                        {sharedResources.length}
                      </span>
                    )}
                  </button>
                </div>
                {activeSpace.description && (
                  <span className={`hidden lg:inline text-[11px] truncate max-w-[320px] ${mutedText}`}>
                    {activeSpace.description}
                  </span>
                )}
              </div>

              {activeViewTab === 'shared' ? (
                <div
                  data-testid="chat-shared-resources-panel"
                  className={`flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4 ${
                    isDarkMode ? 'bg-[#0f131a]/60' : 'bg-[#f8f9fb]'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: 'Todos', count: sharedResources.length },
                        { id: 'file', label: 'Arquivos', count: sharedResources.filter((r) => r.kind === 'file').length },
                        { id: 'media', label: 'Mídia', count: sharedResources.filter((r) => r.kind === 'media').length },
                        { id: 'link', label: 'Links', count: sharedResources.filter((r) => r.kind === 'link').length },
                      ] as Array<{ id: 'all' | 'file' | 'media' | 'link'; label: string; count: number }>
                    ).map((f) => {
                      const active = sharedFilter === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setSharedFilter(f.id)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#1a73e8] border-[#1a73e8] text-white'
                              : isDarkMode
                                ? 'bg-white/[0.04] border-white/10 text-white/80 hover:bg-white/[0.08]'
                                : 'bg-white border-black/10 text-[#444746] hover:bg-black/[0.03]'
                          }`}
                        >
                          <span>{f.label}</span>
                          <span className="text-[10px] opacity-80 tabular-nums">{f.count}</span>
                        </button>
                      );
                    })}
                  </div>

                  {filteredSharedResources.length === 0 ? (
                    <div className={`py-14 text-center space-y-2 ${mutedText}`}>
                      <FileText className="w-8 h-8 mx-auto opacity-45" />
                      <p className="text-sm">Nenhum item compartilhado nesta categoria.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {filteredSharedResources.map((res: ChatSharedResource) => (
                        <div
                          key={res.id}
                          className={`rounded-2xl border overflow-hidden flex flex-col ${cardBg}`}
                        >
                          {res.kind === 'media' && res.thumbnailUri ? (
                            <div className="aspect-video bg-black/5 dark:bg-white/5 overflow-hidden">
                              <img
                                src={res.thumbnailUri}
                                alt={res.title}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            </div>
                          ) : (
                            <div
                              className={`h-16 flex items-center justify-center ${
                                isDarkMode ? 'bg-white/[0.04]' : 'bg-[#f1f3f4]'
                              }`}
                            >
                              {res.kind === 'file' ? (
                                <FileText className="w-6 h-6 text-[#1a73e8] dark:text-[#8ab4f8]" />
                              ) : res.kind === 'media' ? (
                                <ImageIcon className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
                              ) : (
                                <Link2 className="w-6 h-6 text-[#1a73e8] dark:text-[#8ab4f8]" />
                              )}
                            </div>
                          )}
                          <div className="p-3 flex-1 flex flex-col gap-1.5 min-w-0">
                            <p className="text-xs font-semibold truncate" title={res.title}>
                              {res.title}
                            </p>
                            <p className={`text-[11px] truncate ${mutedText}`}>
                              {res.senderName} · {formatChatTimeShort(res.timestampMs)}
                            </p>
                            <div className="mt-auto pt-1.5 flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => jumpToSharedMessage(res.messageId)}
                                className={`text-[11px] font-medium hover:underline cursor-pointer ${
                                  isDarkMode ? 'text-[#8ab4f8]' : 'text-[#1a73e8]'
                                }`}
                              >
                                Ver no chat
                              </button>
                              {res.url && (
                                <a
                                  href={res.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1a73e8] dark:text-[#8ab4f8] hover:underline"
                                >
                                  <span>Abrir</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <>
              {threadSearchOpen && (
                <div className={`px-4 py-2 border-b flex items-center gap-2 shrink-0 ${borderClass} ${isDarkMode ? 'bg-[#141922]' : 'bg-[#f8f9fb]'}`}>
                  <Search className={`w-3.5 h-3.5 shrink-0 ${mutedText}`} aria-hidden="true" />
                  <input
                    type="search"
                    value={threadSearchQuery}
                    onChange={(e) => setThreadSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setThreadSearchQuery('');
                        setThreadSearchOpen(false);
                      }
                    }}
                    placeholder="Filtrar mensagens desta conversa..."
                    aria-label="Filtrar mensagens desta conversa"
                    autoFocus
                    className="flex-1 bg-transparent text-xs outline-none min-w-0"
                  />
                  {threadSearchQuery.trim() && (
                    <span className={`text-[11px] tabular-nums shrink-0 ${mutedText}`}>
                      {visibleMessages.length} {visibleMessages.length === 1 ? 'resultado' : 'resultados'}
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label="Fechar busca na conversa"
                    onClick={() => {
                      setThreadSearchQuery('');
                      setThreadSearchOpen(false);
                    }}
                    className="w-7 h-7 rounded-full flex items-center justify-center opacity-70 hover:opacity-100"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div
                ref={messagesContainerRef}
                onScroll={(e) => {
                  const target = e.currentTarget;
                  const distanceFromBottom = target.scrollHeight - target.scrollTop - target.clientHeight;
                  setShowScrollBottom(distanceFromBottom > 240);
                }}
                className={`flex-1 overflow-y-auto px-4 sm:px-6 py-4 ${isDarkMode ? 'bg-[#0f131a]/60' : 'bg-[#f8f9fb]'}`}
              >
                {hasOlderMessages && (
                  <div className="flex justify-center mb-3">
                    <button
                      type="button"
                      disabled={loadingOlderMessages}
                      onClick={() => void handleLoadOlderMessages()}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                        isDarkMode
                          ? 'bg-white/5 hover:bg-white/10 border-white/10 text-white/80'
                          : 'bg-white hover:bg-gray-100 border-gray-200 text-gray-700'
                      }`}
                    >
                      {loadingOlderMessages ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5" />
                      )}
                      <span>Carregar mensagens anteriores</span>
                    </button>
                  </div>
                )}

                {loadingMessages && visibleMessages.length === 0 ? (
                  <p className={`text-sm text-center py-8 ${mutedText}`}>Carregando mensagens...</p>
                ) : visibleMessages.length === 0 ? (
                  <p className={`text-sm text-center py-8 ${mutedText}`}>
                    {threadSearchQuery.trim()
                      ? 'Nenhuma mensagem encontrada para este termo.'
                      : 'Nenhuma mensagem neste espaço ainda. Use a barra de texto abaixo para iniciar.'}
                  </p>
                ) : (
                  visibleMessages.map((msg, msgIdx) => {
                    const prevMsg = msgIdx > 0 ? visibleMessages[msgIdx - 1] : null;
                    const showDateDivider =
                      !prevMsg || !isSameChatCalendarDay(prevMsg.timestampMs, msg.timestampMs);
                    const isGroupedWithPrev = Boolean(
                      !showDateDivider &&
                      prevMsg &&
                      prevMsg.isFromMe === msg.isFromMe &&
                      prevMsg.senderName === msg.senderName,
                    );
                    const msgColor = formatCorporateAccountLabel(msg.accountEmail || msg.accountId, msg.accountColor).color;

                    const showUnreadDivider = firstUnreadMessageId === msg.id;
                    return (
                      <React.Fragment key={msg.id}>
                        {showDateDivider && (
                          <div className="flex items-center justify-center my-3">
                            <span
                              className={`px-3 py-1 rounded-full text-[11px] font-medium border ${
                                isDarkMode
                                  ? 'bg-[#191f2a] border-white/10 text-white/70'
                                  : 'bg-white border-black/10 text-[#5f6368] shadow-2xs'
                              }`}
                            >
                              {formatChatDateDivider(msg.timestampMs)}
                            </span>
                          </div>
                        )}
                        {showUnreadDivider && (
                          <div
                            data-testid="chat-unread-divider"
                            className="flex items-center gap-3 my-3"
                          >
                            <span className="h-px flex-1 bg-rose-500/50" aria-hidden="true" />
                            <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 shrink-0">
                              Novas mensagens
                            </span>
                            <span className="h-px flex-1 bg-rose-500/50" aria-hidden="true" />
                          </div>
                        )}

                        <div
                          data-message-id={msg.id}
                          className={`group flex items-end gap-2.5 rounded-2xl transition-colors ${msg.isFromMe ? 'justify-end' : 'justify-start'} ${
                            msgIdx === 0 || showDateDivider ? '' : isGroupedWithPrev ? 'mt-1' : 'mt-3.5'
                          } ${highlightedMessageId === msg.id ? 'ring-2 ring-amber-400 bg-amber-100/40 dark:bg-amber-400/10 p-1' : ''}`}
                        >
                          {!msg.isFromMe && (
                            isGroupedWithPrev ? (
                              <div className="w-8 shrink-0" aria-hidden="true" />
                            ) : (
                              <ChatAvatar
                                src={resolveAvatarFor(msg.senderAvatar, msg.senderName, msg.senderUserId)}
                                name={msg.senderName}
                                initials={msg.senderInit}
                                color={msgColor}
                                sizeClass="w-8 h-8 text-xs"
                              />
                            )
                          )}

                          <div
                            className={`max-w-[85%] sm:max-w-[70%] px-4 py-2.5 border ${
                              msg.isFromMe
                                ? 'bg-[#1a73e8] border-[#1a73e8] text-white rounded-[20px] rounded-br-md shadow-xs'
                                : isDarkMode
                                ? 'bg-[#1e2532] border-white/10 text-white rounded-[20px] rounded-bl-md'
                                : 'bg-white border-black/[0.06] text-[#1f1f1f] rounded-[20px] rounded-bl-md shadow-xs'
                            }`}
                          >
                            {!isGroupedWithPrev && !msg.isFromMe && (
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <span className="text-xs font-semibold truncate">{msg.senderName}</span>
                              </div>
                            )}

                            {editingMessageId === msg.id ? (
                              <div className="space-y-2 min-w-[240px]">
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const el = editTextareaRef.current;
                                      const res = applyInlineWrap(
                                        editingMessageText,
                                        el?.selectionStart ?? editingMessageText.length,
                                        el?.selectionEnd ?? editingMessageText.length,
                                        '*',
                                        'negrito',
                                      );
                                      setEditingMessageText(res.text);
                                    }}
                                    title="Negrito"
                                    className="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
                                  >
                                    <Bold className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const el = editTextareaRef.current;
                                      const res = applyInlineWrap(
                                        editingMessageText,
                                        el?.selectionStart ?? editingMessageText.length,
                                        el?.selectionEnd ?? editingMessageText.length,
                                        '_',
                                        'itálico',
                                      );
                                      setEditingMessageText(res.text);
                                    }}
                                    title="Itálico"
                                    className="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
                                  >
                                    <Italic className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const el = editTextareaRef.current;
                                      const res = applyInlineWrap(
                                        editingMessageText,
                                        el?.selectionStart ?? editingMessageText.length,
                                        el?.selectionEnd ?? editingMessageText.length,
                                        '`',
                                        'código',
                                      );
                                      setEditingMessageText(res.text);
                                    }}
                                    title="Código"
                                    className="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
                                  >
                                    <Code2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                <textarea
                                  ref={editTextareaRef}
                                  rows={2}
                                  aria-label="Editar mensagem"
                                  value={editingMessageText}
                                  onChange={(e) => setEditingMessageText(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !e.shiftKey) {
                                      e.preventDefault();
                                      void handleSaveEditedMessage(msg.id);
                                    } else if (e.key === 'Escape') {
                                      setEditingMessageId(null);
                                      setEditingMessageText('');
                                    }
                                  }}
                                  autoFocus
                                  className="w-full px-3 py-2 rounded-xl bg-white/95 text-[#1f1f1f] text-sm border-0 outline-none !shadow-none focus:!shadow-none focus-visible:!shadow-none resize-y min-h-[54px]"
                                />
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMessageId(null);
                                      setEditingMessageText('');
                                    }}
                                    className="px-3 py-1 min-h-[28px] rounded-full text-[11px] font-medium bg-white/20 hover:bg-white/30 text-white cursor-pointer"
                                  >
                                    Cancelar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleSaveEditedMessage(msg.id)}
                                    className="px-3 py-1 min-h-[28px] rounded-full text-[11px] font-semibold bg-white text-[#1a73e8] cursor-pointer"
                                  >
                                    Salvar
                                  </button>
                                </div>
                              </div>
                            ) : (
                              msg.text && (
                                <ChatFormattedMessageBody
                                  text={msg.text}
                                  attachments={msg.attachments}
                                  messageId={msg.id}
                                  isFromMe={msg.isFromMe}
                                  isDarkMode={isDarkMode}
                                  copiedCodeKey={copiedCodeKey}
                                  highlightQuery={threadSearchQuery}
                                  onCopyCode={(codeKey, code) => void handleCopyCodeSnippet(codeKey, code)}
                                />
                              )
                            )}

                            {msg.attachments && msg.attachments.length > 0 && (
                              <div className="flex flex-col gap-1.5 mt-2">
                                {msg.attachments.map((att, attIdx) => {
                                  const linkUrl =
                                    att.downloadUri ||
                                    (att.driveFileId
                                      ? `https://drive.google.com/file/d/${encodeURIComponent(att.driveFileId)}/view`
                                      : undefined);
                                  const safePreviewImg =
                                    att.previewDataUrl && att.previewDataUrl.startsWith('data:image/')
                                      ? att.previewDataUrl
                                      : att.thumbnailUri && /^https?:\/\//i.test(att.thumbnailUri)
                                        ? att.thumbnailUri
                                        : undefined;
                                  const sizeLabel = formatFileSizeCompact(att.sizeBytes);
                                  if (safePreviewImg) {
                                    return (
                                      <button
                                        key={`${msg.id}_att_${attIdx}`}
                                        type="button"
                                        onClick={() => setPreviewModalImage({ src: safePreviewImg, alt: att.name })}
                                        className="block rounded-xl overflow-hidden border border-black/10 dark:border-white/15 max-w-[260px] cursor-pointer text-left"
                                      >
                                        <img
                                          src={safePreviewImg}
                                          alt={att.name}
                                          className="w-full max-h-[200px] object-cover block"
                                        />
                                        <span className={`block px-2 py-1 text-[10px] truncate ${msg.isFromMe ? 'bg-black/20 text-white' : isDarkMode ? 'bg-black/30 text-white/80' : 'bg-gray-50 text-gray-600'}`}>
                                          {att.name}{sizeLabel ? ` · ${sizeLabel}` : ''}
                                        </span>
                                      </button>
                                    );
                                  }
                                  return linkUrl ? (
                                    <a
                                      key={`${msg.id}_att_${attIdx}`}
                                      href={linkUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium w-fit ${
                                        msg.isFromMe
                                          ? 'bg-white/15 border-white/25 text-white hover:bg-white/25'
                                          : isDarkMode
                                          ? 'bg-white/10 border-white/15 text-blue-300 hover:bg-white/15'
                                          : 'bg-gray-50 border-black/10 text-blue-700 hover:bg-gray-100'
                                      }`}
                                    >
                                      <Paperclip className="w-3 h-3 shrink-0" />
                                      <span className="truncate max-w-[180px]">{att.name}</span>
                                      {sizeLabel && <span className="text-[10px] opacity-75 shrink-0">{sizeLabel}</span>}
                                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                    </a>
                                  ) : (
                                    <span
                                      key={`${msg.id}_att_${attIdx}`}
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] w-fit ${
                                        msg.isFromMe
                                          ? 'bg-white/15 border-white/25 text-white'
                                          : isDarkMode
                                          ? 'bg-white/5 border-white/10'
                                          : 'bg-gray-50 border-black/10'
                                      }`}
                                    >
                                      <Paperclip className="w-3 h-3 shrink-0" />
                                      <span className="truncate max-w-[180px]">{att.name}</span>
                                      {sizeLabel && <span className="text-[10px] opacity-75 shrink-0">{sizeLabel}</span>}
                                    </span>
                                  );
                                })}
                              </div>
                            )}

                            {(() => {
                              const thSummary = msg.threadName ? threadSummaries.get(msg.threadName) : undefined;
                              if (!thSummary || thSummary.rootMessageId !== msg.id) return null;
                              return (
                                <button
                                  type="button"
                                  data-testid="chat-open-thread-pill"
                                  onClick={() => setOpenThreadDrawerName(thSummary.threadName)}
                                  className={`mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                                    msg.isFromMe
                                      ? 'bg-white/20 hover:bg-white/30 border-white/30 text-white'
                                      : isDarkMode
                                        ? 'bg-[#8ab4f8]/15 hover:bg-[#8ab4f8]/25 border-[#8ab4f8]/35 text-[#8ab4f8]'
                                        : 'bg-[#e8f0fe] hover:bg-[#d2e3fc] border-[#1a73e8]/25 text-[#1967d2]'
                                  }`}
                                >
                                  <MessageSquare className="w-3 h-3 shrink-0" aria-hidden="true" />
                                  <span>
                                    {thSummary.replyCount} {thSummary.replyCount === 1 ? 'resposta' : 'respostas'} · Ver tópico
                                  </span>
                                </button>
                              );
                            })()}

                            {msg.reactions && msg.reactions.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1.5">
                                {msg.reactions.map((rx, rxIdx) => {
                                  const isMine = Boolean(msg.myReactions?.includes(rx.emoji));
                                  return (
                                    <button
                                      type="button"
                                      key={`${msg.id}_rx_${rxIdx}`}
                                      onClick={() => void handleToggleReaction(msg.id, rx.emoji)}
                                      aria-label={`Alternar reação ${rx.emoji}`}
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 min-h-[26px] rounded-full text-[11px] border transition-colors cursor-pointer ${
                                        isMine
                                          ? msg.isFromMe
                                            ? 'bg-white/30 border-white text-white font-semibold'
                                            : 'bg-[#1a73e8]/15 border-[#1a73e8]/40 text-[#1a73e8] font-semibold'
                                          : msg.isFromMe
                                          ? 'bg-white/15 border-white/25 text-white hover:bg-white/25'
                                          : isDarkMode
                                          ? 'bg-white/10 border-white/15 hover:bg-white/15'
                                          : 'bg-gray-50 border-black/10 hover:bg-gray-100'
                                      }`}
                                    >
                                      <span>{rx.emoji}</span>
                                      <span className="tabular-nums opacity-80">{rx.count}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            <div className="flex flex-wrap items-center justify-end gap-1.5 mt-1.5">
                              <div
                                data-chat-msg-popover="true"
                                className={`${
                                  reactionPickerMsgId === msg.id || forwardMsgTarget?.id === msg.id
                                    ? 'opacity-100'
                                    : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                                } inline-flex items-center gap-0.5 transition-opacity`}
                              >
                                {['👍', '✅', '❤️', '🚀', '👀'].map((emo) => (
                                  <button
                                    key={`${msg.id}_qrx_${emo}`}
                                    type="button"
                                    aria-label={`Reagir com ${emo}`}
                                    onClick={() => void handleToggleReaction(msg.id, emo)}
                                    className={`w-7 h-7 rounded-full flex items-center justify-center text-xs transition-colors cursor-pointer ${
                                      msg.isFromMe ? 'hover:bg-white/25' : 'hover:bg-black/10 dark:hover:bg-white/10'
                                    }`}
                                  >
                                    {emo}
                                  </button>
                                ))}
                                <div className="relative">
                                  <button
                                    type="button"
                                    data-testid="chat-reaction-more-btn"
                                    aria-label="Mais reações"
                                    title="Mais emojis"
                                    onClick={() =>
                                      setReactionPickerMsgId((cur) => (cur === msg.id ? null : msg.id))
                                    }
                                    className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer ${
                                      msg.isFromMe ? 'text-white/90 hover:bg-white/25' : 'hover:bg-black/10 dark:hover:bg-white/10'
                                    }`}
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                  {reactionPickerMsgId === msg.id && (
                                    <div
                                      data-testid="chat-reaction-more-popover"
                                      className={`absolute bottom-full right-0 mb-1.5 w-52 p-2 rounded-2xl border shadow-2xl z-40 grid grid-cols-6 gap-1 ${cardBg}`}
                                    >
                                      {CHAT_COMPOSER_EMOJIS.map((emo) => (
                                        <button
                                          key={`${msg.id}_more_${emo}`}
                                          type="button"
                                          onClick={() => {
                                            void handleToggleReaction(msg.id, emo);
                                            setReactionPickerMsgId(null);
                                          }}
                                          className="w-7 h-7 rounded-lg hover:bg-blue-500/15 text-sm flex items-center justify-center cursor-pointer"
                                        >
                                          {emo}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (msg.threadName) {
                                      setOpenThreadDrawerName(msg.threadName);
                                    } else {
                                      handleQuoteOrReplyMessage(msg);
                                    }
                                  }}
                                  aria-label={msg.threadName ? 'Responder no painel de tópico' : 'Citar mensagem'}
                                  title={msg.threadName ? 'Responder em tópico' : 'Citar mensagem'}
                                  className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer ${
                                    msg.isFromMe
                                      ? 'text-white/90 hover:bg-white/25'
                                      : 'hover:bg-black/10 dark:hover:bg-white/10'
                                  }`}
                                >
                                  <CornerDownRight className="w-3.5 h-3.5" />
                                </button>
                                <div className="relative">
                                  <button
                                    type="button"
                                    data-testid="chat-forward-btn"
                                    onClick={() => {
                                      setForwardMsgTarget((cur) => (cur?.id === msg.id ? null : msg));
                                      setForwardSearchQuery('');
                                      setForwardNote('');
                                    }}
                                    aria-label="Encaminhar mensagem"
                                    title="Encaminhar para outra conversa"
                                    className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer ${
                                      msg.isFromMe
                                        ? 'text-white/90 hover:bg-white/25'
                                        : 'hover:bg-black/10 dark:hover:bg-white/10'
                                    }`}
                                  >
                                    <Forward className="w-3.5 h-3.5" />
                                  </button>
                                  {forwardMsgTarget?.id === msg.id && (
                                    <div
                                      data-testid="chat-forward-popover"
                                      className={`absolute bottom-full right-0 mb-1.5 w-72 rounded-2xl border shadow-2xl z-40 p-3 space-y-2 text-left ${cardBg} ${isDarkMode ? 'text-white' : 'text-[#1f1f1f]'}`}
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-semibold">Encaminhar mensagem</span>
                                        <button
                                          type="button"
                                          aria-label="Fechar encaminhamento"
                                          onClick={() => setForwardMsgTarget(null)}
                                          className="w-6 h-6 rounded-full flex items-center justify-center opacity-60 hover:opacity-100 cursor-pointer"
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                      <input
                                        type="text"
                                        value={forwardNote}
                                        onChange={(e) => setForwardNote(e.target.value)}
                                        placeholder="Adicionar nota (opcional)"
                                        aria-label="Nota ao encaminhar"
                                        className={`w-full px-2.5 py-1.5 rounded-xl border text-xs outline-none ${
                                          isDarkMode ? 'bg-white/5 border-white/15 text-white' : 'bg-gray-50 border-gray-200 text-[#1f1f1f]'
                                        }`}
                                      />
                                      <input
                                        type="search"
                                        value={forwardSearchQuery}
                                        onChange={(e) => setForwardSearchQuery(e.target.value)}
                                        placeholder="Buscar conversa destino..."
                                        aria-label="Buscar conversa para encaminhar"
                                        className={`w-full px-2.5 py-1.5 rounded-xl border text-xs outline-none ${
                                          isDarkMode ? 'bg-white/5 border-white/15 text-white' : 'bg-gray-50 border-gray-200 text-[#1f1f1f]'
                                        }`}
                                      />
                                      <div className="max-h-40 overflow-y-auto space-y-1">
                                        {spaces
                                          .filter((sp) => {
                                            const fq = forwardSearchQuery.trim().toLowerCase();
                                            if (!fq) return true;
                                            return `${sp.displayName} ${sp.accountEmail}`.toLowerCase().includes(fq);
                                          })
                                          .slice(0, 12)
                                          .map((sp) => {
                                            const corp = formatCorporateAccountLabel(sp.accountEmail || sp.accountId, sp.accountColor);
                                            return (
                                              <button
                                                key={`fwd_${sp.id}`}
                                                type="button"
                                                disabled={forwardingBusy}
                                                onClick={() => void handleConfirmForwardMessage(sp)}
                                                className={`w-full text-left px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer disabled:opacity-50 ${
                                                  isDarkMode ? 'hover:bg-white/10' : 'hover:bg-black/5'
                                                }`}
                                              >
                                                <span className="truncate font-medium">{sp.displayName}</span>
                                                <span
                                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] border shrink-0"
                                                  style={{
                                                    backgroundColor: `${corp.color}16`,
                                                    borderColor: `${corp.color}40`,
                                                    color: isDarkMode ? '#e8eaed' : corp.color,
                                                  }}
                                                >
                                                  <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: corp.color }} />
                                                  <span>{formatUnifiedAccountPillLabel(corp.email, allAccountEmails)}</span>
                                                </span>
                                              </button>
                                            );
                                          })}
                                      </div>
                                    </div>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyMessageText(msg.id, msg.text)}
                                  aria-label="Copiar texto da mensagem"
                                  title="Copiar mensagem"
                                  className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer ${
                                    msg.isFromMe
                                      ? 'text-white/90 hover:bg-white/25'
                                      : 'hover:bg-black/10 dark:hover:bg-white/10'
                                  }`}
                                >
                                  {copiedMessageId === msg.id ? (
                                    <Check className="w-3.5 h-3.5" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleScheduleMeetingFromChat(msg)}
                                  aria-label="Agendar reunião desta mensagem"
                                  title="Agendar reunião"
                                  className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer ${
                                    msg.isFromMe
                                      ? 'text-white/90 hover:bg-white/25'
                                      : 'hover:bg-black/10 dark:hover:bg-white/10'
                                  }`}
                                >
                                  <Calendar className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleCreateTaskFromMessage(msg)}
                                  aria-label="Criar tarefa desta mensagem"
                                  title="Criar tarefa"
                                  className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer ${
                                    msg.isFromMe
                                      ? 'text-white/90 hover:bg-white/25'
                                      : 'hover:bg-black/10 dark:hover:bg-white/10'
                                  }`}
                                >
                                  <CheckSquare className="w-3.5 h-3.5" />
                                </button>
                                {msg.isFromMe && (
                                  <>
                                    <button
                                      type="button"
                                      aria-label="Editar mensagem"
                                      title="Editar"
                                      onClick={() => {
                                        setEditingMessageId(msg.id);
                                        setEditingMessageText(msg.text);
                                      }}
                                      className="w-7 h-7 rounded-full flex items-center justify-center text-white/90 hover:bg-white/25 cursor-pointer"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label="Excluir mensagem"
                                      title="Excluir"
                                      onClick={() => void handleDeleteMessage(msg.id)}
                                      className="w-7 h-7 rounded-full flex items-center justify-center text-white/90 hover:bg-rose-500/80 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                              {msg.edited && (
                                <span className={`text-[10px] ${msg.isFromMe ? 'text-white/75' : mutedText}`}>
                                  (editada)
                                </span>
                              )}
                              <span
                                className={`text-[10px] tabular-nums shrink-0 ${
                                  msg.isFromMe ? 'text-white/75' : mutedText
                                }`}
                              >
                                {formatChatTimeShort(msg.timestampMs)}
                              </span>
                            </div>
                          </div>

                          {msg.isFromMe && (
                            isGroupedWithPrev ? (
                              <div className="w-8 shrink-0" aria-hidden="true" />
                            ) : (
                              <div data-testid="chat-own-avatar">
                                <ChatAvatar
                                  src={resolveAvatarFor(
                                    msg.senderAvatar,
                                    msg.accountEmail,
                                    msg.accountId,
                                    data.user?.avatar,
                                    data.user?.email,
                                  )}
                                  name={data.user?.name || msg.accountEmail || 'Você'}
                                  initials={msg.senderInit || 'VC'}
                                  color={msgColor}
                                  sizeClass="w-8 h-8 text-xs"
                                />
                              </div>
                            )
                          )}
                        </div>
                      </React.Fragment>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {showScrollBottom && (
                <button
                  type="button"
                  onClick={() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })}
                  aria-label="Ir para mensagens mais recentes"
                  className={`absolute right-6 bottom-36 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[32px] rounded-full border shadow-lg text-xs font-medium cursor-pointer transition-transform hover:scale-105 ${
                    isDarkMode
                      ? 'bg-[#191f2a] border-white/15 text-white'
                      : 'bg-white border-black/10 text-[#1f1f1f]'
                  }`}
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                  <span>Recentes</span>
                </button>
              )}

              {/* Modern Unified Rich-Text Composer Card */}
              <form
                onSubmit={handleSendMessage}
                className={`px-4 py-3 border-t shrink-0 space-y-2 ${borderClass} ${
                  isDarkMode ? 'bg-[#161b24]' : 'bg-white'
                }`}
              >
                {activeSpaceAccountAlert && (
                  <div
                    data-testid="chat-composer-reconnect-banner"
                    className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs ${
                      isDarkMode
                        ? 'bg-amber-500/12 border-amber-500/30 text-amber-200'
                        : 'bg-amber-50 border-amber-300/60 text-amber-900'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {activeSpaceAccountAlert.message || `Conta ${activeSpaceAccountAlert.email} desconectada.`}
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={isAddingAccount}
                      onClick={() => void handleAddAccount(activeSpaceAccountAlert.email)}
                      className="px-3 py-1 rounded-full bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      Reconectar {formatUnifiedAccountPillLabel(activeSpaceAccountAlert.email, allAccountEmails)}
                    </button>
                  </div>
                )}

                {replyThread && (
                  <div
                    className={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-full border text-xs ${
                      isDarkMode ? 'bg-white/5 border-white/10 text-white/85' : 'bg-gray-100 border-gray-200 text-gray-700'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <CornerDownRight className="w-3.5 h-3.5 shrink-0" style={{ color: activeSpaceColor }} />
                      <span className="font-semibold shrink-0">{replyThread.senderName}:</span>
                      <span className="truncate opacity-75">{replyThread.preview}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setReplyThread(null)}
                      aria-label="Cancelar resposta no tópico"
                      className="w-7 h-7 rounded-full flex items-center justify-center opacity-65 hover:opacity-100 shrink-0 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <div
                  className={`relative rounded-2xl border transition-all ${
                    isDarkMode
                      ? 'bg-[#1b2230] border-white/12 focus-within:border-[#8ab4f8] focus-within:ring-2 focus-within:ring-[#8ab4f8]/20'
                      : 'bg-[#f8f9fb] border-black/12 focus-within:bg-white focus-within:border-[#1a73e8] focus-within:ring-2 focus-within:ring-[#1a73e8]/15'
                  }`}
                >
                  {/* Inline @ Mention Autocomplete */}
                  {inlineMention && inlineMentionCandidates.length > 0 && (
                    <div
                      data-testid="chat-inline-mention-menu"
                      className={`absolute left-2 bottom-full mb-2 w-64 rounded-2xl border shadow-2xl z-50 p-1.5 space-y-0.5 ${cardBg}`}
                    >
                      <div className={`px-2 py-1 text-[10px] font-semibold ${mutedText}`}>Mencionar</div>
                      {inlineMentionCandidates.slice(0, 6).map((cand) => (
                        <button
                          key={`inl_${cand.handle}`}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            applyInlineMentionCandidate(cand.handle);
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs flex items-center justify-between gap-2 cursor-pointer ${
                            isDarkMode ? 'hover:bg-white/10' : 'hover:bg-black/5'
                          }`}
                        >
                          <span className="font-medium truncate">{cand.label}</span>
                          <span className={`text-[10px] shrink-0 ${mutedText}`}>{cand.handle}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Inline / Slash Command Autocomplete */}
                  {slashQuery !== null && filteredSlashCommands.length > 0 && (
                    <div
                      data-testid="chat-slash-command-menu"
                      className={`absolute left-2 bottom-full mb-2 w-72 rounded-2xl border shadow-2xl z-50 p-1.5 space-y-0.5 ${cardBg}`}
                    >
                      <div className={`px-2 py-1 text-[10px] font-semibold ${mutedText}`}>Comandos rápidos</div>
                      {filteredSlashCommands.map((cmd) => (
                        <button
                          key={`cmd_${cmd.command}`}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            void executeSlashCommand(cmd.command, '');
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 cursor-pointer ${
                            isDarkMode ? 'hover:bg-white/10' : 'hover:bg-black/5'
                          }`}
                        >
                          <span className="text-xs font-semibold text-[#1a73e8] dark:text-[#8ab4f8] shrink-0">{cmd.label}</span>
                          <span className={`text-[11px] truncate ${mutedText}`}>{cmd.description}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Pending Attachment Chips */}
                  {pendingAttachments.length > 0 && (
                    <div
                      data-testid="chat-pending-attachments"
                      className={`flex flex-wrap gap-2 px-3 pt-2.5 pb-1 border-b ${
                        isDarkMode ? 'border-white/10' : 'border-black/[0.06]'
                      }`}
                    >
                      {pendingAttachments.map((att) => (
                        <div
                          key={att.id}
                          className={`relative flex items-center gap-2 pr-2 pl-1.5 py-1 rounded-xl border text-xs max-w-[220px] ${
                            isDarkMode ? 'bg-white/[0.06] border-white/15' : 'bg-white border-black/10'
                          }`}
                        >
                          {att.previewDataUrl ? (
                            <img
                              src={att.previewDataUrl}
                              alt={att.name}
                              className="w-8 h-8 rounded-lg object-cover shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-lg bg-[#1a73e8]/12 text-[#1a73e8] dark:text-[#8ab4f8] flex items-center justify-center shrink-0">
                              <FileText className="w-4 h-4" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[11px] font-medium">{att.name}</div>
                            <div className={`text-[10px] ${mutedText}`}>{formatFileSizeCompact(att.sizeBytes)}</div>
                          </div>
                          <button
                            type="button"
                            aria-label={`Remover anexo ${att.name}`}
                            onClick={() => setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                            className="w-5 h-5 rounded-full flex items-center justify-center opacity-70 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer shrink-0"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Top Formatting Toolbar */}
                  {showFormatToolbar && (
                    <div
                      data-testid="chat-formatting-toolbar"
                      className={`flex flex-wrap items-center gap-0.5 px-2.5 py-1.5 border-b ${
                        isDarkMode ? 'border-white/10' : 'border-black/[0.07]'
                      }`}
                    >
                      <button
                        type="button"
                        data-testid="chat-fmt-bold"
                        onClick={() => applyFormatToDraft((t, s, e) => applyInlineWrap(t, s, e, '*', 'negrito'))}
                        title="Negrito (Ctrl/Cmd+B)"
                        aria-label="Negrito"
                        className={formatBtnClass}
                      >
                        <Bold className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        data-testid="chat-fmt-italic"
                        onClick={() => applyFormatToDraft((t, s, e) => applyInlineWrap(t, s, e, '_', 'itálico'))}
                        title="Itálico (Ctrl/Cmd+I)"
                        aria-label="Itálico"
                        className={formatBtnClass}
                      >
                        <Italic className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        data-testid="chat-fmt-strike"
                        onClick={() => applyFormatToDraft((t, s, e) => applyInlineWrap(t, s, e, '~', 'tachado'))}
                        title="Tachado (Ctrl/Cmd+Shift+X)"
                        aria-label="Tachado"
                        className={formatBtnClass}
                      >
                        <Strikethrough className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        data-testid="chat-fmt-code"
                        onClick={() => applyFormatToDraft((t, s, e) => applyInlineWrap(t, s, e, '`', 'código'))}
                        title="Código em linha (Ctrl/Cmd+E)"
                        aria-label="Código em linha"
                        className={formatBtnClass}
                      >
                        <Code2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        data-testid="chat-fmt-codeblock"
                        onClick={() => applyFormatToDraft((t, s, e) => applyCodeBlock(t, s, e, 'código'))}
                        title="Bloco de código"
                        aria-label="Bloco de código"
                        className={formatBtnClass}
                      >
                        <SquareCode className="w-3.5 h-3.5" />
                      </button>

                      <span className={`w-px h-4 mx-1 ${isDarkMode ? 'bg-white/15' : 'bg-black/12'}`} aria-hidden="true" />

                      <button
                        type="button"
                        data-testid="chat-fmt-bullet"
                        onClick={() => applyFormatToDraft((t, s, e) => applyLinePrefix(t, s, e, 'bullet'))}
                        title="Lista com marcadores (Ctrl/Cmd+Shift+8)"
                        aria-label="Lista com marcadores"
                        className={formatBtnClass}
                      >
                        <List className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        data-testid="chat-fmt-ordered"
                        onClick={() => applyFormatToDraft((t, s, e) => applyLinePrefix(t, s, e, 'ordered'))}
                        title="Lista numerada (Ctrl/Cmd+Shift+7)"
                        aria-label="Lista numerada"
                        className={formatBtnClass}
                      >
                        <ListOrdered className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        data-testid="chat-fmt-quote"
                        onClick={() => applyFormatToDraft((t, s, e) => applyLinePrefix(t, s, e, 'quote'))}
                        title="Citação"
                        aria-label="Citação"
                        className={formatBtnClass}
                      >
                        <Quote className="w-3.5 h-3.5" />
                      </button>

                      <span className={`w-px h-4 mx-1 ${isDarkMode ? 'bg-white/15' : 'bg-black/12'}`} aria-hidden="true" />

                      <div ref={linkPopoverRef} className="relative">
                        <button
                          type="button"
                          data-testid="chat-fmt-link"
                          onClick={handleOpenLinkPopover}
                          title="Inserir link (Ctrl/Cmd+K)"
                          aria-label="Inserir link"
                          className={`${formatBtnClass} ${showLinkPopover ? 'bg-[#1a73e8]/15 text-[#1a73e8] dark:text-[#8ab4f8]' : ''}`}
                        >
                          <Link2 className="w-3.5 h-3.5" />
                        </button>
                        {showLinkPopover && (
                          <div
                            data-testid="chat-link-popover"
                            className={`absolute left-0 bottom-full mb-2 w-72 rounded-2xl border shadow-2xl z-50 p-3 space-y-2 ${
                              isDarkMode ? 'bg-[#191f2a] border-white/15 text-white' : 'bg-white border-black/10 text-[#1f1f1f]'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold">Inserir link</span>
                              <button
                                type="button"
                                aria-label="Fechar link"
                                onClick={() => setShowLinkPopover(false)}
                                className="w-7 h-7 rounded-full flex items-center justify-center opacity-60 hover:opacity-100 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <input
                              type="text"
                              value={linkLabelInput}
                              onChange={(e) => setLinkLabelInput(e.target.value)}
                              placeholder="Texto de exibição (opcional)"
                              aria-label="Texto do link"
                              className={`w-full px-3 py-1.5 rounded-xl border text-xs outline-none ${
                                isDarkMode ? 'bg-white/5 border-white/15 text-white' : 'bg-gray-50 border-gray-200 text-[#1f1f1f]'
                              }`}
                            />
                            <input
                              type="url"
                              value={linkUrlInput}
                              onChange={(e) => {
                                setLinkUrlInput(e.target.value);
                                setLinkError('');
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleConfirmLinkInsert(e);
                                }
                              }}
                              placeholder="https://exemplo.com"
                              aria-label="URL do link"
                              autoFocus
                              className={`w-full px-3 py-1.5 rounded-xl border text-xs outline-none ${
                                isDarkMode ? 'bg-white/5 border-white/15 text-white' : 'bg-gray-50 border-gray-200 text-[#1f1f1f]'
                              }`}
                            />
                            {linkError && <p className="text-[11px] text-rose-500">{linkError}</p>}
                            <div className="flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setShowLinkPopover(false)}
                                className={`px-2.5 py-1 min-h-[28px] rounded-full text-xs cursor-pointer ${mutedText}`}
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                data-testid="chat-link-apply"
                                onClick={(e) => handleConfirmLinkInsert(e)}
                                className="px-3 py-1 min-h-[28px] rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white text-xs font-semibold cursor-pointer"
                              >
                                Inserir
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      <div ref={mentionPopoverRef} className="relative">
                        <button
                          type="button"
                          data-testid="chat-fmt-mention"
                          onClick={handleOpenMentionPopover}
                          title="Mencionar pessoa"
                          aria-label="Mencionar pessoa"
                          className={`${formatBtnClass} ${showMentionPopover ? 'bg-[#1a73e8]/15 text-[#1a73e8] dark:text-[#8ab4f8]' : ''}`}
                        >
                          <AtSign className="w-3.5 h-3.5" />
                        </button>
                        {showMentionPopover && (
                          <div
                            data-testid="chat-mention-popover"
                            className={`absolute left-0 bottom-full mb-2 w-64 rounded-2xl border shadow-2xl z-50 p-2 space-y-1.5 ${
                              isDarkMode ? 'bg-[#191f2a] border-white/15 text-white' : 'bg-white border-black/10 text-[#1f1f1f]'
                            }`}
                          >
                            <input
                              type="text"
                              value={mentionQuery}
                              onChange={(e) => setMentionQuery(e.target.value)}
                              placeholder="Filtrar participante..."
                              aria-label="Filtrar participante"
                              autoFocus
                              className={`w-full px-2.5 py-1.5 rounded-xl border text-xs outline-none ${
                                isDarkMode ? 'bg-white/5 border-white/15 text-white' : 'bg-gray-50 border-gray-200 text-[#1f1f1f]'
                              }`}
                            />
                            <div className="max-h-44 overflow-y-auto space-y-0.5">
                              {mentionCandidates.map((cand) => (
                                <button
                                  key={cand.handle}
                                  type="button"
                                  onClick={() => {
                                    applyFormatToDraft((t, s, e) => insertTextAtCursor(t, s, e, `${cand.handle} `));
                                    setShowMentionPopover(false);
                                  }}
                                  className={`w-full text-left px-2.5 py-1.5 min-h-[30px] rounded-xl text-xs flex items-center justify-between gap-2 cursor-pointer ${
                                    isDarkMode ? 'hover:bg-white/10' : 'hover:bg-black/5'
                                  }`}
                                >
                                  <span className="font-medium truncate">{cand.label}</span>
                                  <span className={`text-[10px] shrink-0 ${mutedText}`}>{cand.handle}</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        data-testid="chat-fmt-clear"
                        onClick={() => applyFormatToDraft((t, s, e) => clearChatFormatting(t, s, e))}
                        title="Limpar formatação"
                        aria-label="Limpar formatação"
                        className={formatBtnClass}
                      >
                        <RemoveFormatting className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        data-testid="chat-preview-toggle"
                        onClick={() => setShowDraftPreview((v) => !v)}
                        title={showDraftPreview ? 'Voltar a editar' : 'Pré-visualizar mensagem'}
                        aria-label="Pré-visualizar mensagem"
                        className={`ml-auto w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                          showDraftPreview
                            ? 'bg-[#1a73e8]/15 text-[#1a73e8] dark:text-[#8ab4f8]'
                            : isDarkMode
                              ? 'text-white/75 hover:bg-white/10 hover:text-white'
                              : 'text-[#444746] hover:bg-black/[0.06] hover:text-[#1f1f1f]'
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Textarea or Live Preview */}
                  {showDraftPreview ? (
                    <div className="px-3.5 py-2.5 min-h-[54px] max-h-[180px] overflow-y-auto">
                      {activeDraftText.trim() ? (
                        <ChatFormattedMessageBody
                          text={activeDraftText}
                          messageId="draft_preview"
                          isFromMe={false}
                          isDarkMode={isDarkMode}
                          copiedCodeKey={copiedCodeKey}
                          onCopyCode={(k, c) => void handleCopyCodeSnippet(k, c)}
                        />
                      ) : (
                        <p className={`text-sm ${mutedText}`}>Nada para pré-visualizar.</p>
                      )}
                    </div>
                  ) : (
                    <textarea
                      ref={textareaRef}
                      rows={1}
                      value={activeDraftText}
                      onChange={handleComposerChange}
                      onPaste={handlePasteInComposer}
                      onKeyDown={handleComposerKeyDown}
                      placeholder={`Mensagem em ${activeSpace.displayName} como ${formatUnifiedAccountPillLabel(activeSpace.accountEmail, allAccountEmails)}... (@ menção, / comando)`}
                      aria-label="Escrever mensagem no Google Chat"
                      data-testid="chat-message-input"
                      className={`w-full px-3.5 pt-2.5 pb-1.5 min-h-[48px] max-h-[180px] text-sm leading-relaxed bg-transparent border-0 outline-none focus:outline-none focus:ring-0 !shadow-none focus:!shadow-none focus-visible:!shadow-none resize-none ${
                        isDarkMode ? 'text-white placeholder:text-[#9aa0a6]' : 'text-[#1f1f1f] placeholder:text-[#5f6368]'
                      }`}
                    />
                  )}

                  {/* Bottom Action Row */}
                  <div className="flex items-center justify-between gap-2 px-2.5 pb-2 pt-0.5">
                    <div className="flex items-center gap-1 min-w-0">
                      <button
                        type="button"
                        data-testid="chat-format-toggle"
                        onClick={() => setShowFormatToolbar((v) => !v)}
                        title={showFormatToolbar ? 'Ocultar barra de formatação' : 'Mostrar barra de formatação'}
                        aria-label="Alternar barra de formatação"
                        className={`min-w-[28px] h-7 px-1.5 rounded-full text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer ${
                          showFormatToolbar
                            ? isDarkMode
                              ? 'bg-[#8ab4f8]/20 text-[#8ab4f8]'
                              : 'bg-[#e8f0fe] text-[#1967d2]'
                            : isDarkMode
                              ? 'text-white/70 hover:bg-white/10'
                              : 'text-[#5f6368] hover:bg-black/5'
                        }`}
                      >
                        Aa
                      </button>

                      <div ref={emojiPopoverRef} className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setShowEmojiPicker((v) => !v);
                            setShowLinkPopover(false);
                            setShowMentionPopover(false);
                          }}
                          title="Inserir emoji"
                          aria-label="Inserir emoji"
                          className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                            isDarkMode ? 'hover:bg-white/10 text-white/75' : 'hover:bg-black/5 text-gray-600'
                          }`}
                        >
                          <Smile className="w-4 h-4" />
                        </button>
                        {showEmojiPicker && (
                          <div
                            data-testid="chat-emoji-picker"
                            className={`absolute left-0 bottom-full mb-2 w-60 p-2 rounded-2xl border shadow-2xl z-50 grid grid-cols-6 gap-1 ${
                              isDarkMode ? 'bg-[#191f2a] border-white/15' : 'bg-white border-black/10'
                            }`}
                          >
                            {CHAT_COMPOSER_EMOJIS.map((emo) => (
                              <button
                                key={emo}
                                type="button"
                                onClick={() => {
                                  applyFormatToDraft((t, s, e) => insertTextAtCursor(t, s, e, `${emo} `));
                                  setShowEmojiPicker(false);
                                }}
                                className="w-8 h-8 rounded-lg hover:bg-blue-500/15 text-base flex items-center justify-center cursor-pointer"
                              >
                                {emo}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div ref={gifPopoverRef} className="relative">
                        <button
                          type="button"
                          data-testid="chat-gif-toggle"
                          onClick={() => {
                            setShowGifPicker((v) => !v);
                            setShowEmojiPicker(false);
                            setShowLinkPopover(false);
                            setShowMentionPopover(false);
                            setGifUrlError('');
                          }}
                          title="Enviar GIF"
                          aria-label="Enviar GIF"
                          className={`min-w-[34px] h-7 px-2 rounded-full text-[11px] font-bold flex items-center justify-center transition-colors cursor-pointer ${
                            showGifPicker
                              ? isDarkMode
                                ? 'bg-[#8ab4f8]/20 text-[#8ab4f8]'
                                : 'bg-[#e8f0fe] text-[#1967d2]'
                              : isDarkMode
                                ? 'hover:bg-white/10 text-white/75'
                                : 'hover:bg-black/5 text-gray-600'
                          }`}
                        >
                          GIF
                        </button>
                        {showGifPicker && (
                          <div
                            data-testid="chat-gif-picker"
                            className={`absolute left-0 bottom-full mb-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border shadow-2xl z-50 p-3 space-y-2.5 ${
                              isDarkMode ? 'bg-[#191f2a] border-white/15 text-white' : 'bg-white border-black/10 text-[#1f1f1f]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold">Enviar GIF</span>
                              <button
                                type="button"
                                aria-label="Fechar seletor de GIF"
                                onClick={() => setShowGifPicker(false)}
                                className="w-7 h-7 rounded-full flex items-center justify-center opacity-60 hover:opacity-100 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <input
                              type="search"
                              value={gifSearchQuery}
                              onChange={(e) => setGifSearchQuery(e.target.value)}
                              placeholder="Buscar GIF de reação..."
                              aria-label="Buscar GIF"
                              autoFocus
                              className={`w-full px-3 py-1.5 rounded-full border text-xs outline-none ${
                                isDarkMode ? 'bg-white/5 border-white/15 text-white' : 'bg-gray-50 border-gray-200 text-[#1f1f1f]'
                              }`}
                            />

                            <div className="flex flex-wrap gap-1">
                              {(['Todas', 'Aprovado', 'Festa', 'Obrigado', 'Rindo', 'Foco'] as const).map((cat) => (
                                <button
                                  key={cat}
                                  type="button"
                                  onClick={() => setGifCategory(cat)}
                                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
                                    gifCategory === cat
                                      ? 'bg-[#1a73e8] text-white'
                                      : isDarkMode
                                        ? 'bg-white/10 text-white/75 hover:bg-white/15'
                                        : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                                  }`}
                                >
                                  {cat}
                                </button>
                              ))}
                            </div>

                            <div className="grid grid-cols-3 gap-1.5 max-h-48 overflow-y-auto pr-0.5">
                              {filteredReactionGifs.map((gif) => (
                                <button
                                  key={gif.id}
                                  type="button"
                                  data-testid={`chat-gif-item-${gif.id}`}
                                  onClick={() => void submitDirectMessageText(gif.url)}
                                  title={gif.title}
                                  className="relative aspect-square rounded-xl overflow-hidden border border-black/10 dark:border-white/10 hover:ring-2 hover:ring-[#1a73e8] transition-all cursor-pointer bg-black/5 dark:bg-white/5"
                                >
                                  <img
                                    src={gif.url}
                                    alt={gif.title}
                                    loading="lazy"
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                </button>
                              ))}
                            </div>

                            <div className="pt-1.5 border-t border-black/10 dark:border-white/10 space-y-1">
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="url"
                                  value={customGifUrl}
                                  onChange={(e) => {
                                    setCustomGifUrl(e.target.value);
                                    setGifUrlError('');
                                  }}
                                  placeholder="Ou cole o link do GIF..."
                                  aria-label="Link direto de GIF"
                                  className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-full border text-[11px] outline-none ${
                                    isDarkMode ? 'bg-white/5 border-white/15 text-white' : 'bg-gray-50 border-gray-200 text-[#1f1f1f]'
                                  }`}
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const resolved = resolveDirectGifOrImageUrl(customGifUrl);
                                    if (!resolved) {
                                      setGifUrlError('Link de GIF inválido.');
                                      return;
                                    }
                                    setCustomGifUrl('');
                                    void submitDirectMessageText(resolved.url);
                                  }}
                                  className="px-3 py-1.5 min-h-[28px] rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                                >
                                  Enviar
                                </button>
                              </div>
                              {gifUrlError && <p className="text-[11px] text-rose-500">{gifUrlError}</p>}
                            </div>
                          </div>
                        )}
                      </div>

                      <input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files?.length) {
                            void ingestAttachmentFiles(e.target.files);
                          }
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        data-testid="chat-attach-file-btn"
                        onClick={() => fileInputRef.current?.click()}
                        title="Anexar arquivo ou imagem (até 10 MB)"
                        aria-label="Anexar arquivo"
                        className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                          isDarkMode ? 'hover:bg-white/10 text-white/75' : 'hover:bg-black/5 text-gray-600'
                        }`}
                      >
                        <Paperclip className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        disabled={openingDrivePicker}
                        onClick={() => void handleInsertDriveLink()}
                        title="Inserir arquivo do Google Drive"
                        aria-label="Inserir do Google Drive"
                        className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors disabled:opacity-50 cursor-pointer ${
                          isDarkMode ? 'hover:bg-white/10 text-white/75' : 'hover:bg-black/5 text-gray-600'
                        }`}
                      >
                        <HardDrive className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={handleStartMeetCall}
                        title="Inserir link do Google Meet"
                        aria-label="Inserir link do Google Meet"
                        className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                          isDarkMode ? 'hover:bg-white/10 text-white/75' : 'hover:bg-black/5 text-gray-600'
                        }`}
                      >
                        <Video className="w-4 h-4" />
                      </button>

                      <span
                        data-testid="chat-composer-account-badge"
                        title={`Enviando por ${activeSpace.accountEmail}`}
                        style={{
                          backgroundColor: `${activeSpaceColor}16`,
                          borderColor: `${activeSpaceColor}40`,
                          color: isDarkMode ? '#e8eaed' : activeSpaceColor,
                        }}
                        className="inline-flex items-center gap-1.5 ml-1 px-2.5 py-0.5 rounded-full border text-[11px] font-medium truncate max-w-[260px]"
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: activeSpaceColor }}
                          aria-hidden="true"
                        />
                        <span className="truncate">
                          Enviando por {formatUnifiedAccountPillLabel(activeSpace.accountEmail, allAccountEmails)}
                        </span>
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`hidden md:inline text-[10px] ${mutedText}`}>
                        Shift+Enter para quebra
                      </span>
                      <button
                        type="submit"
                        disabled={(!activeDraftText.trim() && pendingAttachments.length === 0) || isSending}
                        aria-label="Enviar mensagem"
                        title={`Enviar por ${activeSpace.accountEmail}`}
                        data-testid="chat-send-button"
                        className="w-9 h-9 rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 shrink-0 shadow-xs"
                      >
                        {isSending ? (
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Send className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </form>
                </>
              )}
            </>
          ) : (
            <div className={`flex-1 flex flex-col items-center justify-center p-6 text-center ${mutedText}`}>
              <GoogleIcons.Chat className="w-12 h-12 mb-3 opacity-80" />
              <p className="text-base font-medium mb-1">
                {hasWorkspaceCorporateAccount ? 'Selecione uma conversa' : 'Conecte sua conta corporativa'}
              </p>
              <p className="text-sm max-w-sm mb-4">
                {hasWorkspaceCorporateAccount
                  ? 'Todas as suas salas e mensagens diretas das contas Google conectadas aparecem aqui.'
                  : 'Você pode manter sua conta pessoal e adicionar uma ou mais contas Google Workspace corporativas para unificar e-mails, agenda e chat.'}
              </p>
              {!hasWorkspaceCorporateAccount && (
                <button
                  type="button"
                  disabled={isAddingAccount}
                  onClick={() => handleAddAccount()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[40px] rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white text-sm font-medium cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  {isAddingAccount ? 'Conectando…' : 'Conectar conta Google Workspace'}
                </button>
              )}
            </div>
          )}
        </section>

        {/* Right-Hand Thread Drawer */}
        {openThreadDrawerName && activeSpace && (
          <aside
            data-testid="chat-thread-drawer"
            className={`w-[290px] xl:w-[330px] shrink-0 border-l flex flex-col overflow-hidden ${borderClass} ${
              isDarkMode ? 'bg-[#151a23]' : 'bg-white'
            }`}
          >
            <div className={`px-4 py-3 border-b flex items-center justify-between gap-2 shrink-0 ${borderClass}`}>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold truncate">Tópico</h3>
                <p className={`text-[11px] truncate ${mutedText}`}>{activeSpace.displayName}</p>
              </div>
              <button
                type="button"
                aria-label="Fechar painel de tópico"
                onClick={() => setOpenThreadDrawerName(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className={`flex-1 overflow-y-auto p-3 space-y-3 ${isDarkMode ? 'bg-[#0f131a]/50' : 'bg-[#f8f9fb]'}`}>
              {activeThreadDrawerMessages.map((tm, idx) => (
                <div
                  key={`td_${tm.id}`}
                  className={`p-3 rounded-2xl border space-y-1.5 ${
                    idx === 0
                      ? isDarkMode
                        ? 'bg-[#1d2534] border-white/15'
                        : 'bg-white border-black/10 shadow-2xs'
                      : isDarkMode
                        ? 'bg-[#161c27] border-white/10'
                        : 'bg-white/90 border-black/[0.06]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold truncate">{tm.isFromMe ? 'Você' : tm.senderName}</span>
                    <span className={`text-[10px] tabular-nums shrink-0 ${mutedText}`}>{formatChatTimeShort(tm.timestampMs)}</span>
                  </div>
                  <ChatFormattedMessageBody
                    text={tm.text}
                    attachments={tm.attachments}
                    messageId={`drawer_${tm.id}`}
                    isFromMe={false}
                    isDarkMode={isDarkMode}
                    copiedCodeKey={copiedCodeKey}
                    onCopyCode={(k, c) => void handleCopyCodeSnippet(k, c)}
                  />
                </div>
              ))}
            </div>
            <form onSubmit={submitThreadDrawerReply} className={`p-3 border-t flex items-center gap-2 shrink-0 ${borderClass}`}>
              <input
                type="text"
                value={threadDrawerDraft}
                onChange={(e) => setThreadDrawerDraft(e.target.value)}
                placeholder="Responder no tópico..."
                aria-label="Responder no tópico"
                className={`flex-1 min-w-0 px-3 py-2 rounded-full border text-xs outline-none ${
                  isDarkMode
                    ? 'bg-white/5 border-white/15 text-white focus:border-[#8ab4f8]'
                    : 'bg-gray-50 border-gray-200 text-[#1f1f1f] focus:bg-white focus:border-[#1a73e8]'
                }`}
              />
              <button
                type="submit"
                disabled={!threadDrawerDraft.trim() || isSending}
                aria-label="Enviar resposta no tópico"
                className="w-8 h-8 rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white flex items-center justify-center shrink-0 disabled:opacity-40 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </aside>
        )}
      </div>

      {previewModalImage && (
        <div
          className={`fixed bottom-6 right-6 z-[80] max-w-md w-[calc(100vw-3rem)] rounded-2xl border shadow-2xl p-3 space-y-2 ${
            isDarkMode ? 'bg-[#191f2a]/95 border-white/15 text-white' : 'bg-white/95 border-black/10 text-[#1f1f1f]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold truncate">{previewModalImage.alt}</span>
            <button
              type="button"
              aria-label="Fechar imagem"
              onClick={() => setPreviewModalImage(null)}
              className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <img
            src={previewModalImage.src}
            alt={previewModalImage.alt}
            className="w-full max-h-[60vh] rounded-xl object-contain bg-black/5 dark:bg-black/25"
          />
        </div>
      )}
    </div>
  );
}
