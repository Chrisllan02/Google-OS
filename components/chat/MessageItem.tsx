import React, { useRef, useState } from 'react';
import {
  Bold, CalendarPlus, Code2, Copy, Italic, CornerDownRight, Forward, Link2, MessageSquare, Pencil, Quote, Smile, Trash2,
} from 'lucide-react';
import type { GoogleChatMessage } from '../../utils/GASBridge';
import { formatChatDateDivider, formatChatTimeShort } from '../../utils/chatLogic';
import ChatAvatar from './ChatAvatar';
import ChatFormattedMessageBody, { useCopyCode } from './MessageBody';
import { applyInlineWrap } from '../../utils/chatFormat';
import Attachment from './Attachment';
import { focusRing, IconButton } from './shared';

const REACTIONS = ['👍', '✅', '❤️', '🚀', '👀', '😄', '🎉', '🙏'];

export interface MessageActions {
  react: (message: GoogleChatMessage, emoji: string) => void;
  edit: (message: GoogleChatMessage, text: string) => Promise<boolean>;
  remove: (message: GoogleChatMessage) => void;
  copyText: (message: GoogleChatMessage) => void;
  copyLink: (message: GoogleChatMessage) => void;
  quote: (message: GoogleChatMessage) => void;
  openThread: (threadName: string) => void;
  forward: (message: GoogleChatMessage) => void;
  toTask: (message: GoogleChatMessage) => void;
}

function EditBox({ initial, onSave, onCancel }: { initial: string; onSave: (v: string) => Promise<boolean>; onCancel: () => void }) {
  const [value, setValue] = useState(initial);
  const [saving, setSaving] = useState(false);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const wrap = (marker: Parameters<typeof applyInlineWrap>[3], placeholder: string) => {
    const el = areaRef.current;
    setValue(applyInlineWrap(value, el?.selectionStart ?? value.length, el?.selectionEnd ?? value.length, marker, placeholder).text);
    el?.focus();
  };
  const save = async () => {
    if (!value.trim() || saving) return;
    setSaving(true);
    if (await onSave(value)) onCancel();
    else setSaving(false);
  };
  return (
    <div className="space-y-1.5 min-w-[200px] sm:min-w-[280px]">
      <div className="flex gap-1">
        <IconButton label="Negrito" onClick={() => wrap('*', 'negrito')}>
          <Bold className="w-3.5 h-3.5" />
        </IconButton>
        <IconButton label="Itálico" onClick={() => wrap('_', 'itálico')}>
          <Italic className="w-3.5 h-3.5" />
        </IconButton>
        <IconButton label="Código" onClick={() => wrap('`', 'código')}>
          <Code2 className="w-3.5 h-3.5" />
        </IconButton>
      </div>
      <textarea
        ref={areaRef}
        autoFocus
        rows={2}
        aria-label="Editar mensagem"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void save();
          } else if (e.key === 'Escape') onCancel();
        }}
        className="w-full px-3 py-2 rounded-xl bg-white text-[#1f1f1f] text-sm border border-black/15 resize-y min-h-[54px]"
      />
      <div className="flex justify-end gap-1.5 text-[11px] font-semibold">
        <button type="button" onClick={onCancel} className={`px-3 py-1 rounded-full bg-black/20 cursor-pointer ${focusRing}`}>
          Cancelar
        </button>
        <button type="button" onClick={() => void save()} disabled={saving} className={`px-3 py-1 rounded-full bg-white text-[#1a73e8] cursor-pointer disabled:opacity-50 ${focusRing}`}>
          Salvar
        </button>
      </div>
    </div>
  );
}

