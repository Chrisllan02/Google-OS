import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, BellOff, Hash, Loader2, MailOpen, Pin, Search, UserPlus, Users, Video, X,
} from 'lucide-react';
import { bridge, type ChatSpace, type ChatSpaceMember, type GoogleChatMessage } from '../../utils/GASBridge';
import { insertTextAtCursor, stripChatMarkupForPreview } from '../../utils/chatFormat';
import { filterChatMessagesByQuery } from '../../utils/chatLogic';
import ChatAvatar from './ChatAvatar';
import Composer, { type Identity } from './Composer';
import MessageList, { type JumpTarget } from './MessageList';
import type { MessageActions } from './MessageItem';
import { conversationKey } from './model';
import { chatTheme, IconButton } from './shared';
import { addDraftFiles, draftKeyFor, getDraft, setDraft, useOutbox } from './store';

export interface PaneHandlers {
  messagesChanged: (spaceId: string, messages: GoogleChatMessage[], spaces?: ChatSpace[]) => void;
  seen: (spaceId: string) => void;
  toggleUnread: (spaceId: string) => void;
  togglePin: (spaceId: string) => void;
  toggleMute: (spaceId: string) => void;
  switchSpace: (from: string, to: string) => void;
  close: (spaceId: string) => void;
  addPeople: (spaceId: string) => void;
  forward: (message: GoogleChatMessage) => void;
  toTask: (message: GoogleChatMessage) => void;
  copyLink: (spaceId: string, message: GoogleChatMessage) => void;
}

function identitiesFor(spaceId: string): Identity[] {
  try {
    return bridge.getSpaceIdentities(spaceId);
  } catch {
    return [];
  }
}

