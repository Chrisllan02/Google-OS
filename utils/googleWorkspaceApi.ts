import {
  cleanEmailSnippet,
  deduplicateAndGroupEmailsByThread,
  extractPlainTextFromHtml,
  formatEmailDateTime,
  formatEmailFullDateTime,
  isQuotaOrRateLimitResponse,
  parseListUnsubscribeHeader,
  sanitizeSidebarLabels,
  type EmailAttachmentItem,
  type EmailItem,
  type EmailThreadMessage,
  type GmailRemoteFolderCounts,
  type MailAutoFilterRule,
  type MailLabel,
} from './mailLogic';
import type { DriveCommentItem, EnrichedDriveItem, SharedDriveItem } from './driveLogic';
import { deduplicateDriveItems } from './driveLogic';
import type { CalendarEvent, CalendarListEntry, ContactItem, FileVersion, Permission, Slide, TaskItem, TaskList } from './GASBridge';
import {
  buildRRuleFromRecurrence,
  deduplicateCalendarEvents,
  mapGoogleColorIdToHex,
  mapHexToGoogleColorId,
  parseAllDayDateRange,
  parseRRuleToRecurrence,
  toGoogleAllDayDateRange,
} from './calendarLogic';
import firebaseConfig from '../firebase-applet-config.json';
import { escapeHtml } from './sanitize';
import { fetchWithTimeout, mapWithConcurrency } from './perfUtils';
import {
  buildGoogleFormSyncRequests,
  type FormQuestion,
  type FormResponseItem,
  type WorkspaceFormItem,
} from './formsLogic';

const GOOGLE_API_TIMEOUT_MS = 18_000;
const GOOGLE_BATCH_CONCURRENCY = 2;
const GMAIL_HTTP_BATCH_CHUNK_SIZE = 5;
const GMAIL_BATCH_PACING_MS = 120;

export class GoogleApiAuthError extends Error {
  readonly status = 401;
  constructor(message = 'Sessão Google Workspace expirada (401)') {
    super(message);
    this.name = 'GoogleApiAuthError';
  }
}

export class GoogleApiQuotaError extends Error {
  readonly status: number;
  readonly retryAfterSec?: number;
  readonly isQuotaError = true;
  constructor(status: number, retryAfterSec?: number, message = 'Limite temporário da API do Gmail atingido') {
    super(message);
    this.name = 'GoogleApiQuotaError';
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

export function isGoogleApiQuotaError(err: unknown): err is GoogleApiQuotaError {
  if (err instanceof GoogleApiQuotaError) return true;
  if (err && typeof err === 'object' && (err as { isQuotaError?: boolean }).isQuotaError) return true;
  if (err instanceof Error) {
    const statusMatch = err.message.match(/Google API \((429|403)\)/i);
    if (statusMatch) {
      return isQuotaOrRateLimitResponse(Number(statusMatch[1]), err.message);
    }
  }
  return false;
}

let unauthorizedListener: ((failedAccessToken?: string) => void) | null = null;

export function setOnWorkspaceUnauthorized(listener: ((failedAccessToken?: string) => void) | null): void {
  unauthorizedListener = listener;
}

export { WORKSPACE_SCOPES } from './workspaceScopes';

export function isScopeOrPermission401Error(errText: string): boolean {
  return /ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient.*scope|insufficientPermissions|insufficient authentication scopes|not authorized for|Chat app not found/i.test(
    errText || '',
  );
}

export function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeBase64UrlWithCharset(input: string, charset?: string): string {
  if (!input) return '';
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const rawCharset = (charset || 'utf-8').trim().toLowerCase().replace(/^["']|["']$/g, '');
  const decoderCharset =
    rawCharset === 'latin1' || rawCharset === 'latin-1' || rawCharset === 'iso-8859-1' || rawCharset === 'iso_8859-1'
      ? 'iso-8859-1'
      : rawCharset === 'windows-1252' || rawCharset === 'cp1252'
      ? 'windows-1252'
      : 'utf-8';
  try {
    let bytes: Uint8Array;
    if (typeof atob === 'function') {
      const binary = atob(padded);
      bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
    } else {
      bytes = new Uint8Array(Buffer.from(padded, 'base64'));
    }
    try {
      return new TextDecoder(decoderCharset).decode(bytes);
    } catch {
      return new TextDecoder('utf-8').decode(bytes);
    }
  } catch {
    return '';
  }
}

export function decodeBase64UrlUtf8(input: string): string {
  return decodeBase64UrlWithCharset(input, 'utf-8');
}

export function base64UrlToStandardBase64(input: string): string {
  if (!input) return '';
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  return normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
}

function sanitizeHeaderValue(value: string): string {
  return (value || '').replace(/[\r\n]+/g, ' ').trim();
}

function sanitizeMimeFilename(name: string): string {
  return (name || 'anexo.bin').replace(/[\r\n"\\]/g, '_').trim() || 'anexo.bin';
}

function stripDataUrlPrefix(raw: string): string {
  const cleaned = (raw || '').trim();
  const idx = cleaned.indexOf('base64,');
  return idx !== -1 ? cleaned.slice(idx + 7).replace(/\s+/g, '') : cleaned.replace(/\s+/g, '');
}

function foldBase64Lines(b64: string): string {
  return b64.replace(/(.{76})/g, '$1\r\n');
}

function hexToRgbFraction(hex?: string): { red: number; green: number; blue: number } | null {
  if (!hex || typeof hex !== 'string') return null;
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return {
    red: parseInt(clean.slice(0, 2), 16) / 255,
    green: parseInt(clean.slice(2, 4), 16) / 255,
    blue: parseInt(clean.slice(4, 6), 16) / 255,
  };
}

function rgbFractionToHex(rgb?: { red?: number; green?: number; blue?: number }): string | undefined {
  if (!rgb) return undefined;
  const toHex = (v?: number) =>
    Math.max(0, Math.min(255, Math.round((typeof v === 'number' ? v : 0) * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(rgb.red)}${toHex(rgb.green)}${toHex(rgb.blue)}`;
}

export interface EmailMimeAttachmentInput {
  name: string;
  mimeType: string;
  data: string;
}

export function buildRfc2822Base64UrlEmail(params: {
  from?: string;
  to: string;
  subject: string;
  body: string;
  cc?: string;
  bcc?: string;
  inReplyTo?: string;
  references?: string;
  attachments?: EmailMimeAttachmentInput[];
}): string {
  const safeSubject = sanitizeHeaderValue(params.subject);
  const b64SubjectRaw = encodeBase64UrlUtf8(safeSubject).replace(/-/g, '+').replace(/_/g, '/');
  const b64SubjectPadded = b64SubjectRaw + '='.repeat((4 - (b64SubjectRaw.length % 4)) % 4);
  const encodedSubject = `=?UTF-8?B?${b64SubjectPadded}?=`;
  const attachments = (params.attachments || []).filter((a) => a && a.name && a.data);
  const htmlBody = params.body || '';
  const plainBody = extractPlainTextFromHtml(htmlBody);
  const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const altBoundary = `ws_os_alt_${suffix}`;

  const pushCommonHeaders = (headers: string[]) => {
    if (params.from?.trim()) headers.push(`From: ${sanitizeHeaderValue(params.from)}`);
    headers.push(`To: ${sanitizeHeaderValue(params.to)}`);
    headers.push(`Subject: ${encodedSubject}`);
    headers.push('MIME-Version: 1.0');
    if (params.cc?.trim()) headers.push(`Cc: ${sanitizeHeaderValue(params.cc)}`);
    if (params.bcc?.trim()) headers.push(`Bcc: ${sanitizeHeaderValue(params.bcc)}`);
    if (params.inReplyTo?.trim()) headers.push(`In-Reply-To: ${sanitizeHeaderValue(params.inReplyTo)}`);
    if (params.references?.trim()) headers.push(`References: ${sanitizeHeaderValue(params.references)}`);
  };

  const alternativeBody = [
    `--${altBoundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    plainBody,
    `--${altBoundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    htmlBody,
    `--${altBoundary}--`,
  ].join('\r\n');

  if (attachments.length === 0) {
    const headers: string[] = [];
    pushCommonHeaders(headers);
    headers.push(`Content-Type: multipart/alternative; boundary="${altBoundary}"`);
    const raw = `${headers.join('\r\n')}\r\n\r\n${alternativeBody}`;
    return encodeBase64UrlUtf8(raw);
  }

  const boundary = `ws_os_boundary_${suffix}`;
  const headers: string[] = [];
  pushCommonHeaders(headers);
  headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);

  const parts: string[] = [
    `--${boundary}\r\nContent-Type: multipart/alternative; boundary="${altBoundary}"\r\n\r\n${alternativeBody}`,
  ];

  for (const att of attachments) {
    const safeName = sanitizeMimeFilename(att.name);
    const safeMime = sanitizeHeaderValue(att.mimeType || 'application/octet-stream').split(';')[0] || 'application/octet-stream';
    const b64 = foldBase64Lines(stripDataUrlPrefix(att.data));
    parts.push(
      `--${boundary}\r\nContent-Type: ${safeMime}; name="${safeName}"\r\nContent-Disposition: attachment; filename="${safeName}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64}`,
    );
  }

  const raw = `${headers.join('\r\n')}\r\n\r\n${parts.join('\r\n')}\r\n--${boundary}--`;
  return encodeBase64UrlUtf8(raw);
}

interface GmailPart {
  partId?: string;
  filename?: string;
  mimeType?: string;
  headers?: Array<{ name?: string; value?: string }>;
  body?: { data?: string; attachmentId?: string; size?: number };
  parts?: GmailPart[];
}

export interface RawGmailMessage {
  id: string;
  threadId?: string;
  snippet?: string;
  labelIds?: string[];
  internalDate?: string;
  payload?: {
    headers?: Array<{ name?: string; value?: string }>;
    mimeType?: string;
    filename?: string;
    body?: { data?: string; attachmentId?: string; size?: number };
    parts?: GmailPart[];
  };
}

const SAFE_INLINE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/bmp',
]);

const GMAIL_INTERNAL_LABELS = new Set([
  'INBOX',
  'UNREAD',
  'STARRED',
  'SENT',
  'DRAFT',
  'TRASH',
  'SPAM',
  'IMPORTANT',
  'CHAT',
  'OPENED',
  'UNOPENED',
  'SNOOZED',
  'SCHEDULED',
]);

function getPartHeader(part: GmailPart | undefined, name: string): string {
  const lower = name.toLowerCase();
  return part?.headers?.find((h) => h.name?.toLowerCase() === lower)?.value || '';
}

function extractCharsetFromPart(part?: GmailPart): string | undefined {
  const ct = getPartHeader(part, 'Content-Type');
  const m = ct.match(/charset\s*=\s*["']?([^;"'\s]+)/i);
  return m?.[1];
}

function extractFilenameFromPart(part?: GmailPart): string {
  if (!part) return '';
  if (part.filename?.trim()) return part.filename.trim();
  const disp = getPartHeader(part, 'Content-Disposition');
  const starMatch = disp.match(/filename\*\s*=\s*(?:utf-8''|UTF-8'')([^;\r\n]+)/i);
  if (starMatch?.[1]) {
    try {
      return decodeURIComponent(starMatch[1].trim());
    } catch {
      return starMatch[1].trim();
    }
  }
  const dispMatch = disp.match(/filename\s*=\s*"?([^";\r\n]+)"?/i);
  if (dispMatch?.[1]) return dispMatch[1].trim();
  const ct = getPartHeader(part, 'Content-Type');
  const ctMatch = ct.match(/name\s*=\s*"?([^";\r\n]+)"?/i);
  return ctMatch?.[1]?.trim() || '';
}

function resolveInlineCidImages(html: string, cidMap: Map<string, string>): string {
  if (!html || cidMap.size === 0) return html;
  return html.replace(/src\s*=\s*(["'])cid:([^"']+)\1/gi, (full, quote: string, cidRaw: string) => {
    const key = cidRaw.trim().replace(/^<|>$/g, '').toLowerCase();
    const resolved = cidMap.get(key);
    return resolved ? `src=${quote}${resolved}${quote}` : full;
  });
}

export function extractEmailBodyFromPayload(part?: GmailPart): { html: string; plain: string } {
  if (!part) return { html: '', plain: '' };
  const htmlChunks: string[] = [];
  const plainChunks: string[] = [];
  const cidMap = new Map<string, string>();

  const walk = (node?: GmailPart) => {
    if (!node) return;
    const mime = (node.mimeType || '').toLowerCase().split(';')[0].trim();
    const disp = getPartHeader(node, 'Content-Disposition').toLowerCase();
    const isExplicitAttachment = disp.startsWith('attachment');
    const contentId = getPartHeader(node, 'Content-ID').trim().replace(/^<|>$/g, '').toLowerCase();

    if (contentId && node.body?.data && SAFE_INLINE_IMAGE_MIMES.has(mime)) {
      cidMap.set(contentId, `data:${mime};base64,${base64UrlToStandardBase64(node.body.data)}`);
    }

    if (!isExplicitAttachment && node.body?.data) {
      const charset = extractCharsetFromPart(node);
      if (mime === 'text/html') {
        const decoded = decodeBase64UrlWithCharset(node.body.data, charset);
        if (decoded.trim()) htmlChunks.push(decoded);
      } else if (mime === 'text/plain' || (!mime && !extractFilenameFromPart(node))) {
        const decoded = decodeBase64UrlWithCharset(node.body.data, charset);
        if (decoded.trim()) plainChunks.push(decoded);
      }
    }

    if (node.parts?.length) {
      for (const child of node.parts) {
        walk(child);
      }
    }
  };

  walk(part);
  const plain = plainChunks.join('\n\n').trim();
  const rawHtml = htmlChunks.join('\n').trim();
  if (rawHtml) {
    return {
      html: resolveInlineCidImages(rawHtml, cidMap),
      plain,
    };
  }
  if (plain) {
    return {
      html: `<p style="white-space:pre-wrap;line-height:1.6;">${escapeHtml(plain)}</p>`,
      plain,
    };
  }
  return { html: '', plain: '' };
}

function extractAttachmentsFromParts(
  part?: GmailPart,
  messageId?: string,
  acc: EmailAttachmentItem[] = [],
): EmailAttachmentItem[] {
  if (!part) return acc;
  const mime = (part.mimeType || 'application/octet-stream').toLowerCase().split(';')[0].trim();
  const disp = getPartHeader(part, 'Content-Disposition').toLowerCase();
  const contentId = getPartHeader(part, 'Content-ID').trim().replace(/^<|>$/g, '');
  const filename = extractFilenameFromPart(part);
  const isExplicitAttachment = disp.startsWith('attachment');
  const isInlineCidImage = Boolean(contentId) && mime.startsWith('image/') && !isExplicitAttachment;
  const isTextBody = (mime === 'text/plain' || mime === 'text/html') && !isExplicitAttachment && !filename;

  if (!isTextBody && !isInlineCidImage && (filename || isExplicitAttachment) && (part.body?.attachmentId || part.body?.data)) {
    acc.push({
      id: part.body.attachmentId || part.partId || `part_${acc.length}`,
      messageId,
      name: filename || `anexo-${acc.length + 1}`,
      size: formatDriveBytes(String(part.body.size || 0)),
      mimeType: mime || 'application/octet-stream',
      data: part.body.data ? base64UrlToStandardBase64(part.body.data) : undefined,
      contentId: contentId || undefined,
      isInline: disp.startsWith('inline'),
    });
  }
  if (part.parts?.length) {
    for (const child of part.parts) {
      extractAttachmentsFromParts(child, messageId, acc);
    }
  }
  return acc;
}

function parseAddress(raw: string): { name: string; email: string } {
  const trimmed = (raw || '').trim();
  const match = trimmed.match(/^(.*?)\s*<([^>]+)>$/);
  if (match) {
    const name = match[1].replace(/^"|"$/g, '').trim();
    const email = match[2].trim();
    return { name: name || email.split('@')[0], email };
  }
  return { name: trimmed.split('@')[0] || 'Contato', email: trimmed };
}

function resolveRawMessageTimestampMs(raw: RawGmailMessage, dateHeader: string): number {
  const internal = raw.internalDate ? Number(raw.internalDate) : NaN;
  if (Number.isFinite(internal) && internal > 0) return internal;
  if (dateHeader) {
    const parsed = Date.parse(dateHeader);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return Date.now();
}

function computeSenderInit(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0])
      .join('')
      .toUpperCase() || 'GM'
  );
}

function resolveFolderFromLabels(labels: string[]): EmailItem['folder'] {
  if (labels.includes('TRASH')) return 'trash';
  if (labels.includes('SPAM')) return 'spam';
  if (labels.includes('DRAFT')) return 'drafts';
  if (labels.includes('INBOX')) return 'inbox';
  if (labels.includes('SENT')) return 'sent';
  return 'archive';
}

function extractCustomLabelIds(labels: string[]): string[] {
  return labels.filter((l) => !GMAIL_INTERNAL_LABELS.has(l) && !l.startsWith('CATEGORY_'));
}

export function parseGmailMessageToThreadMessage(raw: RawGmailMessage): EmailThreadMessage {
  const headers = raw.payload?.headers ?? [];
  const getHeader = (name: string) =>
    headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value || '';

  const from = parseAddress(getHeader('From'));
  const toHeader = getHeader('To');
  const ccHeader = getHeader('Cc');
  const timestampMs = resolveRawMessageTimestampMs(raw, getHeader('Date'));
  const extracted = extractEmailBodyFromPayload(raw.payload);
  const body = extracted.html || `<p>${escapeHtml(cleanEmailSnippet(raw.snippet || '', '', extracted.plain))}</p>`;
  const attachments = extractAttachmentsFromParts(raw.payload, raw.id);

  return {
    id: raw.id,
    threadId: raw.threadId || raw.id,
    messageIdHeader: getHeader('Message-ID') || undefined,
    referencesHeader: getHeader('References') || undefined,
    ...(getHeader('Reply-To') ? { replyTo: getHeader('Reply-To') } : {}),
    from: from.name,
    fromEmail: from.email,
    senderInit: computeSenderInit(from.name),
    to: toHeader,
    cc: ccHeader || undefined,
    date: formatEmailFullDateTime(timestampMs),
    timestampMs,
    body,
    plainBody: extracted.plain || cleanEmailSnippet(raw.snippet || '', extracted.html, ''),
    attachments,
    labelIds: raw.labelIds ?? [],
  };
}

export function parseGmailMessageToEmailItem(raw: RawGmailMessage): EmailItem {
  const headers = raw.payload?.headers ?? [];
  const getHeader = (name: string) =>
    headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value || '';

  const from = parseAddress(getHeader('From'));
  const toHeader = getHeader('To');
  const ccHeader = getHeader('Cc');
  const subject = getHeader('Subject') || '(Sem assunto)';
  const labels = raw.labelIds ?? [];
  const timestampMs = resolveRawMessageTimestampMs(raw, getHeader('Date'));
  const threadMessage = parseGmailMessageToThreadMessage(raw);
  const preview = cleanEmailSnippet(raw.snippet || '', threadMessage.body || '', threadMessage.plainBody || '');
  const body = threadMessage.body || `<p>${escapeHtml(preview)}</p>`;
  const attachments = threadMessage.attachments || [];
  const unsubscribe = parseListUnsubscribeHeader(getHeader('List-Unsubscribe'));

  return {
    id: raw.id,
    threadId: raw.threadId || raw.id,
    messageIds: [raw.id],
    messageCount: 1,
    messageIdHeader: getHeader('Message-ID') || undefined,
    referencesHeader: getHeader('References') || undefined,
    sender: from.name,
    senderInit: computeSenderInit(from.name),
    senderEmail: from.email,
    to: toHeader,
    cc: ccHeader || undefined,
    subject,
    preview,
    body,
    time: formatEmailDateTime(timestampMs),
    timestampMs,
    dateIso: new Date(timestampMs).toISOString(),
    read: !labels.includes('UNREAD'),
    isStarred: labels.includes('STARRED'),
    isImportant: labels.includes('IMPORTANT'),
    hasAttachment: attachments.length > 0,
    attachments: attachments.length > 0 ? attachments : undefined,
    folder: resolveFolderFromLabels(labels),
    category: labels.includes('CATEGORY_SOCIAL')
      ? 'social'
      : labels.includes('CATEGORY_PROMOTIONS')
      ? 'promotions'
      : labels.includes('CATEGORY_UPDATES')
      ? 'updates'
      : 'primary',
    labels: extractCustomLabelIds(labels),
    rawLabelIds: labels,
    messages: [threadMessage],
    ...(unsubscribe?.url ? { listUnsubscribeUrl: unsubscribe.url } : {}),
    ...(unsubscribe?.mailto ? { listUnsubscribeMailto: unsubscribe.mailto } : {}),
  };
}

export function parseGmailThreadToEmailItem(
  rawThread: { id?: string; historyId?: string; messages?: RawGmailMessage[] },
  draftIdByMessageId?: Map<string, string>,
  options?: { bodyLoaded?: boolean; hasAttachmentOverride?: boolean; threadHistoryId?: string },
): EmailItem | null {
  const rawMessages = (rawThread.messages || []).filter((m) => m && m.id);
  if (rawMessages.length === 0) return null;

  // Deduplicate by message ID and sort chronologically (oldest -> newest inside thread)
  const uniqueMap = new Map<string, RawGmailMessage>();
  for (const m of rawMessages) {
    uniqueMap.set(m.id, m);
  }
  const sortedRaw = Array.from(uniqueMap.values()).sort((a, b) => {
    const ta = a.internalDate ? Number(a.internalDate) : 0;
    const tb = b.internalDate ? Number(b.internalDate) : 0;
    return ta - tb;
  });

  const parsedItems = sortedRaw.map(parseGmailMessageToEmailItem);
  const threadMessages = sortedRaw.map(parseGmailMessageToThreadMessage);
  const latest = parsedItems[parsedItems.length - 1];
  const mergedRawLabels = Array.from(new Set(sortedRaw.flatMap((m) => m.labelIds ?? [])));
  const mergedAttachments: EmailAttachmentItem[] = [];
  const seenAtt = new Set<string>();
  for (const msg of threadMessages) {
    for (const att of msg.attachments || []) {
      const key = `${att.messageId || msg.id}:${att.id || att.name}`;
      if (!seenAtt.has(key)) {
        seenAtt.add(key);
        mergedAttachments.push(att);
      }
    }
  }

  let matchedDraftId: string | undefined;
  if (draftIdByMessageId) {
    for (let i = sortedRaw.length - 1; i >= 0; i--) {
      const dId = draftIdByMessageId.get(sortedRaw[i].id);
      if (dId) {
        matchedDraftId = dId;
        break;
      }
    }
  }

  // If the entire thread is in TRASH/SPAM use that; otherwise prioritize INBOX if any message is in INBOX
  const allTrashed = sortedRaw.every((m) => (m.labelIds || []).includes('TRASH'));
  const allSpam = sortedRaw.every((m) => (m.labelIds || []).includes('SPAM'));
  const allDraft = sortedRaw.every((m) => (m.labelIds || []).includes('DRAFT'));
  const folder: EmailItem['folder'] = allTrashed
    ? 'trash'
    : allSpam
    ? 'spam'
    : allDraft
    ? 'drafts'
    : mergedRawLabels.includes('INBOX')
    ? 'inbox'
    : mergedRawLabels.includes('SENT')
    ? 'sent'
    : mergedRawLabels.includes('DRAFT')
    ? 'drafts'
    : 'archive';

  let listUnsubscribeUrl: string | undefined;
  let listUnsubscribeMailto: string | undefined;
  for (let i = parsedItems.length - 1; i >= 0; i -= 1) {
    if (!listUnsubscribeUrl && parsedItems[i].listUnsubscribeUrl) {
      listUnsubscribeUrl = parsedItems[i].listUnsubscribeUrl;
    }
    if (!listUnsubscribeMailto && parsedItems[i].listUnsubscribeMailto) {
      listUnsubscribeMailto = parsedItems[i].listUnsubscribeMailto;
    }
  }

  return {
    ...latest,
    id: latest.id,
    threadId: rawThread.id || latest.threadId || latest.id,
    threadHistoryId: options?.threadHistoryId || rawThread.historyId,
    bodyLoaded: options?.bodyLoaded ?? true,
    draftId: matchedDraftId,
    messageIds: sortedRaw.map((m) => m.id),
    messageCount: sortedRaw.length,
    read: !mergedRawLabels.includes('UNREAD'),
    isStarred: mergedRawLabels.includes('STARRED'),
    isImportant: mergedRawLabels.includes('IMPORTANT'),
    hasAttachment: Boolean(options?.hasAttachmentOverride) || mergedAttachments.length > 0,
    attachments: mergedAttachments.length > 0 ? mergedAttachments : undefined,
    folder,
    category: mergedRawLabels.includes('CATEGORY_SOCIAL')
      ? 'social'
      : mergedRawLabels.includes('CATEGORY_PROMOTIONS')
      ? 'promotions'
      : mergedRawLabels.includes('CATEGORY_UPDATES')
      ? 'updates'
      : 'primary',
    labels: extractCustomLabelIds(mergedRawLabels),
    rawLabelIds: mergedRawLabels,
    messages: threadMessages,
    ...(listUnsubscribeUrl ? { listUnsubscribeUrl } : {}),
    ...(listUnsubscribeMailto ? { listUnsubscribeMailto } : {}),
  };
}

export const DRIVE_FILE_FIELDS =
  'id,name,mimeType,createdTime,modifiedTime,viewedByMeTime,size,starred,trashed,parents,webViewLink,thumbnailLink,description,folderColorRgb,ownedByMe,shared,sharedWithMeTime,owners(displayName,emailAddress,me)';

export interface RawDriveFile {
  id: string;
  name: string;
  mimeType?: string;
  createdTime?: string;
  modifiedTime?: string;
  viewedByMeTime?: string;
  size?: string;
  starred?: boolean;
  trashed?: boolean;
  parents?: string[];
  webViewLink?: string;
  thumbnailLink?: string;
  description?: string;
  folderColorRgb?: string;
  ownedByMe?: boolean;
  shared?: boolean;
  sharedWithMeTime?: string;
  owners?: Array<{ displayName?: string; emailAddress?: string; me?: boolean }>;
}

export function mapDriveMimeToAppType(mimeType?: string): string {
  switch (mimeType) {
    case 'application/vnd.google-apps.folder':
      return 'folder';
    case 'application/vnd.google-apps.document':
      return 'doc';
    case 'application/vnd.google-apps.spreadsheet':
      return 'sheet';
    case 'application/vnd.google-apps.presentation':
      return 'slide';
    case 'application/pdf':
      return 'pdf';
    default:
      if (mimeType?.startsWith('image/')) return 'image';
      if (mimeType?.startsWith('video/')) return 'video';
      return 'doc';
  }
}

export function mapAppTypeToDriveMime(type: string): string {
  switch (type) {
    case 'folder':
      return 'application/vnd.google-apps.folder';
    case 'sheet':
      return 'application/vnd.google-apps.spreadsheet';
    case 'slide':
      return 'application/vnd.google-apps.presentation';
    default:
      return 'application/vnd.google-apps.document';
  }
}

export function formatDriveBytes(sizeStr?: string): string {
  const bytes = Number(sizeStr);
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function parseDriveFileToItem(raw: RawDriveFile): EnrichedDriveItem {
  const type = mapDriveMimeToAppType(raw.mimeType);
  const modified = raw.modifiedTime ? new Date(raw.modifiedTime) : new Date();
  const explicitMe =
    raw.ownedByMe === true ||
    Boolean(raw.owners?.some((o) => o.me === true));
  const explicitOther =
    raw.ownedByMe === false ||
    Boolean(raw.owners && raw.owners.length > 0 && raw.owners.every((o) => o.me === false));
  const isOwnedByMe = explicitMe || (!explicitOther && !raw.sharedWithMeTime);
  const isSharedWithMe = Boolean(raw.sharedWithMeTime) || !isOwnedByMe;
  const ownerDisplay = isOwnedByMe
    ? 'eu'
    : raw.owners?.[0]?.displayName || raw.owners?.[0]?.emailAddress || 'Compartilhado';
  const parsedSize = Number(raw.size);
  const sizeBytes = Number.isFinite(parsedSize) && parsedSize > 0 ? parsedSize : 0;
  const safeThumb =
    raw.thumbnailLink && /^https:\/\//i.test(raw.thumbnailLink)
      ? raw.thumbnailLink
      : undefined;

  return {
    id: raw.id,
    name: raw.name || 'Sem título',
    type,
    mimeType: raw.mimeType,
    owner: ownerDisplay,
    ownedByMe: isOwnedByMe,
    sharedWithMe: isSharedWithMe,
    date: modified.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }),
    size: type === 'folder' ? 'Pasta' : formatDriveBytes(raw.size),
    sizeBytes,
    isStarred: Boolean(raw.starred),
    trashed: Boolean(raw.trashed),
    parentId: raw.parents?.[0],
    webViewLink: raw.webViewLink,
    url: raw.webViewLink,
    thumbnail: safeThumb,
    description: raw.description || undefined,
    folderColor: raw.folderColorRgb || undefined,
    createdAt: raw.createdTime,
    modifiedIso: raw.modifiedTime,
    lastOpenedIso: raw.viewedByMeTime || raw.modifiedTime,
    generalAccess: 'restricted',
  };
}

export interface RawGoogleCalendarEvent {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  hangoutLink?: string;
  eventType?: string;
  transparency?: 'opaque' | 'transparent';
  visibility?: 'default' | 'public' | 'private' | 'confidential';
  colorId?: string;
  recurringEventId?: string;
  iCalUID?: string;
  guestsCanModify?: boolean;
  guestsCanInviteOthers?: boolean;
  guestsCanSeeOtherGuests?: boolean;
  reminders?: {
    useDefault?: boolean;
    overrides?: Array<{ method?: string; minutes?: number }>;
  };
  conferenceData?: {
    entryPoints?: Array<{ entryPointType?: string; uri?: string }>;
  };
  attachments?: Array<{
    fileId?: string;
    title?: string;
    mimeType?: string;
    fileUrl?: string;
  }>;
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
  attendees?: Array<{ email: string; displayName?: string; responseStatus?: string; organizer?: boolean; optional?: boolean }>;
  attendeesOmitted?: boolean;
  recurrence?: string[];
  focusTimeProperties?: { autoDeclineMode?: string };
  outOfOfficeProperties?: { autoDeclineMode?: string };
  extendedProperties?: { private?: Record<string, string> };
}

export function parseCalendarEventFromGoogle(
  raw: RawGoogleCalendarEvent,
  calendarId = 'primary',
  color?: string,
): CalendarEvent {
  const isAllDay = Boolean(raw.start?.date && !raw.start?.dateTime);
  let startIso: string;
  let endIso: string;

  if (isAllDay && raw.start?.date) {
    const parsedAllDay = parseAllDayDateRange(raw.start.date, raw.end?.date);
    startIso = parsedAllDay.startIso;
    endIso = parsedAllDay.endIso;
  } else {
    const parsedStart = raw.start?.dateTime ? new Date(raw.start.dateTime) : new Date();
    const safeStart = Number.isNaN(parsedStart.getTime()) ? new Date() : parsedStart;
    const parsedEnd = raw.end?.dateTime ? new Date(raw.end.dateTime) : new Date(safeStart.getTime() + 3600000);
    const safeEnd = Number.isNaN(parsedEnd.getTime()) ? new Date(safeStart.getTime() + 3600000) : parsedEnd;
    startIso = safeStart.toISOString();
    endIso = safeEnd.toISOString();
  }

  const videoEntryPoint = raw.conferenceData?.entryPoints?.find(
    (ep) => ep.entryPointType === 'video' && typeof ep.uri === 'string' && ep.uri.length > 0,
  )?.uri;
  const meetLink = raw.hangoutLink || videoEntryPoint || '';

  const entryType =
    raw.eventType === 'focusTime'
      ? 'focusTime'
      : raw.eventType === 'outOfOffice'
      ? 'outOfOffice'
      : 'event';

  const busyStatus: 'busy' | 'free' = raw.transparency === 'transparent' ? 'free' : 'busy';
  const visibility: 'default' | 'public' | 'private' =
    raw.visibility === 'public'
      ? 'public'
      : raw.visibility === 'private' || raw.visibility === 'confidential'
      ? 'private'
      : 'default';

  const resolvedColor = raw.colorId
    ? mapGoogleColorIdToHex(raw.colorId, color || '#039BE5')
    : color || '#039BE5';

  const firstReminderMinutes = raw.reminders?.overrides?.find(
    (o) => typeof o.minutes === 'number' && Number.isFinite(o.minutes),
  )?.minutes;

  const parsedRec = parseRRuleToRecurrence(raw.recurrence);

  const attachments = (raw.attachments || [])
    .filter((att) => Boolean(att.title || att.fileUrl || att.fileId))
    .map((att, idx) => ({
      id: att.fileId || `att_${raw.id}_${idx}`,
      name: att.title || 'Anexo do Drive',
      type: att.mimeType || 'file',
      url: att.fileUrl,
    }));

  return {
    id: raw.id,
    title: raw.summary || '(Sem título)',
    description: raw.description || '',
    location: raw.location || '',
    meetLink,
    start: startIso,
    end: endIso,
    isAllDay,
    calendarId,
    color: resolvedColor,
    colorId: raw.colorId,
    timeZone: raw.start?.timeZone,
    recurrence: raw.recurrence,
    recurrenceRule: parsedRec.rule !== 'none' ? parsedRec.rule : undefined,
    recurrenceUntil: parsedRec.until,
    recurringEventId: raw.recurringEventId,
    iCalUID: raw.iCalUID,
    entryType,
    busyStatus,
    visibility,
    autoDeclineMeetings:
      raw.focusTimeProperties?.autoDeclineMode === 'declineAllConflictingInvitations' ||
      raw.outOfOfficeProperties?.autoDeclineMode === 'declineAllConflictingInvitations' ||
      undefined,
    mirroredFromEventId: raw.extendedProperties?.private?.googleOsMirrorSourceId || undefined,
    notificationMinutes: firstReminderMinutes,
    attachments: attachments.length > 0 ? attachments : undefined,
    guestPermissions:
      raw.guestsCanModify !== undefined ||
      raw.guestsCanInviteOthers !== undefined ||
      raw.guestsCanSeeOtherGuests !== undefined
        ? {
            canModify: raw.guestsCanModify,
            canInviteOthers: raw.guestsCanInviteOthers,
            canSeeOtherGuests: raw.guestsCanSeeOtherGuests,
          }
        : undefined,
    guests: (raw.attendees || []).map((a) => ({
      email: a.email,
      name: a.displayName,
      organizer: a.organizer,
      responseStatus: (a.responseStatus as 'needsAction' | 'declined' | 'tentative' | 'accepted') || 'needsAction',
    })),
  };
}

export interface RawGoogleTask {
  id: string;
  title?: string;
  notes?: string;
  status?: 'needsAction' | 'completed';
  completed?: string;
  due?: string;
  parent?: string;
  position?: string;
}

export function parseGoogleTaskToItem(raw: RawGoogleTask, listId: string): TaskItem {
  return {
    id: raw.id,
    title: raw.title || 'Tarefa sem título',
    details: raw.notes || '',
    completed: raw.status === 'completed',
    completedAt: raw.completed,
    date: raw.due ? raw.due.slice(0, 10) : undefined,
    parent: raw.parent,
    position: raw.position,
    listId,
  };
}

interface GoogleDocParagraphElement {
  textRun?: {
    content?: string;
    textStyle?: {
      bold?: boolean;
      italic?: boolean;
      underline?: boolean;
      strikethrough?: boolean;
      link?: { url?: string };
    };
  };
}

interface GoogleDocParagraph {
  paragraphStyle?: { namedStyleType?: string };
  bullet?: { listId?: string; nestingLevel?: number };
  elements?: GoogleDocParagraphElement[];
}

interface GoogleDocStructuralElement {
  paragraph?: GoogleDocParagraph;
  table?: {
    tableRows?: Array<{
      tableCells?: Array<{
        content?: Array<{ paragraph?: GoogleDocParagraph }>;
      }>;
    }>;
  };
}

function renderGoogleDocParagraphRuns(para: GoogleDocParagraph): string {
  return (para.elements || [])
    .map((item) => {
      const text = item.textRun?.content ?? '';
      if (!text || text === '\n') return '';
      let safe = escapeHtml(text.replace(/\n$/, ''));
      const style = item.textRun?.textStyle;
      if (style?.bold) safe = `<strong>${safe}</strong>`;
      if (style?.italic) safe = `<em>${safe}</em>`;
      if (style?.underline) safe = `<u>${safe}</u>`;
      if (style?.strikethrough) safe = `<s>${safe}</s>`;
      const href = style?.link?.url;
      if (href && /^https?:\/\//i.test(href)) {
        safe = `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${safe}</a>`;
      }
      return safe;
    })
    .join('');
}

export function extractHtmlFromGoogleDoc(docJson: {
  title?: string;
  body?: {
    content?: GoogleDocStructuralElement[];
  };
}): string {
  const blocks = docJson?.body?.content ?? [];
  const parts: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      parts.push('</ul>');
      inList = false;
    }
  };

  for (const el of blocks) {
    if (el.table?.tableRows?.length) {
      closeList();
      const rowsHtml = el.table.tableRows
        .map((row) => {
          const cellsHtml = (row.tableCells || [])
            .map((cell) => {
              const inner = (cell.content || [])
                .map((c) => (c.paragraph ? renderGoogleDocParagraphRuns(c.paragraph) : ''))
                .filter(Boolean)
                .join('<br/>');
              return `<td>${inner}</td>`;
            })
            .join('');
          return `<tr>${cellsHtml}</tr>`;
        })
        .join('');
      parts.push(`<table><tbody>${rowsHtml}</tbody></table>`);
      continue;
    }

    const para = el.paragraph;
    if (!para?.elements?.length) continue;
    const htmlRuns = renderGoogleDocParagraphRuns(para);
    if (!htmlRuns.trim()) continue;

    if (para.bullet) {
      if (!inList) {
        parts.push('<ul>');
        inList = true;
      }
      parts.push(`<li>${htmlRuns}</li>`);
      continue;
    }

    closeList();
    const styleType = para.paragraphStyle?.namedStyleType || 'NORMAL_TEXT';
    if (styleType === 'TITLE' || styleType === 'HEADING_1') parts.push(`<h1>${htmlRuns}</h1>`);
    else if (styleType === 'HEADING_2') parts.push(`<h2>${htmlRuns}</h2>`);
    else if (styleType === 'HEADING_3') parts.push(`<h3>${htmlRuns}</h3>`);
    else parts.push(`<p>${htmlRuns}</p>`);
  }

  closeList();
  return parts.join('\n') || `<p>${escapeHtml(docJson?.title || '')}</p>`;
}

interface ParsedInlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  link?: string;
}