function MessageItem({
  message: msg,
  showDate,
  grouped,
  replies,
  inThread,
  highlighted,
  avatar,
  isDarkMode,
  actions,
  showToast,
}: {
  message: GoogleChatMessage;
  showDate: boolean;
  grouped: boolean;
  replies: number;
  inThread: boolean;
  highlighted: boolean;
  avatar?: string;
  isDarkMode: boolean;
  actions: MessageActions;
  showToast?: (msg: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [picker, setPicker] = useState(false);
  const [active, setActive] = useState(false);
  const mine = msg.isFromMe;
  const code = useCopyCode(showToast);
  const real = msg.id.startsWith('spaces/');

  return (
    <div data-message-id={msg.id} className="[content-visibility:auto] [contain-intrinsic-size:auto_64px]">
      {showDate && (
        <div className="flex justify-center my-3">
          <span className="px-3 py-0.5 rounded-full text-[11px] font-semibold bg-current/10">
            {formatChatDateDivider(msg.timestampMs)}
          </span>
        </div>
      )}
      <div
        className={`group flex items-end gap-2 rounded-xl px-1 ${mine ? 'justify-end' : ''} ${grouped ? 'mt-0.5' : 'mt-3'} ${
          highlighted ? 'ring-2 ring-[#1a73e8] bg-[#1a73e8]/10' : ''
        }`}
      >
        {grouped ? (
          <div className="w-8 shrink-0" aria-hidden="true" />
        ) : (
          <div data-testid={mine ? 'chat-own-avatar' : undefined}>
            <ChatAvatar
              src={avatar}
              name={mine ? msg.accountEmail : msg.senderName}
              initials={msg.senderInit}
              color={mine ? msg.accountColor : '#5f6368'}
            />
          </div>
        )}
        <div className={`flex flex-col min-w-0 max-w-[85%] ${mine ? 'items-end order-first' : 'items-start'}`}>
          {!grouped && !mine && <span className="text-[11px] font-semibold px-1 mb-0.5">{msg.senderName}</span>}
          <div
            onClick={(e) => {
              if (!(e.target as HTMLElement).closest('a,button,textarea')) setActive((v) => !v);
            }}
            className={`rounded-2xl px-3 py-2 max-w-full ${
              mine
                ? 'bg-[#1a73e8] text-white rounded-br-md'
                : isDarkMode
                  ? 'bg-[#1f2633] text-[#e8eaed] rounded-bl-md'
                  : 'bg-white border border-black/10 rounded-bl-md'
            }`}
          >
            {editing ? (
              <EditBox initial={msg.text} onSave={(v) => actions.edit(msg, v)} onCancel={() => setEditing(false)} />
            ) : (
              <ChatFormattedMessageBody
                text={msg.text}
                attachments={msg.gifUrls?.map((uri) => ({ name: 'GIF', contentType: 'image/gif', thumbnailUri: uri }))}
                messageId={msg.id}
                isFromMe={mine}
                isDarkMode={isDarkMode}
                {...code}
              />
            )}
            {msg.attachments && msg.attachments.length > 0 && (
              <div className="flex flex-col gap-1.5 mt-1.5">
                {msg.attachments.map((att, i) => (
                  <Attachment key={`${msg.id}_att_${i}`} message={msg} attachment={att} showToast={showToast} />
                ))}
              </div>
            )}
            <div className={`text-[10px] text-right tabular-nums mt-0.5 ${mine ? 'text-white/85' : 'opacity-70'}`}>
              {msg.edited ? '(editada) ' : ''}
              {formatChatTimeShort(msg.timestampMs)}
            </div>
          </div>

          {msg.reactions && msg.reactions.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1">
              {msg.reactions.map((r) => {
                const own = Boolean(msg.myReactions?.includes(r.emoji));
                return (
                  <button
                    key={r.emoji}
                    type="button"
                    aria-pressed={own}
                    aria-label={`Reação ${r.emoji}, ${r.count}`}
                    onClick={() => actions.react(msg, r.emoji)}
                    className={`px-2 py-0.5 min-h-[26px] rounded-full text-[11px] border cursor-pointer ${focusRing} ${
                      own ? 'border-[#1a73e8] bg-[#1a73e8]/15 font-semibold' : 'border-current/20'
                    }`}
                  >
                    {r.emoji} {r.count}
                  </button>
                );
              })}
            </div>
          )}

          {!inThread && replies > 0 && msg.threadName && (
            <button type="button" onClick={() => actions.openThread(msg.threadName!)} className={`mt-1 inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer ${isDarkMode ? 'text-[#8ab4f8]' : 'text-[#1967d2]'} ${focusRing}`}>
              <MessageSquare className="w-3 h-3" />
              {replies} {replies === 1 ? 'resposta' : 'respostas'}
            </button>
          )}

          {/* Visível ao passar o mouse, ao focar pelo teclado ou ao tocar no balão. */}
          <div
            className={`flex flex-wrap items-center gap-0.5 overflow-hidden focus-within:max-h-40 focus-within:opacity-100 group-hover:max-h-40 group-hover:opacity-100 ${
              active || picker ? 'max-h-40 opacity-100' : 'max-h-0 opacity-0'
            }`}
          >
            <IconButton label="Reagir" active={picker} onClick={() => setPicker((v) => !v)}>
              <Smile className="w-3.5 h-3.5" />
            </IconButton>
            {picker &&
              REACTIONS.map((emoji) => (
                <IconButton
                  key={emoji}
                  label={`Reagir com ${emoji}`}
                  onClick={() => {
                    setPicker(false);
                    actions.react(msg, emoji);
                  }}
                >
                  <span className="text-xs">{emoji}</span>
                </IconButton>
              ))}
            {msg.threadName && !inThread && (
              <IconButton label="Responder no tópico" onClick={() => actions.openThread(msg.threadName!)}>
                <CornerDownRight className="w-3.5 h-3.5" />
              </IconButton>
            )}
            <IconButton label="Citar" onClick={() => actions.quote(msg)}>
              <Quote className="w-3.5 h-3.5" />
            </IconButton>
            <IconButton label="Copiar texto" onClick={() => actions.copyText(msg)}>
              <Copy className="w-3.5 h-3.5" />
            </IconButton>
            {real && (
              <IconButton label="Copiar link da mensagem" onClick={() => actions.copyLink(msg)}>
                <Link2 className="w-3.5 h-3.5" />
              </IconButton>
            )}
            <IconButton label="Encaminhar" onClick={() => actions.forward(msg)}>
              <Forward className="w-3.5 h-3.5" />
            </IconButton>
            <IconButton label="Criar tarefa ou evento" onClick={() => actions.toTask(msg)}>
              <CalendarPlus className="w-3.5 h-3.5" />
            </IconButton>
            {mine && (
              <>
                <IconButton label="Editar mensagem" onClick={() => setEditing(true)}>
                  <Pencil className="w-3.5 h-3.5" />
                </IconButton>
                <IconButton label="Excluir mensagem" onClick={() => actions.remove(msg)}>
                  <Trash2 className="w-3.5 h-3.5" />
                </IconButton>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default React.memo(MessageItem);
