export type ChatInlineMarker = '*' | '_' | '~' | '`';
export type ChatLinePrefixMode = 'bullet' | 'ordered' | 'quote';

export interface ChatFormatSelectionResult {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

export type ChatInlineToken =
  | { type: 'text'; text: string }
  | { type: 'bold'; children: ChatInlineToken[] }
  | { type: 'italic'; children: ChatInlineToken[] }
  | { type: 'strike'; children: ChatInlineToken[] }
  | { type: 'code'; text: string }
  | { type: 'link'; url: string; label: string }
  | { type: 'mention'; text: string };

export type ChatMessageBlock =
  | { type: 'codeblock'; code: string; language?: string }
  | { type: 'quote'; lines: ChatInlineToken[][] }
  | { type: 'ul'; items: ChatInlineToken[][] }
  | { type: 'ol'; items: ChatInlineToken[][] }
  | { type: 'paragraph'; lines: ChatInlineToken[][] };

function clampRange(text: string, start: number, end: number): [number, number] {
  const len = text.length;
  const s = Math.max(0, Math.min(start, len));
  const e = Math.max(s, Math.min(end, len));
  return [s, e];
}

export function sanitizeChatHttpUrl(rawUrl: string): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) return null;
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-z0-9.-]+\.[a-z]{2,}(?:[/:?#].*)?$/i.test(trimmed)
      ? `https://${trimmed}`
      : '';
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function applyInlineWrap(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  marker: ChatInlineMarker,
  placeholder = 'texto',
): ChatFormatSelectionResult {
  const [start, end] = clampRange(text, selectionStart, selectionEnd);
  const selected = text.slice(start, end);

  if (
    start >= marker.length &&
    text.slice(start - marker.length, start) === marker &&
    text.slice(end, end + marker.length) === marker
  ) {
    const nextText =
      text.slice(0, start - marker.length) + selected + text.slice(end + marker.length);
    return {
      text: nextText,
      selectionStart: start - marker.length,
      selectionEnd: end - marker.length,
    };
  }

  if (
    selected.length >= marker.length * 2 &&
    selected.startsWith(marker) &&
    selected.endsWith(marker)
  ) {
    const inner = selected.slice(marker.length, -marker.length);
    const nextText = text.slice(0, start) + inner + text.slice(end);
    return {
      text: nextText,
      selectionStart: start,
      selectionEnd: start + inner.length,
    };
  }

  const content = selected || placeholder;
  const wrapped = `${marker}${content}${marker}`;
  const nextText = text.slice(0, start) + wrapped + text.slice(end);
  return {
    text: nextText,
    selectionStart: start + marker.length,
    selectionEnd: start + marker.length + content.length,
  };
}

export function applyCodeBlock(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  placeholder = 'código',
): ChatFormatSelectionResult {
  const [start, end] = clampRange(text, selectionStart, selectionEnd);
  const selected = text.slice(start, end);

  if (selected.startsWith('```\n') && selected.endsWith('\n```') && selected.length >= 8) {
    const inner = selected.slice(4, -4);
    const nextText = text.slice(0, start) + inner + text.slice(end);
    return {
      text: nextText,
      selectionStart: start,
      selectionEnd: start + inner.length,
    };
  }

  const content = selected || placeholder;
  const beforeChar = start > 0 && text[start - 1] !== '\n' ? '\n' : '';
  const afterChar = end < text.length && text[end] !== '\n' ? '\n' : '';
  const block = `${beforeChar}\`\`\`\n${content}\n\`\`\`${afterChar}`;
  const nextText = text.slice(0, start) + block + text.slice(end);
  const innerStart = start + beforeChar.length + 4;
  return {
    text: nextText,
    selectionStart: innerStart,
    selectionEnd: innerStart + content.length,
  };
}

export function applyLinePrefix(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  mode: ChatLinePrefixMode,
): ChatFormatSelectionResult {
  const [start, end] = clampRange(text, selectionStart, selectionEnd);
  const blockStart = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const nextNewlineAfterEnd = text.indexOf('\n', end);
  const blockEnd = nextNewlineAfterEnd === -1 ? text.length : nextNewlineAfterEnd;

  const targetSlice = text.slice(blockStart, blockEnd);
  const lines = targetSlice.split('\n');

  const matchesPrefix = (line: string): boolean => {
    if (mode === 'bullet') return /^(\s*[-•])\s+/.test(line);
    if (mode === 'ordered') return /^\s*\d+\.\s+/.test(line);
    return /^\s*>\s?/.test(line);
  };

  const allAlreadyPrefixed = lines.every((l) => matchesPrefix(l));

  const transformedLines = lines.map((line, idx) => {
    if (allAlreadyPrefixed) {
      if (mode === 'bullet') return line.replace(/^(\s*[-•])\s+/, '');
      if (mode === 'ordered') return line.replace(/^\s*\d+\.\s+/, '');
      return line.replace(/^\s*>\s?/, '');
    }
    const stripped = line.replace(/^(\s*(?:[-•]|\d+\.|>))\s*/, '');
    if (mode === 'bullet') return `- ${stripped}`;
    if (mode === 'ordered') return `${idx + 1}. ${stripped}`;
    return `> ${stripped}`;
  });

  const replacement = transformedLines.join('\n');
  const nextText = text.slice(0, blockStart) + replacement + text.slice(blockEnd);

  if (start === end && lines.length === 1) {
    const newCursor = blockStart + replacement.length;
    return {
      text: nextText,
      selectionStart: newCursor,
      selectionEnd: newCursor,
    };
  }

  return {
    text: nextText,
    selectionStart: blockStart,
    selectionEnd: blockStart + replacement.length,
  };
}

export function insertFormattedLink(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  rawUrl: string,
  label?: string,
): ChatFormatSelectionResult | null {
  const safeUrl = sanitizeChatHttpUrl(rawUrl);
  if (!safeUrl) return null;
  const [start, end] = clampRange(text, selectionStart, selectionEnd);
  const cleanLabel = (label || '').trim().replace(/[<>|]/g, '');
  const snippet = cleanLabel && cleanLabel !== safeUrl ? `<${safeUrl}|${cleanLabel}>` : safeUrl;
  return insertTextAtCursor(text, start, end, snippet);
}

export function insertTextAtCursor(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  snippet: string,
): ChatFormatSelectionResult {
  const [start, end] = clampRange(text, selectionStart, selectionEnd);
  const nextText = text.slice(0, start) + snippet + text.slice(end);
  const caret = start + snippet.length;
  return {
    text: nextText,
    selectionStart: caret,
    selectionEnd: caret,
  };
}

export function clearChatFormatting(
  text: string,
  selectionStart: number,
  selectionEnd: number,
): ChatFormatSelectionResult {
  const [rawStart, rawEnd] = clampRange(text, selectionStart, selectionEnd);
  const hasSelection = rawEnd > rawStart;
  const start = hasSelection ? rawStart : 0;
  const end = hasSelection ? rawEnd : text.length;
  const target = text.slice(start, end);

  const cleaned = target
    .replace(/```(?:\w+)?\n?([\s\S]*?)```/g, '$1')
    .replace(/<(https?:\/\/[^|>\s]+)\|([^>]+)>/gi, '$2')
    .replace(/<(https?:\/\/[^>\s]+)>/gi, '$1')
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-•]|\d+\.|>)\s+/, ''))
    .join('\n')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/_([^_\n]+)_/g, '$1')
    .replace(/~([^~\n]+)~/g, '$1');

  const nextText = text.slice(0, start) + cleaned + text.slice(end);
  return {
    text: nextText,
    selectionStart: start,
    selectionEnd: start + cleaned.length,
  };
}