interface ParsedDocBlock {
  kind: 'h1' | 'h2' | 'h3' | 'p' | 'ul' | 'ol';
  runs: ParsedInlineRun[];
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function parseInlineHtmlRuns(fragment: string): ParsedInlineRun[] {
  const runs: ParsedInlineRun[] = [];
  const tokenRe = /<(\/?)([a-z0-9]+)(?:\s+([^>]*))?>|([^<]+)/gi;
  let bold = 0;
  let italic = 0;
  let underline = 0;
  let strikethrough = 0;
  const linkStack: string[] = [];

  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(fragment)) !== null) {
    const [, closing, rawTag, attrs, textChunk] = match;
    if (textChunk !== undefined) {
      const decoded = decodeHtmlEntities(textChunk).replace(/\r/g, '');
      if (decoded) {
        runs.push({
          text: decoded,
          bold: bold > 0,
          italic: italic > 0,
          underline: underline > 0,
          strikethrough: strikethrough > 0,
          link: linkStack[linkStack.length - 1],
        });
      }
      continue;
    }
    const tag = (rawTag || '').toLowerCase();
    const isClose = Boolean(closing);
    if (tag === 'br' && !isClose) {
      runs.push({ text: '\n' });
    } else if (tag === 'strong' || tag === 'b') {
      bold = Math.max(0, bold + (isClose ? -1 : 1));
    } else if (tag === 'em' || tag === 'i') {
      italic = Math.max(0, italic + (isClose ? -1 : 1));
    } else if (tag === 'u') {
      underline = Math.max(0, underline + (isClose ? -1 : 1));
    } else if (tag === 's' || tag === 'del' || tag === 'strike') {
      strikethrough = Math.max(0, strikethrough + (isClose ? -1 : 1));
    } else if (tag === 'a') {
      if (isClose) {
        linkStack.pop();
      } else {
        const hrefMatch = (attrs || '').match(/href\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
        const url = hrefMatch?.[1] || hrefMatch?.[2] || '';
        linkStack.push(/^https?:\/\//i.test(url) ? url : '');
      }
    }
  }
  return runs;
}

export function buildGoogleDocsRichRequests(
  htmlOrBase64: string,
  existingEndIndex = 1,
): Record<string, unknown>[] {
  const raw = (htmlOrBase64 || '').trim();
  const requests: Record<string, unknown>[] = [];
  if (existingEndIndex > 2) {
    requests.push({ deleteContentRange: { range: { startIndex: 1, endIndex: existingEndIndex - 1 } } });
  }
  if (!raw) return requests;

  let html = raw;
  const looksLikeHtml = /<[a-z][\s\S]*>/i.test(raw);
  if (!looksLikeHtml && /^[A-Za-z0-9+/=_-]+$/.test(raw) && raw.length % 4 === 0) {
    const candidate = decodeBase64UrlUtf8(raw);
    if (candidate && candidate.trim()) html = candidate;
  }

  const blocks: ParsedDocBlock[] = [];
  const blockRe = /<(h1|h2|h3|p|div|blockquote|ul|ol)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(html)) !== null) {
    const leadingText = html.slice(lastIdx, m.index).replace(/<[^>]+>/g, '').trim();
    if (leadingText) {
      blocks.push({ kind: 'p', runs: [{ text: decodeHtmlEntities(leadingText) }] });
    }
    lastIdx = m.index + m[0].length;
    const tag = m[1].toLowerCase();
    const inner = m[2];
    if (tag === 'ul' || tag === 'ol') {
      const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
      let liMatch: RegExpExecArray | null;
      while ((liMatch = liRe.exec(inner)) !== null) {
        const runs = parseInlineHtmlRuns(liMatch[1]);
        if (runs.some((r) => r.text.trim())) {
          blocks.push({ kind: tag as 'ul' | 'ol', runs });
        }
      }
    } else {
      const kind: ParsedDocBlock['kind'] =
        tag === 'h1' ? 'h1' : tag === 'h2' ? 'h2' : tag === 'h3' ? 'h3' : 'p';
      const runs = parseInlineHtmlRuns(inner);
      if (runs.some((r) => r.text.trim())) {
        blocks.push({ kind, runs });
      }
    }
  }
  const trailingText = html.slice(lastIdx).replace(/<[^>]+>/g, '').trim();
  if (trailingText) {
    blocks.push({ kind: 'p', runs: [{ text: decodeHtmlEntities(trailingText) }] });
  }

  if (blocks.length === 0) {
    const plain = extractPlainTextFromHtmlOrBase64(html);
    if (!plain) return requests;
    requests.push({ insertText: { location: { index: 1 }, text: plain } });
    return requests;
  }

  let fullText = '';
  const paragraphStyles: Array<{ start: number; end: number; namedStyleType: string }> = [];
  const bulletRanges: Array<{ start: number; end: number; preset: string }> = [];
  const textStyles: Array<{ start: number; end: number; style: Record<string, unknown>; fields: string[] }> = [];

  for (let bIdx = 0; bIdx < blocks.length; bIdx += 1) {
    const block = blocks[bIdx];
    const blockStart = 1 + fullText.length;
    for (const run of block.runs) {
      const runStart = 1 + fullText.length;
      fullText += run.text;
      const runEnd = 1 + fullText.length;
      if (runEnd > runStart) {
        const styleObj: Record<string, unknown> = {};
        const fields: string[] = [];
        if (run.bold) {
          styleObj.bold = true;
          fields.push('bold');
        }
        if (run.italic) {
          styleObj.italic = true;
          fields.push('italic');
        }
        if (run.underline) {
          styleObj.underline = true;
          fields.push('underline');
        }
        if (run.strikethrough) {
          styleObj.strikethrough = true;
          fields.push('strikethrough');
        }
        if (run.link) {
          styleObj.link = { url: run.link };
          fields.push('link');
        }
        if (fields.length > 0) {
          textStyles.push({ start: runStart, end: runEnd, style: styleObj, fields });
        }
      }
    }
    const isLast = bIdx === blocks.length - 1;
    if (!isLast) fullText += '\n';
    const blockEnd = 1 + fullText.length;
    if (block.kind === 'h1' || block.kind === 'h2' || block.kind === 'h3') {
      paragraphStyles.push({
        start: blockStart,
        end: blockEnd,
        namedStyleType: block.kind === 'h1' ? 'HEADING_1' : block.kind === 'h2' ? 'HEADING_2' : 'HEADING_3',
      });
    } else if (block.kind === 'ul' || block.kind === 'ol') {
      bulletRanges.push({
        start: blockStart,
        end: blockEnd,
        preset: block.kind === 'ol' ? 'NUMBERED_DECIMAL_ALPHA_ROMAN' : 'BULLET_DISC_CIRCLE_SQUARE',
      });
    }
  }

  if (fullText) {
    requests.push({ insertText: { location: { index: 1 }, text: fullText } });
  }
  for (const ps of paragraphStyles) {
    requests.push({
      updateParagraphStyle: {
        range: { startIndex: ps.start, endIndex: ps.end },
        paragraphStyle: { namedStyleType: ps.namedStyleType },
        fields: 'namedStyleType',
      },
    });
  }
  for (const br of bulletRanges) {
    requests.push({
      createParagraphBullets: {
        range: { startIndex: br.start, endIndex: br.end },
        bulletPreset: br.preset,
      },
    });
  }
  for (const ts of textStyles) {
    requests.push({
      updateTextStyle: {
        range: { startIndex: ts.start, endIndex: ts.end },
        textStyle: ts.style,
        fields: ts.fields.join(','),
      },
    });
  }
  return requests;
}

export function extractGridFromGoogleSheet(
  sheetTitle: string,
  values: unknown[][],
): { sheetName: string; grid: Record<string, string> } {
  const grid: Record<string, string> = {};
  const colToLetter = (idx: number): string => {
    let n = idx + 1;
    let out = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      out = String.fromCharCode(65 + rem) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  };
  values.forEach((row, rIdx) => {
    if (!Array.isArray(row)) return;
    row.forEach((cell, cIdx) => {
      const text = cell === null || cell === undefined ? '' : String(cell);
      if (text !== '') {
        grid[`${colToLetter(cIdx)}${rIdx + 1}`] = text;
      }
    });
  });
  return { sheetName: sheetTitle || 'Planilha', grid };
}

export interface RemoteSpreadsheetTabData {
  sheetId: number;
  name: string;
  grid: Record<string, string>;
  extent?: SheetExtent;
}

export interface SheetTabSyncPayload {
  name: string;
  cells: Record<
    string,
    | {
        raw?: string;
        style?: {
          bold?: boolean;
          italic?: boolean;
          bg?: string;
          color?: string;
          align?: 'left' | 'center' | 'right';
        };
      }
    | string
  >;
}

