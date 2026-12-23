import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowDown, ChevronUp, Loader2, Paperclip } from 'lucide-react';
import type { GoogleChatMessage } from '../../utils/GASBridge';
import { isSameChatCalendarDay } from '../../utils/chatLogic';
import MessageItem, { type MessageActions } from './MessageItem';
import { discardOutbox, retryMessage, type OutboxItem } from './store';
import { focusRing } from './shared';

const PAGE = 100;

export interface JumpTarget {
  messageId: string;
  nonce: number;
}

export default function MessageList({
  listKey,
  messages,
  pending,
  replyCounts,
  inThread,
  jump,
  loading,
  hasOlder,
  onLoadOlder,
  onSeen,
  unread,
  spaceId,
  resolveAvatar,
  isDarkMode,
  actions,
  showToast,
  emptyText,
}: {
  listKey: string;
  messages: GoogleChatMessage[];
  pending: OutboxItem[];
  replyCounts: Map<string, number>;
  inThread: boolean;
  jump?: JumpTarget | null;
  loading: boolean;
  hasOlder: boolean;
  onLoadOlder: () => Promise<void>;
  /** Chamado só quando o fim da conversa está mesmo visível. */
  onSeen?: () => void;
  unread: number;
  spaceId: string;
  resolveAvatar: (m: GoogleChatMessage) => string | undefined;
  isDarkMode: boolean;
  actions: MessageActions;
  showToast?: (msg: string) => void;
  emptyText: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const previous = useRef({ key: '', first: '', last: '', height: 0 });
  const [limit, setLimit] = useState(PAGE);
  const [newCount, setNewCount] = useState(0);
  const [away, setAway] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [highlight, setHighlight] = useState('');
  const [announcement, setAnnouncement] = useState('');

  const shown = useMemo(() => (messages.length > limit ? messages.slice(-limit) : messages), [messages, limit]);
  const lastIncoming = useMemo(() => [...messages].reverse().find((m) => !m.isFromMe)?.id || '', [messages]);

  const toBottom = (smooth = false) => {
    const el = containerRef.current;
    el?.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  };

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const prev = previous.current;
    const first = shown[0]?.id || '';
    const last = shown[shown.length - 1]?.id || '';
    if (prev.key !== listKey || !prev.last) {
      atBottomRef.current = true;
      setNewCount(0);
      setLimit(PAGE);
      setAway(false);
      toBottom();
    } else {
      if (first !== prev.first && !atBottomRef.current) el.scrollTop += el.scrollHeight - prev.height;
      if (last !== prev.last) {
        const from = shown.findIndex((m) => m.id === prev.last);
        const added = from >= 0 ? shown.slice(from + 1) : [];
        const incoming = added.filter((m) => !m.isFromMe);
        if (atBottomRef.current || added.some((m) => m.isFromMe)) toBottom();
        else if (incoming.length) setNewCount((n) => n + incoming.length);
        const latest = incoming[incoming.length - 1];
        if (latest) setAnnouncement(`Nova mensagem de ${latest.senderName}: ${latest.text.slice(0, 140)}`);
      }
    }
    previous.current = { key: listKey, first, last, height: el.scrollHeight };
  }, [listKey, shown]);

  useLayoutEffect(() => {
    if (pending.length && atBottomRef.current) toBottom();
  }, [pending.length]);

  // Imagens e prévias mudam a altura depois: quem está no fim continua no fim.
  useEffect(() => {
    if (!contentRef.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (atBottomRef.current) toBottom();
      if (containerRef.current) previous.current.height = containerRef.current.scrollHeight;
    });
    observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, []);

  const seenRef = useRef(onSeen);
  seenRef.current = onSeen;
  const bottomVisible = useRef(false);
  const checkSeen = () => {
    if (bottomVisible.current && document.visibilityState === 'visible' && document.hasFocus()) seenRef.current?.();
  };

  useEffect(() => {
    const target = bottomRef.current;
    if (!target) return;
    const observer = new IntersectionObserver(
      (entries) => {
        bottomVisible.current = entries[entries.length - 1].isIntersecting;
        checkSeen();
      },
      { root: containerRef.current },
    );
    observer.observe(target);
    document.addEventListener('visibilitychange', checkSeen);
    window.addEventListener('focus', checkSeen);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', checkSeen);
      window.removeEventListener('focus', checkSeen);
    };
  }, [listKey]);

  const seenEnabled = Boolean(onSeen);
  // `unread` entra porque a contagem pode chegar depois da própria mensagem.
  useEffect(checkSeen, [lastIncoming, seenEnabled, unread]);

  const hasTarget = Boolean(jump && messages.some((m) => m.id === jump.messageId));
  useEffect(() => {
    if (!jump) return;
    const index = messages.findIndex((m) => m.id === jump.messageId);
    if (index < 0) return;
    atBottomRef.current = false;
    setLimit((v) => Math.max(v, messages.length - index + 10));
    setHighlight(jump.messageId);
    const scroll = setTimeout(() => {
      containerRef.current
        ?.querySelector(`[data-message-id="${CSS.escape(jump.messageId)}"]`)
        ?.scrollIntoView({ block: 'center' });
    }, 150);
    const clear = setTimeout(() => setHighlight(''), 3000);
    return () => {
      clearTimeout(scroll);
      clearTimeout(clear);
    };
  }, [jump?.nonce, hasTarget]);

  const older = async () => {
    atBottomRef.current = false;
    setLimit((v) => v + PAGE);
    if (messages.length > shown.length) return;
    setLoadingOlder(true);
    try {
      await onLoadOlder();
    } finally {
      setLoadingOlder(false);
    }
  };

  return (
    <div className="relative flex-1 min-h-0">
      <div
        ref={containerRef}
        role="region"
        aria-label="Mensagens"
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
          atBottomRef.current = distance < 80;
          setAway(distance > 240);
          if (distance < 80) setNewCount(0);
        }}
        className={`h-full overflow-y-auto px-2 sm:px-3 py-2 ${focusRing}`}
      >
        <div ref={contentRef}>
          {(hasOlder || messages.length > shown.length) && (
            <div className="flex justify-center">
              <button type="button" onClick={() => void older()} disabled={loadingOlder} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-current/20 text-xs font-medium cursor-pointer disabled:opacity-50 ${focusRing}`}>
                {loadingOlder ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ChevronUp className="w-3.5 h-3.5" />}
                Mensagens anteriores
              </button>
            </div>
          )}
          {loading && messages.length === 0 && (
            <div className="flex justify-center py-10">
              <Loader2 className="w-5 h-5 animate-spin opacity-60" aria-label="Carregando mensagens" />
            </div>
          )}
          {!loading && messages.length === 0 && pending.length === 0 && (
            <p className="text-center text-sm opacity-70 py-10">{emptyText}</p>
          )}
          {shown.map((msg, i) => {
            const prev = shown[i - 1];
            const showDate = !prev || !isSameChatCalendarDay(prev.timestampMs, msg.timestampMs);
            return (
              <MessageItem
                key={msg.id}
                message={msg}
                showDate={showDate}
                grouped={!showDate && prev.senderName === msg.senderName && prev.isFromMe === msg.isFromMe && msg.timestampMs - prev.timestampMs < 300_000}
                replies={replyCounts.get(msg.id) || 0}
                inThread={inThread}
                highlighted={highlight === msg.id}
                avatar={resolveAvatar(msg)}
                isDarkMode={isDarkMode}
                actions={actions}
                showToast={showToast}
              />
            );
          })}
          {pending.map((item) => (
            <div key={item.id} className="flex justify-end mt-2 px-1">
              <div className="max-w-[85%] flex flex-col items-end gap-1">
                <div className={`rounded-2xl rounded-br-md px-3 py-2 text-sm whitespace-pre-wrap break-words ${item.status === 'failed' ? 'border border-rose-500 bg-rose-500/10' : 'bg-[#1a73e8] text-white opacity-70'}`}>
                  {item.text}
                  {item.fileNames.map((name, i) => (
                    <div key={`${name}_${i}`} className="flex items-center gap-1 text-xs">
                      <Paperclip className="w-3 h-3" />
                      {name}
                    </div>
                  ))}
                </div>
                {item.spaceId !== spaceId && <span className="text-[11px] opacity-80">como {item.spaceId.split('::')[0]}</span>}
                {item.status === 'sending' ? (
                  <span className="inline-flex items-center gap-1 text-[11px] opacity-80" role="status">
                    <Loader2 className="w-3 h-3 animate-spin" /> Enviando
                  </span>
                ) : (
                  <span role="alert" className="flex flex-wrap items-center justify-end gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1 text-rose-600">
                      <AlertTriangle className="w-3 h-3" /> {item.error}
                    </span>
                    {!item.lost && (
                      <button type="button" onClick={() => retryMessage(item)} className={`font-semibold underline cursor-pointer ${focusRing}`}>
                        Tentar de novo
                      </button>
                    )}
                    <button type="button" onClick={() => discardOutbox(item)} className={`underline cursor-pointer ${focusRing}`}>
                      Descartar
                    </button>
                  </span>
                )}
              </div>
            </div>
          ))}
          <div ref={bottomRef} className="h-px" />
        </div>
      </div>

      {(newCount > 0 || away) && (
        <button
          type="button"
          onClick={() => {
            setNewCount(0);
            toBottom(true);
          }}
          className={`absolute left-1/2 -translate-x-1/2 bottom-3 whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full shadow-lg text-xs font-semibold cursor-pointer ${focusRing} ${
            newCount > 0 ? 'bg-[#1a73e8] text-white' : isDarkMode ? 'bg-[#191f2a] border border-white/15 text-white' : 'bg-white border border-black/10'
          }`}
        >
          <ArrowDown className="w-3.5 h-3.5" />
          {newCount > 0 ? (newCount === 1 ? '1 nova mensagem' : `${newCount} novas mensagens`) : 'Recentes'}
        </button>
      )}
      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </div>
  );
}