const INLINE_PATTERN_SOURCE =
  '(`[^`\\n]+`|<https?:\\/\\/[^>\\s]+(?:\\|[^>]+)?>|\\*[^*\\n]+?\\*|_[^_\\n]+?_|~[^~\\n]+?~|https?:\\/\\/[^\\s<>()]+|@[A-Za-zÀ-ÿ0-9._-]{2,})';

export function parseChatInlineTokens(input: string, depth = 0): ChatInlineToken[] {
  if (!input) return [];
  if (depth > 3) return [{ type: 'text', text: input }];

  const tokens: ChatInlineToken[] = [];
  let lastIndex = 0;
  const pattern = new RegExp(INLINE_PATTERN_SOURCE, 'g');
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(input)) !== null) {
    const raw = match[0];
    const index = match.index;

    if (index > lastIndex) {
      tokens.push({ type: 'text', text: input.slice(lastIndex, index) });
    }

    if (raw.startsWith('`') && raw.endsWith('`') && raw.length >= 3) {
      tokens.push({ type: 'code', text: raw.slice(1, -1) });
    } else if (raw.startsWith('<') && raw.endsWith('>')) {
      const inner = raw.slice(1, -1);
      const pipeIdx = inner.indexOf('|');
      const rawUrl = pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner;
      const rawLabel = pipeIdx >= 0 ? inner.slice(pipeIdx + 1).trim() : rawUrl;
      const safeUrl = sanitizeChatHttpUrl(rawUrl);
      if (safeUrl) {
        tokens.push({ type: 'link', url: safeUrl, label: rawLabel || safeUrl });
      } else {
        tokens.push({ type: 'text', text: raw });
      }
    } else if (/^https?:\/\//i.test(raw)) {
      const trailingPunctMatch = raw.match(/([.,;:!?]+)$/);
      const trailingPunct = trailingPunctMatch ? trailingPunctMatch[1] : '';
      const cleanRaw = trailingPunct ? raw.slice(0, -trailingPunct.length) : raw;
      const safeUrl = sanitizeChatHttpUrl(cleanRaw);
      if (safeUrl) {
        tokens.push({ type: 'link', url: safeUrl, label: cleanRaw });
        if (trailingPunct) {
          tokens.push({ type: 'text', text: trailingPunct });
        }
      } else {
        tokens.push({ type: 'text', text: raw });
      }
    } else if (raw.startsWith('*') && raw.endsWith('*') && raw.length >= 3) {
      tokens.push({ type: 'bold', children: parseChatInlineTokens(raw.slice(1, -1), depth + 1) });
    } else if (raw.startsWith('_') && raw.endsWith('_') && raw.length >= 3) {
      tokens.push({ type: 'italic', children: parseChatInlineTokens(raw.slice(1, -1), depth + 1) });
    } else if (raw.startsWith('~') && raw.endsWith('~') && raw.length >= 3) {
      tokens.push({ type: 'strike', children: parseChatInlineTokens(raw.slice(1, -1), depth + 1) });
    } else if (raw.startsWith('@')) {
      tokens.push({ type: 'mention', text: raw });
    } else {
      tokens.push({ type: 'text', text: raw });
    }

    lastIndex = index + raw.length;
  }

  if (lastIndex < input.length) {
    tokens.push({ type: 'text', text: input.slice(lastIndex) });
  }

  return tokens;
}