export function extractSlidesFromGooglePresentation(presJson: {
  slides?: Array<{
    objectId?: string;
    pageProperties?: {
      pageBackgroundFill?: {
        solidFill?: { color?: { rgbColor?: { red?: number; green?: number; blue?: number } } };
      };
    };
    pageElements?: Array<{
      objectId?: string;
      size?: {
        width?: { magnitude?: number; unit?: string };
        height?: { magnitude?: number; unit?: string };
      };
      transform?: {
        scaleX?: number;
        scaleY?: number;
        translateX?: number;
        translateY?: number;
        unit?: string;
      };
      image?: {
        contentUrl?: string;
        sourceUrl?: string;
      };
      shape?: {
        shapeType?: string;
        shapeProperties?: {
          shapeBackgroundFill?: {
            solidFill?: { color?: { rgbColor?: { red?: number; green?: number; blue?: number } } };
          };
        };
        text?: {
          textElements?: Array<{
            textRun?: {
              content?: string;
              style?: {
                bold?: boolean;
                fontSize?: { magnitude?: number };
                foregroundColor?: { opaqueColor?: { rgbColor?: { red?: number; green?: number; blue?: number } } };
              };
            };
          }>;
        };
      };
    }>;
  }>;
}): Slide[] {
  const slides = presJson?.slides ?? [];
  if (!slides.length) {
    return [{ id: 'slide-1', background: '#ffffff', elements: [] }];
  }
  const EMU_PER_PX = 9525;
  return slides.map((s, idx) => {
    const bgRgb = s.pageProperties?.pageBackgroundFill?.solidFill?.color?.rgbColor;
    const background = rgbFractionToHex(bgRgb) || '#ffffff';
    const elements: Slide['elements'] = [];
    let yOffset = 80;
    for (const pe of s.pageElements ?? []) {
      const toPx = (dim?: { magnitude?: number; unit?: string }, fallback = 0) => {
        if (!dim || typeof dim.magnitude !== 'number') return fallback;
        if (dim.unit === 'PT') return Math.round(dim.magnitude * 1.333);
        return Math.round(dim.magnitude / EMU_PER_PX);
      };
      const hasTransform = typeof pe.transform?.translateX === 'number' || typeof pe.transform?.translateY === 'number';
      const x = hasTransform ? Math.max(0, Math.round((pe.transform?.translateX || 0) / EMU_PER_PX)) : 60;
      const y = hasTransform ? Math.max(0, Math.round((pe.transform?.translateY || 0) / EMU_PER_PX)) : yOffset;
      const rawW = toPx(pe.size?.width, 760) * Math.abs(pe.transform?.scaleX ?? 1);
      const rawH = toPx(pe.size?.height, 100) * Math.abs(pe.transform?.scaleY ?? 1);

      const imgUrl = pe.image?.contentUrl || pe.image?.sourceUrl;
      if (imgUrl && /^https:\/\//i.test(imgUrl)) {
        elements.push({
          id: pe.objectId || `img-${idx}-${elements.length}`,
          type: 'image',
          content: imgUrl,
          ...({ imageUrl: imgUrl } as object),
          x,
          y,
          w: Math.max(80, Math.round(rawW || 320)),
          h: Math.max(60, Math.round(rawH || 200)),
          style: {},
        });
        continue;
      }

      const textElements = pe.shape?.text?.textElements ?? [];
      const text = textElements
        .map((te) => te.textRun?.content ?? '')
        .join('')
        .trim();
      const firstStyle = textElements.find((te) => te.textRun?.style)?.textRun?.style;
      const fillHex = rgbFractionToHex(pe.shape?.shapeProperties?.shapeBackgroundFill?.solidFill?.color?.rgbColor);

      if (!text && fillHex && pe.shape?.shapeType && pe.shape.shapeType !== 'TEXT_BOX') {
        elements.push({
          id: pe.objectId || `shp-${idx}-${elements.length}`,
          type: 'shape',
          content: '',
          x,
          y,
          w: Math.max(40, Math.round(rawW || 160)),
          h: Math.max(40, Math.round(rawH || 100)),
          style: {
            backgroundColor: fillHex,
            borderRadius: pe.shape.shapeType === 'ELLIPSE' ? 999 : 8,
          },
        });
        continue;
      }

      if (!text) continue;
      const isTitle = elements.length === 0;
      elements.push({
        id: pe.objectId || `el-${idx}-${elements.length}`,
        type: 'text',
        content: text,
        x,
        y,
        w: Math.max(120, Math.round(rawW || 760)),
        h: Math.max(48, Math.round(rawH || (isTitle ? 90 : 120))),
        style: {
          fontSize: firstStyle?.fontSize?.magnitude || (isTitle ? 34 : 18),
          fontWeight: firstStyle?.bold || isTitle ? '700' : '400',
          color: rgbFractionToHex(firstStyle?.foregroundColor?.opaqueColor?.rgbColor) || '#202124',
          backgroundColor: fillHex,
          textAlign: 'left',
        },
      });
      yOffset += isTitle ? 110 : 130;
    }
    return {
      id: s.objectId || `slide-${idx + 1}`,
      background,
      elements,
    };
  });
}

export function extractPlainTextFromHtmlOrBase64(input: string): string {
  const raw = (input || '').trim();
  if (!raw) return '';
  let decoded = raw;
  const looksLikeHtml = /<[a-z][\s\S]*>/i.test(raw);
  if (!looksLikeHtml && /^[A-Za-z0-9+/=_-]+$/.test(raw) && raw.length % 4 === 0) {
    const candidate = decodeBase64UrlUtf8(raw);
    if (candidate && candidate.trim()) {
      decoded = candidate;
    }
  }
  return decoded
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractMatrixFromSheetCells(
  cells: Record<string, { raw?: string } | string>,
): string[][] {
  const entries = Object.entries(cells || {});
  if (entries.length === 0) return [['']];

  const colLettersToIndex = (letters: string): number => {
    let idx = 0;
    for (let i = 0; i < letters.length; i++) {
      idx = idx * 26 + (letters.charCodeAt(i) - 64);
    }
    return idx - 1;
  };

  let maxRow = 0;
  let maxCol = 0;
  const parsed: Array<{ r: number; c: number; val: string }> = [];

  for (const [cellId, cell] of entries) {
    const match = /^([A-Z]+)(\d+)$/i.exec(cellId.trim());
    if (!match) continue;
    const val = typeof cell === 'string' ? cell : (cell?.raw ?? '');
    if (val === '') continue;
    const c = colLettersToIndex(match[1].toUpperCase());
    const r = Number(match[2]) - 1;
    if (r < 0 || c < 0 || r >= SHEET_READ_MAX_ROWS || c > 100) continue;
    maxRow = Math.max(maxRow, r);
    maxCol = Math.max(maxCol, c);
    parsed.push({ r, c, val: String(val) });
  }

  if (parsed.length === 0) return [['']];

  const matrix: string[][] = Array.from({ length: maxRow + 1 }, () =>
    Array.from({ length: maxCol + 1 }, () => ''),
  );
  for (const item of parsed) {
    matrix[item.r][item.c] = item.val;
  }
  return matrix;
}

export function buildSlidesBatchUpdateRequests(
  slides: Slide[],
  existingSlideIds: string[] = [],
  runSuffix = Date.now().toString(36),
): Record<string, unknown>[] {
  const safeSlides = slides.length > 0 ? slides : [{ id: 'slide-1', background: '#ffffff', elements: [] }];
  const requests: Record<string, unknown>[] = [];
  const EMU_PER_PX = 9525; // 960px -> 9,144,000 EMU (10 in), 540px -> 5,143,500 EMU (5.625 in)

  safeSlides.forEach((slide, sIdx) => {
    const slideObjectId = `gos_s_${runSuffix}_${sIdx}`;
    requests.push({
      createSlide: {
        objectId: slideObjectId,
        insertionIndex: sIdx,
        slideLayoutReference: { predefinedLayout: 'BLANK' },
      },
    });

    const bgRgb = hexToRgbFraction(slide.background);
    if (bgRgb && slide.background.toLowerCase() !== '#ffffff') {
      requests.push({
        updatePageProperties: {
          objectId: slideObjectId,
          pageProperties: {
            pageBackgroundFill: {
              solidFill: { color: { rgbColor: bgRgb } },
            },
          },
          fields: 'pageBackgroundFill.solidFill.color',
        },
      });
    }

    (slide.elements || []).forEach((el, eIdx) => {
      const boxId = `gos_e_${runSuffix}_${sIdx}_${eIdx}`;
      const wEmu = Math.max(400_000, Math.round((el.w || 300) * EMU_PER_PX));
      const hEmu = Math.max(200_000, Math.round((el.h || 80) * EMU_PER_PX));
      const xEmu = Math.max(0, Math.round((el.x || 40) * EMU_PER_PX));
      const yEmu = Math.max(0, Math.round((el.y || 40) * EMU_PER_PX));
      const elementProperties = {
        pageObjectId: slideObjectId,
        size: {
          width: { magnitude: wEmu, unit: 'EMU' },
          height: { magnitude: hEmu, unit: 'EMU' },
        },
        transform: {
          scaleX: 1,
          scaleY: 1,
          translateX: xEmu,
          translateY: yEmu,
          unit: 'EMU',
        },
      };

      if (el.type === 'image') {
        const imgUrl = [(el as { imageUrl?: string }).imageUrl, el.content].map((u) => (u || '').trim()).find((u) => /^https:\/\//i.test(u));
        if (!imgUrl) return;
        requests.push({
          createImage: {
            objectId: boxId,
            url: imgUrl,
            elementProperties,
          },
        });
        return;
      }

      if (el.type === 'shape') {
        const shapeType = (el.style?.borderRadius || 0) >= 50 ? 'ELLIPSE' : 'RECTANGLE';
        requests.push({
          createShape: {
            objectId: boxId,
            shapeType,
            elementProperties,
          },
        });
        const fillRgb = hexToRgbFraction(el.style?.backgroundColor);
        if (fillRgb) {
          requests.push({
            updateShapeProperties: {
              objectId: boxId,
              shapeProperties: {
                shapeBackgroundFill: { solidFill: { color: { rgbColor: fillRgb } } },
              },
              fields: 'shapeBackgroundFill.solidFill.color',
            },
          });
        }
        if (el.content?.trim()) {
          requests.push({
            insertText: { objectId: boxId, insertionIndex: 0, text: el.content.trim() },
          });
        }
        return;
      }

      const text = (el.content || '').trim();
      if (!text) return;

      requests.push({
        createShape: {
          objectId: boxId,
          shapeType: 'TEXT_BOX',
          elementProperties,
        },
      });
      requests.push({
        insertText: {
          objectId: boxId,
          insertionIndex: 0,
          text,
        },
      });

      const styleObj: Record<string, unknown> = {};
      const fields: string[] = [];
      if (typeof el.style?.fontSize === 'number' && el.style.fontSize > 0) {
        styleObj.fontSize = { magnitude: el.style.fontSize, unit: 'PT' };
        fields.push('fontSize');
      }
      if (el.style?.fontWeight === '700' || el.style?.fontWeight === 'bold') {
        styleObj.bold = true;
        fields.push('bold');
      }
      const fgRgb = hexToRgbFraction(el.style?.color);
      if (fgRgb) {
        styleObj.foregroundColor = { opaqueColor: { rgbColor: fgRgb } };
        fields.push('foregroundColor');
      }
      if (fields.length > 0) {
        requests.push({
          updateTextStyle: {
            objectId: boxId,
            textRange: { type: 'ALL' },
            style: styleObj,
            fields: fields.join(','),
          },
        });
      }
    });
  });

  // Delete previous slides AFTER creating new ones so Google Slides never rejects an empty deck
  for (const oldId of existingSlideIds) {
    if (oldId) {
      requests.push({ deleteObject: { objectId: oldId } });
    }
  }

  return requests;
}

export function mapBatchEmailActionToGmailMutation(
  action: string,
  payload?: string,
): {
  kind: 'trash' | 'untrash' | 'modify' | 'noop';
  addLabelIds?: string[];
  removeLabelIds?: string[];
} {
  switch (action) {
    case 'trash':
    case 'delete_forever':
      return { kind: 'trash' };
    case 'restore':
      return { kind: 'untrash', addLabelIds: ['INBOX'], removeLabelIds: ['SPAM'] };
    case 'archive':
      return { kind: 'modify', removeLabelIds: ['INBOX'] };
    case 'snooze':
      return { kind: 'modify', removeLabelIds: ['INBOX'] };
    case 'unsnooze':
      return { kind: 'modify', addLabelIds: ['INBOX'] };
    case 'spam':
      return { kind: 'modify', addLabelIds: ['SPAM'], removeLabelIds: ['INBOX'] };
    case 'read':
      return { kind: 'modify', removeLabelIds: ['UNREAD'] };
    case 'unread':
      return { kind: 'modify', addLabelIds: ['UNREAD'] };
    case 'star':
      return { kind: 'modify', addLabelIds: ['STARRED'] };
    case 'unstar':
      return { kind: 'modify', removeLabelIds: ['STARRED'] };
    case 'important':
      return { kind: 'modify', addLabelIds: ['IMPORTANT'] };
    case 'unimportant':
      return { kind: 'modify', removeLabelIds: ['IMPORTANT'] };
    case 'add_label':
      return payload && !payload.startsWith('label_')
        ? { kind: 'modify', addLabelIds: [payload] }
        : { kind: 'noop' };
    case 'remove_label':
      return payload && !payload.startsWith('label_')
        ? { kind: 'modify', removeLabelIds: [payload] }
        : { kind: 'noop' };
    default:
      return { kind: 'noop' };
  }
}

function parseRetryAfterSeconds(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  const numeric = Number(trimmed);
  if (Number.isFinite(numeric) && numeric > 0) return Math.ceil(numeric);
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const delta = Math.ceil((dateMs - Date.now()) / 1000);
    if (delta > 0) return delta;
  }
  return undefined;
}

async function googleFetch<T>(accessToken: string, url: string, init?: RequestInit): Promise<T> {
  const isRawCustomContentType =
    init?.headers &&
    Object.keys(init.headers as Record<string, string>).some((k) => k.toLowerCase() === 'content-type');
  const res = await fetchWithTimeout(
    url,
    {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(init?.body && !(init.body instanceof FormData) && !isRawCustomContentType
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...(init?.headers ?? {}),
      },
    },
    GOOGLE_API_TIMEOUT_MS,
  );
  if (res.status === 401) {
    const errText = await res.text().catch(() => '');
    if (isScopeOrPermission401Error(errText)) {
      throw new Error(`Permissão insuficiente para este serviço Google (401): ${errText.slice(0, 160)}`);
    }
    unauthorizedListener?.(accessToken);
    throw new GoogleApiAuthError();
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    if (isQuotaOrRateLimitResponse(res.status, errText)) {
      const retryAfterSec = parseRetryAfterSeconds(res.headers.get('retry-after'));
      throw new GoogleApiQuotaError(res.status, retryAfterSec);
    }
    throw new Error(`Google API (${res.status}): ${errText.slice(0, 200) || res.statusText}`);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

export interface GmailBatchPartResult<T = unknown> {
  contentId?: string;
  status: number;
  data: T | null;
  errorText?: string;
  retryAfterSec?: number;
}

export function parseGmailMultipartBatchResponse<T = unknown>(
  rawBody: string,
  contentTypeHeader?: string | null,
): GmailBatchPartResult<T>[] {
  if (!rawBody) return [];
  let boundary = '';
  const headerMatch = (contentTypeHeader || '').match(/boundary\s*=\s*"?([^";\r\n]+)"?/i);
  if (headerMatch?.[1]) {
    boundary = headerMatch[1].trim().replace(/^"|"$/g, '');
  }
  if (!boundary || !rawBody.includes(`--${boundary}`)) {
    const firstLine = rawBody
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.startsWith('--') && l.length > 4 && !l.endsWith('--'));
    if (firstLine) boundary = firstLine.slice(2).trim();
  }
  if (!boundary) return [];

  const sections = rawBody.split(`--${boundary}`);
  const results: GmailBatchPartResult<T>[] = [];

  for (const section of sections) {
    const trimmed = section.trim();
    if (!trimmed || trimmed === '--') continue;

    // Outer multipart headers -> blank line -> inner HTTP response
    const outerSplit = trimmed.match(/\r?\n\r?\n/);
    if (!outerSplit || outerSplit.index === undefined) continue;
    const outerHeaders = trimmed.slice(0, outerSplit.index);
    const innerRaw = trimmed.slice(outerSplit.index + outerSplit[0].length).trimStart();

    const cidMatch = outerHeaders.match(/Content-ID:\s*([^\r\n]+)/i);
    const contentId = cidMatch?.[1]
      ?.trim()
      .replace(/^<|>$/g, '')
      .replace(/^response-?/i, '')
      .replace(/^<|>$/g, '');

    const innerSplit = innerRaw.match(/\r?\n\r?\n/);
    const innerHead = innerSplit && innerSplit.index !== undefined ? innerRaw.slice(0, innerSplit.index) : innerRaw;
    const innerBody =
      innerSplit && innerSplit.index !== undefined ? innerRaw.slice(innerSplit.index + innerSplit[0].length).trim() : '';

    const statusMatch = innerHead.match(/HTTP\/[\d.]+\s+(\d{3})/i);
    const status = statusMatch ? Number(statusMatch[1]) : 500;
    const retryMatch = innerHead.match(/^Retry-After:\s*(.+)$/im);
    const retryAfterSec = parseRetryAfterSeconds(retryMatch?.[1] ?? null);

    if (status >= 200 && status < 300) {
      let parsed: T | null = null;
      if (innerBody) {
        try {
          parsed = JSON.parse(innerBody) as T;
        } catch {
          const firstBrace = innerBody.indexOf('{');
          const lastBrace = innerBody.lastIndexOf('}');
          if (firstBrace >= 0 && lastBrace > firstBrace) {
            try {
              parsed = JSON.parse(innerBody.slice(firstBrace, lastBrace + 1)) as T;
            } catch {
              parsed = null;
            }
          }
        }
      }
      results.push({ contentId, status, data: parsed, retryAfterSec });
    } else {
      results.push({ contentId, status, data: null, errorText: innerBody.slice(0, 300), retryAfterSec });
    }
  }

  return results;
}

const GMAIL_METADATA_QUERY =
  'format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=Message-ID&metadataHeaders=References&metadataHeaders=List-Unsubscribe&fields=id,historyId,messages(id,threadId,labelIds,snippet,internalDate,payload/headers)';
const GMAIL_FULL_QUERY =
  'format=full&fields=id,historyId,messages(id,threadId,labelIds,snippet,internalDate,payload)';

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchSingleGmailPathFallback<T>(
  accessToken: string,
  relPath: string,
): Promise<{ path: string; status: number; data: T | null }> {
  try {
    const data = await googleFetch<T>(accessToken, `https://gmail.googleapis.com${relPath}`);
    return { path: relPath, status: 200, data };
  } catch (err) {
    if (err instanceof GoogleApiAuthError || isGoogleApiQuotaError(err)) {
      throw err;
    }
    if (err instanceof Error && /\(404\)/.test(err.message)) {
      return { path: relPath, status: 404, data: null };
    }
    return { path: relPath, status: 500, data: null };
  }
}

async function gmailBatchGetJsonRemote<T>(
  accessToken: string,
  relativePaths: string[],
): Promise<Array<{ path: string; status: number; data: T | null }>> {
  if (relativePaths.length === 0) return [];
  const allResults: Array<{ path: string; status: number; data: T | null }> = [];

  for (let offset = 0; offset < relativePaths.length; offset += GMAIL_HTTP_BATCH_CHUNK_SIZE) {
    if (offset > 0 && GMAIL_BATCH_PACING_MS > 0) {
      await sleepMs(GMAIL_BATCH_PACING_MS);
    }
    const chunk = relativePaths.slice(offset, offset + GMAIL_HTTP_BATCH_CHUNK_SIZE);
    const chunkResults: Array<{ path: string; status: number; data: T | null } | null> = chunk.map(() => null);
    const boundary = `batch_gmail_${Date.now().toString(36)}_${offset}`;
    const payload =
      chunk
        .map(
          (relPath, idx) =>
            `--${boundary}\r\nContent-Type: application/http\r\nContent-ID: <item-${idx}>\r\n\r\nGET ${relPath} HTTP/1.1\r\n\r\n`,
        )
        .join('') + `--${boundary}--\r\n`;

    try {
      const res = await fetchWithTimeout(
        'https://gmail.googleapis.com/batch/gmail/v1',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': `multipart/mixed; boundary=${boundary}`,
          },
          body: payload,
        },
        GOOGLE_API_TIMEOUT_MS,
      );

      if (res.status === 401) {
        unauthorizedListener?.(accessToken);
        throw new GoogleApiAuthError();
      }
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        if (isQuotaOrRateLimitResponse(res.status, errText)) {
          throw new GoogleApiQuotaError(res.status, parseRetryAfterSeconds(res.headers.get('retry-after')));
        }
        throw new Error(`Batch HTTP ${res.status}`);
      }

      const rawText = await res.text();
      const parts = parseGmailMultipartBatchResponse<T>(rawText, res.headers.get('content-type'));
      if (parts.length > 0) {
        const byIndex = new Map<number, GmailBatchPartResult<T>>();
        parts.forEach((part, fallbackIdx) => {
          const idMatch = part.contentId?.match(/item-(\d+)/i);
          const idx = idMatch ? Number(idMatch[1]) : fallbackIdx;
          if (!byIndex.has(idx) || (part.status >= 200 && part.status < 300 && part.data)) {
            byIndex.set(idx, part);
          }
        });

        for (let i = 0; i < chunk.length; i++) {
          const part = byIndex.get(i);
          if (!part) continue;
          if (part.status === 401) {
            unauthorizedListener?.(accessToken);
            throw new GoogleApiAuthError();
          }
          if (isQuotaOrRateLimitResponse(part.status, part.errorText || '')) {
            throw new GoogleApiQuotaError(part.status, part.retryAfterSec);
          }
          if (part.status === 404) {
            chunkResults[i] = { path: chunk[i], status: 404, data: null };
          } else if (part.status >= 200 && part.status < 300 && part.data) {
            chunkResults[i] = { path: chunk[i], status: part.status, data: part.data };
          }
          // Any missing or non-200/non-404 part stays null and is fetched reliably below!
        }
      }
    } catch (err) {
      if (err instanceof GoogleApiAuthError || isGoogleApiQuotaError(err)) {
        throw err;
      }
      // Network/CORS/batch error: fall back per-item below
    }

    // Completeness guarantee: retry any missing/unparsed item individually with low concurrency
    const missingIndices: number[] = [];
    for (let i = 0; i < chunk.length; i++) {
      if (!chunkResults[i]) missingIndices.push(i);
    }
    if (missingIndices.length > 0) {
      const recovered = await mapWithConcurrency(missingIndices, GOOGLE_BATCH_CONCURRENCY, async (idx) => {
        const res = await fetchSingleGmailPathFallback<T>(accessToken, chunk[idx]);
        return { idx, res };
      });
      for (const { idx, res } of recovered) {
        chunkResults[idx] = res;
      }
    }

    for (let i = 0; i < chunk.length; i++) {
      allResults.push(chunkResults[i] || { path: chunk[i], status: 500, data: null });
    }
  }

  return allResults;
}

// --- GMAIL REST API ---
export interface GmailProfileInfo {
  emailAddress: string;
  messagesTotal: number;
  threadsTotal: number;
  historyId: string;
}

export async function fetchGmailProfileRemote(accessToken: string): Promise<GmailProfileInfo> {
  return googleFetch<GmailProfileInfo>(
    accessToken,
    'https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=emailAddress,messagesTotal,threadsTotal,historyId',
  );
}

export interface GmailHistoryChangeSet {
  historyId: string;
  changedThreadIds: string[];
  changedMessageIds: string[];
  deletedMessageIds: string[];
  expired: boolean;
  truncated?: boolean;
}

export interface RawGmailHistoryRecord {
  id?: string;
  messages?: Array<{ id?: string; threadId?: string }>;
  messagesAdded?: Array<{ message?: { id?: string; threadId?: string } }>;
  messagesDeleted?: Array<{ message?: { id?: string; threadId?: string } }>;
  labelsAdded?: Array<{ message?: { id?: string; threadId?: string }; labelIds?: string[] }>;
  labelsRemoved?: Array<{ message?: { id?: string; threadId?: string }; labelIds?: string[] }>;
}

export function parseGmailHistoryResponse(
  records: RawGmailHistoryRecord[],
  latestHistoryId: string,
): GmailHistoryChangeSet {
  const threadIds = new Set<string>();
  const messageIds = new Set<string>();
  const deletedMessageIds = new Set<string>();

  const registerMsg = (msg?: { id?: string; threadId?: string }, deleted = false) => {
    if (!msg) return;
    if (msg.threadId) threadIds.add(msg.threadId);
    if (msg.id) {
      if (deleted) deletedMessageIds.add(msg.id);
      else messageIds.add(msg.id);
    }
  };

  for (const rec of records || []) {
    for (const m of rec.messages || []) registerMsg(m);
    for (const m of rec.messagesAdded || []) registerMsg(m.message);
    for (const m of rec.messagesDeleted || []) registerMsg(m.message, true);
    for (const m of rec.labelsAdded || []) registerMsg(m.message);
    for (const m of rec.labelsRemoved || []) registerMsg(m.message);
  }

  return {
    historyId: latestHistoryId,
    changedThreadIds: Array.from(threadIds),
    changedMessageIds: Array.from(messageIds),
    deletedMessageIds: Array.from(deletedMessageIds),
    expired: false,
  };
}

export async function fetchGmailHistoryRemote(
  accessToken: string,
  startHistoryId: string,
): Promise<GmailHistoryChangeSet> {
  if (!startHistoryId) {
    return { historyId: '', changedThreadIds: [], changedMessageIds: [], deletedMessageIds: [], expired: true };
  }
  const allRecords: RawGmailHistoryRecord[] = [];
  let latestHistoryId = startHistoryId;
  let pageToken: string | undefined;

  for (let page = 0; page < 3; page++) {
    const params = new URLSearchParams({
      startHistoryId,
      maxResults: '500',
      fields:
        'historyId,nextPageToken,history(messages(id,threadId),messagesAdded/message(id,threadId),messagesDeleted/message(id,threadId),labelsAdded/message(id,threadId),labelsRemoved/message(id,threadId))',
    });
    params.append('historyTypes', 'messageAdded');
    params.append('historyTypes', 'messageDeleted');
    params.append('historyTypes', 'labelAdded');
    params.append('historyTypes', 'labelRemoved');
    if (pageToken) params.set('pageToken', pageToken);

    try {
      const data = await googleFetch<{
        history?: RawGmailHistoryRecord[];
        historyId?: string;
        nextPageToken?: string;
      }>(
        accessToken,
        `https://gmail.googleapis.com/gmail/v1/users/me/history?${params.toString()}`,
      );
      if (data.history?.length) allRecords.push(...data.history);
      if (data.historyId) latestHistoryId = data.historyId;
      pageToken = data.nextPageToken;
      if (!pageToken) break;
    } catch (err) {
      if (err instanceof Error && /\(404\)/.test(err.message)) {
        return {
          historyId: startHistoryId,
          changedThreadIds: [],
          changedMessageIds: [],
          deletedMessageIds: [],
          expired: true,
        };
      }
      throw err;
    }
  }

  return { ...parseGmailHistoryResponse(allRecords, latestHistoryId), truncated: Boolean(pageToken) };
}

