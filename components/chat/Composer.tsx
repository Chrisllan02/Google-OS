import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign, Bold, Code2, Eye, HardDrive, Italic, Link2, List, ListOrdered, Paperclip, Quote,
  RemoveFormatting, Send, Smile, SquareCode, Strikethrough, Video, X,
} from 'lucide-react';
import { bridge, type ChatSpace, type ChatSpaceMember } from '../../utils/GASBridge';
import {
  applyCodeBlock, applyInlineWrap, applyLinePrefix, CHAT_REACTION_GIFS, clearChatFormatting,
  insertFormattedLink, insertTextAtCursor, resolveDirectGifOrImageUrl, type ChatFormatSelectionResult,
} from '../../utils/chatFormat';
import ChatFormattedMessageBody, { useCopyCode } from './MessageBody';
import { chatTheme, focusRing, IconButton } from './shared';
import { addDraftFiles, getDraft, getDraftFiles, sendMessage, setDraft, setDraftFiles, useDraft, useDraftFiles } from './store';

const EMOJIS = [
  '👍', '✅', '🙏', '🚀', '👏', '🎉',
  '❤️', '🔥', '👀', '💡', '⚡', '🎯',
  '😊', '😅', '🤝', '📌', '🗓️', '📎',
  '📊', '🛠️', '⚠️', '🕒', '✨', '👌',
];

type Popover = 'emoji' | 'gif' | 'link' | 'mention' | null;
type Marker = Parameters<typeof applyInlineWrap>[3];

export interface Identity {
  accountId: string;
  accountEmail: string;
  accountColor: string;
  spaceId: string;
}

function FilePreview({ file, onRemove }: { file: File; onRemove: () => void }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!file.type.startsWith('image/')) return;
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return (
    <div className="flex items-center gap-2 max-w-full pl-1.5 pr-1 py-1 rounded-xl border border-current/20 text-xs">
      {url ? (
        <img src={url} alt="" className="w-9 h-9 rounded-lg object-cover" />
      ) : (
        <Paperclip className="w-4 h-4 shrink-0" aria-hidden="true" />
      )}
      <span className="truncate max-w-[140px]">{file.name}</span>
      <span className="opacity-70 tabular-nums shrink-0">
        {file.size >= 1048576 ? `${(file.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(file.size / 1024))} KB`}
      </span>
      <IconButton label={`Remover ${file.name}`} onClick={onRemove}>
        <X className="w-3.5 h-3.5" />
      </IconButton>
    </div>
  );
}