export function parseChatMessageBlocks(text: string): ChatMessageBlock[] {
  const source = (text || '').replace(/\r\n/g, '\n');
  if (!source) return [];

  const blocks: ChatMessageBlock[] = [];
  const lines = source.split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block ```...```
    if (line.trimStart().startsWith('```')) {
      const lang = line.trimStart().slice(3).trim() || undefined;
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trimStart().startsWith('```')) {
        i += 1;
      }
      blocks.push({ type: 'codeblock', code: codeLines.join('\n'), ...(lang ? { language: lang } : {}) });
      continue;
    }

    // Blockquote > ...
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: ChatInlineToken[][] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        const content = lines[i].replace(/^\s*>\s?/, '');
        quoteLines.push(parseChatInlineTokens(content));
        i += 1;
      }
      blocks.push({ type: 'quote', lines: quoteLines });
      continue;
    }

    // Bullet list - ... or • ...
    if (/^\s*[-•]\s+/.test(line)) {
      const items: ChatInlineToken[][] = [];
      while (i < lines.length && /^\s*[-•]\s+/.test(lines[i])) {
        const content = lines[i].replace(/^\s*[-•]\s+/, '');
        items.push(parseChatInlineTokens(content));
        i += 1;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // Numbered list 1. ...
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: ChatInlineToken[][] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const content = lines[i].replace(/^\s*\d+\.\s+/, '');
        items.push(parseChatInlineTokens(content));
        i += 1;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // Blank line separator
    if (line.trim() === '') {
      i += 1;
      continue;
    }

    // Normal paragraph (consecutive non-special lines)
    const paraLines: ChatInlineToken[][] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trimStart().startsWith('```') &&
      !/^\s*>\s?/.test(lines[i]) &&
      !/^\s*[-•]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(parseChatInlineTokens(lines[i]));
      i += 1;
    }
    blocks.push({ type: 'paragraph', lines: paraLines });
  }

  return blocks;
}