export async function fetchGmailSystemLabelCountsRemote(
  accessToken: string,
  options?: { profileThreadsTotal?: number },
): Promise<GmailRemoteFolderCounts> {
  const systemIds = ['INBOX', 'STARRED', 'IMPORTANT', 'SENT', 'DRAFT', 'SPAM', 'TRASH'];
  const paths = systemIds.map(
    (id) => `/gmail/v1/users/me/labels/${encodeURIComponent(id)}?fields=id,threadsTotal,threadsUnread,messagesTotal,messagesUnread`,
  );

  const batchResults = await gmailBatchGetJsonRemote<{
    id: string;
    threadsTotal?: number;
    threadsUnread?: number;
    messagesTotal?: number;
    messagesUnread?: number;
  }>(accessToken, paths);

  const byId = new Map<string, { threadsTotal: number; threadsUnread: number }>();
  for (const res of batchResults) {
    const r = res.data;
    if (!r?.id) continue;
    byId.set(r.id, {
      threadsTotal: r.threadsTotal ?? r.messagesTotal ?? 0,
      threadsUnread: r.threadsUnread ?? r.messagesUnread ?? 0,
    });
  }

  // Explicitly recover INBOX label counts if the batch omitted INBOX
  if (!byId.has('INBOX')) {
    const singleInbox = await fetchSingleGmailPathFallback<{
      id: string;
      threadsTotal?: number;
      threadsUnread?: number;
      messagesTotal?: number;
      messagesUnread?: number;
    }>(
      accessToken,
      '/gmail/v1/users/me/labels/INBOX?fields=id,threadsTotal,threadsUnread,messagesTotal,messagesUnread',
    );
    if (singleInbox.data?.id) {
      byId.set('INBOX', {
        threadsTotal: singleInbox.data.threadsTotal ?? singleInbox.data.messagesTotal ?? 0,
        threadsUnread: singleInbox.data.threadsUnread ?? singleInbox.data.messagesUnread ?? 0,
      });
    }
  }

  const profileThreadsTotal = options?.profileThreadsTotal;
  const inbox = byId.get('INBOX');
  const spam = byId.get('SPAM');
  const trash = byId.get('TRASH');
  const allNonSpamTrash =
    typeof profileThreadsTotal === 'number'
      ? Math.max(0, profileThreadsTotal - (spam?.threadsTotal ?? 0) - (trash?.threadsTotal ?? 0))
      : undefined;

  return {
    inboxUnread: inbox?.threadsUnread,
    inboxTotal: inbox?.threadsTotal,
    starred: byId.get('STARRED')?.threadsTotal,
    important: byId.get('IMPORTANT')?.threadsTotal,
    sent: byId.get('SENT')?.threadsTotal,
    drafts: byId.get('DRAFT')?.threadsTotal,
    spam: spam?.threadsTotal,
    trash: trash?.threadsTotal,
    all: allNonSpamTrash,
  };
}

async function fetchDraftIdMapRemote(accessToken: string): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    const res = await googleFetch<{ drafts?: Array<{ id: string; message?: { id?: string } }> }>(
      accessToken,
      'https://gmail.googleapis.com/gmail/v1/users/me/drafts?maxResults=25&fields=drafts(id,message/id)',
    );
    for (const d of res.drafts || []) {
      if (d.id && d.message?.id) {
        map.set(d.message.id, d.id);
      }
    }
  } catch (err) {
    if (err instanceof GoogleApiAuthError || isGoogleApiQuotaError(err)) throw err;
    // non-fatal
  }
  return map;
}

function mergeMetadataWithCachedBody(fresh: EmailItem, cached?: EmailItem): EmailItem {
  if (!cached || !cached.bodyLoaded) return fresh;
  const freshIds = fresh.messageIds || [fresh.id];
  const cachedIds = cached.messageIds || [cached.id];
  const sameMessages =
    freshIds.length === cachedIds.length && freshIds.every((id, idx) => id === cachedIds[idx]);
  if (!sameMessages) return fresh;

  const freshMsgById = new Map((fresh.messages || []).map((m) => [String(m.id), m]));
  const mergedMessages =
    cached.messages && cached.messages.length > 0
      ? cached.messages.map((cm) => {
          const fm = freshMsgById.get(String(cm.id));
          return fm ? { ...cm, labelIds: fm.labelIds ?? cm.labelIds } : cm;
        })
      : fresh.messages;

  return {
    ...fresh,
    body: cached.body || fresh.body,
    bodyLoaded: true,
    hasAttachment: Boolean(fresh.hasAttachment || cached.hasAttachment),
    attachments: cached.attachments || fresh.attachments,
    messages: mergedMessages,
  };
}

export async function batchGetGmailThreadsRemote(
  accessToken: string,
  threadEntries: Array<{ id: string; historyId?: string }>,
  options?: {
    format?: 'metadata' | 'full';
    draftIdMap?: Map<string, string>;
    cachedByThreadId?: Map<string, EmailItem>;
    attachmentThreadIds?: Set<string>;
    forceHasAttachment?: boolean;
    forceRefresh?: boolean;
    expectInbox?: boolean;
  },
): Promise<{ items: EmailItem[]; deletedThreadIds: string[] }> {
  const format = options?.format || 'metadata';
  const query = format === 'full' ? GMAIL_FULL_QUERY : GMAIL_METADATA_QUERY;
  const cachedByThreadId = options?.cachedByThreadId;
  const attachmentThreadIds = options?.attachmentThreadIds;
  const forceRefresh = Boolean(options?.forceRefresh);
  const expectInbox = Boolean(options?.expectInbox);

  const items: EmailItem[] = [];
  const deletedThreadIds: string[] = [];
  const toFetch: Array<{ id: string; historyId?: string }> = [];

  for (const entry of threadEntries) {
    if (!entry?.id) continue;
    const cached = cachedByThreadId?.get(entry.id);
    const cachedMatchesInbox =
      !expectInbox ||
      Boolean(cached && (cached.folder === 'inbox' || (cached.rawLabelIds || []).includes('INBOX')));
    if (
      !forceRefresh &&
      format === 'metadata' &&
      cached &&
      cachedMatchesInbox &&
      entry.historyId &&
      cached.threadHistoryId &&
      cached.threadHistoryId === entry.historyId
    ) {
      const hasAttachment =
        Boolean(options?.forceHasAttachment) ||
        Boolean(attachmentThreadIds?.has(entry.id)) ||
        Boolean(cached.hasAttachment);
      items.push(hasAttachment === cached.hasAttachment ? cached : { ...cached, hasAttachment });
      continue;
    }
    toFetch.push(entry);
  }

  if (toFetch.length === 0) {
    return { items, deletedThreadIds };
  }

  const paths = toFetch.map(
    (entry) => `/gmail/v1/users/me/threads/${encodeURIComponent(entry.id)}?${query}`,
  );
  const responses = await gmailBatchGetJsonRemote<{
    id?: string;
    historyId?: string;
    messages?: RawGmailMessage[];
  }>(accessToken, paths);

  const failedEntries: Array<{ id: string; historyId?: string }> = [];

  responses.forEach((resp, idx) => {
    const entry = toFetch[idx];
    if (resp.status === 404) {
      deletedThreadIds.push(entry.id);
      return;
    }
    if (!resp.data || !Array.isArray(resp.data.messages) || resp.data.messages.length === 0) {
      failedEntries.push(entry);
      return;
    }
    const parsed = parseGmailThreadToEmailItem(resp.data, options?.draftIdMap, {
      bodyLoaded: format === 'full',
      hasAttachmentOverride: Boolean(options?.forceHasAttachment) || Boolean(attachmentThreadIds?.has(entry.id)),
      threadHistoryId: resp.data.historyId || entry.historyId,
    });
    if (!parsed) {
      failedEntries.push(entry);
      return;
    }
    const merged =
      format === 'metadata'
        ? mergeMetadataWithCachedBody(parsed, cachedByThreadId?.get(entry.id))
        : parsed;
    items.push(merged);
  });

  if (failedEntries.length > 0) {
    const recovered = await mapWithConcurrency(failedEntries, GOOGLE_BATCH_CONCURRENCY, async (entry) => {
      const single = await fetchGmailThreadAsEmailItemRemote(
        accessToken,
        entry.id,
        options?.draftIdMap,
        format,
      ).catch((err) => {
        if (err instanceof GoogleApiAuthError || isGoogleApiQuotaError(err)) throw err;
        return null;
      });
      if (!single) return null;
      const withAttachment =
        Boolean(options?.forceHasAttachment) || Boolean(attachmentThreadIds?.has(entry.id))
          ? { ...single, hasAttachment: true }
          : single;
      return format === 'metadata'
        ? mergeMetadataWithCachedBody(withAttachment, cachedByThreadId?.get(entry.id))
        : withAttachment;
    });
    for (const item of recovered) {
      if (item) items.push(item);
    }
  }

  return { items, deletedThreadIds };
}

export async function fetchGmailThreadAsEmailItemRemote(
  accessToken: string,
  threadId: string,
  draftIdMap?: Map<string, string>,
  format: 'metadata' | 'full' = 'metadata',
): Promise<EmailItem | null> {
  try {
    const query = format === 'full' ? GMAIL_FULL_QUERY : GMAIL_METADATA_QUERY;
    const thread = await googleFetch<{ id?: string; historyId?: string; messages?: RawGmailMessage[] }>(
      accessToken,
      `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?${query}`,
    );
    return parseGmailThreadToEmailItem(thread, draftIdMap, {
      bodyLoaded: format === 'full',
      threadHistoryId: thread.historyId,
    });
  } catch (err) {
    if (err instanceof Error && /\(404\)/.test(err.message)) {
      return null;
    }
    throw err;
  }
}

export async function fetchGmailFolderMessagesPagedRemote(
  accessToken: string,
  folder: string,
  maxResults = 25,
  options?: { pageToken?: string; cachedByThreadId?: Map<string, EmailItem> },
): Promise<{ emails: EmailItem[]; nextPageToken?: string }> {
  const params = new URLSearchParams({
    maxResults: String(maxResults),
    fields: 'threads(id,historyId),nextPageToken',
  });
  let needsDraftMap = false;

  switch (folder) {
    case 'inbox':
      params.set('labelIds', 'INBOX');
      break;
    case 'starred':
      params.set('labelIds', 'STARRED');
      break;
    case 'important':
      params.set('labelIds', 'IMPORTANT');
      break;
    case 'sent':
      params.set('labelIds', 'SENT');
      break;
    case 'drafts':
      params.set('labelIds', 'DRAFT');
      needsDraftMap = true;
      break;
    case 'spam':
      params.set('labelIds', 'SPAM');
      params.set('includeSpamTrash', 'true');
      break;
    case 'trash':
      params.set('labelIds', 'TRASH');
      params.set('includeSpamTrash', 'true');
      break;
    case 'all':
      break;
    default:
      if (folder && !['snoozed', 'scheduled'].includes(folder)) {
        params.set('labelIds', folder);
      } else {
        return { emails: [] };
      }
      break;
  }

  if (options?.pageToken) {
    params.set('pageToken', options.pageToken);
  }

  const [list, draftMap] = await Promise.all([
    googleFetch<{ threads?: Array<{ id: string; historyId?: string }>; nextPageToken?: string }>(
      accessToken,
      `https://gmail.googleapis.com/gmail/v1/users/me/threads?${params.toString()}`,
    ),
    needsDraftMap && !options?.pageToken ? fetchDraftIdMapRemote(accessToken) : Promise.resolve(undefined),
  ]);

  const seen = new Set<string>();
  const entries: Array<{ id: string; historyId?: string }> = [];
  for (const t of (list.threads || []).slice(0, maxResults)) {
    if (t?.id && !seen.has(t.id)) {
      seen.add(t.id);
      entries.push(t);
    }
  }

  const { items } = await batchGetGmailThreadsRemote(accessToken, entries, {
    format: 'metadata',
    draftIdMap: draftMap,
    cachedByThreadId: options?.cachedByThreadId,
  });
  return {
    emails: deduplicateAndGroupEmailsByThread(items),
    nextPageToken: list.nextPageToken,
  };
}

export async function fetchGmailFolderMessagesRemote(
  accessToken: string,
  folder: string,
  maxResults = 25,
  options?: { cachedByThreadId?: Map<string, EmailItem> },
): Promise<EmailItem[]> {
  const res = await fetchGmailFolderMessagesPagedRemote(accessToken, folder, maxResults, options);
  return res.emails;
}

export interface GmailInboxFetchDiagnostics {
  threadsListPage1Count: number;
  threadsListNextPagesCount: number;
  queryInInboxCount: number;
  messagesInboxThreadCount: number;
  totalCandidateThreadIds: number;
  batchFetchedCount: number;
  finalGroupedCount: number;
  resultSizeEstimate?: number;
}

export async function fetchGmailMessagesRemote(
  accessToken: string,
  maxResults = 25,
  options?: {
    cachedByThreadId?: Map<string, EmailItem>;
    forceRefresh?: boolean;
    expectedInboxTotal?: number;
    onDiagnostics?: (diag: GmailInboxFetchDiagnostics) => void;
    onNextPageToken?: (nextPageToken?: string) => void;
  },
): Promise<EmailItem[]> {
  const limit = Math.min(maxResults, 25);
  const [inboxRes, attachRes] = await Promise.all([
    googleFetch<{
      threads?: Array<{ id: string; historyId?: string }>;
      nextPageToken?: string;
      resultSizeEstimate?: number;
    }>(
      accessToken,
      `https://gmail.googleapis.com/gmail/v1/users/me/threads?labelIds=INBOX&maxResults=${limit}&fields=threads(id,historyId),nextPageToken,resultSizeEstimate`,
    ),
    googleFetch<{ threads?: Array<{ id: string }> }>(
      accessToken,
      `https://gmail.googleapis.com/gmail/v1/users/me/threads?q=has:attachment&maxResults=25&fields=threads(id)`,
    ).catch((err) => {
      if (err instanceof GoogleApiAuthError || isGoogleApiQuotaError(err)) throw err;
      return { threads: [] };
    }),
  ]);

  const attachmentThreadIds = new Set((attachRes.threads || []).map((t) => t.id).filter(Boolean));
  const seen = new Set<string>();
  const entries: Array<{ id: string; historyId?: string }> = [];
  const addEntries = (list?: Array<{ id: string; historyId?: string }>): number => {
    let added = 0;
    for (const item of list || []) {
      if (item?.id && !seen.has(item.id) && entries.length < limit) {
        seen.add(item.id);
        entries.push(item);
        added += 1;
      }
    }
    return added;
  };
  const threadsListPage1Count = addEntries(inboxRes.threads);
  let threadsListNextPagesCount = 0;

  // Gmail threads.list may return fewer threads than maxResults on a single page even when more exist
  let nextPageToken = inboxRes.nextPageToken;
  for (let page = 0; page < 2 && nextPageToken && entries.length < limit; page++) {
    const remaining = Math.max(1, limit - entries.length);
    const pageRes = await googleFetch<{
      threads?: Array<{ id: string; historyId?: string }>;
      nextPageToken?: string;
    }>(
      accessToken,
      `https://gmail.googleapis.com/gmail/v1/users/me/threads?labelIds=INBOX&maxResults=${remaining}&pageToken=${encodeURIComponent(nextPageToken)}&fields=threads(id,historyId),nextPageToken`,
    ).catch((err) => {
      if (err instanceof GoogleApiAuthError || isGoogleApiQuotaError(err)) throw err;
      return { threads: [], nextPageToken: undefined };
    });
    threadsListNextPagesCount += addEntries(pageRes.threads);
    nextPageToken = pageRes.nextPageToken;
  }

  // Cross-check with q=in:inbox and messages?labelIds=INBOX whenever fewer than min(limit, 15) threads were returned
  const targetFirstPageMin = Math.min(limit, 15);
  const expectedFloor =
    typeof options?.expectedInboxTotal === 'number' && options.expectedInboxTotal >= 0
      ? Math.min(targetFirstPageMin, options.expectedInboxTotal)
      : targetFirstPageMin;
  let queryInInboxCount = 0;
  let messagesInboxThreadCount = 0;

  if (entries.length < targetFirstPageMin && (entries.length < expectedFloor || entries.length <= 1)) {
    const fallbackInboxRes = await googleFetch<{ threads?: Array<{ id: string; historyId?: string }> }>(
      accessToken,
      `https://gmail.googleapis.com/gmail/v1/users/me/threads?q=in:inbox&maxResults=${limit}&fields=threads(id,historyId)`,
    ).catch((err) => {
      if (err instanceof GoogleApiAuthError || isGoogleApiQuotaError(err)) throw err;
      return { threads: [] };
    });
    queryInInboxCount = addEntries(fallbackInboxRes.threads);
  }

  if (entries.length < targetFirstPageMin && (entries.length < expectedFloor || entries.length <= 1)) {
    const msgListRes = await googleFetch<{ messages?: Array<{ id?: string; threadId?: string }> }>(
      accessToken,
      `https://gmail.googleapis.com/gmail/v1/users/me/messages?labelIds=INBOX&maxResults=50&fields=messages(id,threadId)`,
    ).catch((err) => {
      if (err instanceof GoogleApiAuthError || isGoogleApiQuotaError(err)) throw err;
      return { messages: [] };
    });
    const threadEntriesFromMessages: Array<{ id: string }> = [];
    for (const m of msgListRes.messages || []) {
      const tid = m?.threadId || m?.id;
      if (tid) threadEntriesFromMessages.push({ id: tid });
    }
    messagesInboxThreadCount = addEntries(threadEntriesFromMessages);
  }

  const { items } = await batchGetGmailThreadsRemote(accessToken, entries, {
    format: 'metadata',
    cachedByThreadId: options?.cachedByThreadId,
    attachmentThreadIds,
    forceRefresh: options?.forceRefresh,
    expectInbox: true,
  });
  const grouped = deduplicateAndGroupEmailsByThread(items);

  options?.onDiagnostics?.({
    threadsListPage1Count,
    threadsListNextPagesCount,
    queryInInboxCount,
    messagesInboxThreadCount,
    totalCandidateThreadIds: entries.length,
    batchFetchedCount: items.length,
    finalGroupedCount: grouped.length,
    resultSizeEstimate: inboxRes.resultSizeEstimate,
  });

  options?.onNextPageToken?.(nextPageToken);
  return grouped;
}

export async function searchGmailMessagesRemote(
  accessToken: string,
  query: string,
  maxResults = 25,
  pageToken?: string,
  options?: { cachedByThreadId?: Map<string, EmailItem> },
): Promise<{ emails: EmailItem[]; nextPageToken?: string }> {
  const params = new URLSearchParams({
    q: query,
    maxResults: String(maxResults),
    fields: 'threads(id,historyId),nextPageToken',
  });
  if (/\bin:(?:spam|trash|anywhere)\b/i.test(query)) {
    params.set('includeSpamTrash', 'true');
  }
  if (pageToken) params.set('pageToken', pageToken);
  const list = await googleFetch<{ threads?: Array<{ id: string; historyId?: string }>; nextPageToken?: string }>(
    accessToken,
    `https://gmail.googleapis.com/gmail/v1/users/me/threads?${params.toString()}`,
  );

  const seen = new Set<string>();
  const entries: Array<{ id: string; historyId?: string }> = [];
  for (const t of (list.threads || []).slice(0, maxResults)) {
    if (t?.id && !seen.has(t.id)) {
      seen.add(t.id);
      entries.push(t);
    }
  }

  const { items } = await batchGetGmailThreadsRemote(accessToken, entries, {
    format: 'metadata',
    cachedByThreadId: options?.cachedByThreadId,
    forceHasAttachment: /\bhas:attachment\b/i.test(query),
  });
  return {
    emails: deduplicateAndGroupEmailsByThread(items),
    nextPageToken: list.nextPageToken,
  };
}

export async function fetchGmailThreadRemote(
  accessToken: string,
  threadId: string,
): Promise<EmailThreadMessage[]> {
  const thread = await googleFetch<{ messages?: RawGmailMessage[] }>(
    accessToken,
    `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?${GMAIL_FULL_QUERY}`,
  );
  const unique = new Map<string, RawGmailMessage>();
  for (const m of thread.messages || []) {
    if (m?.id) unique.set(m.id, m);
  }
  return Array.from(unique.values())
    .sort((a, b) => Number(a.internalDate || 0) - Number(b.internalDate || 0))
    .map(parseGmailMessageToThreadMessage);
}

export async function fetchGmailThreadFullEmailItemRemote(
  accessToken: string,
  threadId: string,
): Promise<EmailItem | null> {
  return fetchGmailThreadAsEmailItemRemote(accessToken, threadId, undefined, 'full');
}

export async function fetchGmailAttachmentRemote(
  accessToken: string,
  messageId: string,
  attachmentId: string,
): Promise<{ data: string; size?: number }> {
  const res = await googleFetch<{ data?: string; size?: number }>(
    accessToken,
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
  );
  return {
    data: base64UrlToStandardBase64(res.data || ''),
    size: res.size,
  };
}

