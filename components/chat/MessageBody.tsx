import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import type { GoogleChatMessage } from '../../utils/GASBridge';
import {
  extractChatRichPreviews,
  parseChatMessageBlocks,
  type ChatInlineToken,
} from '../../utils/chatFormat';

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

/** Copia o bloco de código e mostra "Copiado" por um instante. */
export function useCopyCode(showToast?: (msg: string) => void) {
  const [copiedCodeKey, setKey] = useState<string | null>(null);
  useEffect(() => {
    if (!copiedCodeKey) return;
    const timer = setTimeout(() => setKey(null), 2000);
    return () => clearTimeout(timer);
  }, [copiedCodeKey]);
  const onCopyCode = (key: string, code: string) =>
    void navigator.clipboard?.writeText(code).then(
      () => setKey(key),
      () => showToast?.('Não foi possível copiar.'),
    );
  return { copiedCodeKey, onCopyCode };
}

export default function ChatFormattedMessageBody({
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