export function stripChatMarkupForPreview(text?: string | null): string {
  if (!text) return '';
  return clearChatFormatting(text, 0, text.length).text.replace(/\s+/g, ' ').trim();
}

export interface ChatGifPresetItem {
  id: string;
  title: string;
  url: string;
  category: 'Aprovado' | 'Festa' | 'Obrigado' | 'Rindo' | 'Foco';
  tags: string;
}

export const CHAT_REACTION_GIFS: ChatGifPresetItem[] = [
  {
    id: 'thumbs_up',
    title: 'Joinha aprovado',
    url: 'https://media.giphy.com/media/111ebonMs90YLu/giphy.gif',
    category: 'Aprovado',
    tags: 'aprovado ok joinha sim top concordo',
  },
  {
    id: 'yes_nod',
    title: 'Concordo totalmente',
    url: 'https://media.giphy.com/media/3o7abB06u9bNzA8lu8/giphy.gif',
    category: 'Aprovado',
    tags: 'sim concordo fechou bora',
  },
  {
    id: 'leonardo_cheers',
    title: 'Brinde ao resultado',
    url: 'https://media.giphy.com/media/g9582DNuQppxC/giphy.gif',
    category: 'Festa',
    tags: 'parabens brinde sucesso entrega conquista',
  },
  {
    id: 'celebration_office',
    title: 'Time comemorando',
    url: 'https://media.giphy.com/media/artj92V8o75VPL7AeQ/giphy.gif',
    category: 'Festa',
    tags: 'festa comemorar parabens deploy equipe',
  },
  {
    id: 'clapping_applause',
    title: 'Aplausos',
    url: 'https://media.giphy.com/media/26DOoDwdNGKAg6UKI/giphy.gif',
    category: 'Festa',
    tags: 'palmas aplausos mandou bem excelente',
  },
  {
    id: 'minions_cheers',
    title: 'Boa!',
    url: 'https://media.giphy.com/media/chzz1FQgqhytWRWbp3/giphy.gif',
    category: 'Festa',
    tags: 'boa legal comemorar festa',
  },
  {
    id: 'thank_you',
    title: 'Muito obrigado',
    url: 'https://media.giphy.com/media/3oEdva9BUHPIs2SkGk/giphy.gif',
    category: 'Obrigado',
    tags: 'obrigado valeu grato ajuda',
  },
  {
    id: 'bow_thanks',
    title: 'Valeu demais',
    url: 'https://media.giphy.com/media/osjgQPWRx3cac/giphy.gif',
    category: 'Obrigado',
    tags: 'obrigado agradeco show',
  },
  {
    id: 'fist_bump',
    title: 'Parceria',
    url: 'https://media.giphy.com/media/l0MYC0LajbaPoEADu/giphy.gif',
    category: 'Obrigado',
    tags: 'parceria tamo junto equipe',
  },
  {
    id: 'laughing_hard',
    title: 'Rindo muito',
    url: 'https://media.giphy.com/media/10JhviFuU2gWD6/giphy.gif',
    category: 'Rindo',
    tags: 'risos rindo haha kkk',
  },
  {
    id: 'mind_blown',
    title: 'Mente explodida',
    url: 'https://media.giphy.com/media/xT0xeJpnrWC4XWblEk/giphy.gif',
    category: 'Rindo',
    tags: 'uau incrivel surpreso genial',
  },
  {
    id: 'popcorn',
    title: 'Observando',
    url: 'https://media.giphy.com/media/pUeXcg80cO8I8/giphy.gif',
    category: 'Rindo',
    tags: 'pipoca curioso observando olhando',
  },
  {
    id: 'cat_typing',
    title: 'Foco no teclado',
    url: 'https://media.giphy.com/media/JIX9t2j0ZTN9S/giphy.gif',
    category: 'Foco',
    tags: 'trabalhando foco codigo rapido digitando',
  },
  {
    id: 'coffee_work',
    title: 'Café e entregas',
    url: 'https://media.giphy.com/media/ceeN6U57leAhi/giphy.gif',
    category: 'Foco',
    tags: 'cafe manha trabalho pronto',
  },
  {
    id: 'ship_it',
    title: 'Mandar pro ar',
    url: 'https://media.giphy.com/media/cFkiFMDg3iFoI/giphy.gif',
    category: 'Aprovado',
    tags: 'foguete deploy lancamento vai bora',
  },
  {
    id: 'high_five',
    title: 'Toca aqui',
    url: 'https://media.giphy.com/media/3oEjHV0z8S7WM4MwnK/giphy.gif',
    category: 'Aprovado',
    tags: 'toca aqui boa equipe',
  },
  {
    id: 'deal_with_it',
    title: 'Resolvido',
    url: 'https://media.giphy.com/media/13CoXDiaCcCoyk/giphy.gif',
    category: 'Foco',
    tags: 'resolvido concluido feito',
  },
  {
    id: 'waiting_clock',
    title: 'Aguardando',
    url: 'https://media.giphy.com/media/QBd2kLB5qDmysEXre9/giphy.gif',
    category: 'Foco',
    tags: 'aguardando esperando prazo resposta',
  },
];