export async function sendGmailMessageRemote(
  accessToken: string,
  params: {
    from?: string;
    to: string;
    subject: string;
    body: string;
    cc?: string;
    bcc?: string;
    threadId?: string;
    inReplyTo?: string;
    references?: string;
    attachments?: EmailMimeAttachmentInput[];
  },
): Promise<{ id: string; threadId?: string }> {
  const raw = buildRfc2822Base64UrlEmail(params);
  const payload: { raw: string; threadId?: string } = { raw };
  if (params.threadId && !params.threadId.startsWith('local_') && !params.threadId.startsWith('draft_')) {
    payload.threadId = params.threadId;
  }
  return googleFetch<{ id: string; threadId?: string }>(
    accessToken,
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export async function saveGmailDraftRemote(
  accessToken: string,
  params: {
    draftId?: string;
    from?: string;
    to: string;
    subject: string;
    body: string;
    cc?: string;
    bcc?: string;
    threadId?: string;
    inReplyTo?: string;
    references?: string;
    attachments?: EmailMimeAttachmentInput[];
  },
): Promise<{ id: string; message?: { id: string; threadId?: string } }> {
  const raw = buildRfc2822Base64UrlEmail(params);
  const isUpdate = Boolean(params.draftId && !params.draftId.startsWith('draft_') && !params.draftId.startsWith('local_'));
  const url = isUpdate
    ? `https://gmail.googleapis.com/gmail/v1/users/me/drafts/${encodeURIComponent(params.draftId!)}`
    : 'https://gmail.googleapis.com/gmail/v1/users/me/drafts';
  const messagePayload: { raw: string; threadId?: string } = { raw };
  if (params.threadId && !params.threadId.startsWith('local_') && !params.threadId.startsWith('draft_')) {
    messagePayload.threadId = params.threadId;
  }
  return googleFetch<{ id: string; message?: { id: string; threadId?: string } }>(accessToken, url, {
    method: isUpdate ? 'PUT' : 'POST',
    body: JSON.stringify({ message: messagePayload }),
  });
}

export async function deleteGmailDraftRemote(accessToken: string, draftId: string): Promise<void> {
  await googleFetch(
    accessToken,
    `https://gmail.googleapis.com/gmail/v1/users/me/drafts/${encodeURIComponent(draftId)}`,
    { method: 'DELETE' },
  );
}

const GMAIL_LABEL_COLOR_BY_CLASS: Record<string, { backgroundColor: string; textColor: string }> = {
  'text-blue-400': { backgroundColor: '#4a86e8', textColor: '#ffffff' },
  'text-emerald-400': { backgroundColor: '#16a765', textColor: '#ffffff' },
  'text-amber-400': { backgroundColor: '#ffad46', textColor: '#000000' },
  'text-purple-400': { backgroundColor: '#a479e2', textColor: '#ffffff' },
  'text-rose-400': { backgroundColor: '#fb4c2f', textColor: '#ffffff' },
  'text-cyan-400': { backgroundColor: '#2da2bb', textColor: '#ffffff' },
};

function mapGmailBgToColorClass(bg?: string, fallbackIdx = 0): string {
  const palette = ['text-blue-400', 'text-emerald-400', 'text-amber-400', 'text-purple-400', 'text-rose-400', 'text-cyan-400'];
  const norm = (bg || '').trim().toLowerCase();
  if (!norm) return palette[fallbackIdx % palette.length];
  if (norm === '#4a86e8' || norm === '#6d9eeb' || norm === '#3c78d8') return 'text-blue-400';
  if (norm === '#16a765' || norm === '#43d692' || norm === '#0b804b') return 'text-emerald-400';
  if (norm === '#ffad46' || norm === '#fad165' || norm === '#f6c5be') return 'text-amber-400';
  if (norm === '#a479e2' || norm === '#b694e8' || norm === '#8e63ce') return 'text-purple-400';
  if (norm === '#fb4c2f' || norm === '#e66550' || norm === '#cc3a21') return 'text-rose-400';
  if (norm === '#2da2bb' || norm === '#98d7e4') return 'text-cyan-400';
  return palette[fallbackIdx % palette.length];
}

export async function fetchGmailLabelsRemote(accessToken: string): Promise<MailLabel[]> {
  const res = await googleFetch<{
    labels?: Array<{
      id: string;
      name: string;
      type?: string;
      labelListVisibility?: string;
      color?: { backgroundColor?: string; textColor?: string };
      threadsTotal?: number;
      threadsUnread?: number;
    }>;
  }>(accessToken, 'https://gmail.googleapis.com/gmail/v1/users/me/labels?fields=labels(id,name,type,labelListVisibility,color)');
  const rawUserLabels: MailLabel[] = (res.labels || [])
    .filter((l) => l.type === 'user')
    .map((l, idx) => ({
      id: l.id,
      name: l.name,
      colorClass: mapGmailBgToColorClass(l.color?.backgroundColor, idx),
      type: l.type,
      labelListVisibility: l.labelListVisibility,
      threadsTotal: l.threadsTotal,
      threadsUnread: l.threadsUnread,
    }));
  return sanitizeSidebarLabels(rawUserLabels);
}

export async function createGmailLabelRemote(
  accessToken: string,
  name: string,
  colorClass = 'text-blue-400',
): Promise<MailLabel> {
  const gmailColor = GMAIL_LABEL_COLOR_BY_CLASS[colorClass];
  const created = await googleFetch<{ id: string; name: string }>(
    accessToken,
    'https://gmail.googleapis.com/gmail/v1/users/me/labels',
    {
      method: 'POST',
      body: JSON.stringify({
        name: name.trim(),
        labelListVisibility: 'labelShow',
        messageListVisibility: 'show',
        ...(gmailColor ? { color: gmailColor } : {}),
      }),
    },
  );
  return { id: created.id, name: created.name, colorClass, type: 'user', labelListVisibility: 'labelShow' };
}

export async function deleteGmailLabelRemote(accessToken: string, labelId: string): Promise<void> {
  await googleFetch(
    accessToken,
    `https://gmail.googleapis.com/gmail/v1/users/me/labels/${encodeURIComponent(labelId)}`,
    { method: 'DELETE' },
  );
}

export async function updateGmailLabelRemote(
  accessToken: string,
  labelId: string,
  name: string,
  colorClass = 'text-blue-400',
): Promise<MailLabel> {
  const gmailColor = GMAIL_LABEL_COLOR_BY_CLASS[colorClass];
  const updated = await googleFetch<{ id: string; name: string }>(
    accessToken,
    `https://gmail.googleapis.com/gmail/v1/users/me/labels/${encodeURIComponent(labelId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        name: name.trim(),
        ...(gmailColor ? { color: gmailColor } : {}),
      }),
    },
  );
  return {
    id: updated.id || labelId,
    name: updated.name || name.trim(),
    colorClass,
    type: 'user',
    labelListVisibility: 'labelShow',
  };
}

export interface GmailSendAsAlias {
  sendAsEmail: string;
  displayName?: string;
  replyToAddress?: string;
  signature: string;
  isPrimary: boolean;
  isDefault: boolean;
  treatAsAlias?: boolean;
  verificationStatus?: string;
}

export async function fetchGmailSendAsRemote(accessToken: string): Promise<GmailSendAsAlias[]> {
  const res = await googleFetch<{
    sendAs?: Array<{
      sendAsEmail?: string;
      displayName?: string;
      replyToAddress?: string;
      signature?: string;
      isPrimary?: boolean;
      isDefault?: boolean;
      treatAsAlias?: boolean;
      verificationStatus?: string;
    }>;
  }>(accessToken, 'https://gmail.googleapis.com/gmail/v1/users/me/settings/sendAs');

  return (res.sendAs || [])
    .filter((entry) => Boolean(entry?.sendAsEmail))
    .map((entry) => ({
      sendAsEmail: String(entry.sendAsEmail).trim(),
      displayName: entry.displayName?.trim() || undefined,
      replyToAddress: entry.replyToAddress?.trim() || undefined,
      signature: entry.signature || '',
      isPrimary: Boolean(entry.isPrimary),
      isDefault: Boolean(entry.isDefault),
      treatAsAlias: entry.treatAsAlias,
      verificationStatus: entry.verificationStatus,
    }));
}

export async function updateGmailSendAsSignatureRemote(
  accessToken: string,
  sendAsEmail: string,
  signatureHtml: string,
): Promise<GmailSendAsAlias> {
  const updated = await googleFetch<{
    sendAsEmail?: string;
    displayName?: string;
    replyToAddress?: string;
    signature?: string;
    isPrimary?: boolean;
    isDefault?: boolean;
    treatAsAlias?: boolean;
    verificationStatus?: string;
  }>(
    accessToken,
    `https://gmail.googleapis.com/gmail/v1/users/me/settings/sendAs/${encodeURIComponent(sendAsEmail.trim())}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ signature: signatureHtml }),
    },
  );
  return {
    sendAsEmail: updated.sendAsEmail || sendAsEmail.trim(),
    displayName: updated.displayName?.trim() || undefined,
    replyToAddress: updated.replyToAddress?.trim() || undefined,
    signature: updated.signature ?? signatureHtml,
    isPrimary: Boolean(updated.isPrimary),
    isDefault: Boolean(updated.isDefault),
    treatAsAlias: updated.treatAsAlias,
    verificationStatus: updated.verificationStatus,
  };
}

export interface GmailVacationSettings {
  enableAutoReply: boolean;
  responseSubject?: string;
  responseBodyPlainText?: string;
  restrictToContacts?: boolean;
  startTime?: string;
  endTime?: string;
}

export async function fetchGmailVacationRemote(accessToken: string): Promise<GmailVacationSettings> {
  return googleFetch<GmailVacationSettings>(
    accessToken,
    'https://gmail.googleapis.com/gmail/v1/users/me/settings/vacation',
  );
}

export async function updateGmailVacationRemote(
  accessToken: string,
  settings: GmailVacationSettings,
): Promise<GmailVacationSettings> {
  return googleFetch<GmailVacationSettings>(
    accessToken,
    'https://gmail.googleapis.com/gmail/v1/users/me/settings/vacation',
    {
      method: 'PUT',
      body: JSON.stringify({
        enableAutoReply: Boolean(settings.enableAutoReply),
        responseSubject: settings.responseSubject || '',
        responseBodyPlainText: settings.responseBodyPlainText || '',
        restrictToContacts: Boolean(settings.restrictToContacts),
        ...(settings.startTime ? { startTime: settings.startTime } : {}),
        ...(settings.endTime ? { endTime: settings.endTime } : {}),
      }),
    },
  );
}

export async function fetchGmailFiltersRemote(accessToken: string): Promise<MailAutoFilterRule[]> {
  const res = await googleFetch<{
    filter?: Array<{
      id: string;
      criteria?: {
        from?: string;
        to?: string;
        subject?: string;
        query?: string;
        negatedQuery?: string;
        hasAttachment?: boolean;
      };
      action?: { addLabelIds?: string[]; removeLabelIds?: string[] };
    }>;
  }>(accessToken, 'https://gmail.googleapis.com/gmail/v1/users/me/settings/filters');
  return (res.filter || []).map((f) => {
    const addIds = f.action?.addLabelIds || [];
    const removeIds = f.action?.removeLabelIds || [];
    const customLabel = addIds.find((id) => !['STARRED', 'IMPORTANT', 'INBOX', 'TRASH', 'SPAM'].includes(id));
    return {
      id: f.id,
      from: f.criteria?.from,
      to: f.criteria?.to,
      subject: f.criteria?.subject,
      hasWords: f.criteria?.query,
      excludeWords: f.criteria?.negatedQuery,
      hasAttachment: f.criteria?.hasAttachment,
      applyLabelId: customLabel,
      markImportant: addIds.includes('IMPORTANT'),
      markStarred: addIds.includes('STARRED'),
      archiveImmediately: removeIds.includes('INBOX'),
    };
  });
}

export async function createGmailFilterRemote(
  accessToken: string,
  rule: Omit<MailAutoFilterRule, 'id'>,
): Promise<MailAutoFilterRule> {
  const addLabelIds: string[] = [];
  const removeLabelIds: string[] = [];
  if (rule.markImportant) addLabelIds.push('IMPORTANT');
  if (rule.markStarred) addLabelIds.push('STARRED');
  if (rule.applyLabelId && !rule.applyLabelId.startsWith('label_') && !rule.applyLabelId.startsWith('demo_')) {
    addLabelIds.push(rule.applyLabelId);
  }
  if (rule.archiveImmediately) removeLabelIds.push('INBOX');

  const created = await googleFetch<{ id: string }>(
    accessToken,
    'https://gmail.googleapis.com/gmail/v1/users/me/settings/filters',
    {
      method: 'POST',
      body: JSON.stringify({
        criteria: {
          ...(rule.from ? { from: rule.from } : {}),
          ...(rule.to ? { to: rule.to } : {}),
          ...(rule.subject ? { subject: rule.subject } : {}),
          ...(rule.hasWords ? { query: rule.hasWords } : {}),
          ...(rule.excludeWords ? { negatedQuery: rule.excludeWords } : {}),
          ...(rule.hasAttachment ? { hasAttachment: true } : {}),
        },
        action: {
          ...(addLabelIds.length > 0 ? { addLabelIds } : {}),
          ...(removeLabelIds.length > 0 ? { removeLabelIds } : {}),
        },
      }),
    },
  );
  return { ...rule, id: created.id };
}

export async function deleteGmailFilterRemote(accessToken: string, filterId: string): Promise<void> {
  await googleFetch(
    accessToken,
    `https://gmail.googleapis.com/gmail/v1/users/me/settings/filters/${encodeURIComponent(filterId)}`,
    { method: 'DELETE' },
  );
}

export async function trashGmailThreadRemote(accessToken: string, threadId: string): Promise<void> {
  await googleFetch(
    accessToken,
    `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}/trash`,
    { method: 'POST' },
  );
}

export async function untrashGmailThreadRemote(accessToken: string, threadId: string): Promise<void> {
  await googleFetch(
    accessToken,
    `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}/untrash`,
    { method: 'POST' },
  );
}

export async function modifyGmailThreadLabelsRemote(
  accessToken: string,
  threadId: string,
  params: { addLabelIds?: string[]; removeLabelIds?: string[] },
): Promise<void> {
  await googleFetch(
    accessToken,
    `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}/modify`,
    {
      method: 'POST',
      body: JSON.stringify({
        addLabelIds: params.addLabelIds ?? [],
        removeLabelIds: params.removeLabelIds ?? [],
      }),
    },
  );
}

export async function trashGmailMessageRemote(accessToken: string, messageId: string): Promise<void> {
  await googleFetch(
    accessToken,
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/trash`,
    { method: 'POST' },
  );
}

export async function untrashGmailMessageRemote(accessToken: string, messageId: string): Promise<void> {
  await googleFetch(
    accessToken,
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/untrash`,
    { method: 'POST' },
  );
}

export async function modifyGmailMessageLabelsRemote(
  accessToken: string,
  messageId: string,
  params: { addLabelIds?: string[]; removeLabelIds?: string[] },
): Promise<void> {
  await googleFetch(
    accessToken,
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/modify`,
    {
      method: 'POST',
      body: JSON.stringify({
        addLabelIds: params.addLabelIds ?? [],
        removeLabelIds: params.removeLabelIds ?? [],
      }),
    },
  );
}

export async function batchModifyGmailMessagesRemote(
  accessToken: string,
  messageIds: string[],
  params: { addLabelIds?: string[]; removeLabelIds?: string[] },
): Promise<void> {
  const uniqueIds = Array.from(
    new Set(messageIds.map((id) => id.trim()).filter((id) => Boolean(id) && !id.startsWith('local_') && !id.startsWith('draft_'))),
  );
  if (uniqueIds.length === 0) return;

  for (let i = 0; i < uniqueIds.length; i += 500) {
    const chunk = uniqueIds.slice(i, i + 500);
    await googleFetch(
      accessToken,
      'https://gmail.googleapis.com/gmail/v1/users/me/messages/batchModify',
      {
        method: 'POST',
        body: JSON.stringify({
          ids: chunk,
          addLabelIds: params.addLabelIds ?? [],
          removeLabelIds: params.removeLabelIds ?? [],
        }),
      },
    );
  }
}

// --- GOOGLE DRIVE REST API ---
export async function fetchDriveFilesRemote(
  accessToken: string,
  pageSize = 100,
  maxPages = 2,
): Promise<EnrichedDriveItem[]> {
  const collected: EnrichedDriveItem[] = [];
  let pageToken: string | undefined;
  let pages = 0;

  while (pages < maxPages) {
    const params = new URLSearchParams({
      pageSize: String(pageSize),
      fields: `nextPageToken,files(${DRIVE_FILE_FIELDS})`,
      orderBy: 'modifiedTime desc',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const data = await googleFetch<{ files?: RawDriveFile[]; nextPageToken?: string }>(
      accessToken,
      `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    );
    collected.push(...(data.files || []).map(parseDriveFileToItem));
    pages += 1;
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }

  return deduplicateDriveItems(collected);
}

