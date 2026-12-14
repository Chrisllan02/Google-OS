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