function ConversationPane({
  space,
  messages,
  jump,
  engaged,
  focused,
  unread,
  pinned,
  muted,
  canClose,
  avatar,
  resolveAvatar,
  handlers,
  isDarkMode,
  showToast,
}: {
  space: ChatSpace;
  messages: GoogleChatMessage[];
  jump?: JumpTarget | null;
  /** A pessoa escolheu ou tocou nesta conversa (só então ela é marcada como lida). */
  engaged: boolean;
  focused: boolean;
  /** Não lidas nas contas que esta tela marcaria como lidas. */
  unread: number;
  pinned: boolean;
  muted: boolean;
  canClose: boolean;
  avatar?: string;
  resolveAvatar: (m: GoogleChatMessage) => string | undefined;
  handlers: PaneHandlers;
  isDarkMode: boolean;
  showToast?: (msg: string) => void;
}) {
  const t = chatTheme(isDarkMode);
  const key = conversationKey(space);
  const [thread, setThread] = useState('');
  const [loading, setLoading] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [search, setSearch] = useState<string | null>(null);
  const [members, setMembers] = useState<ChatSpaceMember[] | null>(null);
  const [showMembers, setShowMembers] = useState(false);
  const [dragging, setDragging] = useState(false);
  const membersRef = useRef<{ spaceId: string; list: ChatSpaceMember[] } | null>(null);
  const meetRef = useRef(false);
  const allOutbox = useOutbox();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setThread('');
    setSearch(null);
    setShowMembers(false);
    setMembers(null);
    bridge
      .getChatMessages(space.id)
      .then((list) => {
        if (cancelled) return;
        handlers.messagesChanged(space.id, list);
        setHasOlder(bridge.hasOlderChatMessages(space.id));
      })
      .catch((err) => !cancelled && showToast?.(err instanceof Error ? err.message : 'Não foi possível carregar a conversa.'))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [space.id]);

  useEffect(() => {
    if (jump) {
      setThread('');
      setSearch(null);
    }
  }, [jump?.nonce]);

  const loadMembers = useCallback(async () => {
    if (membersRef.current?.spaceId === space.id) {
      setMembers(membersRef.current.list);
      return membersRef.current.list;
    }
    const list = await bridge.getChatSpaceMembers(space.id);
    // Lista vazia pode ser falha: não guarda, para tentar de novo na próxima vez.
    membersRef.current = list.length ? { spaceId: space.id, list } : null;
    setMembers(list);
    return list;
  }, [space.id]);

  const loadOlder = useCallback(async () => {
    try {
      const res = await bridge.loadOlderChatMessages(space.id);
      handlers.messagesChanged(space.id, res.messages);
      setHasOlder(res.hasMore);
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Não foi possível carregar mensagens antigas.');
    }
  }, [space.id, handlers, showToast]);

  const draftKey = draftKeyFor(key, thread || undefined);

  const actions = useMemo<MessageActions>(() => {
    const fail = (err: unknown, fallback: string) => showToast?.(err instanceof Error ? err.message : fallback);
    return {
      react: (msg, emoji) => {
        bridge.toggleChatReaction(space.id, msg.id, emoji).then(
          (list) => handlers.messagesChanged(space.id, list),
          (err) => fail(err, 'Não foi possível reagir.'),
        );
      },
      edit: async (msg, text) => {
        try {
          const res = await bridge.editChatMessage(space.id, msg.id, text);
          if (!res.success) return false;
          handlers.messagesChanged(space.id, res.messages, res.spaces);
          showToast?.('Mensagem editada.');
          return true;
        } catch (err) {
          fail(err, 'Não foi possível editar.');
          return false;
        }
      },
      remove: (msg) => {
        bridge.deleteChatMessage(space.id, msg.id).then(
          (res) => {
            if (!res.success) return;
            handlers.messagesChanged(space.id, res.messages, res.spaces);
            showToast?.('Mensagem excluída.');
          },
          (err) => fail(err, 'Não foi possível excluir.'),
        );
      },
      copyText: (msg) => {
        navigator.clipboard?.writeText(msg.text).then(
          () => showToast?.('Texto copiado.'),
          () => showToast?.('Não foi possível copiar.'),
        );
      },
      copyLink: (msg) => handlers.copyLink(space.id, msg),
      quote: (msg) => {
        const quote = `> *${msg.senderName}*: ${stripChatMarkupForPreview(msg.text).slice(0, 140)}\n`;
        const current = getDraft(draftKey);
        setDraft(draftKey, insertTextAtCursor(current, current.length, current.length, quote).text, space.accountId);
      },
      openThread: setThread,
      forward: handlers.forward,
      toTask: handlers.toTask,
    };
  }, [space.id, draftKey, handlers, showToast]);

  const { listed, replyCounts } = useMemo(() => {
    const roots = new Map<string, string>();
    const counts = new Map<string, number>();
    for (const m of messages) {
      if (!m.threadName) continue;
      const root = roots.get(m.threadName);
      if (root) counts.set(root, (counts.get(root) || 0) + 1);
      else roots.set(m.threadName, m.id);
    }
    const base = thread ? messages.filter((m) => m.threadName === thread) : messages;
    return { listed: search?.trim() ? filterChatMessagesByQuery(base, search) : base, replyCounts: counts };
  }, [messages, thread, search]);

  const pending = useMemo(
    // Uma falha enviada por outra conta continua à vista depois de trocar o "Enviar como".
    () => allOutbox.filter((o) => o.key === key && (!thread || o.threadName === thread)),
    [allOutbox, key, thread],
  );

  const startMeet = async () => {
    if (meetRef.current) return;
    meetRef.current = true;
    try {
      const room = await bridge.createRealMeetSpace({ accountId: space.accountId });
      if (!room?.meetingUri) {
        showToast?.('Nenhuma sala criada. Confirme a criação ou reconecte a conta.');
        return;
      }
      void navigator.clipboard?.writeText(room.meetingUri).catch(() => {});
      const current = getDraft(draftKey);
      setDraft(draftKey, `${current}${current && !current.endsWith('\n') ? '\n' : ''}Reunião Google Meet: <${room.meetingUri}|Entrar na chamada>`, space.accountId);
      showToast?.('Link do Meet inserido. Envie para compartilhar.');
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Não foi possível criar a sala do Meet.');
    } finally {
      meetRef.current = false;
    }
  };

  return (
    <section
      aria-label={`Conversa ${space.displayName} na conta ${space.accountEmail}`}
      className="relative flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDragging(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragging(false);
        const error = addDraftFiles(draftKey, Array.from(e.dataTransfer.files) as File[]);
        if (error) showToast?.(error);
      }}
    >
      <div className={`flex flex-wrap items-center gap-1 px-2 py-1.5 border-b shrink-0 ${t.border} ${t.panel}`} style={{ boxShadow: `inset 0 3px 0 ${space.accountColor}` }}>
        <IconButton label="Voltar para a lista de conversas" onClick={() => handlers.close(space.id)} className="md:!hidden">
          <ArrowLeft className="w-4 h-4" />
        </IconButton>
        {space.spaceType === 'DIRECT_MESSAGE' ? (
          <ChatAvatar src={avatar} name={space.displayName} color={space.accountColor} />
        ) : (
          <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: `${space.accountColor}26` }} aria-hidden="true">
            <Hash className="w-4 h-4" />
          </div>
        )}
        <div className="min-w-0 flex-1 basis-32 pl-1">
          <h2 className="text-sm font-semibold truncate">{space.displayName}</h2>
          <p className={`text-[11px] truncate ${t.muted}`}>
            {space.accountEmail}
            {space.memberCount ? ` · ${space.memberCount} ${space.memberCount === 1 ? 'participante' : 'participantes'}` : ''}
          </p>
        </div>
        <div className="flex items-center ml-auto">
          <IconButton data-testid="chat-thread-search-btn" label="Buscar nesta conversa" active={search !== null} onClick={() => setSearch((v) => (v === null ? '' : null))}>
            <Search className="w-3.5 h-3.5" />
          </IconButton>
          <IconButton label={pinned ? 'Desafixar conversa' : 'Fixar conversa'} active={pinned} onClick={() => handlers.togglePin(space.id)}>
            <Pin className="w-3.5 h-3.5" />
          </IconButton>
          <IconButton label={muted ? 'Ativar notificações' : 'Silenciar conversa'} active={muted} onClick={() => handlers.toggleMute(space.id)}>
            <BellOff className="w-3.5 h-3.5" />
          </IconButton>
          <IconButton data-testid="chat-toggle-unread-btn" label={unread > 0 ? 'Marcar como lida' : 'Marcar como não lida'} onClick={() => handlers.toggleUnread(space.id)}>
            <MailOpen className="w-3.5 h-3.5" />
          </IconButton>
          <IconButton data-testid="chat-start-meet-btn" label="Criar chamada do Google Meet" onClick={() => void startMeet()}>
            <Video className="w-3.5 h-3.5" />
          </IconButton>
          <IconButton
            label="Participantes"
            active={showMembers}
            onClick={() => {
              setShowMembers((v) => !v);
              void loadMembers();
            }}
          >
            <Users className="w-3.5 h-3.5" />
          </IconButton>
          {canClose && (
            <IconButton label={`Fechar ${space.displayName}`} onClick={() => handlers.close(space.id)} className="!hidden md:!flex">
              <X className="w-3.5 h-3.5" />
            </IconButton>
          )}
        </div>
      </div>

      {showMembers && (
        <div
          className={`absolute right-2 top-14 z-30 w-64 max-w-[calc(100%-1rem)] rounded-2xl border shadow-2xl p-2.5 space-y-1.5 ${t.pop}`}
          onKeyDown={(e) => e.key === 'Escape' && setShowMembers(false)}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold px-1">Participantes</span>
            <IconButton autoFocus label="Fechar participantes" onClick={() => setShowMembers(false)}>
              <X className="w-3.5 h-3.5" />
            </IconButton>
          </div>
          {members === null ? (
            <Loader2 className="w-4 h-4 animate-spin mx-auto opacity-60" />
          ) : members.length === 0 ? (
            <p className={`text-[11px] px-1 ${t.muted}`}>Nenhum participante listado.</p>
          ) : (
            <ul className="max-h-52 overflow-y-auto space-y-1">
              {members.map((m) => (
                <li key={m.id} className="flex items-center gap-2 px-1 text-xs">
                  <ChatAvatar src={resolveAvatar({ senderAvatar: m.avatar, senderName: m.displayName } as GoogleChatMessage)} name={m.displayName} color={space.accountColor} sizeClass="w-6 h-6 text-[10px]" />
                  <span className="truncate">{m.displayName}</span>
                </li>
              ))}
            </ul>
          )}
          {space.spaceType !== 'DIRECT_MESSAGE' && (
            <button
              type="button"
              onClick={() => {
                setShowMembers(false);
                membersRef.current = null;
                setMembers(null);
                handlers.addPeople(space.id);
              }}
              className={`w-full flex items-center justify-center gap-1.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${t.link} ${t.hover}`}
            >
              <UserPlus className="w-3.5 h-3.5" /> Adicionar pessoas
            </button>
          )}
        </div>
      )}

      {search !== null && (
        <div className={`flex items-center gap-2 px-3 py-1 border-b ${t.border}`}>
          <Search className={`w-3.5 h-3.5 ${t.muted}`} aria-hidden="true" />
          <input
            autoFocus
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setSearch(null)}
            placeholder="Filtrar mensagens desta conversa..."
            aria-label="Filtrar mensagens desta conversa"
            className="flex-1 min-w-0 bg-transparent text-xs outline-none py-1"
          />
          {search.trim() && <span className={`text-[11px] ${t.muted}`} role="status">{listed.length} resultado(s)</span>}
          <IconButton label="Fechar busca na conversa" onClick={() => setSearch(null)}>
            <X className="w-3.5 h-3.5" />
          </IconButton>
        </div>
      )}

      {thread && (
        <div className={`flex items-center gap-2 px-2 py-1 border-b text-xs font-semibold ${t.border}`}>
          <IconButton label="Voltar para a conversa" onClick={() => setThread('')}>
            <ArrowLeft className="w-3.5 h-3.5" />
          </IconButton>
          Tópico
        </div>
      )}

      <MessageList
        listKey={`${space.id}#${thread}`}
        messages={listed}
        pending={pending}
        replyCounts={replyCounts}
        inThread={Boolean(thread)}
        jump={jump}
        loading={loading}
        hasOlder={hasOlder && !thread && !search?.trim()}
        onLoadOlder={loadOlder}
        onSeen={engaged && focused && !thread && !search?.trim() ? () => handlers.seen(space.id) : undefined}
        unread={unread}
        spaceId={space.id}
        resolveAvatar={resolveAvatar}
        isDarkMode={isDarkMode}
        actions={actions}
        showToast={showToast}
        emptyText={search?.trim() ? 'Nada encontrado nesta conversa.' : 'Sem mensagens ainda.'}
      />

      <Composer
        space={space}
        draftKey={draftKey}
        conversationId={key}
        threadName={thread || undefined}
        identities={identitiesFor(space.id)}
        onSwitchIdentity={(to) => handlers.switchSpace(space.id, to)}
        loadMembers={loadMembers}
        isDarkMode={isDarkMode}
        showToast={showToast}
        autoFocus={Boolean(thread)}
      />

      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-40 rounded-2xl border-2 border-dashed border-[#1a73e8] bg-[#1a73e8]/15 flex items-center justify-center text-sm font-semibold">
          Solte para anexar em {space.displayName}
        </div>
      )}
    </section>
  );
}

export default React.memo(ConversationPane);