export async function searchDriveFilesRemote(
  accessToken: string,
  query: string,
  pageSize = 20,
  pageToken?: string,
): Promise<{ files: EnrichedDriveItem[]; nextPageToken?: string }> {
  const escaped = query.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const params = new URLSearchParams({
    q: `name contains '${escaped}' and trashed = false`,
    pageSize: String(pageSize),
    fields: `nextPageToken,files(${DRIVE_FILE_FIELDS})`,
    orderBy: 'modifiedTime desc',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  if (pageToken) params.set('pageToken', pageToken);
  const data = await googleFetch<{ files?: RawDriveFile[]; nextPageToken?: string }>(
    accessToken,
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
  );
  return {
    files: deduplicateDriveItems((data.files || []).map(parseDriveFileToItem)),
    nextPageToken: data.nextPageToken,
  };
}

export async function createDriveFileRemote(
  accessToken: string,
  params: { name: string; type: string; parentId?: string | null },
): Promise<EnrichedDriveItem> {
  const mimeType = mapAppTypeToDriveMime(params.type);
  const body: Record<string, unknown> = { name: params.name, mimeType };
  if (params.parentId) body.parents = [params.parentId];
  const fields = encodeURIComponent(DRIVE_FILE_FIELDS);
  const created = await googleFetch<RawDriveFile>(
    accessToken,
    `https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=${fields}`,
    { method: 'POST', body: JSON.stringify(body) },
  );
  return parseDriveFileToItem(created);
}

export async function uploadDriveFileMultipartRemote(
  accessToken: string,
  params: { name: string; mimeType: string; base64Data: string; parentId?: string | null },
): Promise<EnrichedDriveItem> {
  const boundary = `drive_upload_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const metadata: Record<string, unknown> = {
    name: params.name,
    mimeType: params.mimeType || 'application/octet-stream',
  };
  if (params.parentId) metadata.parents = [params.parentId];
  const cleanB64 = stripDataUrlPrefix(params.base64Data);
  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${params.mimeType || 'application/octet-stream'}`,
    'Content-Transfer-Encoding: base64',
    '',
    cleanB64,
    `--${boundary}--`,
  ].join('\r\n');
  const fields = encodeURIComponent(DRIVE_FILE_FIELDS);
  const created = await googleFetch<RawDriveFile>(
    accessToken,
    `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=${fields}`,
    {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body: multipartBody,
    },
  );
  return parseDriveFileToItem(created);
}

export async function copyDriveFileRemote(
  accessToken: string,
  fileId: string,
  name: string,
): Promise<EnrichedDriveItem> {
  const fields = encodeURIComponent(DRIVE_FILE_FIELDS);
  const copied = await googleFetch<RawDriveFile>(
    accessToken,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/copy?supportsAllDrives=true&fields=${fields}`,
    { method: 'POST', body: JSON.stringify({ name }) },
  );
  return parseDriveFileToItem(copied);
}

export async function emptyDriveTrashRemote(accessToken: string): Promise<void> {
  await googleFetch(accessToken, 'https://www.googleapis.com/drive/v3/files/trash', {
    method: 'DELETE',
  });
}

export async function fetchDrivePermissionsRemote(accessToken: string, fileId: string): Promise<Permission[]> {
  const res = await googleFetch<{
    permissions?: Array<{
      id: string;
      displayName?: string;
      emailAddress?: string;
      role?: string;
      type?: string;
      photoLink?: string;
    }>;
  }>(
    accessToken,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions?fields=permissions(id,displayName,emailAddress,role,type,photoLink)`,
  );
  return (res.permissions || [])
    .filter((p) => p.emailAddress || p.type === 'anyone')
    .map((p) => ({
      id: p.id,
      name: p.displayName || (p.type === 'anyone' ? 'Qualquer pessoa com o link' : p.emailAddress?.split('@')[0] || 'Usuário'),
      email: p.emailAddress || 'anyone@link',
      role: p.role === 'owner' ? 'owner' : p.role === 'writer' || p.role === 'organizer' ? 'editor' : 'viewer',
      avatar: p.photoLink,
    }));
}

export async function createDrivePermissionRemote(
  accessToken: string,
  fileId: string,
  email: string,
  role: 'owner' | 'editor' | 'viewer',
): Promise<{ id: string }> {
  const driveRole = role === 'editor' ? 'writer' : 'reader';
  return googleFetch<{ id: string }>(
    accessToken,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions?sendNotificationEmail=true`,
    {
      method: 'POST',
      body: JSON.stringify({
        type: 'user',
        role: driveRole,
        emailAddress: email.trim(),
      }),
    },
  );
}

export async function deleteDrivePermissionRemote(
  accessToken: string,
  fileId: string,
  permissionId: string,
): Promise<void> {
  await googleFetch(
    accessToken,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions/${encodeURIComponent(permissionId)}`,
    { method: 'DELETE' },
  );
}

export async function fetchDriveRevisionsRemote(accessToken: string, fileId: string): Promise<FileVersion[]> {
  const res = await googleFetch<{
    revisions?: Array<{
      id: string;
      modifiedTime?: string;
      size?: string;
      lastModifyingUser?: { displayName?: string; emailAddress?: string };
    }>;
  }>(
    accessToken,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/revisions?fields=revisions(id,modifiedTime,size,lastModifyingUser(displayName,emailAddress))`,
  );
  return (res.revisions || [])
    .reverse()
    .map((r) => ({
      id: r.id,
      date: r.modifiedTime
        ? new Date(r.modifiedTime).toLocaleString('pt-BR', {
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          })
        : 'Recente',
      author: r.lastModifyingUser?.displayName || r.lastModifyingUser?.emailAddress || 'Você',
      size: formatDriveBytes(r.size),
    }));
}

export async function fetchDriveModifiedTimeRemote(
  accessToken: string,
  fileId: string,
): Promise<{ modifiedTime: string; byMe: boolean }> {
  const res = await googleFetch<{ modifiedTime?: string; lastModifyingUser?: { me?: boolean } }>(
    accessToken,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=modifiedTime,lastModifyingUser(me)&supportsAllDrives=true`,
  );
  return { modifiedTime: res?.modifiedTime || '', byMe: res?.lastModifyingUser?.me === true };
}

export async function updateDriveFileContentRemote(
  accessToken: string,
  fileId: string,
  content: Blob,
): Promise<void> {
  await googleFetch(
    accessToken,
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&supportsAllDrives=true`,
    { method: 'PATCH', headers: { 'Content-Type': content.type || 'application/octet-stream' }, body: content },
  );
}

export async function downloadDriveRevisionBlobRemote(
  accessToken: string,
  fileId: string,
  revisionId: string,
): Promise<Blob> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/revisions/${encodeURIComponent(revisionId)}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!res.ok) throw new Error(`Google API (${res.status}): não foi possível baixar essa versão.`);
  return res.blob();
}

export interface DriveStorageQuota {
  limitBytes: number;
  usageBytes: number;
  usageInDriveBytes: number;
  usageInDriveTrashBytes: number;
}

export async function fetchDriveStorageQuotaRemote(accessToken: string): Promise<DriveStorageQuota> {
  const res = await googleFetch<{
    storageQuota?: {
      limit?: string;
      usage?: string;
      usageInDrive?: string;
      usageInDriveTrash?: string;
    };
  }>(accessToken, 'https://www.googleapis.com/drive/v3/about?fields=storageQuota');
  const q = res.storageQuota || {};
  return {
    limitBytes: Number(q.limit) || 15 * 1024 * 1024 * 1024,
    usageBytes: Number(q.usage) || 0,
    usageInDriveBytes: Number(q.usageInDrive) || 0,
    usageInDriveTrashBytes: Number(q.usageInDriveTrash) || 0,
  };
}

export async function renameDriveFileRemote(accessToken: string, fileId: string, name: string): Promise<void> {
  await googleFetch(accessToken, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  });
}

export async function trashDriveFileRemote(accessToken: string, fileId: string, trashed = true): Promise<void> {
  await googleFetch(accessToken, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
    method: 'PATCH',
    body: JSON.stringify({ trashed }),
  });
}

export async function deleteDriveFileRemote(accessToken: string, fileId: string): Promise<void> {
  await googleFetch(accessToken, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
    method: 'DELETE',
  });
}

export async function starDriveFileRemote(
  accessToken: string,
  fileId: string,
  starred: boolean,
): Promise<void> {
  await googleFetch(accessToken, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
    method: 'PATCH',
    body: JSON.stringify({ starred }),
  });
}

export async function moveDriveFileRemote(
  accessToken: string,
  fileId: string,
  newParentId: string | null,
  previousParentId?: string | null,
): Promise<void> {
  const params = new URLSearchParams({ supportsAllDrives: 'true' });
  if (newParentId) params.set('addParents', newParentId);
  if (previousParentId && previousParentId !== newParentId) {
    params.set('removeParents', previousParentId);
  }
  const qs = params.toString();
  await googleFetch(
    accessToken,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}${qs ? `?${qs}` : ''}`,
    { method: 'PATCH', body: JSON.stringify({}) },
  );
}

export async function updateDriveFileMetadataRemote(
  accessToken: string,
  fileId: string,
  patch: { description?: string; folderColorRgb?: string },
): Promise<void> {
  const body: Record<string, unknown> = {};
  if (patch.description !== undefined) body.description = patch.description;
  if (patch.folderColorRgb !== undefined) body.folderColorRgb = patch.folderColorRgb;
  if (Object.keys(body).length === 0) return;
  await googleFetch(
    accessToken,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`,
    { method: 'PATCH', body: JSON.stringify(body) },
  );
}

export async function fetchSharedDrivesRemote(
  accessToken: string,
  accountMeta: { accountId: string; accountEmail: string; accountColor?: string },
): Promise<SharedDriveItem[]> {
  try {
    const res = await googleFetch<{
      drives?: Array<{ id?: string; name?: string; backgroundImageLink?: string }>;
    }>(
      accessToken,
      'https://www.googleapis.com/drive/v3/drives?pageSize=50&fields=drives(id,name,backgroundImageLink)',
    );
    return (res.drives || [])
      .filter((d) => Boolean(d.id && d.name))
      .map((d) => ({
        id: d.id as string,
        name: d.name as string,
        accountId: accountMeta.accountId,
        accountEmail: accountMeta.accountEmail,
        accountColor: accountMeta.accountColor,
        backgroundImageLink: d.backgroundImageLink,
      }));
  } catch {
    return [];
  }
}

export async function fetchDriveCommentsRemote(
  accessToken: string,
  fileId: string,
): Promise<DriveCommentItem[]> {
  const res = await googleFetch<{
    comments?: Array<{
      id?: string;
      content?: string;
      createdTime?: string;
      resolved?: boolean;
      author?: { displayName?: string; photoLink?: string };
    }>;
  }>(
    accessToken,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/comments?fields=comments(id,content,createdTime,resolved,author(displayName,photoLink))&pageSize=30`,
  );
  return (res.comments || [])
    .filter((c) => Boolean(c.id && c.content))
    .map((c) => ({
      id: c.id as string,
      authorName: c.author?.displayName || 'Colaborador',
      authorPhoto: c.author?.photoLink,
      content: c.content || '',
      createdTime: c.createdTime || new Date().toISOString(),
      resolved: Boolean(c.resolved),
    }));
}

export async function createDriveCommentRemote(
  accessToken: string,
  fileId: string,
  content: string,
): Promise<DriveCommentItem> {
  const created = await googleFetch<{
    id?: string;
    content?: string;
    createdTime?: string;
    resolved?: boolean;
    author?: { displayName?: string; photoLink?: string };
  }>(
    accessToken,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/comments?fields=id,content,createdTime,resolved,author(displayName,photoLink)`,
    {
      method: 'POST',
      body: JSON.stringify({ content: content.trim() }),
    },
  );
  return {
    id: created.id || `cmt_${Date.now()}`,
    authorName: created.author?.displayName || 'Você',
    authorPhoto: created.author?.photoLink,
    content: created.content || content.trim(),
    createdTime: created.createdTime || new Date().toISOString(),
    resolved: Boolean(created.resolved),
  };
}

export async function downloadDriveFileBlobRemote(
  accessToken: string,
  fileId: string,
  options?: { exportMimeType?: string },
): Promise<Blob> {
  const url = options?.exportMimeType
    ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent(options.exportMimeType)}`
    : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;
  const res = await fetchWithTimeout(
    url,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    GOOGLE_API_TIMEOUT_MS,
  );
  if (res.status === 401) {
    const errText = await res.text().catch(() => '');
    if (isScopeOrPermission401Error(errText)) {
      throw new Error(`Permissão insuficiente para baixar arquivo (401): ${errText.slice(0, 160)}`);
    }
    unauthorizedListener?.(accessToken);
    throw new GoogleApiAuthError();
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google Drive Download (${res.status}): ${errText.slice(0, 180)}`);
  }
  return await res.blob();
}

export async function setDriveAnyonePermissionRemote(
  accessToken: string,
  fileId: string,
  enabled: boolean,
  role: 'viewer' | 'commenter' | 'editor' = 'viewer',
): Promise<void> {
  const existing = await googleFetch<{
    permissions?: Array<{ id: string; type?: string; role?: string }>;
  }>(
    accessToken,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions?fields=permissions(id,type,role)`,
  );
  const anyonePerm = (existing.permissions || []).find((p) => p.type === 'anyone');
  const driveRole = role === 'editor' ? 'writer' : role === 'commenter' ? 'commenter' : 'reader';

  if (!enabled) {
    if (anyonePerm?.id) {
      await googleFetch(
        accessToken,
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions/${encodeURIComponent(anyonePerm.id)}`,
        { method: 'DELETE' },
      );
    }
    return;
  }

  if (anyonePerm?.id) {
    await googleFetch(
      accessToken,
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions/${encodeURIComponent(anyonePerm.id)}`,
      { method: 'PATCH', body: JSON.stringify({ role: driveRole }) },
    );
  } else {
    await googleFetch(
      accessToken,
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions`,
      { method: 'POST', body: JSON.stringify({ type: 'anyone', role: driveRole }) },
    );
  }
}

// --- GOOGLE DOCS / SHEETS / SLIDES REST APIs ---
export async function fetchGoogleDocHtmlRemote(accessToken: string, documentId: string): Promise<string> {
  const doc = await googleFetch<Parameters<typeof extractHtmlFromGoogleDoc>[0]>(
    accessToken,
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`,
  );
  return extractHtmlFromGoogleDoc(doc);
}

export async function updateGoogleDocTextRemote(
  accessToken: string,
  documentId: string,
  plainText: string,
): Promise<void> {
  const doc = await googleFetch<{ body?: { content?: Array<{ endIndex?: number }> } }>(
    accessToken,
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`,
  );
  const content = doc.body?.content ?? [];
  const lastEnd = content[content.length - 1]?.endIndex ?? 1;
  const requests: Record<string, unknown>[] = [];
  if (lastEnd > 2) {
    requests.push({ deleteContentRange: { range: { startIndex: 1, endIndex: lastEnd - 1 } } });
  }
  if (plainText) {
    requests.push({ insertText: { location: { index: 1 }, text: plainText } });
  }
  if (!requests.length) return;
  await googleFetch(
    accessToken,
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}:batchUpdate`,
    { method: 'POST', body: JSON.stringify({ requests }) },
  );
}

export async function updateGoogleDocRichRemote(
  accessToken: string,
  documentId: string,
  htmlOrBase64: string,
): Promise<void> {
  const doc = await googleFetch<{ body?: { content?: Array<{ endIndex?: number }> } }>(
    accessToken,
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`,
  );
  const content = doc.body?.content ?? [];
  const lastEnd = content[content.length - 1]?.endIndex ?? 1;
  const requests = buildGoogleDocsRichRequests(htmlOrBase64, lastEnd);
  if (!requests.length) return;
  await googleFetch(
    accessToken,
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}:batchUpdate`,
    { method: 'POST', body: JSON.stringify({ requests }) },
  );
}

export async function fetchGoogleSheetGridRemote(
  accessToken: string,
  spreadsheetId: string,
): Promise<{ sheetName: string; grid: Record<string, string>; tabs?: RemoteSpreadsheetTabData[]; truncated?: boolean }> {
  const meta = await googleFetch<{
    sheets?: Array<{
      properties?: { sheetId?: number; title?: string; gridProperties?: { rowCount?: number; columnCount?: number } };
    }>;
  }>(
    accessToken,
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title,gridProperties)`,
  );
  let truncated = (meta.sheets || []).length > 12;
  const rawSheets = (meta.sheets || []).slice(0, 12);
  if (rawSheets.length === 0) {
    return { sheetName: 'Sheet1', grid: {}, tabs: [{ sheetId: 0, name: 'Sheet1', grid: {} }] };
  }
  const rangesParam = rawSheets
    .map((s) => {
      const rowCount = s.properties?.gridProperties?.rowCount ?? 100;
      const colCount = s.properties?.gridProperties?.columnCount ?? 26;
      if (rowCount > SHEET_READ_MAX_ROWS || colCount > SHEET_READ_MAX_COLS) truncated = true;
      const end = `${columnLetters(Math.min(colCount, SHEET_READ_MAX_COLS))}${Math.min(rowCount, SHEET_READ_MAX_ROWS)}`;
      const title = (s.properties?.title || 'Sheet1').replace(/'/g, "''");
      return `ranges=${encodeURIComponent(`'${title}'!A1:${end}`)}`;
    })
    .join('&');
  const batchRes = await googleFetch<{ valueRanges?: Array<{ values?: unknown[][] }> }>(
    accessToken,
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?${rangesParam}&valueRenderOption=FORMULA&dateTimeRenderOption=FORMATTED_STRING`,
  );
  const tabs: RemoteSpreadsheetTabData[] = rawSheets.map((s, idx) => {
    const title = s.properties?.title || `Página${idx + 1}`;
    const values = batchRes.valueRanges?.[idx]?.values ?? [];
    const extracted = extractGridFromGoogleSheet(title, values);
    return {
      extent: {
        rows: values.length,
        cols: Math.max(0, ...values.map((r) => r.length)),
        ...((s.properties?.gridProperties?.rowCount ?? 0) > SHEET_READ_MAX_ROWS ? { clippedRows: true } : {}),
        ...((s.properties?.gridProperties?.columnCount ?? 0) > SHEET_READ_MAX_COLS ? { clippedCols: true } : {}),
      },
      sheetId: s.properties?.sheetId ?? idx,
      name: extracted.sheetName,
      grid: extracted.grid,
    };
  });
  return {
    sheetName: tabs[0].name,
    grid: tabs[0].grid,
    tabs,
    ...(truncated ? { truncated } : {}),
  };
}

// Plain numbers go as JSON numbers so the spreadsheet locale cannot reinterpret "1.5".
function toSheetValues(values: string[][]): Array<Array<string | number>> {
  return values.map((row) =>
    row.map((cell) => (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(cell) ? Number(cell) : cell)),
  );
}

export interface SheetExtent {
  rows: number;
  cols: number;
  clippedRows?: boolean;
  clippedCols?: boolean;
  /** Cell values as read; only cells that differ from them are written back. */
  grid?: Record<string, string>;
}

const SHEET_READ_MAX_ROWS = 2000;
const SHEET_READ_MAX_COLS = 52;

function columnLetters(n: number): string {
  let out = '';
  for (let i = n; i > 0; i = Math.floor((i - 1) / 26)) out = String.fromCharCode(65 + ((i - 1) % 26)) + out;
  return out;
}

/** Whether writing these cells would reach past what was read of a clipped tab. */
export function exceedsReadWindow(cells: Record<string, { raw?: string } | string>, extent?: SheetExtent): boolean {
  if (!extent?.clippedRows && !extent?.clippedCols) return false;
  const lastColumn = columnLetters(SHEET_READ_MAX_COLS);
  return Object.entries(cells || {}).some(([id, cell]) => {
    const match = /^([A-Z]+)(\d+)$/i.exec(id.trim());
    if (!match || (typeof cell === 'string' ? cell : (cell?.raw ?? '')) === '') return false;
    const col = match[1].toUpperCase();
    return (
      (Boolean(extent.clippedRows) && Number(match[2]) > SHEET_READ_MAX_ROWS) ||
      (Boolean(extent.clippedCols) &&
        (col.length > lastColumn.length || (col.length === lastColumn.length && col > lastColumn)))
    );
  });
}

function changedCellRanges(sheetName: string, values: string[][], grid: Record<string, string>) {
  const name = `'${sheetName.replace(/'/g, "''")}'`;
  const next: Record<string, string> = {};
  values.forEach((row, r) =>
    row.forEach((cell, c) => {
      if (cell !== '') next[`${columnLetters(c + 1)}${r + 1}`] = cell;
    }),
  );
  const changed = Array.from(new Set([...Object.keys(next), ...Object.keys(grid)])).filter(
    (id) => (next[id] ?? '') !== (grid[id] ?? ''),
  );
  return changed.map((id) => ({ range: `${name}!${id}`, values: toSheetValues([[next[id] ?? '']]) }));
}

async function writeSheetRanges(
  accessToken: string,
  spreadsheetId: string,
  data: Array<{ range: string; values: Array<Array<string | number>> }>,
): Promise<void> {
  if (data.length === 0) return;
  await googleFetch(
    accessToken,
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    { method: 'POST', body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data }) },
  );
}

/** Cells that held data when the tab was read and that the new matrix no longer covers. */
function leftoverSheetRanges(sheetName: string, values: string[][], loaded?: SheetExtent): string[] {
  if (!loaded || loaded.rows < 1 || loaded.cols < 1) return [];
  const rows = values.length;
  const cols = Math.max(0, ...values.map((r) => r.length));
  const name = `'${sheetName.replace(/'/g, "''")}'`;
  const ranges: string[] = [];
  if (loaded.rows > rows) ranges.push(`${name}!A${rows + 1}:${columnLetters(loaded.cols)}${loaded.rows}`);
  if (loaded.cols > cols && rows > 0) {
    ranges.push(`${name}!${columnLetters(cols + 1)}1:${columnLetters(loaded.cols)}${Math.min(rows, loaded.rows)}`);
  }
  return ranges;
}

async function clearSheetRanges(accessToken: string, spreadsheetId: string, ranges: string[]): Promise<void> {
  if (ranges.length === 0) return;
  await googleFetch(
    accessToken,
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    { method: 'POST', body: JSON.stringify({ ranges }) },
  );
}

export async function updateGoogleSheetValuesRemote(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string,
  values: string[][],
  loaded?: SheetExtent,
): Promise<void> {
  if (loaded?.grid) {
    await writeSheetRanges(accessToken, spreadsheetId, changedCellRanges(sheetName, values, loaded.grid));
    return;
  }
  const range = encodeURIComponent(`'${sheetName.replace(/'/g, "''")}'!A1`);
  await googleFetch(
    accessToken,
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}?valueInputOption=USER_ENTERED`,
    { method: 'PUT', body: JSON.stringify({ values: toSheetValues(values) }) },
  );
  // Only after the new values are saved, so a failure never leaves the sheet empty.
  await clearSheetRanges(accessToken, spreadsheetId, leftoverSheetRanges(sheetName, values, loaded));
}

export async function updateGoogleSpreadsheetMultiTabRemote(
  accessToken: string,
  spreadsheetId: string,
  tabs: SheetTabSyncPayload[],
  loaded: Record<string, SheetExtent> = {},
): Promise<void> {
  if (tabs.length === 0) return;
  const meta = await googleFetch<{ sheets?: Array<{ properties?: { sheetId?: number; title?: string } }> }>(
    accessToken,
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title)`,
  );
  const existingByName = new Map<string, number>();
  for (const s of meta.sheets || []) {
    if (s.properties?.title && typeof s.properties.sheetId === 'number') {
      existingByName.set(s.properties.title, s.properties.sheetId);
    }
  }

  // Create any missing tabs first
  const addRequests: Record<string, unknown>[] = [];
  for (const tab of tabs) {
    if (!existingByName.has(tab.name)) {
      addRequests.push({ addSheet: { properties: { title: tab.name } } });
    }
  }
  if (addRequests.length > 0) {
    const added = await googleFetch<{
      replies?: Array<{ addSheet?: { properties?: { sheetId?: number; title?: string } } }>;
    }>(
      accessToken,
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      { method: 'POST', body: JSON.stringify({ requests: addRequests }) },
    );
    for (const r of added.replies || []) {
      const prop = r.addSheet?.properties;
      if (prop?.title && typeof prop.sheetId === 'number') {
        existingByName.set(prop.title, prop.sheetId);
      }
    }
  }

  // Batch update values across all tabs: only changed cells where the read values are known
  const data = tabs.flatMap((tab) => {
    const matrix = extractMatrixFromSheetCells(tab.cells);
    const grid = loaded[tab.name]?.grid;
    return grid
      ? changedCellRanges(tab.name, matrix, grid)
      : [{ range: `'${tab.name.replace(/'/g, "''")}'!A1`, values: toSheetValues(matrix) }];
  });
  await writeSheetRanges(accessToken, spreadsheetId, data);
  await clearSheetRanges(
    accessToken,
    spreadsheetId,
    tabs.flatMap((tab) =>
      loaded[tab.name]?.grid
        ? []
        : leftoverSheetRanges(tab.name, extractMatrixFromSheetCells(tab.cells), loaded[tab.name]),
    ),
  );

  // Batch apply cell formatting (bold, italic, bg, text color, alignment) for up to 150 styled cells
  const formatRequests: Record<string, unknown>[] = [];
  const colLettersToIndex = (letters: string): number => {
    let idx = 0;
    for (let i = 0; i < letters.length; i++) idx = idx * 26 + (letters.charCodeAt(i) - 64);
    return idx - 1;
  };
  for (const tab of tabs) {
    const sheetId = existingByName.get(tab.name);
    if (sheetId === undefined) continue;
    for (const [cellId, cell] of Object.entries(tab.cells || {})) {
      if (formatRequests.length >= 150) break;
      if (typeof cell === 'string' || !cell?.style) continue;
      const match = /^([A-Z]+)(\d+)$/i.exec(cellId.trim());
      if (!match) continue;
      const colIdx = colLettersToIndex(match[1].toUpperCase());
      const rowIdx = Number(match[2]) - 1;
      const userEnteredFormat: Record<string, unknown> = {};
      const fields: string[] = [];
      const textFormat: Record<string, unknown> = {};
      if (cell.style.bold !== undefined) {
        textFormat.bold = cell.style.bold;
        fields.push('userEnteredFormat.textFormat.bold');
      }
      if (cell.style.italic !== undefined) {
        textFormat.italic = cell.style.italic;
        fields.push('userEnteredFormat.textFormat.italic');
      }
      const fg = hexToRgbFraction(cell.style.color);
      if (fg) {
        textFormat.foregroundColor = fg;
        fields.push('userEnteredFormat.textFormat.foregroundColor');
      }
      if (Object.keys(textFormat).length > 0) {
        userEnteredFormat.textFormat = textFormat;
      }
      const bg = hexToRgbFraction(cell.style.bg);
      if (bg) {
        userEnteredFormat.backgroundColor = bg;
        fields.push('userEnteredFormat.backgroundColor');
      }
      if (cell.style.align) {
        userEnteredFormat.horizontalAlignment = cell.style.align.toUpperCase();
        fields.push('userEnteredFormat.horizontalAlignment');
      }
      if (fields.length === 0) continue;
      formatRequests.push({
        repeatCell: {
          range: {
            sheetId,
            startRowIndex: rowIdx,
            endRowIndex: rowIdx + 1,
            startColumnIndex: colIdx,
            endColumnIndex: colIdx + 1,
          },
          cell: { userEnteredFormat },
          fields: fields.join(','),
        },
      });
    }
  }
  if (formatRequests.length > 0) {
    await googleFetch(
      accessToken,
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      { method: 'POST', body: JSON.stringify({ requests: formatRequests }) },
    ).catch(() => undefined);
  }
}

export async function fetchGoogleSlidesRemote(accessToken: string, presentationId: string): Promise<Slide[]> {
  const pres = await googleFetch<Parameters<typeof extractSlidesFromGooglePresentation>[0]>(
    accessToken,
    `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(presentationId)}`,
  );
  return extractSlidesFromGooglePresentation(pres);
}

export async function updateGoogleSlidesRemote(
  accessToken: string,
  presentationId: string,
  slides: Slide[],
): Promise<void> {
  const existing = await googleFetch<{ slides?: Array<{ objectId?: string }> }>(
    accessToken,
    `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(presentationId)}?fields=slides.objectId`,
  );
  const existingIds = (existing.slides || [])
    .map((s) => s.objectId)
    .filter((id): id is string => Boolean(id));
  const requests = buildSlidesBatchUpdateRequests(slides, existingIds);
  if (requests.length === 0) return;
  await googleFetch(
    accessToken,
    `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(presentationId)}:batchUpdate`,
    { method: 'POST', body: JSON.stringify({ requests }) },
  );
}

// --- GOOGLE CALENDAR REST API ---
export async function fetchCalendarListRemote(accessToken: string): Promise<CalendarListEntry[]> {
  type ListItem = {
    id: string;
    summary?: string;
    summaryOverride?: string;
    backgroundColor?: string;
    selected?: boolean;
    primary?: boolean;
    accessRole?: string;
  };
  const items: ListItem[] = [];
  let page = '';
  for (let n = 0; n < 8; n += 1) {
    const res = await googleFetch<{
      items?: Array<{
        id: string;
        summary?: string;
        summaryOverride?: string;
        backgroundColor?: string;
        selected?: boolean;
        primary?: boolean;
        accessRole?: string;
      }>;
      nextPageToken?: string;
    }>(accessToken, `https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=250${page}`);
    items.push(...(res.items || []));
    if (!res.nextPageToken) break;
    page = `&pageToken=${encodeURIComponent(res.nextPageToken)}`;
  }
  return items.map((c) => ({
    id: c.primary ? 'primary' : c.id,
    name: c.summaryOverride || c.summary || 'Agenda',
    color: c.backgroundColor || '#039BE5',
    checked: c.selected !== false,
    accessRole:
      c.accessRole === 'owner'
        ? 'owner'
        : c.accessRole === 'writer'
        ? 'writer'
        : 'reader',
  }));
}

export async function fetchCalendarEventsRemote(
  accessToken: string,
  calendars?: CalendarListEntry[],
  options?: { timeMin?: string; timeMax?: string; maxPages?: number; onCalendarError?: (calendarId: string) => void },
): Promise<CalendarEvent[]> {
  const defaultMin = new Date(Date.now() - 30 * 86400000).toISOString();
  const defaultMax = new Date(Date.now() + 90 * 86400000).toISOString();
  const timeMin = options?.timeMin || defaultMin;
  const timeMax = options?.timeMax || defaultMax;
  const maxPages = Math.max(1, Math.min(options?.maxPages ?? 10, 40));

  const targetCalendars =
    calendars && calendars.length > 0
      ? calendars.filter((c) => c.checked)
      : [{ id: 'primary', name: 'Agenda principal', color: '#039BE5', checked: true, accessRole: 'owner' as const }];

  const groups = await mapWithConcurrency(targetCalendars, GOOGLE_BATCH_CONCURRENCY, async (cal) => {
    const collected: CalendarEvent[] = [];
    let pageToken: string | undefined;

    for (let page = 0; page < maxPages; page++) {
      const params = new URLSearchParams({
        singleEvents: 'true',
        orderBy: 'startTime',
        maxResults: '250',
        timeMin,
        timeMax,
      });
      if (pageToken) params.set('pageToken', pageToken);

      const data = await googleFetch<{ items?: RawGoogleCalendarEvent[]; nextPageToken?: string }>(
        accessToken,
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal.id)}/events?${params.toString()}`,
      ).catch(() => {
        options?.onCalendarError?.(cal.id);
        return { items: [] as RawGoogleCalendarEvent[], nextPageToken: undefined };
      });

      const activeItems = (data.items || []).filter((ev) => ev.status !== 'cancelled');
      collected.push(...activeItems.map((ev) => parseCalendarEventFromGoogle(ev, cal.id, cal.color)));

      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
      // A cut-off calendar counts as failed so cached events beyond the cut survive.
      if (page === maxPages - 1) options?.onCalendarError?.(cal.id);
    }

    return collected;
  });

  return deduplicateCalendarEvents(groups.flat());
}

export async function searchCalendarEventsRemote(
  accessToken: string,
  query: string,
  maxResults = 15,
  calendarIds?: string[],
): Promise<CalendarEvent[]> {
  const targetCalendars = Array.from(
    new Set((calendarIds && calendarIds.length > 0 ? calendarIds : ['primary']).map((c) => c.trim()).filter(Boolean)),
  ).slice(0, 8);

  const groups = await mapWithConcurrency(targetCalendars, 4, async (calId) => {
    const params = new URLSearchParams({
      q: query,
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: String(maxResults),
    });
    const data = await googleFetch<{ items?: RawGoogleCalendarEvent[] }>(
      accessToken,
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calId)}/events?${params.toString()}`,
    ).catch((err) => {
      if (err instanceof GoogleApiAuthError || isGoogleApiQuotaError(err)) throw err;
      return { items: [] as RawGoogleCalendarEvent[] };
    });
    return (data.items || [])
      .filter((ev) => ev.status !== 'cancelled')
      .map((ev) => parseCalendarEventFromGoogle(ev, calId));
  });

  return deduplicateCalendarEvents(groups.flat());
}

function buildCalendarEventTimeRangePayload(
  startIso: string,
  endIso: string,
  isAllDay?: boolean,
  timeZone?: string,
): { start: { date?: string; dateTime?: string; timeZone?: string }; end: { date?: string; dateTime?: string; timeZone?: string } } {
  if (isAllDay) {
    const { startDate, endDate } = toGoogleAllDayDateRange(startIso, endIso);
    return {
      start: { date: startDate },
      end: { date: endDate },
    };
  }
  return {
    start: {
      dateTime: new Date(startIso).toISOString(),
      ...(timeZone ? { timeZone } : {}),
    },
    end: {
      dateTime: new Date(endIso).toISOString(),
      ...(timeZone ? { timeZone } : {}),
    },
  };
}

function buildCalendarMetadataFields(event: Partial<CalendarEvent>): Record<string, unknown> {
  const extra: Record<string, unknown> = {};

  if (event.busyStatus === 'free') extra.transparency = 'transparent';
  else if (event.busyStatus === 'busy') extra.transparency = 'opaque';

  if (event.visibility && event.visibility !== 'default') {
    extra.visibility = event.visibility;
  }

  const googleColorId = event.colorId || mapHexToGoogleColorId(event.color);
  if (googleColorId) {
    extra.colorId = googleColorId;
  }

  if (typeof event.notificationMinutes === 'number' && Number.isFinite(event.notificationMinutes)) {
    extra.reminders =
      event.notificationMinutes >= 0
        ? { useDefault: false, overrides: [{ method: 'popup', minutes: event.notificationMinutes }] }
        : { useDefault: true };
  }

  if (event.guestPermissions) {
    if (typeof event.guestPermissions.canModify === 'boolean') {
      extra.guestsCanModify = event.guestPermissions.canModify;
    }
    if (typeof event.guestPermissions.canInviteOthers === 'boolean') {
      extra.guestsCanInviteOthers = event.guestPermissions.canInviteOthers;
    }
    if (typeof event.guestPermissions.canSeeOtherGuests === 'boolean') {
      extra.guestsCanSeeOtherGuests = event.guestPermissions.canSeeOtherGuests;
    }
  }

  const resolvedRecurrence =
    event.recurrence && event.recurrence.length > 0
      ? event.recurrence
      : buildRRuleFromRecurrence(event.recurrenceRule, event.recurrenceUntil);
  if (resolvedRecurrence && resolvedRecurrence.length > 0) {
    extra.recurrence = resolvedRecurrence;
  }

  if (event.attachments && event.attachments.length > 0) {
    const validAttachments = event.attachments
      .filter((att) => Boolean(att.url))
      .map((att) => ({
        fileUrl: att.url,
        title: att.name,
        mimeType: att.type,
      }));
    if (validAttachments.length > 0) {
      extra.attachments = validAttachments;
    }
  }

  if (event.entryType === 'focusTime') {
    extra.eventType = 'focusTime';
    extra.focusTimeProperties = {
      autoDeclineMode: event.autoDeclineMeetings ? 'declineAllConflictingInvitations' : 'declineNone',
    };
  } else if (event.entryType === 'outOfOffice') {
    extra.eventType = 'outOfOffice';
    extra.outOfOfficeProperties = {
      autoDeclineMode: event.autoDeclineMeetings ? 'declineAllConflictingInvitations' : 'declineNone',
    };
  }

  if (event.mirroredFromEventId) {
    extra.extendedProperties = {
      private: {
        googleOsMirrorSourceId: event.mirroredFromEventId,
      },
    };
  }

  return extra;
}