export interface ChatMediaPreviewItem {
  url: string;
  alt: string;
  kind: 'gif' | 'image';
}

export interface ChatLinkPreviewMeta {
  url: string;
  label: string;
  hostname: string;
  title: string;
  provider: string;
  accentColor: string;
  thumbnailUrl?: string;
  faviconUrl: string;
}

export function resolveDirectGifOrImageUrl(
  rawUrl: string,
): { url: string; kind: 'gif' | 'image' } | null {
  const safe = sanitizeChatHttpUrl(rawUrl);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();

    if (/\.gif(?:$|[?#])/i.test(safe) || path.endsWith('.gif')) {
      return { url: safe, kind: 'gif' };
    }
    if (/\.(?:webp|png|jpg|jpeg)(?:$|[?#])/i.test(safe)) {
      const looksGifHost = host.includes('giphy.com') || host.includes('tenor.com');
      return { url: safe, kind: looksGifHost ? 'gif' : 'image' };
    }
    if (/^(?:media\d*|i)\.giphy\.com$/.test(host)) {
      return { url: safe, kind: 'gif' };
    }
    if (host === 'giphy.com' || host === 'www.giphy.com') {
      const gifIdMatch = parsed.pathname.match(/\/gifs\/(?:.*-)?([A-Za-z0-9]{6,})$/);
      if (gifIdMatch?.[1]) {
        return {
          url: `https://media.giphy.com/media/${gifIdMatch[1]}/giphy.gif`,
          kind: 'gif',
        };
      }
    }
    if (/^(?:media\d*|c)\.tenor\.com$/.test(host)) {
      return { url: safe, kind: 'gif' };
    }
    return null;
  } catch {
    return null;
  }
}

function resolveRichLinkDescriptor(
  url: string,
  label: string,
): ChatLinkPreviewMeta | null {
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    const path = parsed.pathname || '/';
    const faviconUrl = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=64`;
    const cleanLabel = label && label !== url ? label : '';

    if (hostname === 'youtube.com' || hostname === 'm.youtube.com' || hostname === 'youtu.be') {
      const videoId =
        hostname === 'youtu.be'
          ? path.replace(/^\/+/, '').split('/')[0]
          : parsed.searchParams.get('v') ||
            path.match(/\/(?:shorts|embed)\/([A-Za-z0-9_-]{6,})/)?.[1] ||
            '';
      return {
        url,
        label: cleanLabel || 'YouTube',
        hostname,
        title: cleanLabel || (videoId ? `Vídeo do YouTube (${videoId})` : 'Vídeo no YouTube'),
        provider: 'YouTube',
        accentColor: '#EF4444',
        thumbnailUrl: videoId
          ? `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`
          : undefined,
        faviconUrl,
      };
    }

    if (hostname === 'docs.google.com') {
      if (path.includes('/spreadsheets')) {
        return {
          url,
          label: cleanLabel || 'Planilha Google',
          hostname,
          title: cleanLabel || 'Google Planilhas',
          provider: 'Google Planilhas',
          accentColor: '#0F9D58',
          faviconUrl,
        };
      }
      if (path.includes('/presentation')) {
        return {
          url,
          label: cleanLabel || 'Apresentação Google',
          hostname,
          title: cleanLabel || 'Google Apresentações',
          provider: 'Google Apresentações',
          accentColor: '#F4B400',
          faviconUrl,
        };
      }
      if (path.includes('/forms')) {
        return {
          url,
          label: cleanLabel || 'Formulário Google',
          hostname,
          title: cleanLabel || 'Google Forms',
          provider: 'Google Forms',
          accentColor: '#7C3AED',
          faviconUrl,
        };
      }
      return {
        url,
        label: cleanLabel || 'Documento Google',
        hostname,
        title: cleanLabel || 'Google Docs',
        provider: 'Google Docs',
        accentColor: '#2563EB',
        faviconUrl,
      };
    }

    if (hostname === 'drive.google.com') {
      return {
        url,
        label: cleanLabel || 'Arquivo no Google Drive',
        hostname,
        title: cleanLabel || 'Arquivo compartilhado no Google Drive',
        provider: 'Google Drive',
        accentColor: '#1A73E8',
        faviconUrl,
      };
    }

    if (hostname === 'meet.google.com') {
      return {
        url,
        label: cleanLabel || 'Chamada Google Meet',
        hostname,
        title: cleanLabel || `Reunião ${path.replace(/^\/+/, '') || 'Google Meet'}`,
        provider: 'Google Meet',
        accentColor: '#059669',
        faviconUrl,
      };
    }

    if (hostname === 'calendar.google.com') {
      return {
        url,
        label: cleanLabel || 'Evento Google Agenda',
        hostname,
        title: cleanLabel || 'Google Agenda',
        provider: 'Google Agenda',
        accentColor: '#1A73E8',
        faviconUrl,
      };
    }

    if (hostname === 'github.com') {
      const segs = path.replace(/^\/+/, '').split('/').filter(Boolean);
      const repoTitle = segs.length >= 2 ? `${segs[0]}/${segs[1]}` : 'GitHub';
      return {
        url,
        label: cleanLabel || repoTitle,
        hostname,
        title: cleanLabel || repoTitle,
        provider: 'GitHub',
        accentColor: '#6E7681',
        faviconUrl,
      };
    }

    if (hostname.endsWith('figma.com')) {
      return {
        url,
        label: cleanLabel || 'Protótipo Figma',
        hostname,
        title: cleanLabel || 'Arquivo no Figma',
        provider: 'Figma',
        accentColor: '#A855F7',
        faviconUrl,
      };
    }

    const readablePath = path && path !== '/' ? decodeURIComponent(path).slice(0, 60) : hostname;
    return {
      url,
      label: cleanLabel || hostname,
      hostname,
      title: cleanLabel || `${hostname}${readablePath !== hostname ? ` · ${readablePath}` : ''}`,
      provider: hostname,
      accentColor: '#2563EB',
      faviconUrl,
    };
  } catch {
    return null;
  }
}

export function extractChatRichPreviews(
  text: string,
  attachments?: Array<{ name?: string; contentType?: string; thumbnailUri?: string; downloadUri?: string }>,
): {
  media: ChatMediaPreviewItem[];
  links: ChatLinkPreviewMeta[];
  isMediaOnlyMessage: boolean;
} {
  const media: ChatMediaPreviewItem[] = [];
  const links: ChatLinkPreviewMeta[] = [];
  const seenMedia = new Set<string>();
  const seenLinks = new Set<string>();

  const rawUrls: Array<{ url: string; label: string }> = [];
  const blocks = parseChatMessageBlocks(text || '');

  const walkTokens = (tokens: ChatInlineToken[]) => {
    for (const token of tokens) {
      if (token.type === 'link') {
        rawUrls.push({ url: token.url, label: token.label });
      } else if (token.type === 'bold' || token.type === 'italic' || token.type === 'strike') {
        walkTokens(token.children);
      }
    }
  };

  for (const b of blocks) {
    if (b.type === 'paragraph' || b.type === 'quote') {
      b.lines.forEach(walkTokens);
    } else if (b.type === 'ul' || b.type === 'ol') {
      b.items.forEach(walkTokens);
    }
  }

  for (const item of rawUrls) {
    const resolvedMedia = resolveDirectGifOrImageUrl(item.url);
    if (resolvedMedia) {
      if (!seenMedia.has(resolvedMedia.url)) {
        seenMedia.add(resolvedMedia.url);
        media.push({
          url: resolvedMedia.url,
          alt: item.label && item.label !== item.url ? item.label : 'Prévia de mídia',
          kind: resolvedMedia.kind,
        });
      }
      continue;
    }

    if (!seenLinks.has(item.url) && links.length < 3) {
      seenLinks.add(item.url);
      const meta = resolveRichLinkDescriptor(item.url, item.label);
      if (meta) links.push(meta);
    }
  }

  if (attachments && attachments.length > 0) {
    for (const att of attachments) {
      const candidate = att.thumbnailUri || att.downloadUri || '';
      const isImageMime = Boolean(att.contentType && att.contentType.toLowerCase().startsWith('image/'));
      const resolvedMedia = candidate ? resolveDirectGifOrImageUrl(candidate) : null;
      const safeFallback = !resolvedMedia && isImageMime && candidate ? sanitizeChatHttpUrl(candidate) : null;
      const finalUrl = resolvedMedia?.url || safeFallback;
      if (finalUrl && !seenMedia.has(finalUrl)) {
        seenMedia.add(finalUrl);
        media.push({
          url: finalUrl,
          alt: att.name || 'Anexo de imagem',
          kind: resolvedMedia?.kind || (att.contentType?.toLowerCase().includes('gif') ? 'gif' : 'image'),
        });
      }
    }
  }

  const trimmed = (text || '').trim();
  const strippedUrls = trimmed
    .replace(/<https?:\/\/[^>\s]+(?:\|[^>]+)?>/gi, '')
    .replace(/https?:\/\/\S+/gi, '')
    .trim();
  const isMediaOnlyMessage = Boolean(media.length > 0 && strippedUrls.length === 0 && links.length === 0);

  return { media, links, isMediaOnlyMessage };
}

/** Troca "@Nome.Sobrenome" e "@todos" pela menção que o Google Chat entende e notifica. */
export function applyChatMentions(text: string, people: Array<{ userName: string; displayName: string }>): string {
  const byHandle = new Map<string, string>([['todos', 'users/all']]);
  const repeated = new Set<string>();
  for (const p of people) {
    const handle = p.displayName.split('·')[0].trim().replace(/\s+/g, '.').toLowerCase();
    if (!handle || handle === 'todos' || !/^users\/\d+$/.test(p.userName)) continue;
    if (byHandle.has(handle) && byHandle.get(handle) !== p.userName) repeated.add(handle);
    byHandle.set(handle, p.userName);
  }
  // Duas pessoas com o mesmo nome: melhor não avisar ninguém do que avisar a errada.
  repeated.forEach((handle) => byHandle.delete(handle));
  return text.replace(/(^|\s)@([^\s@]+)/g, (full, before: string, typed: string) => {
    const name = typed.replace(/[.,;:!?)]+$/, '');
    const userName = byHandle.get(name.toLowerCase());
    return userName ? `${before}<${userName}>${typed.slice(name.length)}` : full;
  });
}
