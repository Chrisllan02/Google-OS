import React from 'react';
import { BellOff, Columns2, Hash, MailOpen, Pin } from 'lucide-react';
import { formatChatTimeShort } from '../../utils/chatLogic';
import { stripChatMarkupForPreview } from '../../utils/chatFormat';
import { formatShortAccountTag } from '../../utils/accountsStore';
import ChatAvatar from './ChatAvatar';
import type { Conversation } from './model';
import { chatTheme, focusRing, IconButton } from './shared';

export interface RowHandlers {
  open: (spaceId: string, aside?: boolean) => void;
  togglePin: (spaceId: string) => void;
  toggleUnread: (spaceId: string) => void;
}

interface RowProps {
  conversation: Conversation;
  active: boolean;
  canOpenAside: boolean;
  avatar?: string;
  unsent: boolean;
  handlers: RowHandlers;
  isDarkMode: boolean;
}

function ConversationRow({ conversation: c, active, canOpenAside, avatar, unsent, handlers, isDarkMode }: RowProps) {
  const t = chatTheme(isDarkMode);
  const space = c.space;
  const color = space.accountColor;
  return (
    <li
      className={`group relative flex items-center rounded-2xl [content-visibility:auto] [contain-intrinsic-size:auto_76px] ${
        active ? (isDarkMode ? 'bg-white/10' : 'bg-[#e8f0fe]') : t.hover
      }`}
    >
      <button
        type="button"
        aria-current={active ? 'true' : undefined}
        onClick={(e) => handlers.open(space.id, e.ctrlKey || e.metaKey)}
        className={`flex-1 min-w-0 text-left flex items-center gap-3 px-2.5 py-2 rounded-2xl cursor-pointer ${focusRing}`}
      >
        {space.spaceType === 'DIRECT_MESSAGE' ? (
          <ChatAvatar src={avatar} name={space.displayName} color={color} sizeClass="w-10 h-10 text-sm" />
        ) : (
          <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: `${color}26` }} aria-hidden="true">
            <Hash className="w-4 h-4" />
          </div>
        )}
        <span className="min-w-0 flex-1 block">
          <span className="flex items-center gap-1">
            <span className={`text-[13px] truncate ${c.unread ? 'font-bold' : 'font-semibold'}`}>{space.displayName}</span>
            {c.pinned && <Pin className="w-3 h-3 shrink-0 opacity-70" aria-label="Fixada" />}
            {c.muted && <BellOff className="w-3 h-3 shrink-0 opacity-60" aria-label="Silenciada" />}
            <span className={`ml-auto text-[11px] tabular-nums shrink-0 ${t.muted}`}>{formatChatTimeShort(c.lastTime)}</span>
          </span>
          <span className="flex items-center gap-2">
            <span className={`text-xs truncate flex-1 ${c.unread ? 'font-medium' : t.muted}`}>
              {unsent && <strong className="text-rose-600">Não enviada. </strong>}
              {space.lastMessageSender ? `${space.lastMessageSender}: ` : ''}
              {stripChatMarkupForPreview(space.lastMessageText) || 'Sem mensagens recentes'}
            </span>
            {c.unread > 0 && (
              <span
                className="min-w-[20px] h-5 px-1.5 flex items-center justify-center text-[10px] font-bold rounded-full text-white shrink-0 [text-shadow:0_1px_1px_rgba(0,0,0,.5)]"
                style={{ backgroundColor: c.muted ? '#5f6368' : color }}
                aria-label={`${c.unread} ${c.unread === 1 ? 'mensagem não lida' : 'mensagens não lidas'}`}
              >
                {c.unread}
              </span>
            )}
          </span>
          <span className={`flex items-center gap-2 mt-0.5 text-[10px] ${t.muted}`}>
            {c.instances.map((i) => (
              <span key={i.id} title={i.accountEmail} className="inline-flex items-center gap-1 min-w-0">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: i.accountColor }} aria-hidden="true" />
                <span className="truncate">{formatShortAccountTag(i.accountEmail)}</span>
              </span>
            ))}
          </span>
        </span>
      </button>
      <div className={`absolute right-1 bottom-0.5 flex rounded-full opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto ${t.panel}`}>
        {canOpenAside && (
          <IconButton label={`Abrir ${space.displayName} ao lado`} onClick={() => handlers.open(space.id, true)}>
            <Columns2 className="w-3.5 h-3.5" />
          </IconButton>
        )}
        <IconButton label={c.pinned ? 'Desafixar conversa' : 'Fixar no topo'} onClick={() => handlers.togglePin(space.id)}>
          <Pin className="w-3.5 h-3.5" />
        </IconButton>
        <IconButton label={c.unread ? 'Marcar como lida' : 'Marcar como não lida'} onClick={() => handlers.toggleUnread(space.id)}>
          <MailOpen className="w-3.5 h-3.5" />
        </IconButton>
      </div>
    </li>
  );
}

export default React.memo(
  ConversationRow,
  (a, b) =>
    a.active === b.active &&
    a.canOpenAside === b.canOpenAside &&
    a.avatar === b.avatar &&
    a.unsent === b.unsent &&
    a.handlers === b.handlers &&
    a.isDarkMode === b.isDarkMode &&
    a.conversation.space === b.conversation.space &&
    a.conversation.unread === b.conversation.unread &&
    a.conversation.pinned === b.conversation.pinned &&
    a.conversation.muted === b.conversation.muted &&
    a.conversation.lastTime === b.conversation.lastTime &&
    a.conversation.instances.length === b.conversation.instances.length,
);