export function buildCalendarCreateRequest(
  calendarId: string,
  event: Omit<CalendarEvent, 'id'>,
): { url: string; body: Record<string, unknown> } {
  const safeCalId = calendarId || 'primary';
  const wantsMeet = Boolean(event.meetLink) || /google meet/i.test(event.location || '');
  const validAttendees = (event.guests || [])
    .filter((g) => typeof g.email === 'string' && g.email.includes('@'))
    .map((g) => ({ email: g.email.trim() }));

  const metadata = buildCalendarMetadataFields(event);
  const hasAttachments = Array.isArray(metadata.attachments) && metadata.attachments.length > 0;

  const queryParams = new URLSearchParams();
  if (wantsMeet) queryParams.set('conferenceDataVersion', '1');
  if (hasAttachments) queryParams.set('supportsAttachments', 'true');
  if (event.sendUpdates) queryParams.set('sendUpdates', event.sendUpdates);
  const query = queryParams.toString() ? `?${queryParams.toString()}` : '';
  const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(safeCalId)}/events${query}`;

  // Google refuses a repeating event without a time zone.
  const timeZone = event.timeZone || (metadata.recurrence ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined);
  const timeRange = buildCalendarEventTimeRangePayload(event.start, event.end, event.isAllDay, timeZone);

  const body: Record<string, unknown> = {
    summary: event.title,
    description: event.description,
    location: event.location,
    start: timeRange.start,
    end: timeRange.end,
    ...metadata,
    ...(validAttendees.length > 0 ? { attendees: validAttendees } : {}),
    ...(wantsMeet
      ? {
          conferenceData: {
            createRequest: {
              requestId: `meet-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              conferenceSolutionKey: { type: 'hangoutsMeet' },
            },
          },
        }
      : {}),
  };

  return { url, body };
}

export function buildCalendarUpdateRequest(
  event: CalendarEvent,
): { url: string; body: Record<string, unknown> } {
  const calendarId = event.calendarId || 'primary';
  const validAttendees = (event.guests || [])
    .filter((g) => typeof g.email === 'string' && g.email.includes('@'))
    .map((g) => ({ email: g.email.trim(), responseStatus: g.responseStatus }));

  const metadata = buildCalendarMetadataFields(event);
  const hasAttachments = Array.isArray(metadata.attachments) && metadata.attachments.length > 0;
  const wantsNewMeet = Boolean(event.meetLink && event.meetLink.startsWith('https://meet.google.com/'));

  const queryParams = new URLSearchParams();
  if (wantsNewMeet) queryParams.set('conferenceDataVersion', '1');
  if (hasAttachments) queryParams.set('supportsAttachments', 'true');
  if (event.sendUpdates) queryParams.set('sendUpdates', event.sendUpdates);
  const query = queryParams.toString() ? `?${queryParams.toString()}` : '';

  const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(event.id)}${query}`;
  const timeRange = buildCalendarEventTimeRangePayload(event.start, event.end, event.isAllDay, event.timeZone);

  const body: Record<string, unknown> = {
    summary: event.title,
    description: event.description,
    location: event.location,
    start: timeRange.start,
    end: timeRange.end,
    ...metadata,
    ...(event.guests ? { attendees: validAttendees } : {}),
  };

  return { url, body };
}

export async function fetchCalendarInstancesRemote(
  accessToken: string,
  calendarId: string,
  eventId: string,
  timeMin: string,
  timeMax: string,
  color?: string,
): Promise<CalendarEvent[]> {
  const items: RawGoogleCalendarEvent[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 10; page += 1) {
    const params = new URLSearchParams({ maxResults: '250', timeMin, timeMax });
    if (pageToken) params.set('pageToken', pageToken);
    const data = await googleFetch<{ items?: RawGoogleCalendarEvent[]; nextPageToken?: string }>(
      accessToken,
      `${calendarEventUrl(calendarId, eventId)}/instances?${params.toString()}`,
    );
    items.push(...(data.items || []));
    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }
  return items
    .filter((ev) => ev.status !== 'cancelled')
    .map((ev) => parseCalendarEventFromGoogle(ev, calendarId, color));
}

export async function createCalendarEventRemote(
  accessToken: string,
  event: Omit<CalendarEvent, 'id'>,
): Promise<CalendarEvent> {
  const calendarId = event.calendarId || 'primary';
  const { url, body } = buildCalendarCreateRequest(calendarId, event);
  const created = await googleFetch<RawGoogleCalendarEvent>(accessToken, url, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return parseCalendarEventFromGoogle(created, calendarId, event.color);
}

const calendarEventUrl = (calendarId: string, eventId: string) =>
  `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId || 'primary')}/events/${encodeURIComponent(eventId)}`;

export async function fetchCalendarEventRemote(
  accessToken: string,
  calendarId: string,
  eventId: string,
): Promise<RawGoogleCalendarEvent> {
  return googleFetch<RawGoogleCalendarEvent>(accessToken, calendarEventUrl(calendarId, eventId));
}

/** PATCH replaces the whole guest list: keep what Google holds for each guest that stays. */
function preserveAttendees(existing: RawGoogleCalendarEvent, body: Record<string, unknown>): void {
  const wanted = body.attendees as Array<{ email: string }> | undefined;
  if (!wanted) return;
  const current = existing.attendees || [];
  const byEmail = new Map(current.map((a) => [a.email?.toLowerCase(), a]));
  const same = wanted.length === current.length && wanted.every((a) => byEmail.has(a.email.toLowerCase()));
  if (same) {
    delete body.attendees;
  } else if (existing.attendeesOmitted) {
    throw new Error('A lista de convidados está oculta aqui. Edite os convidados no Google Agenda.');
  } else {
    body.attendees = wanted.map((a) => byEmail.get(a.email.toLowerCase()) || { email: a.email });
  }
}

const PATCH_KEYS: Record<string, string[]> = {
  title: ['summary'],
  description: ['description'],
  location: ['location'],
  start: ['start', 'end'],
  end: ['start', 'end'],
  isAllDay: ['start', 'end'],
  timeZone: ['start', 'end'],
  busyStatus: ['transparency'],
  visibility: ['visibility'],
  color: ['colorId'],
  colorId: ['colorId'],
  notificationMinutes: ['reminders'],
  guestPermissions: ['guestsCanModify', 'guestsCanInviteOthers', 'guestsCanSeeOtherGuests'],
  recurrence: ['recurrence', 'start', 'end'],
  recurrenceRule: ['recurrence', 'start', 'end'],
  recurrenceUntil: ['recurrence', 'start', 'end'],
  attachments: ['attachments'],
  guests: ['attendees'],
  entryType: ['eventType', 'focusTimeProperties', 'outOfOfficeProperties'],
  autoDeclineMeetings: ['focusTimeProperties', 'outOfOfficeProperties'],
  mirroredFromEventId: ['extendedProperties'],
};

export async function updateCalendarEventRemote(
  accessToken: string,
  event: CalendarEvent,
  changed?: Set<string>,
): Promise<void> {
  const request = buildCalendarUpdateRequest(event);
  const { url } = request;
  let { body } = request;
  if (changed) {
    const wanted = new Set(Array.from(changed).flatMap((field) => PATCH_KEYS[field] || []));
    body = Object.fromEntries(Object.entries(body).filter(([key]) => wanted.has(key)));
    if (changed.has('visibility') && event.visibility === 'default') body.visibility = 'default';
    if (Object.keys(body).length === 0) return;
  }
  const reminders = body.reminders as { useDefault: boolean; overrides?: Array<{ method: string; minutes: number }> } | undefined;
  if (body.attendees || reminders?.overrides) {
    const existing = await fetchCalendarEventRemote(accessToken, event.calendarId, event.id);
    preserveAttendees(existing, body);
    const kept = existing.reminders?.overrides as Array<{ method?: string; minutes?: number }> | undefined;
    if (reminders?.overrides && kept?.length) {
      // Only the reminder the screen shows (the first) changes.
      body.reminders = {
        useDefault: false,
        overrides: [{ method: kept[0].method || 'popup', minutes: reminders.overrides[0].minutes }, ...kept.slice(1)],
      };
    }
    if (Object.keys(body).length === 0) return;
  }
  await googleFetch(accessToken, url, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function rsvpCalendarEventRemote(
  accessToken: string,
  calendarId: string,
  eventId: string,
  userEmail: string,
  status: 'accepted' | 'declined' | 'tentative',
): Promise<void> {
  const targetCal = calendarId || 'primary';
  const existing = await googleFetch<RawGoogleCalendarEvent>(
    accessToken,
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(targetCal)}/events/${encodeURIComponent(eventId)}`,
  );
  const currentAttendees = existing.attendees || [];
  const lower = userEmail.toLowerCase();
  const mine =
    currentAttendees.find((a) => a.email?.toLowerCase() === lower) ||
    currentAttendees.find((a) => (a as { self?: boolean }).self);
  if (!mine) throw new Error(`${userEmail} não está na lista de convidados deste evento.`);
  const updated = { ...mine, responseStatus: status };
  // With a hidden guest list only the own response may be sent.
  const body = existing.attendeesOmitted
    ? { attendeesOmitted: true, attendees: [updated] }
    : { attendees: currentAttendees.map((a) => (a === mine ? updated : a)) };
  await googleFetch(accessToken, calendarEventUrl(targetCal, eventId), {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function moveCalendarEventRemote(
  accessToken: string,
  calendarId: string,
  eventId: string,
  destination: string,
  sendUpdates: 'all' | 'none',
): Promise<void> {
  await googleFetch(
    accessToken,
    `${calendarEventUrl(calendarId, eventId)}/move?destination=${encodeURIComponent(destination)}&sendUpdates=${sendUpdates}`,
    { method: 'POST' },
  );
}

export async function createCalendarRemote(accessToken: string, name: string): Promise<{ id: string; summary?: string }> {
  return googleFetch<{ id: string; summary?: string }>(accessToken, 'https://www.googleapis.com/calendar/v3/calendars', {
    method: 'POST',
    body: JSON.stringify({ summary: name }),
  });
}

export interface FreeBusyResult {
  calendars: Record<string, { busy: Array<{ start: string; end: string }>; errors?: Array<{ reason?: string }> }>;
}

export async function queryCalendarFreeBusyRemote(
  accessToken: string,
  timeMin: string,
  timeMax: string,
  emails: string[],
): Promise<FreeBusyResult> {
  const items = emails.filter(Boolean).map((id) => ({ id }));
  if (items.length === 0) return { calendars: {} };
  return googleFetch<FreeBusyResult>(accessToken, 'https://www.googleapis.com/calendar/v3/freeBusy', {
    method: 'POST',
    body: JSON.stringify({
      timeMin: new Date(timeMin).toISOString(),
      timeMax: new Date(timeMax).toISOString(),
      items,
    }),
  });
}

export async function deleteCalendarEventRemote(
  accessToken: string,
  eventId: string,
  calendarId = 'primary',
  sendUpdates?: 'all' | 'none',
): Promise<void> {
  await googleFetch(
    accessToken,
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}${
      sendUpdates ? `?sendUpdates=${sendUpdates}` : ''
    }`,
    { method: 'DELETE' },
  );
}

export async function quickAddCalendarEventRemote(
  accessToken: string,
  text: string,
  calendarId = 'primary',
): Promise<CalendarEvent> {
  const targetCal = calendarId || 'primary';
  const created = await googleFetch<RawGoogleCalendarEvent>(
    accessToken,
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(targetCal)}/events/quickAdd?text=${encodeURIComponent(text.trim())}`,
    { method: 'POST' },
  );
  return parseCalendarEventFromGoogle(created, targetCal);
}

// --- GOOGLE TASKS REST API ---
/** Google returns subtasks flat, pointing at the parent. */
function nestSubtasks(tasks: TaskItem[]): TaskItem[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  return tasks.filter((t) => {
    const parent = t.parent ? byId.get(t.parent) : undefined;
    if (!parent) return true;
    parent.subtasks = [...(parent.subtasks || []), t];
    return false;
  });
}

export async function fetchTasksAndListsRemote(
  accessToken: string,
): Promise<{ lists: TaskList[]; tasks: TaskItem[]; failedListIds?: string[] }> {
  const listRes = await googleFetch<{ items?: Array<{ id: string; title?: string }> }>(
    accessToken,
    'https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=100',
  );
  const lists: TaskList[] = (listRes.items || []).map((l) => ({ id: l.id, title: l.title || 'Minhas tarefas' }));
  if (!lists.length) return { lists: [], tasks: [] };

  const failedListIds: string[] = [];
  const taskGroups = await mapWithConcurrency(
    lists,
    GOOGLE_BATCH_CONCURRENCY,
    async (list) => {
      const items: RawGoogleTask[] = [];
      let pageToken = '';
      for (let page = 0; page < 20; page += 1) {
        const res = await googleFetch<{ items?: RawGoogleTask[]; nextPageToken?: string }>(
          accessToken,
          `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(list.id)}/tasks?showCompleted=true&showHidden=true&maxResults=100${pageToken}`,
        ).catch(() => null);
        // A list read only in part counts as failed so cached tasks survive.
        if (!res) {
          failedListIds.push(list.id);
          break;
        }
        items.push(...(res.items || []));
        if (!res.nextPageToken) break;
        pageToken = `&pageToken=${encodeURIComponent(res.nextPageToken)}`;
        if (page === 19) failedListIds.push(list.id);
      }
      return nestSubtasks(items.map((t) => parseGoogleTaskToItem(t, list.id)));
    },
  );
  return { lists, tasks: taskGroups.flat(), failedListIds };
}

export async function createTaskListRemote(accessToken: string, title: string): Promise<TaskList> {
  const created = await googleFetch<{ id: string; title?: string }>(
    accessToken,
    'https://tasks.googleapis.com/tasks/v1/users/@me/lists',
    { method: 'POST', body: JSON.stringify({ title: title.trim() }) },
  );
  return { id: created.id, title: created.title || title.trim() };
}

export async function renameTaskListRemote(accessToken: string, listId: string, title: string): Promise<void> {
  await googleFetch(
    accessToken,
    `https://tasks.googleapis.com/tasks/v1/users/@me/lists/${encodeURIComponent(listId)}`,
    { method: 'PATCH', body: JSON.stringify({ title: title.trim() }) },
  );
}

export async function deleteTaskListRemote(accessToken: string, listId: string): Promise<void> {
  await googleFetch(
    accessToken,
    `https://tasks.googleapis.com/tasks/v1/users/@me/lists/${encodeURIComponent(listId)}`,
    { method: 'DELETE' },
  );
}

function toTaskDueIso(date: string): string {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(date)?.[0] ?? new Date(date).toISOString().slice(0, 10);
  return `${day}T12:00:00.000Z`;
}

export async function createTaskRemote(
  accessToken: string,
  listId: string,
  task: { title: string; details?: string; date?: string; parent?: string },
): Promise<TaskItem> {
  const qs = task.parent ? `?parent=${encodeURIComponent(task.parent)}` : '';
  const created = await googleFetch<RawGoogleTask>(
    accessToken,
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(listId)}/tasks${qs}`,
    {
      method: 'POST',
      body: JSON.stringify({
        title: task.title,
        notes: task.details || '',
        due: task.date ? toTaskDueIso(task.date) : undefined,
      }),
    },
  );
  return parseGoogleTaskToItem(created, listId);
}

export async function updateTaskRemote(
  accessToken: string,
  listId: string,
  taskId: string,
  patch: { title?: string; details?: string; completed?: boolean; date?: string },
): Promise<void> {
  await googleFetch(
    accessToken,
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.details !== undefined ? { notes: patch.details } : {}),
        ...(patch.completed !== undefined ? { status: patch.completed ? 'completed' : 'needsAction' } : {}),
        ...(patch.date !== undefined ? { due: patch.date ? toTaskDueIso(patch.date) : null } : {}),
      }),
    },
  );
}

export async function deleteTaskRemote(accessToken: string, listId: string, taskId: string): Promise<void> {
  await googleFetch(
    accessToken,
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(taskId)}`,
    { method: 'DELETE' },
  );
}

// --- GOOGLE PEOPLE (CONTACTS) REST API ---
interface RawGooglePerson {
  names?: Array<{ displayName?: string }>;
  emailAddresses?: Array<{ value?: string }>;
  photos?: Array<{ url?: string; default?: boolean }>;
  organizations?: Array<{ title?: string; name?: string }>;
}

function mapPersonToContact(person: RawGooglePerson): ContactItem | null {
  const email = person.emailAddresses?.[0]?.value?.trim();
  if (!email || !email.includes('@')) return null;
  const name = person.names?.[0]?.displayName?.trim() || email.split('@')[0];
  const role = person.organizations?.[0]?.title || person.organizations?.[0]?.name;
  const realPhoto = person.photos?.find(
    (p) => !p.default && typeof p.url === 'string' && /^https:\/\//i.test(p.url.trim()),
  )?.url?.trim() ||
    person.photos?.find(
      (p) => typeof p.url === 'string' && /^https:\/\//i.test(p.url.trim()),
    )?.url?.trim();
  return {
    name,
    email,
    avatar: realPhoto || name[0]?.toUpperCase() || email[0]?.toUpperCase() || 'C',
    role,
  };
}

export async function fetchGoogleContactsRemote(
  accessToken: string,
  query = '',
): Promise<ContactItem[]> {
  const trimmed = query.trim();
  const byEmail = new Map<string, ContactItem>();
  const addPersons = (list: RawGooglePerson[]) => {
    for (const p of list) {
      const mapped = mapPersonToContact(p);
      if (mapped && !byEmail.has(mapped.email.toLowerCase())) {
        byEmail.set(mapped.email.toLowerCase(), mapped);
      }
    }
  };

  if (trimmed) {
    const [contactsRes, otherRes] = await Promise.allSettled([
      googleFetch<{ results?: Array<{ person?: RawGooglePerson }> }>(
        accessToken,
        `https://people.googleapis.com/v1/people:searchContacts?query=${encodeURIComponent(trimmed)}&readMask=names,emailAddresses,photos,organizations&pageSize=20`,
      ),
      googleFetch<{ results?: Array<{ person?: RawGooglePerson }> }>(
        accessToken,
        `https://people.googleapis.com/v1/otherContacts:search?query=${encodeURIComponent(trimmed)}&readMask=names,emailAddresses,photos&pageSize=20`,
      ),
    ]);
    if (contactsRes.status === 'fulfilled') {
      addPersons((contactsRes.value.results || []).map((r) => r.person).filter((p): p is RawGooglePerson => Boolean(p)));
    }
    if (otherRes.status === 'fulfilled') {
      addPersons((otherRes.value.results || []).map((r) => r.person).filter((p): p is RawGooglePerson => Boolean(p)));
    }
  } else {
    const [connRes, otherRes] = await Promise.allSettled([
      googleFetch<{ connections?: RawGooglePerson[] }>(
        accessToken,
        'https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses,photos,organizations&pageSize=50',
      ),
      googleFetch<{ otherContacts?: RawGooglePerson[] }>(
        accessToken,
        'https://people.googleapis.com/v1/otherContacts?readMask=names,emailAddresses,photos&pageSize=50',
      ),
    ]);
    if (connRes.status === 'fulfilled') addPersons(connRes.value.connections || []);
    if (otherRes.status === 'fulfilled') addPersons(otherRes.value.otherContacts || []);
  }

  return Array.from(byEmail.values());
}

// --- GOOGLE MEET REST API ---
export interface MeetSpaceConfigInput {
  accessType?: 'OPEN' | 'TRUSTED' | 'RESTRICTED';
  entryPointAccess?: 'ALL' | 'CREATOR_APP_ONLY';
}

export async function createGoogleMeetSpaceRemote(
  accessToken: string,
  config?: MeetSpaceConfigInput,
): Promise<{ name: string; meetingUri: string; meetingCode: string }> {
  const body = config && (config.accessType || config.entryPointAccess) ? { config } : {};
  return googleFetch<{ name: string; meetingUri: string; meetingCode: string }>(
    accessToken,
    'https://meet.googleapis.com/v2/spaces',
    { method: 'POST', body: JSON.stringify(body) },
  );
}

export async function updateGoogleMeetSpaceConfigRemote(
  accessToken: string,
  spaceName: string,
  config: MeetSpaceConfigInput,
): Promise<{ name: string; meetingUri?: string; meetingCode?: string }> {
  const cleanSpace = spaceName.replace(/^\/+/, '');
  const masks: string[] = [];
  if (config.accessType) masks.push('config.accessType');
  if (config.entryPointAccess) masks.push('config.entryPointAccess');
  const updateMask = masks.join(',') || 'config.accessType';
  return googleFetch<{ name: string; meetingUri?: string; meetingCode?: string }>(
    accessToken,
    `https://meet.googleapis.com/v2/${cleanSpace}?updateMask=${encodeURIComponent(updateMask)}`,
    { method: 'PATCH', body: JSON.stringify({ config }) },
  );
}

export async function endActiveMeetConferenceRemote(
  accessToken: string,
  spaceName: string,
): Promise<void> {
  const cleanSpace = spaceName.replace(/^\/+/, '');
  await googleFetch<unknown>(
    accessToken,
    `https://meet.googleapis.com/v2/${cleanSpace}:endActiveConference`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

// --- GOOGLE CHAT REST API ---
export const GOOGLE_CHAT_CONSOLE_CONFIG_URL =
  `https://console.cloud.google.com/apis/api/chat.googleapis.com/hangouts-chat?project=${firebaseConfig.projectId}`;

export class GoogleChatSetupError extends Error {
  readonly status: number;
  readonly setupUrl = GOOGLE_CHAT_CONSOLE_CONFIG_URL;
  constructor(
    message = 'Google Chat app not found. To create a Chat app, you must turn on the Chat API and configure the app in the Google Cloud console.',
    status = 404,
  ) {
    super(message);
    this.status = status;
    this.name = 'GoogleChatSetupError';
  }
}

export class GoogleChatUnsupportedAccountError extends Error {
  readonly status = 403;
  constructor(message = 'O Google Chat não está disponível para esta conta.') {
    super(message);
    this.name = 'GoogleChatUnsupportedAccountError';
  }
}

export class GoogleChatPermissionError extends Error {
  readonly status = 403;
  readonly setupUrl = GOOGLE_CHAT_CONSOLE_CONFIG_URL;
  constructor(message = 'Autorize novamente esta conta para usar o Google Chat.') {
    super(message);
    this.name = 'GoogleChatPermissionError';
  }
}

export class GoogleChatApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'GoogleChatApiError';
  }
}

const SCOPE_ERROR = /insufficient authentication scopes|ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient.{0,20}scope/i;

/** A Google error caused by a scope the account has not granted yet. */
export function isMissingScopeError(err: unknown): boolean {
  return err instanceof GoogleChatPermissionError || (err instanceof Error && SCOPE_ERROR.test(err.message));
}

function googleChatError(status: number, errText: string): Error {
  let message = errText;
  try {
    message = (JSON.parse(errText) as { error?: { message?: string } }).error?.message || errText;
  } catch {
    // not JSON
  }
  message = message.slice(0, 300);
  if (/chat app not found|SERVICE_DISABLED|has not been used in project|it is disabled/i.test(errText)) {
    return new GoogleChatSetupError(message, status);
  }
  if (SCOPE_ERROR.test(errText)) return new GoogleChatPermissionError(message);
  if (
    (status === 403 || status === 400) &&
    /consumer|gmail\.com|requires a google workspace|only available to google workspace/i.test(errText)
  ) {
    return new GoogleChatUnsupportedAccountError(message);
  }
  if (status === 403) return new GoogleChatPermissionError(message);
  return new GoogleChatApiError(status, `Google Chat (${status}): ${message}`);
}

const CHAT_MAX_ATTEMPTS = 3;