export default function Composer({
  space,
  draftKey,
  conversationId,
  threadName,
  identities,
  onSwitchIdentity,
  loadMembers,
  isDarkMode,
  showToast,
  autoFocus,
}: {
  space: ChatSpace;
  draftKey: string;
  conversationId: string;
  threadName?: string;
  identities: Identity[];
  onSwitchIdentity: (spaceId: string) => void;
  loadMembers: () => Promise<ChatSpaceMember[]>;
  isDarkMode: boolean;
  showToast?: (msg: string) => void;
  autoFocus?: boolean;
}) {
  const t = chatTheme(isDarkMode);
  const text = useDraft(draftKey);
  const code = useCopyCode(showToast);
  const files = useDraftFiles(draftKey);
  const [popover, setPopover] = useState<Popover>(null);
  const [showToolbar, setShowToolbar] = useState(false);
  const [preview, setPreview] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [query, setQuery] = useState('');
  const [gifCategory, setGifCategory] = useState('Todas');
  const [members, setMembers] = useState<ChatSpaceMember[]>([]);
  const [busy, setBusy] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    setPopover(null);
    setPreview(false);
  }, [draftKey]);

  useEffect(() => {
    if (autoFocus) textareaRef.current?.focus();
  }, [autoFocus, draftKey]);

  useEffect(() => {
    if (!popover) return;
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setPopover(null);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [popover]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(180, Math.max(44, el.scrollHeight))}px`;
  }, [text, preview]);

  const format = useCallback(
    (fn: (value: string, start: number, end: number) => ChatFormatSelectionResult | null) => {
      const el = textareaRef.current;
      const current = getDraft(draftKey);
      const res = fn(current, el?.selectionStart ?? current.length, el?.selectionEnd ?? current.length);
      if (!res) return false;
      setDraft(draftKey, res.text, space.accountId);
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
        textareaRef.current?.setSelectionRange(res.selectionStart, res.selectionEnd);
      });
      return true;
    },
    [draftKey, space.accountId],
  );

  const wrap = (marker: Marker, placeholder: string) => format((v, s, e) => applyInlineWrap(v, s, e, marker, placeholder));
  const prefix = (mode: Parameters<typeof applyLinePrefix>[3]) => format((v, s, e) => applyLinePrefix(v, s, e, mode));
  const insert = (snippet: string) => format((v, s, e) => insertTextAtCursor(v, s, e, snippet));
  const insertOnOwnLine = (snippet: string) =>
    format((v, s, e) => insertTextAtCursor(v, s, e, v && s > 0 && v[s - 1] !== '\n' ? `\n${snippet}` : snippet));

  const toggle = (next: Exclude<Popover, null>) => {
    setPopover((cur) => (cur === next ? null : next));
    setQuery('');
    setFieldError('');
  };

  const submit = () => {
    // Lê e limpa o rascunho na hora: um segundo Enter não encontra nada para enviar.
    const value = getDraft(draftKey);
    const attached = getDraftFiles(draftKey);
    if (!value.trim() && attached.length === 0) return;
    setDraft(draftKey, '', space.accountId);
    setDraftFiles(draftKey, []);
    setPopover(null);
    setPreview(false);
    void sendMessage({ key: conversationId, spaceId: space.id, text: value.trim(), files: attached, threadName });
  };

  const sendUrl = (url: string) => {
    setPopover(null);
    void sendMessage({ key: conversationId, spaceId: space.id, text: url, files: [], threadName });
  };

  const attach = (list: File[]) => {
    const error = addDraftFiles(draftKey, list);
    if (error) showToast?.(error);
  };

  const runExclusive = async (fn: () => Promise<void>, fallback: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : fallback);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const insertDriveLink = () =>
    runExclusive(async () => {
      const picked = await bridge.openDrivePicker({
        accountId: space.accountId,
        multiSelect: true,
        title: 'Anexar link do Google Drive no Chat',
      });
      if (picked.requiresAuth) {
        showToast?.('Reconecte a conta Google para abrir o Drive.');
        return;
      }
      if (picked.cancelled || picked.pickedItems.length === 0) return;
      insertOnOwnLine(
        picked.pickedItems
          .map((i) => `<${i.webViewLink || i.url || `https://drive.google.com/file/d/${encodeURIComponent(i.id)}/view`}|${i.name}>`)
          .join('\n'),
      );
    }, 'Não foi possível abrir o Drive.');

  const insertMeet = () =>
    runExclusive(async () => {
      const room = await bridge.createRealMeetSpace({ accountId: space.accountId });
      if (!room?.meetingUri) {
        showToast?.('Nenhuma sala criada. Confirme a criação ou reconecte a conta.');
        return;
      }
      void navigator.clipboard?.writeText(room.meetingUri).catch(() => {});
      insertOnOwnLine(`Reunião Google Meet: <${room.meetingUri}|Entrar na chamada>`);
      showToast?.('Link do Meet inserido. Envie para compartilhar.');
    }, 'Não foi possível criar a sala do Meet.');

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.ctrlKey || e.metaKey) {
      const key = e.key.toLowerCase();
      const marks: Record<string, [Marker, string]> = { b: ['*', 'negrito'], i: ['_', 'itálico'], e: ['`', 'código'] };
      if (e.shiftKey) marks.x = ['~', 'tachado'];
      if (marks[key]) {
        e.preventDefault();
        wrap(...marks[key]);
        return;
      }
      if (key === 'k') {
        e.preventDefault();
        setShowToolbar(true);
        toggle('link');
        return;
      }
      if (e.shiftKey && (e.code === 'Digit8' || e.code === 'Digit7')) {
        e.preventDefault();
        prefix(e.code === 'Digit8' ? 'bullet' : 'ordered');
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const gifs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CHAT_REACTION_GIFS.filter(
      (g) => (gifCategory === 'Todas' || g.category === gifCategory) && (!q || `${g.title} ${g.tags}`.toLowerCase().includes(q)),
    );
  }, [query, gifCategory]);

  const mentions = useMemo(() => {
    const items = [{ label: 'Todos do espaço', handle: '@todos' }];
    for (const m of members) {
      const name = (m.displayName || '').split('·')[0].trim();
      if (name && !name.toLowerCase().startsWith('você')) items.push({ label: name, handle: `@${name.replace(/\s+/g, '.')}` });
    }
    const q = query.trim().toLowerCase();
    return q ? items.filter((i) => `${i.label} ${i.handle}`.toLowerCase().includes(q)) : items;
  }, [members, query]);

  const tools: Array<[string, string, React.ElementType, () => void]> = [
    ['chat-fmt-bold', 'Negrito', Bold, () => wrap('*', 'negrito')],
    ['chat-fmt-italic', 'Itálico', Italic, () => wrap('_', 'itálico')],
    ['chat-fmt-strike', 'Tachado', Strikethrough, () => wrap('~', 'tachado')],
    ['chat-fmt-code', 'Código em linha', Code2, () => wrap('`', 'código')],
    ['chat-fmt-codeblock', 'Bloco de código', SquareCode, () => format((v, s, e) => applyCodeBlock(v, s, e, 'código'))],
    ['chat-fmt-bullet', 'Lista com marcadores', List, () => prefix('bullet')],
    ['chat-fmt-ordered', 'Lista numerada', ListOrdered, () => prefix('ordered')],
    ['chat-fmt-quote', 'Citação', Quote, () => prefix('quote')],
    ['chat-fmt-clear', 'Limpar formatação', RemoveFormatting, () => format((v, s, e) => clearChatFormatting(v, s, e))],
  ];

  const popClass = `absolute left-0 bottom-full mb-2 z-30 rounded-2xl border shadow-2xl p-2.5 space-y-2 max-w-full ${t.pop}`;
  const input = `w-full px-3 py-1.5 rounded-xl border text-xs outline-none ${t.field}`;
  const canSend = Boolean(text.trim()) || files.length > 0;

  return (
    <div className={`px-2 sm:px-3 py-2 border-t shrink-0 space-y-1.5 ${t.border} ${t.panel}`}>
      <div className="flex items-center gap-1.5 text-[11px] min-w-0">
        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: space.accountColor }} aria-hidden="true" />
        {identities.length > 1 ? (
          <label className="flex items-center gap-1.5 min-w-0">
            <span className={`shrink-0 ${t.muted}`}>Enviar como</span>
            <select
              value={space.id}
              onChange={(e) => onSwitchIdentity(e.target.value)}
              className={`min-w-0 max-w-full rounded-lg border px-1.5 py-0.5 text-[11px] ${t.field}`}
            >
              {identities.map((i) => (
                <option key={i.spaceId} value={i.spaceId} className="text-black">
                  {i.accountEmail}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="truncate">
            <span className={t.muted}>Enviando como </span>
            {space.accountEmail}
          </span>
        )}
      </div>

      <div
        ref={boxRef}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && popover) {
            setPopover(null);
            textareaRef.current?.focus();
          }
        }}
        className={`relative rounded-2xl border focus-within:border-[#1a73e8] focus-within:ring-2 focus-within:ring-[#1a73e8]/25 ${
          isDarkMode ? 'bg-[#1b2230] border-white/15' : 'bg-[#f8f9fb] border-black/15'
        }`}
      >
        {showToolbar && (
          <div data-testid="chat-formatting-toolbar" className={`flex flex-wrap items-center gap-0.5 px-2 py-1 border-b ${t.border}`}>
            {tools.map(([testId, label, Icon, run]) => (
              <IconButton key={testId} data-testid={testId} label={label} onClick={run}>
                <Icon className="w-3.5 h-3.5" />
              </IconButton>
            ))}
            <IconButton data-testid="chat-fmt-link" label="Inserir link" active={popover === 'link'} onClick={() => toggle('link')}>
              <Link2 className="w-3.5 h-3.5" />
            </IconButton>
            <IconButton data-testid="chat-preview-toggle" label="Pré-visualizar mensagem" active={preview} onClick={() => setPreview((v) => !v)} className="ml-auto">
              <Eye className="w-3.5 h-3.5" />
            </IconButton>
          </div>
        )}

        {files.length > 0 && (
          <div className="flex flex-wrap gap-1.5 p-2 max-h-32 overflow-y-auto">
            {files.map((file, idx) => (
              <FilePreview
                key={`${file.name}_${file.size}_${file.lastModified}_${idx}`}
                file={file}
                onRemove={() => setDraftFiles(draftKey, files.filter((_, i) => i !== idx))}
              />
            ))}
          </div>
        )}

        {preview ? (
          <div className="px-3.5 py-2.5 min-h-[44px] max-h-[180px] overflow-y-auto">
            {text.trim() ? (
              <ChatFormattedMessageBody text={text} messageId="draft_preview" isFromMe={false} isDarkMode={isDarkMode} {...code} />
            ) : (
              <p className={`text-sm ${t.muted}`}>Nada para pré-visualizar.</p>
            )}
          </div>
        ) : (
          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            onChange={(e) => setDraft(draftKey, e.target.value, space.accountId)}
            onKeyDown={onKeyDown}
            onPaste={(e) => {
              const pasted = Array.from(e.clipboardData.files) as File[];
              if (pasted.length) {
                e.preventDefault();
                attach(pasted);
              }
            }}
            placeholder={threadName ? 'Responder no tópico...' : `Mensagem em ${space.displayName}...`}
            aria-label={`Escrever mensagem em ${space.displayName} como ${space.accountEmail}`}
            data-testid="chat-message-input"
            className="w-full px-3.5 pt-2.5 pb-1 min-h-[44px] max-h-[180px] text-sm leading-relaxed bg-transparent border-0 outline-none !shadow-none resize-none"
          />
        )}

        <div className="flex items-center justify-between gap-1 px-1.5 pb-1.5">
          <div className="flex flex-wrap items-center gap-0.5 min-w-0">
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                attach(Array.from(e.target.files || []) as File[]);
                e.target.value = '';
              }}
            />
            <IconButton label="Anexar arquivo" onClick={() => fileRef.current?.click()}>
              <Paperclip className="w-4 h-4" />
            </IconButton>
            <IconButton data-testid="chat-format-toggle" label="Barra de formatação" active={showToolbar} onClick={() => { setShowToolbar((v) => !v); setPreview(false); }}>
              <span className="text-xs font-semibold">Aa</span>
            </IconButton>
            <IconButton label="Inserir emoji" active={popover === 'emoji'} onClick={() => toggle('emoji')}>
              <Smile className="w-4 h-4" />
            </IconButton>
            <IconButton data-testid="chat-gif-toggle" label="Enviar GIF" active={popover === 'gif'} onClick={() => toggle('gif')}>
              <span className="text-[11px] font-bold">GIF</span>
            </IconButton>
            <IconButton
              data-testid="chat-fmt-mention"
              label="Mencionar pessoa"
              active={popover === 'mention'}
              onClick={() => {
                toggle('mention');
                void loadMembers().then(setMembers);
              }}
            >
              <AtSign className="w-4 h-4" />
            </IconButton>
            <IconButton label="Inserir do Google Drive" disabled={busy} onClick={() => void insertDriveLink()}>
              <HardDrive className="w-4 h-4" />
            </IconButton>
            <IconButton label="Inserir link do Google Meet" disabled={busy} onClick={() => void insertMeet()}>
              <Video className="w-4 h-4" />
            </IconButton>
          </div>
          <button
            type="button"
            onClick={submit}
            disabled={!canSend}
            aria-label={`Enviar mensagem como ${space.accountEmail}`}
            title={`Enviar como ${space.accountEmail}`}
            data-testid="chat-send-button"
            className={`w-9 h-9 rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40 ${focusRing}`}
          >
            <Send className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {popover === 'emoji' && (
          <div data-testid="chat-emoji-picker" className={`${popClass} w-60`}>
            <div className="grid grid-cols-6 gap-1">
              {EMOJIS.map((emo) => (
                <button
                  key={emo}
                  type="button"
                  onClick={() => {
                    insert(`${emo} `);
                    setPopover(null);
                  }}
                  className={`w-8 h-8 rounded-lg hover:bg-blue-500/15 text-base cursor-pointer ${focusRing}`}
                >
                  {emo}
                </button>
              ))}
            </div>
          </div>
        )}

        {popover === 'mention' && (
          <div data-testid="chat-mention-popover" className={`${popClass} w-64`}>
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filtrar participante..." aria-label="Filtrar participante" className={input} />
            <div className="max-h-44 overflow-y-auto">
              {mentions.map((m) => (
                <button
                  key={m.handle}
                  type="button"
                  onClick={() => {
                    insert(`${m.handle} `);
                    setPopover(null);
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs flex justify-between gap-2 cursor-pointer ${t.hover}`}
                >
                  <span className="font-medium truncate">{m.label}</span>
                  <span className={`text-[10px] shrink-0 ${t.muted}`}>{m.handle}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {popover === 'link' && (
          <form
            data-testid="chat-link-popover"
            className={`${popClass} w-72`}
            onSubmit={(e) => {
              e.preventDefault();
              if (!format((v, s, end) => insertFormattedLink(v, s, end, linkUrl, linkLabel))) {
                setFieldError('Informe uma URL válida (https://...).');
                return;
              }
              setLinkUrl('');
              setLinkLabel('');
              setPopover(null);
            }}
          >
            <input value={linkLabel} onChange={(e) => setLinkLabel(e.target.value)} placeholder="Texto de exibição (opcional)" aria-label="Texto do link" className={input} />
            <input autoFocus value={linkUrl} onChange={(e) => { setLinkUrl(e.target.value); setFieldError(''); }} placeholder="https://exemplo.com" aria-label="URL do link" className={input} />
            {fieldError && <p role="alert" className="text-[11px] text-rose-500">{fieldError}</p>}
            <button type="submit" data-testid="chat-link-apply" className="ml-auto block px-3 py-1 rounded-full bg-[#1a73e8] text-white text-xs font-semibold cursor-pointer">
              Inserir
            </button>
          </form>
        )}

        {popover === 'gif' && (
          <div data-testid="chat-gif-picker" className={`${popClass} w-80`}>
            <input autoFocus value={query} onChange={(e) => { setQuery(e.target.value); setFieldError(''); }} placeholder="Buscar GIF ou colar o link..." aria-label="Buscar GIF ou colar link" className={input} />
            <div className="flex flex-wrap gap-1">
              {['Todas', 'Aprovado', 'Festa', 'Obrigado', 'Rindo', 'Foco'].map((cat) => (
                <button key={cat} type="button" aria-pressed={gifCategory === cat} onClick={() => setGifCategory(cat)} className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium cursor-pointer ${gifCategory === cat ? 'bg-[#1a73e8] text-white' : 'bg-current/10'}`}>
                  {cat}
                </button>
              ))}
            </div>
            {/^https?:\/\//i.test(query.trim()) ? (
              <button
                type="button"
                onClick={() => {
                  const resolved = resolveDirectGifOrImageUrl(query.trim());
                  if (resolved) sendUrl(resolved.url);
                  else setFieldError('Link de GIF inválido.');
                }}
                className="px-3 py-1.5 rounded-full bg-[#1a73e8] text-white text-[11px] font-semibold cursor-pointer"
              >
                Enviar GIF deste link
              </button>
            ) : (
              <div className="grid grid-cols-3 gap-1.5 max-h-48 overflow-y-auto">
                {gifs.map((gif) => (
                  <button key={gif.id} type="button" data-testid={`chat-gif-item-${gif.id}`} onClick={() => sendUrl(gif.url)} title={`Enviar ${gif.title}`} className={`aspect-square rounded-xl overflow-hidden bg-black/5 cursor-pointer ${focusRing}`}>
                    <img src={gif.url} alt={gif.title} loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
            {fieldError && <p role="alert" className="text-[11px] text-rose-500">{fieldError}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
