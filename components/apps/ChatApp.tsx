import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  AtSign,
  BellOff,
  Bold,
  Check,
  CheckSquare,
  ChevronUp,
  Code2,
  Copy,
  CornerDownRight,
  ExternalLink,
  Eye,
  HardDrive,
  Hash,
  Italic,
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
  Users,
  Video,
  X,
} from 'lucide-react';
import { GoogleIcons } from '../GoogleIcons';
import AccountSwitcherBar from '../AccountSwitcherBar';
import {
  bridge,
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
  filterChatMessagesByQuery,
  filterChatSpaces,
  formatChatDateDivider,
  formatChatTimeShort,
  isConsumerGmailAddress,
  isSameChatCalendarDay,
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
import { extractAccountOrganization } from '../../utils/multiAccountLogic';
import { GOOGLE_CHAT_CONSOLE_CONFIG_URL } from '../../utils/googleWorkspaceApi';
import { toTaskDay } from '../../utils/tasksLogic';

interface ChatAppProps {
  onClose: () => void;
  data: DashboardData;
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
  options: { isFromMe: boolean; isDarkMode: boolean },
): React.ReactNode[] {
  const { isFromMe, isDarkMode } = options;
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}_${idx}`;
    switch (token.type) {
      case 'text':
        return <React.Fragment key={key}>{token.text}</React.Fragment>;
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
}: {
  text: string;
  attachments?: GoogleChatMessage['attachments'];
  messageId: string;
  isFromMe: boolean;
  isDarkMode: boolean;
  copiedCodeKey: string | null;
  onCopyCode: (codeKey: string, code: string) => void;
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
                        ? renderChatInlineTokens(tokens, `${key}_ql_${lIdx}`, { isFromMe, isDarkMode })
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
                      {renderChatInlineTokens(tokens, `${key}_li_${iIdx}`, { isFromMe, isDarkMode })}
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
                      {renderChatInlineTokens(tokens, `${key}_oli_${iIdx}`, { isFromMe, isDarkMode })}
                    </li>
                  ))}
                </ol>
              );
            }

            return (
              <div key={key} className="space-y-0.5">
                {block.lines.map((tokens, lIdx) => (
                  <p key={`${key}_pl_${lIdx}`} className="whitespace-pre-wrap break-words">
                    {renderChatInlineTokens(tokens, `${key}_pl_${lIdx}`, { isFromMe, isDarkMode })}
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
  const [newConvAccountId, setNewConvAccountId] = useState('');
  const [creatingConversation, setCreatingConversation] = useState(false);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingMessageText, setEditingMessageText] = useState('');
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [copiedCodeKey, setCopiedCodeKey] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editTextareaRef = useRef<HTMLTextAreaElement>(null);
  const settingsPopoverRef = useRef<HTMLDivElement>(null);
  const membersPopoverRef = useRef<HTMLDivElement>(null);
  const emojiPopoverRef = useRef<HTMLDivElement>(null);
  const gifPopoverRef = useRef<HTMLDivElement>(null);
  const linkPopoverRef = useRef<HTMLDivElement>(null);
  const mentionPopoverRef = useRef<HTMLDivElement>(null);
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
    };
    document.addEventListener('mousedown', onOutside);
    return () => {
      unsubscribe();
      document.removeEventListener('mousedown', onOutside);
    };
  }, []);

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
    setThreadSearchOpen(false);
    setThreadSearchQuery('');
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
          (selectedAccountId === 'all' || normalizeAccountId(sp.accountId) === normalizeAccountId(selectedAccountId)),
      ).length,
    [spaces, selectedAccountId],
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
      const key = normalizeAccountId(sp.accountId || sp.accountEmail);
      if (!key) continue;
      if ((sp.unreadCount || 0) > 0) {
        map[key] = (map[key] || 0) + 1;
      }
    }
    return map;
  }, [spaces]);

  const filteredSpaces = useMemo(
    () =>
      filterChatSpaces(spaces, {
        accountId: selectedAccountId,
        query: searchQuery,
        unreadOnly: spaceTab === 'unread',
        pinnedIds: pinnedSet,
        spaceType:
          spaceTab === 'direct'
            ? 'DIRECT_MESSAGE'
            : spaceTab === 'spaces'
              ? 'SPACE'
              : 'all',
      }),
    [spaces, selectedAccountId, searchQuery, spaceTab, pinnedSet],
  );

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
  const visibleMessages = useMemo(
    () => (threadSearchQuery.trim() ? filterChatMessagesByQuery(activeMessages, threadSearchQuery) : activeMessages),
    [activeMessages, threadSearchQuery],
  );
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
    try {
      setActiveSpaceId(space.id);
      setMobileShowThread(true);
      if (space.unreadCount > 0) {
        const updated = await bridge.markChatSpaceRead(space.id);
        setSpaces(updated);
        onUpdateChatSpaces?.(updated);
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Não foi possível marcar como lida.');
    }
  };

  const handleMarkAllRead = async () => {
    try {
      const updated = await bridge.markAllChatSpacesRead(selectedAccountId);
      setSpaces(updated);
      onUpdateChatSpaces?.(updated);
      showToast?.('Todas as conversas visíveis foram marcadas como lidas.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Não foi possível marcar como lidas.');
    }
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
      const code = (err as { code?: string })?.code || msg;
      if (msg && !code.includes('popup-closed-by-user')) {
        showToast?.(msg);
      }
    } finally {
      setIsAddingAccount(false);
    }
  };

  const handleRemoveAccount = async (accountId: string) => {
    try {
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
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Não foi possível remover a conta.');
    }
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

  const submitChatMessage = async () => {
    if (!activeSpace || !activeDraftText.trim() || isSending) return;
    const targetSpaceId = activeSpace.id;
    const textToSend = activeDraftText;
    const targetThreadName = replyThread?.threadName;
    setIsSending(true);
    try {
      const result = await bridge.sendChatMessage(targetSpaceId, textToSend, {
        threadName: targetThreadName,
      });
      if (result.success) {
        setDraftBySpaceId((prev) => {
          const next = { ...prev };
          delete next[targetSpaceId];
          return next;
        });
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
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Não foi possível carregar mensagens antigas.');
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
    try {
      const targetId = spaceId || activeSpace?.id;
      if (!targetId) return;
      const updated = await bridge.toggleChatSpaceUnread(targetId);
      setSpaces(updated);
      onUpdateChatSpaces?.(updated);
      const updatedSpace = updated.find((s) => s.id === targetId);
      showToast?.(updatedSpace && updatedSpace.unreadCount > 0 ? 'Marcada como não lida.' : 'Marcada como lida.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Não foi possível alterar a conversa.');
    }
  };

  const creatingMeetRef = useRef(false);

  const handleStartMeetCall = async () => {
    if (!activeSpace || creatingMeetRef.current) return;
    creatingMeetRef.current = true;
    try {
      const space = await bridge.createRealMeetSpace({ accountId: activeSpace.accountId });
      if (!space?.meetingUri) {
        showToast?.('Nenhuma sala criada. Confirme a criação ou reconecte a conta Google.');
        return;
      }
      const meetUrl = space.meetingUri;
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(meetUrl).catch(() => {});
      }
      const invite = `Reunião Google Meet: <${meetUrl}|Entrar na chamada>`;
      applyFormatToDraft((text, start, end) =>
        insertTextAtCursor(text, start, end, text && start > 0 && text[start - 1] !== '\n' ? `\n${invite}` : invite),
      );
      showToast?.('Link do Google Meet inserido na conversa.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Não foi possível criar a sala do Google Meet.');
    } finally {
      creatingMeetRef.current = false;
    }
  };

  const handleCreateConversation = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanTitle = newConvTitle.trim();
    if (!cleanTitle || creatingConversation) return;
    setCreatingConversation(true);
    try {
      const targetAccount =
        newConvAccountId ||
        (selectedAccountId !== 'all' ? selectedAccountId : effectiveAccounts[0]?.id);
      const res = await bridge.createChatSpace({
        displayName: cleanTitle,
        spaceType: newConvType,
        accountId: targetAccount,
        recipientEmail: newConvType === 'DIRECT_MESSAGE' && cleanTitle.includes('@') ? cleanTitle : undefined,
      });
      setSpaces(res.spaces);
      setMessagesBySpace((prev) => ({ ...prev, [res.space.id]: prev[res.space.id] || [] }));
      setActiveSpaceId(res.space.id);
      setMobileShowThread(true);
      onUpdateChatSpaces?.(res.spaces);
      setShowNewConversationModal(false);
      setNewConvTitle('');
      showToast?.(newConvType === 'DIRECT_MESSAGE' ? `Conversa com "${res.space.displayName}" iniciada.` : `Espaço "${res.space.displayName}" criado.`);
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Não foi possível criar a conversa.');
    } finally {
      setCreatingConversation(false);
    }
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    try {
      if (!activeSpace) return;
      const updatedMessages = await bridge.toggleChatReaction(activeSpace.id, messageId, emoji);
      setMessagesBySpace((prev) => ({ ...prev, [activeSpace.id]: updatedMessages }));
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Não foi possível reagir à mensagem.');
    }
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
      const lists = await bridge.getTaskLists();
      const cleanPreview = stripChatMarkupForPreview(msg.text) || 'Mensagem do Google Chat';
      const targetList =
        lists.find((l) => normalizeAccountId(l.accountId || '') === normalizeAccountId(msg.accountId)) ||
        lists[0];
      const res = await bridge.createTask(
        cleanPreview.slice(0, 120),
        `Origem: ${msg.senderName} (${msg.accountEmail})`,
        targetList?.id || 'default',
        toTaskDay(new Date().toISOString()),
        undefined,
        { accountId: msg.accountId, accountEmail: msg.accountEmail },
      );
      if (!res.success) return;
      await onRefreshDashboard?.();
      showToast?.('Tarefa criada a partir da mensagem.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Não foi possível criar a tarefa agora.');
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
      {chatConfigAlerts.length > 0 && (
        <div
          className={`px-3 sm:px-5 py-2.5 border-b space-y-2 shrink-0 ${borderClass} ${
            isDarkMode ? 'bg-amber-500/10' : 'bg-amber-50'
          }`}
        >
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
              <button
                type="button"
                data-testid="chat-new-conversation-btn"
                onClick={() => {
                  setNewConvAccountId(selectedAccountId !== 'all' ? selectedAccountId : effectiveAccounts[0]?.id || '');
                  setShowNewConversationModal(true);
                }}
                aria-label="Nova conversa"
                title="Nova conversa ou espaço"
                className="w-9 h-9 rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer shadow-xs"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
              </button>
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

            {/* Distinct colored project/account pills when multiple accounts exist */}
            {effectiveAccounts.length > 1 && (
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
                {effectiveAccounts.map((acc) => {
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
                      <span className="truncate max-w-[100px]">{formatShortAccountTag(corp.email)}</span>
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

            {/* Quick actions row: active filter pill or mark all read */}
            {(totalUnreadChats > 0 || (effectiveAccounts.length <= 1 && selectedAccountId !== 'all')) && (
              <div className="flex items-center justify-between gap-2">
                {selectedAccountId !== 'all' && effectiveAccounts.length <= 1 ? (() => {
                  const selAcc = effectiveAccounts.find((a) => a.id === selectedAccountId);
                  if (!selAcc) return <span />;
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
                      <span className="truncate max-w-[140px]">{formatShortAccountTag(corp.email)}</span>
                      <X className="w-3 h-3 opacity-70 shrink-0" />
                    </button>
                  );
                })() : (
                  <span />
                )}

                {totalUnreadChats > 0 && (
                  <button
                    type="button"
                    data-testid="chat-mark-all-read"
                    onClick={() => void handleMarkAllRead()}
                    className={`text-[11px] font-medium hover:underline cursor-pointer ${
                      isDarkMode ? 'text-[#8ab4f8]' : 'text-[#1a73e8]'
                    }`}
                  >
                    Marcar todas como lidas
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {filteredSpaces.map((space) => {
              const isActive = activeSpace?.id === space.id;
              const corp = formatCorporateAccountLabel(space.accountEmail || space.accountId, space.accountColor);
              const unread = space.unreadCount > 0;
              const isPinned = pinnedSet.has(space.id);
              const isMuted = mutedSet.has(space.id);
              const previewText = stripChatMarkupForPreview(space.lastMessageText) || 'Sem mensagens recentes';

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
                          {space.lastMessageSender ? `${space.lastMessageSender}: ` : ''}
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
                          <span className="truncate">{formatShortAccountTag(corp.email)}</span>
                        </span>
                      </div>
                    </div>
                  </button>

                  {/* Hover quick-actions (Pin, Mute, Toggle Unread) */}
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
            })}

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
          className={`${
            mobileShowThread ? 'flex' : 'hidden md:flex'
          } flex-1 min-w-0 flex-col overflow-hidden relative`}
        >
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
                        className={`absolute right-0 top-full mt-1.5 w-64 rounded-2xl border shadow-2xl z-40 p-2.5 space-y-1.5 ${
                          isDarkMode ? 'bg-[#191f2a] border-white/15 text-white' : 'bg-white border-black/10 text-[#1f1f1f]'
                        }`}
                      >
                        <div className="flex items-center justify-between px-1">
                          <span className={`text-[11px] font-semibold ${mutedText}`}>Participantes</span>
                          <button
                            type="button"
                            aria-label="Fechar participantes"
                            onClick={() => setShowMembersPopover(false)}
                            className="w-7 h-7 rounded-full flex items-center justify-center opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        {loadingMembers ? (
                          <div className="py-3 flex justify-center">
                            <Loader2 className="w-4 h-4 animate-spin opacity-60" />
                          </div>
                        ) : spaceMembers.length > 0 ? (
                          <div className="max-h-52 overflow-y-auto space-y-1">
                            {spaceMembers.map((m) => (
                              <div
                                key={m.id}
                                className="flex items-center gap-2 px-2 py-1 rounded-full text-xs"
                              >
                                <ChatAvatar
                                  src={resolveAvatarFor(m.avatar, m.displayName, m.id)}
                                  name={m.displayName}
                                  color={activeSpaceColor}
                                  sizeClass="w-6 h-6 text-[10px]"
                                />
                                <span className="truncate flex-1">{m.displayName}</span>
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

                        <div
                          className={`group flex items-end gap-2.5 ${msg.isFromMe ? 'justify-end' : 'justify-start'} ${
                            msgIdx === 0 || showDateDivider ? '' : isGroupedWithPrev ? 'mt-1' : 'mt-3.5'
                          }`}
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
                                  onCopyCode={(codeKey, code) => void handleCopyCodeSnippet(codeKey, code)}
                                />
                              )
                            )}

                            {msg.attachments && msg.attachments.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 mt-2">
                                {msg.attachments.map((att, attIdx) => {
                                  const linkUrl =
                                    att.downloadUri ||
                                    (att.driveFileId
                                      ? `https://drive.google.com/file/d/${encodeURIComponent(att.driveFileId)}/view`
                                      : undefined);
                                  return linkUrl ? (
                                    <a
                                      key={`${msg.id}_att_${attIdx}`}
                                      href={linkUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium ${
                                        msg.isFromMe
                                          ? 'bg-white/15 border-white/25 text-white hover:bg-white/25'
                                          : isDarkMode
                                          ? 'bg-white/10 border-white/15 text-blue-300 hover:bg-white/15'
                                          : 'bg-gray-50 border-black/10 text-blue-700 hover:bg-gray-100'
                                      }`}
                                    >
                                      <Paperclip className="w-3 h-3 shrink-0" />
                                      <span className="truncate max-w-[180px]">{att.name}</span>
                                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                    </a>
                                  ) : (
                                    <span
                                      key={`${msg.id}_att_${attIdx}`}
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] ${
                                        msg.isFromMe
                                          ? 'bg-white/15 border-white/25 text-white'
                                          : isDarkMode
                                          ? 'bg-white/5 border-white/10'
                                          : 'bg-gray-50 border-black/10'
                                      }`}
                                    >
                                      <Paperclip className="w-3 h-3 shrink-0" />
                                      <span className="truncate max-w-[180px]">{att.name}</span>
                                    </span>
                                  );
                                })}
                              </div>
                            )}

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
                              <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 inline-flex items-center gap-0.5 transition-opacity">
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
                                <button
                                  type="button"
                                  onClick={() => handleQuoteOrReplyMessage(msg)}
                                  aria-label={msg.threadName ? 'Responder neste tópico' : 'Citar mensagem'}
                                  title={msg.threadName ? 'Responder neste tópico' : 'Citar mensagem'}
                                  className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer ${
                                    msg.isFromMe
                                      ? 'text-white/90 hover:bg-white/25'
                                      : 'hover:bg-black/10 dark:hover:bg-white/10'
                                  }`}
                                >
                                  <CornerDownRight className="w-3.5 h-3.5" />
                                </button>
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
                      onChange={(e) => setDraftText(activeSpace.id, e.target.value)}
                      onKeyDown={handleComposerKeyDown}
                      placeholder={`Mensagem em ${activeSpace.displayName} como ${formatShortAccountTag(activeSpace.accountEmail)}...`}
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
                        title={`Enviando por ${activeSpace.accountEmail}`}
                        style={{
                          backgroundColor: `${activeSpaceColor}16`,
                          borderColor: `${activeSpaceColor}40`,
                          color: isDarkMode ? '#e8eaed' : activeSpaceColor,
                        }}
                        className="hidden sm:inline-flex items-center gap-1.5 ml-1 px-2 py-0.5 rounded-full border text-[11px] font-medium truncate max-w-[160px]"
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: activeSpaceColor }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{formatShortAccountTag(activeSpace.accountEmail)}</span>
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`hidden md:inline text-[10px] ${mutedText}`}>
                        Shift+Enter para quebra
                      </span>
                      <button
                        type="submit"
                        disabled={!activeDraftText.trim() || isSending}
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
      </div>

      {showNewConversationModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowNewConversationModal(false)}
        >
          <form
            onSubmit={handleCreateConversation}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl border shadow-2xl p-5 space-y-4 ${cardBg}`}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold">Nova conversa</h3>
              <button
                type="button"
                aria-label="Fechar nova conversa"
                onClick={() => setShowNewConversationModal(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-black/[0.04] dark:bg-white/[0.06]">
              <button
                type="button"
                onClick={() => setNewConvType('DIRECT_MESSAGE')}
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
                onClick={() => setNewConvType('SPACE')}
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

            {effectiveAccounts.length > 0 && (
              <div className="space-y-1.5">
                <span className={`text-xs font-medium ${mutedText}`}>Conta de origem</span>
                <div className="flex flex-wrap gap-1.5">
                  {effectiveAccounts.map((acc) => {
                    const active = (newConvAccountId || effectiveAccounts[0]?.id) === acc.id;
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
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? ''
                            : isDarkMode
                            ? 'border-white/15 text-white/80'
                            : 'border-gray-200 text-gray-700'
                        }`}
                      >
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: corpColor }} />
                        <span>{formatShortAccountTag(acc.email)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className={`text-xs font-medium block ${mutedText}`}>
                {newConvType === 'DIRECT_MESSAGE' ? 'Nome ou e-mail do contato' : 'Nome do espaço'}
              </label>
              <input
                type="text"
                autoFocus
                required
                value={newConvTitle}
                onChange={(e) => setNewConvTitle(e.target.value)}
                placeholder={newConvType === 'DIRECT_MESSAGE' ? 'Ex: Camila Silva ou camila@empresa.com' : 'Ex: Projeto Lançamento'}
                className={`w-full px-3.5 py-2.5 rounded-2xl border text-sm outline-none ${
                  isDarkMode
                    ? 'bg-white/5 border-white/15 text-white focus:border-[#1a73e8]'
                    : 'bg-gray-50 border-gray-200 text-[#1f1f1f] focus:bg-white focus:border-[#1a73e8]'
                }`}
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowNewConversationModal(false)}
                className={`px-4 py-2 rounded-full text-xs font-medium ${mutedText} hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer`}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={!newConvTitle.trim() || creatingConversation}
                className="px-4 py-2 rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {creatingConversation ? 'Criando...' : newConvType === 'DIRECT_MESSAGE' ? 'Iniciar chat' : 'Criar espaço'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