async function googleChatRequest(
  accessToken: string,
  url: string,
  init: RequestInit = {},
  timeoutMs = GOOGLE_API_TIMEOUT_MS,
): Promise<Response> {
  const isRead = !init.method || init.method === 'GET';
  for (let attempt = 1; ; attempt += 1) {
    const res = await fetchWithTimeout(
      url,
      {
        ...init,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
          ...(init.headers || {}),
        },
      },
      timeoutMs,
    );
    if (res.ok) return res;
    // A 429 was not processed, so even writes may repeat; a 503 write may have gone through.
    if ((res.status === 429 || (res.status === 503 && isRead)) && attempt < CHAT_MAX_ATTEMPTS) {
      const wait = parseRetryAfterSeconds(res.headers.get('retry-after'));
      await new Promise((resolve) => setTimeout(resolve, Math.min(8_000, wait ? wait * 1000 : 500 * 2 ** attempt)));
      continue;
    }
    const errText = await res.text().catch(() => '');
    if (res.status === 401) {
      if (/scope|permission|insufficient|chat app|not authorized/i.test(errText)) {
        throw new GoogleChatPermissionError();
      }
      unauthorizedListener?.(accessToken);
      throw new GoogleApiAuthError();
    }
    if (res.status === 429) {
      throw new GoogleApiQuotaError(res.status, parseRetryAfterSeconds(res.headers.get('retry-after')));
    }
    throw googleChatError(res.status, errText);
  }
}

async function googleChatFetch<T>(accessToken: string, url: string, init: RequestInit = {}): Promise<T> {
  const res = await googleChatRequest(accessToken, url, init);
  const text = await res.text();
  return (text ? JSON.parse(text) : {}) as T;
}

export interface RemoteChatSpace {
  name?: string;
  displayName?: string;
  spaceType?: string;
  type?: string;
  singleUserBotDm?: boolean;
  lastActiveTime?: string;
  membershipCount?: {
    joinedDirectHumanUserCount?: number;
    joinedGroupCount?: number;
  };
}

export interface RemoteChatMessage {
  name?: string;
  attachedGifs?: Array<{ uri?: string }>;
  text?: string;
  formattedText?: string;
  createTime?: string;
  lastUpdateTime?: string;
  deleteTime?: string;
  thread?: {
    name?: string;
  };
  emojiReactionSummaries?: Array<{
    emoji?: { unicode?: string };
    reactionCount?: number;
  }>;
  attachment?: Array<{
    name?: string;
    contentName?: string;
    contentType?: string;
    thumbnailUri?: string;
    downloadUri?: string;
    driveDataRef?: { driveFileId?: string };
    attachmentDataRef?: { resourceName?: string };
  }>;
  sender?: {
    name?: string;
    displayName?: string;
    type?: string;
  };
}

export interface RemoteChatMember {
  name?: string;
  role?: string;
  member?: {
    name?: string;
    displayName?: string;
    type?: string;
  };
}

const CHAT_SPACE_CAP = 1000;

export async function fetchChatSpacesRemote(
  accessToken: string,
): Promise<{ spaces: RemoteChatSpace[]; truncated: boolean }> {
  const spaces: RemoteChatSpace[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({ pageSize: '1000' });
    if (pageToken) params.set('pageToken', pageToken);
    const res = await googleChatFetch<{ spaces?: RemoteChatSpace[]; nextPageToken?: string }>(
      accessToken,
      `https://chat.googleapis.com/v1/spaces?${params.toString()}`,
    );
    spaces.push(...(res.spaces || []));
    pageToken = res.nextPageToken;
  } while (pageToken && spaces.length < CHAT_SPACE_CAP);
  return { spaces: spaces.slice(0, CHAT_SPACE_CAP), truncated: Boolean(pageToken) || spaces.length > CHAT_SPACE_CAP };
}

/** Messages come back oldest first, whatever order was asked for. */
export async function fetchChatSpaceMessagesPageRemote(
  accessToken: string,
  spaceName: string,
  pageSize = 30,
  pageToken?: string,
  options?: { createdAfter?: string; showDeleted?: boolean },
): Promise<{ messages: RemoteChatMessage[]; nextPageToken?: string }> {
  const cleanSpace = spaceName.replace(/^\/+/, '');
  const ascending = Boolean(options?.createdAfter);
  const params = new URLSearchParams({
    pageSize: String(Math.min(100, Math.max(1, pageSize))),
    orderBy: ascending ? 'createTime asc' : 'createTime desc',
  });
  if (options?.createdAfter) params.set('filter', `createTime > "${options.createdAfter}"`);
  if (options?.showDeleted) params.set('showDeleted', 'true');
  if (pageToken) params.set('pageToken', pageToken);
  const res = await googleChatFetch<{ messages?: RemoteChatMessage[]; nextPageToken?: string }>(
    accessToken,
    `https://chat.googleapis.com/v1/${cleanSpace}/messages?${params.toString()}`,
  );
  const messages = res.messages || [];
  return { messages: ascending ? messages : messages.reverse(), nextPageToken: res.nextPageToken };
}

/** The e-mail works as an alias of the member id. */
export async function fetchChatMemberRemote(accessToken: string, spaceName: string, email: string): Promise<RemoteChatMember> {
  const cleanSpace = spaceName.replace(/^\/+/, '');
  return googleChatFetch<RemoteChatMember>(
    accessToken,
    `https://chat.googleapis.com/v1/${cleanSpace}/members/${encodeURIComponent(email)}`,
  );
}

export async function fetchChatMembersRemote(accessToken: string, spaceName: string): Promise<RemoteChatMember[]> {
  const cleanSpace = spaceName.replace(/^\/+/, '');
  const members: RemoteChatMember[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 5; page += 1) {
    const params = new URLSearchParams({ pageSize: '100' });
    if (pageToken) params.set('pageToken', pageToken);
    const res = await googleChatFetch<{ memberships?: RemoteChatMember[]; nextPageToken?: string }>(
      accessToken,
      `https://chat.googleapis.com/v1/${cleanSpace}/members?${params.toString()}`,
    );
    members.push(...(res.memberships || []));
    pageToken = res.nextPageToken;
    if (!pageToken) break;
  }
  return members;
}

export async function sendChatMessageRemote(
  accessToken: string,
  spaceName: string,
  text: string,
  options?: { threadName?: string; attachment?: ChatUploadedAttachment; requestId?: string },
): Promise<RemoteChatMessage> {
  const cleanSpace = spaceName.replace(/^\/+/, '');
  const hasThread = Boolean(options?.threadName?.trim());
  const query = new URLSearchParams();
  if (hasThread) query.set('messageReplyOption', 'REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD');
  // Repeating a requestId returns the message already created instead of posting it twice.
  if (options?.requestId) query.set('requestId', options.requestId);
  const url = `https://chat.googleapis.com/v1/${cleanSpace}/messages${query.size ? `?${query}` : ''}`;
  const payload: Record<string, unknown> = {};
  if (text.trim()) payload.text = text.trim();
  if (options?.attachment) payload.attachment = [options.attachment];
  if (hasThread) payload.thread = { name: options!.threadName!.trim() };
  return googleChatFetch<RemoteChatMessage>(accessToken, url, { method: 'POST', body: JSON.stringify(payload) });
}

export const CHAT_ATTACHMENT_MAX_BYTES = 200 * 1024 * 1024;
const MEDIA_TIMEOUT_MS = 10 * 60_000;

export interface ChatUploadedAttachment {
  attachmentDataRef: { resourceName?: string; attachmentUploadToken?: string };
}

export async function uploadChatAttachmentRemote(
  accessToken: string,
  spaceName: string,
  file: File,
): Promise<ChatUploadedAttachment> {
  const cleanSpace = spaceName.replace(/^\/+/, '');
  const boundary = `gos_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ filename: file.name })}\r\n`,
    `--${boundary}\r\nContent-Type: ${file.type || 'application/octet-stream'}\r\n\r\n`,
    file,
    `\r\n--${boundary}--`,
  ]);
  const res = await googleChatRequest(
    accessToken,
    `https://chat.googleapis.com/upload/v1/${cleanSpace}/attachments:upload?uploadType=multipart`,
    { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body },
    MEDIA_TIMEOUT_MS,
  );
  const data = (await res.json()) as ChatUploadedAttachment;
  return { attachmentDataRef: data.attachmentDataRef };
}

export async function downloadChatMediaRemote(accessToken: string, resourceName: string): Promise<Blob> {
  const res = await googleChatRequest(
    accessToken,
    `https://chat.googleapis.com/v1/media/${encodeURI(resourceName)}?alt=media`,
    {},
    MEDIA_TIMEOUT_MS,
  );
  return res.blob();
}

/** Google-native files have no bytes of their own and come out as PDF. */
export async function downloadChatDriveFileRemote(accessToken: string, fileId: string): Promise<Blob> {
  const base = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`;
  const headers = { Authorization: `Bearer ${accessToken}` };
  let res = await fetchWithTimeout(`${base}?alt=media&supportsAllDrives=true`, { headers }, MEDIA_TIMEOUT_MS);
  if (res.status === 403) {
    res = await fetchWithTimeout(`${base}/export?mimeType=application%2Fpdf`, { headers }, MEDIA_TIMEOUT_MS);
  }
  if (!res.ok) throw new Error(`Não foi possível baixar o arquivo do Drive (${res.status}).`);
  return res.blob();
}

const chatMembership = (email: string) => ({ member: { name: `users/${email.trim()}`, type: 'HUMAN' } });

export async function createChatSpaceRemote(
  accessToken: string,
  input: {
    displayName: string;
    spaceType: 'SPACE' | 'GROUP_CHAT' | 'DIRECT_MESSAGE';
    recipientEmail?: string;
    memberEmails?: string[];
  },
): Promise<RemoteChatSpace> {
  const isDm = input.spaceType === 'DIRECT_MESSAGE';
  const emails = isDm ? [input.recipientEmail || ''] : (input.memberEmails || []).filter((e) => e.trim());
  const space = {
    spaceType: input.spaceType,
    ...(input.spaceType === 'SPACE' ? { displayName: input.displayName.trim() } : {}),
  };
  const setup = isDm || input.spaceType === 'GROUP_CHAT' || emails.length > 0;
  return googleChatFetch<RemoteChatSpace>(
    accessToken,
    `https://chat.googleapis.com/v1/${setup ? 'spaces:setup' : 'spaces'}`,
    { method: 'POST', body: JSON.stringify(setup ? { space, memberships: emails.map(chatMembership) } : space) },
  );
}

export async function addChatMemberRemote(accessToken: string, spaceName: string, email: string): Promise<void> {
  const cleanSpace = spaceName.replace(/^\/+/, '');
  await googleChatFetch(accessToken, `https://chat.googleapis.com/v1/${cleanSpace}/members`, {
    method: 'POST',
    body: JSON.stringify(chatMembership(email)),
  });
}

export async function listOwnChatReactionsRemote(
  accessToken: string,
  messageName: string,
  userId: string,
  unicodeEmoji: string,
): Promise<string[]> {
  const cleanName = messageName.replace(/^\/+/, '');
  const filter = `user.name = "users/${userId}" AND emoji.unicode = "${unicodeEmoji}"`;
  const res = await googleChatFetch<{ reactions?: Array<{ name?: string }> }>(
    accessToken,
    `https://chat.googleapis.com/v1/${cleanName}/reactions?filter=${encodeURIComponent(filter)}`,
  );
  return (res.reactions || []).map((r) => r.name || '').filter(Boolean);
}

export async function deleteChatReactionRemote(accessToken: string, reactionName: string): Promise<void> {
  await googleChatFetch(accessToken, `https://chat.googleapis.com/v1/${reactionName}`, { method: 'DELETE' });
}

export async function fetchGoogleUserIdRemote(accessToken: string): Promise<string> {
  const res = await googleFetch<{ sub?: string }>(accessToken, 'https://openidconnect.googleapis.com/v1/userinfo');
  return res?.sub || '';
}

export interface ChatPersonInfo {
  name?: string;
  email?: string;
  avatar?: string;
}

/** People API lookup for Chat user ids (users/{id} is people/{id}), 200 per call. */
export async function fetchPeopleByIdRemote(accessToken: string, ids: string[]): Promise<Map<string, ChatPersonInfo>> {
  const found = new Map<string, ChatPersonInfo>();
  for (let start = 0; start < ids.length; start += 200) {
    const params = new URLSearchParams({ personFields: 'names,emailAddresses,photos' });
    for (const id of ids.slice(start, start + 200)) params.append('resourceNames', `people/${id}`);
    params.append('sources', 'READ_SOURCE_TYPE_PROFILE');
    params.append('sources', 'READ_SOURCE_TYPE_CONTACT');
    const res = await googleFetch<{
      responses?: Array<{ requestedResourceName?: string; person?: RawGooglePerson }>;
    }>(accessToken, `https://people.googleapis.com/v1/people:batchGet?${params.toString()}`);
    for (const entry of res.responses || []) {
      const id = entry.requestedResourceName?.replace('people/', '');
      if (!id) continue;
      found.set(id, {
        name: entry.person?.names?.[0]?.displayName?.trim() || undefined,
        email: entry.person?.emailAddresses?.[0]?.value?.trim() || undefined,
        avatar: entry.person?.photos?.find((p) => !p.default)?.url,
      });
    }
  }
  return found;
}

export async function updateChatMessageRemote(
  accessToken: string,
  messageName: string,
  text: string,
): Promise<RemoteChatMessage> {
  const cleanName = messageName.replace(/^\/+/, '');
  return googleChatFetch<RemoteChatMessage>(
    accessToken,
    `https://chat.googleapis.com/v1/${cleanName}?updateMask=text`,
    {
      method: 'PATCH',
      body: JSON.stringify({ text: text.trim() }),
    },
  );
}

export async function deleteChatMessageRemote(
  accessToken: string,
  messageName: string,
): Promise<void> {
  const cleanName = messageName.replace(/^\/+/, '');
  await googleChatFetch<Record<string, never>>(
    accessToken,
    `https://chat.googleapis.com/v1/${cleanName}`,
    { method: 'DELETE' },
  );
}

export async function createChatReactionRemote(
  accessToken: string,
  messageName: string,
  unicodeEmoji: string,
): Promise<void> {
  const cleanName = messageName.replace(/^\/+/, '');
  await googleChatFetch<Record<string, unknown>>(
    accessToken,
    `https://chat.googleapis.com/v1/${cleanName}/reactions`,
    {
      method: 'POST',
      body: JSON.stringify({ emoji: { unicode: unicodeEmoji } }),
    },
  );
}

export interface RemoteChatSpaceReadState {
  name?: string;
  lastReadTime?: string;
}

export async function fetchChatSpaceReadStateRemote(
  accessToken: string,
  spaceName: string,
): Promise<RemoteChatSpaceReadState | null> {
  const cleanSpace = spaceName.replace(/^\/+/, '');
  if (!cleanSpace || cleanSpace.includes('demo_') || cleanSpace.includes('local_')) return null;
  const url = `https://chat.googleapis.com/v1/users/me/${cleanSpace}/spaceReadState`;
  const res = await fetchWithTimeout(
    url,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    GOOGLE_API_TIMEOUT_MS,
  );
  if (res.status === 404) {
    return { name: `users/me/${cleanSpace}/spaceReadState`, lastReadTime: undefined };
  }
  if (res.status === 429) {
    throw new GoogleApiQuotaError(res.status, parseRetryAfterSeconds(res.headers.get('retry-after')));
  }
  if (res.status === 401 || res.status === 403) {
    const errText = await res.text().catch(() => '');
    if (res.status === 403 && /rateLimitExceeded|quota exceeded|RESOURCE_EXHAUSTED/i.test(errText)) {
      throw new GoogleApiQuotaError(res.status, parseRetryAfterSeconds(res.headers.get('retry-after')));
    }
    if (isScopeOrPermission401Error(errText) || res.status === 403) {
      throw new GoogleChatPermissionError();
    }
    unauthorizedListener?.(accessToken);
    throw new GoogleApiAuthError();
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google Chat ReadState API (${res.status}): ${errText.slice(0, 180)}`);
  }
  return (await res.json()) as RemoteChatSpaceReadState;
}

export async function updateChatSpaceReadStateRemote(
  accessToken: string,
  spaceName: string,
  lastReadTimeIso: string,
): Promise<boolean> {
  const cleanSpace = spaceName.replace(/^\/+/, '');
  if (!cleanSpace || cleanSpace.includes('demo_') || cleanSpace.includes('local_')) return false;
  const resourceName = `users/me/${cleanSpace}/spaceReadState`;
  try {
    await googleChatFetch<RemoteChatSpaceReadState>(
      accessToken,
      `https://chat.googleapis.com/v1/${resourceName}?updateMask=lastReadTime`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          name: resourceName,
          lastReadTime: lastReadTimeIso,
        }),
      },
    );
    return true;
  } catch {
    return false;
  }
}

// ============================================================================
// GOOGLE FORMS API v1
// ============================================================================

interface RemoteGoogleFormItem {
  itemId?: string;
  title?: string;
  description?: string;
  questionItem?: {
    image?: unknown;
    question?: {
      grading?: unknown;
      questionId?: string;
      required?: boolean;
      textQuestion?: { paragraph?: boolean };
      choiceQuestion?: {
        type?: 'RADIO' | 'CHECKBOX' | 'DROP_DOWN';
        options?: { value?: string }[];
      };
      scaleQuestion?: {
        low?: number;
        high?: number;
        lowLabel?: string;
        highLabel?: string;
      };
      dateQuestion?: { includeTime?: boolean; includeYear?: boolean };
    };
  };
}

interface RemoteGoogleForm {
  formId: string;
  info?: {
    title?: string;
    documentTitle?: string;
    description?: string;
  };
  responderUri?: string;
  linkedSheetId?: string;
  items?: RemoteGoogleFormItem[];
}

interface RemoteGoogleFormResponse {
  responseId?: string;
  createTime?: string;
  lastSubmittedTime?: string;
  respondentEmail?: string;
  answers?: Record<
    string,
    {
      questionId?: string;
      textAnswers?: {
        answers?: { value?: string }[];
      };
    }
  >;
}

function mapRemoteFormItemToQuestion(item: RemoteGoogleFormItem, index: number): FormQuestion | null {
  const q = item.questionItem?.question;
  // Grids, file uploads, ratings, time questions etc. are not modelled, so they are never edited.
  if (!q || !(q.textQuestion || q.choiceQuestion || q.scaleQuestion || q.dateQuestion)) return null;
  const id = q.questionId || item.itemId || `q_remote_${index}`;
  const title = item.title || `Pergunta ${index + 1}`;
  const description = item.description || undefined;
  const required = Boolean(q.required);

  if (q.choiceQuestion) {
    const type =
      q.choiceQuestion.type === 'CHECKBOX'
        ? 'checkboxes'
        : q.choiceQuestion.type === 'DROP_DOWN'
        ? 'dropdown'
        : 'multiple_choice';
    const options = (q.choiceQuestion.options || [])
      .map((opt) => (opt.value || '').trim())
      .filter(Boolean);
    return {
      id,
      itemId: item.itemId,
      title,
      description,
      type,
      required,
      options: options.length > 0 ? options : ['Opção 1'],
    };
  }

  if (q.scaleQuestion) {
    return {
      id,
      itemId: item.itemId,
      title,
      description,
      type: 'scale',
      required,
      scaleMin: q.scaleQuestion.low ?? 1,
      scaleMax: q.scaleQuestion.high ?? 5,
      scaleMinLabel: q.scaleQuestion.lowLabel || undefined,
      scaleMaxLabel: q.scaleQuestion.highLabel || undefined,
    };
  }

  if (q.dateQuestion) {
    return {
      id,
      itemId: item.itemId,
      title,
      description,
      type: 'date',
      required,
    };
  }

  return {
    id,
    itemId: item.itemId,
    title,
    description,
    type: q.textQuestion?.paragraph ? 'paragraph' : 'short_text',
    required,
  };
}

function mapRemoteFormResponse(raw: RemoteGoogleFormResponse, index: number): FormResponseItem {
  const answers: Record<string, string | string[]> = {};
  const entries = Object.entries(raw.answers || {});
  for (const [questionId, payload] of entries) {
    const values = (payload?.textAnswers?.answers || [])
      .map((a) => (a.value || '').trim())
      .filter(Boolean);
    if (values.length === 1) {
      answers[questionId] = values[0];
    } else if (values.length > 1) {
      answers[questionId] = values;
    }
  }
  return {
    id: raw.responseId || `resp_remote_${index}`,
    submittedAt: raw.lastSubmittedTime || raw.createTime || new Date().toISOString(),
    respondentEmail: raw.respondentEmail || undefined,
    answers,
  };
}

export async function fetchGoogleFormResponsesRemote(
  accessToken: string,
  formId: string,
): Promise<FormResponseItem[]> {
  const safeFormId = encodeURIComponent(formId.trim());
  if (!safeFormId) return [];
  const data = await googleFetch<{ responses?: RemoteGoogleFormResponse[] }>(
    accessToken,
    `https://forms.googleapis.com/v1/forms/${safeFormId}/responses`,
  );
  return (data.responses || []).map(mapRemoteFormResponse);
}

export async function fetchGoogleFormRemote(
  accessToken: string,
  formId: string,
  modifiedTime?: string,
  accountEmail?: string,
): Promise<WorkspaceFormItem> {
  const safeFormId = encodeURIComponent(formId.trim());
  const raw = await googleFetch<RemoteGoogleForm>(
    accessToken,
    `https://forms.googleapis.com/v1/forms/${safeFormId}`,
  );
  let responses: FormResponseItem[] = [];
  try {
    responses = await fetchGoogleFormResponsesRemote(accessToken, formId);
  } catch {
    responses = [];
  }
  const questions = (raw.items || [])
    .map((item, idx) => mapRemoteFormItemToQuestion(item, idx))
    .filter((q): q is FormQuestion => Boolean(q));

  return {
    id: raw.formId,
    title: raw.info?.title || raw.info?.documentTitle || 'Formulário sem título',
    description: raw.info?.description || '',
    updatedAt: modifiedTime || new Date().toISOString(),
    source: 'google',
    responderUri: raw.responderUri,
    linkedSheetId: raw.linkedSheetId,
    accountEmail,
    questions,
    responses,
    remoteItemIds: questions.map((q) => q.itemId).filter((id): id is string => Boolean(id)),
  };
}

export async function fetchGoogleFormsListRemote(
  accessToken: string,
  accountEmail?: string,
  limit = 12,
): Promise<WorkspaceFormItem[]> {
  const q = encodeURIComponent("mimeType='application/vnd.google-apps.form' and trashed=false");
  const fields = encodeURIComponent('files(id,name,modifiedTime,webViewLink)');
  const listRes = await googleFetch<{
    files?: { id: string; name?: string; modifiedTime?: string; webViewLink?: string }[];
  }>(
    accessToken,
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime%20desc&pageSize=${Math.min(20, Math.max(1, limit))}&fields=${fields}`,
  );

  const files = listRes.files || [];
  if (files.length === 0) return [];

  const hydrated = await mapWithConcurrency(files, 2, async (file) => {
    try {
      return await fetchGoogleFormRemote(accessToken, file.id, file.modifiedTime, accountEmail);
    } catch {
      return {
        id: file.id,
        title: file.name || 'Formulário Google',
        description: '',
        updatedAt: file.modifiedTime || new Date().toISOString(),
        source: 'google' as const,
        responderUri: file.webViewLink,
        accountEmail,
        questions: [],
        responses: [],
        remoteItemIds: [],
        incomplete: true,
      };
    }
  });
  return hydrated;
}

export async function createGoogleFormRemote(
  accessToken: string,
  title: string,
  description = '',
  accountEmail?: string,
): Promise<WorkspaceFormItem> {
  const cleanTitle = title.trim() || 'Formulário sem título';
  const created = await googleFetch<RemoteGoogleForm>(
    accessToken,
    'https://forms.googleapis.com/v1/forms',
    {
      method: 'POST',
      body: JSON.stringify({
        info: {
          title: cleanTitle,
          documentTitle: cleanTitle,
        },
      }),
    },
  );

  if (description.trim()) {
    const safeId = encodeURIComponent(created.formId.trim());
    await googleFetch(
      accessToken,
      `https://forms.googleapis.com/v1/forms/${safeId}:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              updateFormInfo: {
                info: { title: cleanTitle, description: description.trim() },
                updateMask: 'title,description',
              },
            },
          ],
        }),
      },
    );
  }

  return fetchGoogleFormRemote(accessToken, created.formId, new Date().toISOString(), accountEmail);
}

export async function syncGoogleFormRemote(
  accessToken: string,
  form: WorkspaceFormItem,
): Promise<WorkspaceFormItem> {
  const safeId = encodeURIComponent(form.id.trim());
  const remoteCurrent = await googleFetch<RemoteGoogleForm>(
    accessToken,
    `https://forms.googleapis.com/v1/forms/${safeId}`,
  );
  const requests = buildGoogleFormSyncRequests(form, remoteCurrent.items || []);

  await googleFetch(
    accessToken,
    `https://forms.googleapis.com/v1/forms/${safeId}:batchUpdate`,
    {
      method: 'POST',
      body: JSON.stringify({ requests }),
    },
  );

  return fetchGoogleFormRemote(accessToken, form.id, new Date().toISOString(), form.accountEmail);
}


