import type { AccountProviderId } from './accountsStore';
import { escapeHtml, sanitizeHtml } from './sanitize';

export type MailFolderId =
  | 'inbox'
  | 'starred'
  | 'snoozed'
  | 'important'
  | 'sent'
  | 'scheduled'
  | 'drafts'
  | 'spam'
  | 'trash'
  | 'all'
  | string;

export type InboxCategory = 'all' | 'primary' | 'promotions' | 'social' | 'updates';

export interface EmailAttachmentItem {
  id?: string | number;
  messageId?: string;
  name: string;
  size: string;
  mimeType?: string;
  data?: string;
  contentId?: string;
  isInline?: boolean;
}

export interface EmailThreadMessage {
  replyTo?: string;
  id: string;
  threadId?: string;
  messageIdHeader?: string;
  referencesHeader?: string;
  from: string;
  fromEmail?: string;
  senderInit?: string;
  to: string;
  cc?: string;
  bcc?: string;
  date: string;
  timestampMs?: number;
  body: string;
  plainBody?: string;
  attachments?: EmailAttachmentItem[];
  labelIds?: string[];
}

export interface EmailItem {
  id: string;
  threadId?: string;
  threadIds?: string[];
  draftId?: string;
  messageIds?: string[];
  messageCount?: number;
  messageIdHeader?: string;
  referencesHeader?: string;
  sender: string;
  senderInit: string;
  senderEmail?: string;
  to?: string;
  cc?: string;
  bcc?: string;
  subject: string;
  preview: string;
  body?: string;
  time: string;
  timestampMs?: number;
  dateIso?: string;
  color?: string;
  folder: string;
  category?: 'primary' | 'promotions' | 'social' | 'updates';
  read: boolean;
  isStarred?: boolean;
  isImportant?: boolean;
  isPinned?: boolean;
  isMuted?: boolean;
  hasAttachment?: boolean;
  labels?: string[];
  rawLabelIds?: string[];
  snoozedUntil?: string;
  snoozedUntilMs?: number;
  scheduledFor?: string;
  attachments?: EmailAttachmentItem[];
  messages?: EmailThreadMessage[];
  bodyLoaded?: boolean;
  threadHistoryId?: string;
  accountId?: string;
  accountEmail?: string;
  provider?: AccountProviderId;
  isDemo?: boolean;
  queuedForSend?: boolean;
  localPendingSync?: boolean;
  clientQueueId?: string;
  listUnsubscribeUrl?: string;
  listUnsubscribeMailto?: string;
}

export interface MailFilterCriteria {
  from?: string;
  to?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  hasWords?: string;
  excludeWords?: string;
  filename?: string;
  after?: string;
  before?: string;
  larger?: string;
  smaller?: string;
  hasAttachment?: boolean;
  unreadOnly?: boolean;
}

export interface MailAutoFilterRule {
  id: string;
  from?: string;
  to?: string;
  subject?: string;
  hasWords?: string;
  excludeWords?: string;
  hasAttachment?: boolean;
  applyLabelId?: string;
  markImportant?: boolean;
  markStarred?: boolean;
  archiveImmediately?: boolean;
}

export interface MailLabel {
  id: string;
  name: string;
  colorClass: string;
  type?: string;
  labelListVisibility?: string;
  threadsTotal?: number;
  threadsUnread?: number;
  messagesTotal?: number;
  messagesUnread?: number;
  accountId?: string;
  provider?: AccountProviderId;
}

export interface GmailRemoteFolderCounts {
  inboxUnread?: number;
  inboxTotal?: number;
  starred?: number;
  important?: number;
  sent?: number;
  drafts?: number;
  spam?: number;
  trash?: number;
  all?: number;
  categoryPrimaryUnread?: number;
  categoryPromotionsUnread?: number;
  categorySocialUnread?: number;
  categoryUpdatesUnread?: number;
}

export interface MailFolderCounts {
  inboxUnread: number;
  starred: number;
  snoozed: number;
  important: number;
  sent: number;
  scheduled: number;
  drafts: number;
  spam: number;
  trash: number;
  all: number;
}

const SYSTEM_FOLDER_IDS = new Set([
  'inbox',
  'starred',
  'snoozed',
  'important',
  'sent',
  'scheduled',
  'drafts',
  'spam',
  'trash',
  'all',
  'anywhere',
]);

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ensp: ' ',
  emsp: ' ',
  thinsp: ' ',
  zwnj: '',
  zwj: '',
  shy: '',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  bull: '•',
  middot: '·',
  copy: '©',
  reg: '®',
  trade: '™',
  euro: '€',
  pound: '£',
  cent: '¢',
  laquo: '«',
  raquo: '»',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  aacute: 'á',
  agrave: 'à',
  acirc: 'â',
  atilde: 'ã',
  auml: 'ä',
  eacute: 'é',
  egrave: 'è',
  ecirc: 'ê',
  euml: 'ë',
  iacute: 'í',
  igrave: 'ì',
  icirc: 'î',
  iuml: 'ï',
  oacute: 'ó',
  ograve: 'ò',
  ocirc: 'ô',
  otilde: 'õ',
  ouml: 'ö',
  uacute: 'ú',
  ugrave: 'ù',
  ucirc: 'û',
  uuml: 'ü',
  ccedil: 'ç',
  ntilde: 'ñ',
  Aacute: 'Á',
  Agrave: 'À',
  Acirc: 'Â',
  Atilde: 'Ã',
  Auml: 'Ä',
  Eacute: 'É',
  Egrave: 'È',
  Ecirc: 'Ê',
  Euml: 'Ë',
  Iacute: 'Í',
  Igrave: 'Ì',
  Icirc: 'Î',
  Iuml: 'Ï',
  Oacute: 'Ó',
  Ograve: 'Ò',
  Ocirc: 'Ô',
  Otilde: 'Õ',
  Ouml: 'Ö',
  Uacute: 'Ú',
  Ugrave: 'Ù',
  Ucirc: 'Û',
  Uuml: 'Ü',
  Ccedil: 'Ç',
  Ntilde: 'Ñ',
  ordm: 'º',
  ordf: 'ª',
};

const INVISIBLE_PREHEADER_RE =
  /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u2800\u3164\uFEFF\uFFA0]+/g;

export function decodeEmailHtmlEntities(input: string): string {
  if (!input || typeof input !== 'string') return '';
  let decoded = input;
  // Run twice to decode double-encoded entities commonly emitted by Gmail snippets (&amp;#39;)
  for (let i = 0; i < 2; i += 1) {
    const next = decoded
      .replace(/&#x([0-9a-f]+);?/gi, (_m, hex: string) => {
        const cp = parseInt(hex, 16);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
      })
      .replace(/&#(\d+);?/g, (_m, dec: string) => {
        const cp = parseInt(dec, 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
      })
      .replace(/&([a-zA-Z]+);/g, (match, name: string) => {
        if (Object.prototype.hasOwnProperty.call(NAMED_HTML_ENTITIES, name)) {
          return NAMED_HTML_ENTITIES[name];
        }
        const lower = name.toLowerCase();
        if (Object.prototype.hasOwnProperty.call(NAMED_HTML_ENTITIES, lower)) {
          return NAMED_HTML_ENTITIES[lower];
        }
        return match;
      });
    if (next === decoded) break;
    decoded = next;
  }
  return decoded;
}

export function extractReadableEmailText(htmlOrPlain: string): string {
  if (!htmlOrPlain || typeof htmlOrPlain !== 'string') return '';
  const withoutHiddenBlocks = htmlOrPlain
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote|section|article|header|footer)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  return decodeEmailHtmlEntities(withoutHiddenBlocks)
    .replace(INVISIBLE_PREHEADER_RE, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function looksLikeBoilerplateCssOrVml(text: string): boolean {
  const sample = text.trim();
  if (!sample) return true;
  if (/^(v\\:\*|o\\:\*|w\\:\*|\.?shape\s*\{|@media\b|@font-face\b|body\s*\{|#outlook\b|\.ReadMsgBody\b|\.ExternalClass\b)/i.test(sample)) {
    return true;
  }
  const cssTokens = (sample.match(/\{[^}]{2,}\}/g) || []).length;
  return cssTokens >= 2 && sample.length < 280;
}

/**
 * Cleans Gmail API snippets (fixing Itaú/bank HTML entities, invisible zero-width preheader padding,
 * and VML/CSS leakage), falling back to extracted plain/HTML body text when needed.
 */
export function cleanEmailSnippet(rawSnippet?: string, htmlBody?: string, plainBody?: string): string {
  const cleanText = (val: string): string =>
    decodeEmailHtmlEntities(val)
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(INVISIBLE_PREHEADER_RE, '')
      .replace(/\u00A0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const snippetClean = cleanText(rawSnippet || '');
  if (snippetClean.length >= 6 && !looksLikeBoilerplateCssOrVml(snippetClean)) {
    return snippetClean.slice(0, 180);
  }

  const plainClean = cleanText(plainBody || '');
  if (plainClean.length >= 6 && !looksLikeBoilerplateCssOrVml(plainClean)) {
    return plainClean.slice(0, 180);
  }

  const fromHtml = extractReadableEmailText(htmlBody || '').replace(/\s+/g, ' ').trim();
  if (fromHtml) {
    return fromHtml.slice(0, 180);
  }

  return snippetClean;
}

/**
 * Formats an email timestamp to ALWAYS display both date and time in pt-BR (e.g., "07/12 14:32" or "07/12/2025 14:32").
 */
export function formatEmailDateTime(timestampMs: number, referenceNowMs = Date.now()): string {
  const safeMs = Number.isFinite(timestampMs) && timestampMs > 0 ? timestampMs : referenceNowMs;
  const date = new Date(safeMs);
  const now = new Date(referenceNowMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = pad(date.getDate());
  const month = pad(date.getMonth() + 1);
  const year = date.getFullYear();
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());

  if (year === now.getFullYear()) {
    return `${day}/${month} ${hours}:${minutes}`;
  }
  return `${day}/${month}/${year} ${hours}:${minutes}`;
}

export function formatEmailFullDateTime(timestampMs?: number, fallbackLabel = ''): string {
  if (typeof timestampMs !== 'number' || !Number.isFinite(timestampMs) || timestampMs <= 0) {
    return fallbackLabel;
  }
  const date = new Date(timestampMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} às ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 0, janeiro: 0, january: 0,
  fev: 1, fevereiro: 1, feb: 1, february: 1,
  mar: 2, marco: 2, march: 2,
  abr: 3, abril: 3, apr: 3, april: 3,
  mai: 4, maio: 4, may: 4,
  jun: 5, junho: 5, june: 5,
  jul: 6, julho: 6, july: 6,
  ago: 7, agosto: 7, aug: 7, august: 7,
  set: 8, setembro: 8, sep: 8, sept: 8, september: 8,
  out: 9, outubro: 9, oct: 9, october: 9,
  nov: 10, novembro: 10, november: 10,
  dez: 11, dezembro: 11, dec: 11, december: 11,
};

function stripDiacritics(input: string): string {
  return input.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Parses legacy cached email date/time labels (e.g. "23:04", "07/12 14:30", "06/12/2026 às 23:04",
 * "5 dez", "Ontem", RFC 2822, or ISO) into a deterministic millisecond timestamp.
 */
export function parseEmailDateTimeString(raw?: string, referenceNowMs = Date.now()): number {
  const s = (raw || '').trim();
  if (!s) return 0;

  // 1. Bare HH:mm (e.g. "23:04", "03:11")
  const timeOnly = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (timeOnly) {
    const hh = Number(timeOnly[1]);
    const mm = Number(timeOnly[2]);
    const ss = Number(timeOnly[3] || '0');
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      const ref = new Date(referenceNowMs);
      let candidate = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), hh, mm, ss, 0).getTime();
      // If that clock time is still in the future today (> 5 min ahead), it came from yesterday
      if (candidate > referenceNowMs + 5 * 60 * 1000) {
        candidate -= 24 * 60 * 60 * 1000;
      }
      return candidate;
    }
  }

  // 2. dd/mm[/yyyy] [às] [HH:mm]
  const brDate = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?:\s*(?:às|as|-|·)?\s*(\d{1,2}):(\d{2}))?$/i);
  if (brDate) {
    const day = Number(brDate[1]);
    const month = Number(brDate[2]) - 1;
    const ref = new Date(referenceNowMs);
    let year = brDate[3] ? Number(brDate[3]) : ref.getFullYear();
    if (year < 100) year += 2000;
    const hh = brDate[4] ? Number(brDate[4]) : 0;
    const mm = brDate[5] ? Number(brDate[5]) : 0;
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      let candidate = new Date(year, month, day, hh, mm, 0, 0).getTime();
      if (!brDate[3] && candidate > referenceNowMs + 24 * 60 * 60 * 1000) {
        candidate = new Date(year - 1, month, day, hh, mm, 0, 0).getTime();
      }
      return candidate;
    }
  }

  const norm = stripDiacritics(s).toLowerCase();

  // 3. "Ontem [HH:mm]" / "Hoje [HH:mm]"
  const relMatch = norm.match(/^(hoje|ontem)(?:\s*,?\s*(?:as\s+)?(\d{1,2}):(\d{2}))?$/);
  if (relMatch) {
    const ref = new Date(referenceNowMs);
    const dayOffset = relMatch[1] === 'ontem' ? -1 : 0;
    const hh = relMatch[2] ? Number(relMatch[2]) : 12;
    const mm = relMatch[3] ? Number(relMatch[3]) : 0;
    return new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + dayOffset, hh, mm, 0, 0).getTime();
  }

  // 4. "5 dez [2026] [14:30]" / "05 de dez. de 2026"
  const monthTextMatch = norm.match(
    /^(\d{1,2})\s+(?:de\s+)?([a-z]{3,10})\.?(?:\s+(?:de\s+)?(\d{4}))?(?:\s+(?:as\s+)?(\d{1,2}):(\d{2}))?$/,
  );
  if (monthTextMatch) {
    const day = Number(monthTextMatch[1]);
    const monthIdx = MONTH_NAME_MAP[monthTextMatch[2]];
    if (monthIdx !== undefined && day >= 1 && day <= 31) {
      const ref = new Date(referenceNowMs);
      const year = monthTextMatch[3] ? Number(monthTextMatch[3]) : ref.getFullYear();
      const hh = monthTextMatch[4] ? Number(monthTextMatch[4]) : 0;
      const mm = monthTextMatch[5] ? Number(monthTextMatch[5]) : 0;
      let candidate = new Date(year, monthIdx, day, hh, mm, 0, 0).getTime();
      if (!monthTextMatch[3] && candidate > referenceNowMs + 24 * 60 * 60 * 1000) {
        candidate = new Date(year - 1, monthIdx, day, hh, mm, 0, 0).getTime();
      }
      return candidate;
    }
  }

  // 5. Native Date.parse for ISO / RFC 2822 strings
  if (/\d{4}-\d{2}-\d{2}|GMT|UTC|,\s*\d{1,2}\s+[A-Za-z]{3}\s+\d{4}/.test(s)) {
    const parsed = Date.parse(s);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  return 0;
}

export function resolveEmailTimestampMs(
  email: Pick<EmailItem, 'timestampMs' | 'dateIso' | 'messages' | 'time'>,
  referenceNowMs = Date.now(),
): number {
  if (typeof email.timestampMs === 'number' && Number.isFinite(email.timestampMs) && email.timestampMs > 0) {
    return email.timestampMs;
  }
  if (email.dateIso) {
    const parsed = Date.parse(email.dateIso);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  if (email.messages && email.messages.length > 0) {
    let maxMs = 0;
    for (const m of email.messages) {
      const ms =
        typeof m.timestampMs === 'number' && Number.isFinite(m.timestampMs) && m.timestampMs > 0
          ? m.timestampMs
          : parseEmailDateTimeString(m.date, referenceNowMs);
      if (ms > maxMs) maxMs = ms;
    }
    if (maxMs > 0) return maxMs;
  }
  if (email.time) {
    const fromTime = parseEmailDateTimeString(email.time, referenceNowMs);
    if (fromTime > 0) return fromTime;
  }
  return 0;
}

const STRANGE_SIDEBAR_LABEL_RE =
  /^(\[?(imap|gmail)\]?|imap\/|deleted\s*(messages|items)|sent\s*(messages|items)|junk(\s*e-?mail)?|notes|unwanted|outbox|savedims|drafts?|trash|spam|inbox|sent|starred|important|unread|chat|scheduled|snoozed|agendados?|adiados?|triado|triagem|problemas\s*de\s*sincronizacao(\/.*)?|sync\s*issues(\/.*)?|sync[_/-]|conflitos?|conflicts?|falhas\s*de\s*servidor|server\s*failures|falhas\s*locais|local\s*failures|lixo\s*eletronico|itens\s*(enviados|excluidos)|caixa\s*de\s*(entrada|saida)|rascunhos?|anotacoes|diario|arquivo\s*morto|conversation\s*history|rss\s*feeds|clutter|category_|yellow_|blue_|green_|orange_|purple_|red_|googleos\/|\^|label_\d+$)/i;

const INTERNAL_GMAIL_LABEL_IDS = new Set([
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
  'SNOOZED',
  'SCHEDULED',
  'YELLOW_STAR',
  'BLUE_STAR',
  'GREEN_STAR',
  'ORANGE_STAR',
  'PURPLE_STAR',
  'RED_STAR',
  'YELLOW_BANG',
  'GREEN_CHECK',
  'BLUE_INFO',
  'ORANGE_GUILLEMET',
  'PURPLE_QUESTION',
  'RED_CIRCLE',
]);

export function isCleanUserLabel(label: Pick<MailLabel, 'id' | 'name' | 'type' | 'labelListVisibility'>): boolean {
  if (!label || !label.id) return false;
  const name = (label.name || '').trim();
  if (!name) return false;
  if (label.type && label.type !== 'user') return false;
  if (label.labelListVisibility === 'labelHide') return false;
  if (INTERNAL_GMAIL_LABEL_IDS.has(label.id.toUpperCase())) return false;
  if (label.id.toUpperCase().startsWith('CATEGORY_')) return false;
  const normalizedName = stripDiacritics(name);
  if (STRANGE_SIDEBAR_LABEL_RE.test(normalizedName)) return false;
  // Also reject any nested path segment belonging to sync/IMAP diagnostics
  const segments = normalizedName.split('/').map((seg) => seg.trim());
  if (
    segments.some((seg) =>
      /^(problemas\s*de\s*sincronizacao|sync\s*issues|conflitos?|conflicts?|falhas\s*de\s*servidor|falhas\s*locais|server\s*failures|local\s*failures|\[imap\]|\[gmail\]|scheduled|snoozed|triado)$/i.test(
        seg,
      ),
    )
  ) {
    return false;
  }
  if (name.startsWith('[') || name.startsWith('_')) return false;
  return true;
}

export function sanitizeSidebarLabels(rawLabels: MailLabel[]): MailLabel[] {
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const result: MailLabel[] = [];
  for (const label of rawLabels || []) {
    if (!isCleanUserLabel(label)) continue;
    const normName = label.name.trim().toLowerCase();
    const account = (label.accountId || '').trim().toLowerCase();
    const idKey = `${account}|${label.id}`;
    const nameKey = `${account}|${normName}`;
    if (seenIds.has(idKey) || seenNames.has(nameKey)) continue;
    seenIds.add(idKey);
    seenNames.add(nameKey);
    result.push({ ...label, name: label.name.trim() });
  }
  return result;
}

export function labelsForAccount(labels: MailLabel[], accountId?: string): MailLabel[] {
  const wanted = (accountId || '').trim().toLowerCase();
  if (!wanted || wanted === 'all') return labels;
  return labels.filter((l) => !l.accountId || l.accountId.trim().toLowerCase() === wanted);
}

export function filterVisibleEmailLabels(
  labelIds: string[] | undefined,
  userLabels: MailLabel[],
  accountId?: string,
): MailLabel[] {
  if (!labelIds || labelIds.length === 0) return [];
  const byId = new Map(labelsForAccount(userLabels, accountId).map((l) => [l.id, l]));
  const seen = new Set<string>();
  const visible: MailLabel[] = [];
  for (const id of labelIds) {
    if (seen.has(id)) continue;
    const found = byId.get(id);
    if (found && isCleanUserLabel(found)) {
      seen.add(id);
      visible.push(found);
    }
  }
  return visible;
}

function resolveFolderFromLabels(
  rawLabelIds: string[],
  fallbackFolder: string,
  options?: { allTrashed?: boolean; allSpam?: boolean },
): string {
  if (fallbackFolder === 'snoozed' || fallbackFolder === 'scheduled') return fallbackFolder;
  if (!rawLabelIds || rawLabelIds.length === 0) return fallbackFolder || 'archive';
  const set = new Set(rawLabelIds);
  const treatAsTrash = set.has('TRASH') && (options?.allTrashed ?? (!set.has('INBOX') || fallbackFolder === 'trash'));
  const treatAsSpam = set.has('SPAM') && (options?.allSpam ?? (!set.has('INBOX') || fallbackFolder === 'spam'));
  if (treatAsTrash) return 'trash';
  if (treatAsSpam) return 'spam';
  if (set.has('INBOX')) return 'inbox';
  if (set.has('DRAFT') && !set.has('SENT')) return 'drafts';
  if (set.has('SENT')) return 'sent';
  if (set.has('DRAFT')) return 'drafts';
  return 'archive';
}

function toThreadMessageFromItem(item: EmailItem, referenceNowMs = Date.now()): EmailThreadMessage {
  const ts = resolveEmailTimestampMs(item, referenceNowMs);
  return {
    id: String(item.id),
    threadId: item.threadId || String(item.id),
    messageIdHeader: item.messageIdHeader,
    referencesHeader: item.referencesHeader,
    from: item.sender,
    fromEmail: item.senderEmail,
    senderInit: item.senderInit,
    to: item.to || '',
    cc: item.cc,
    date: ts > 0 ? formatEmailFullDateTime(ts) : item.time,
    timestampMs: ts > 0 ? ts : undefined,
    body: item.body || `<p>${item.preview || ''}</p>`,
    plainBody: item.preview || '',
    attachments: item.attachments,
    labelIds: item.rawLabelIds,
  };
}

/** Onde os anexos de um rascunho ficam guardados neste dispositivo. */
export const draftAttachmentsKey = (draftId: string): string => `mail_draft_att_${draftId}`;

/** Acima disso os anexos ficam só neste dispositivo: uma recusa do Gmail repetiria o envio a cada sincronização. */
const DRAFT_SYNC_FILES_MAX_BYTES = 5_000_000;

/** Na mesma conversa, a cópia esconderia o original na lista. */
export function draftReplyThread(draft: EmailItem, isCopy: boolean): { threadId: string } | null {
  return !isCopy && draft.threadId ? { threadId: draft.threadId } : null;
}

/** A sincronização nem sempre traz o código do rascunho: o que já se sabia continua valendo para a mesma mensagem. */
export function keepKnownDraftIds(next: EmailItem[], previous: EmailItem[]): EmailItem[] {
  const known = new Map(previous.flatMap((e) => (e.draftId ? [[String(e.id), e.draftId] as const] : [])));
  return next.map((e) =>
    !e.draftId && e.rawLabelIds?.includes('DRAFT') && known.has(String(e.id))
      ? { ...e, draftId: known.get(String(e.id)) }
      : e,
  );
}

/** A mesma conta para a tela e para a sincronização: o que o anexo ocupa em base64. */
export function draftFilesTooBig(items: { file?: { size: number }; data?: string }[]): boolean {
  const bytes = items.reduce((sum, item) => sum + (item.file ? Math.ceil(item.file.size / 3) * 4 : item.data?.length || 0), 0);
  return bytes > DRAFT_SYNC_FILES_MAX_BYTES;
}

/** Nome com que o anexo segue para o Gmail. */
export function sanitizeMimeFilename(name: string): string {
  return (name || 'anexo.bin').replace(/[\r\n"\\]/g, '_').trim() || 'anexo.bin';
}

/** Regravar um rascunho sem tudo o que está no Gmail apagaria o que falta: nesses casos a edição vira um rascunho novo. */
export function draftOpensAsCopy(draft: EmailItem, files: { name: string }[] | null): boolean {
  if (draft.bodyLoaded && !draft.localPendingSync && !draft.draftId) return true;
  if (!files) return Boolean(draft.hasAttachment);
  const sentName = (name: string) => sanitizeMimeFilename(name).normalize('NFC');
  const here = files.map((file) => sentName(file.name));
  return (draft.attachments || []).some((att) => {
    const at = here.indexOf(sentName(att.name));
    if (at >= 0) here.splice(at, 1);
    return at < 0;
  });
}

/**
 * Deduplicates emails strictly by unique message ID, groups messages sharing the same threadId
 * (or identical normalized subject + sender within 24h such as duplicate GitHub workflow runs)
 * into a single conversation row, preserves all folder/label/thread memberships, formats
 * date + time consistently, and sorts threads in strictly descending date/time order.
 */
/** Scheduled and unsynced draft items are never folded into a conversation. */
function isPendingLocalItem(item: EmailItem): boolean {
  return (
    item.folder === 'scheduled' ||
    String(item.id).startsWith('em_sched_') ||
    (item.folder === 'drafts' && Boolean(item.localPendingSync))
  );
}

export function deduplicateAndGroupEmailsByThread(
  rawEmails: EmailItem[],
  referenceNowMs = Date.now(),
): EmailItem[] {
  if (!Array.isArray(rawEmails) || rawEmails.length === 0) return [];

  // Step 1: Deduplicate individual items by (accountId + unique message ID) so accounts never collide
  const byMessageId = new Map<string, EmailItem>();
  for (const item of rawEmails) {
    if (!item || !item.id) continue;
    const accScope = (item.accountId || item.accountEmail || '').trim().toLowerCase();
    const idKey = accScope ? `${accScope}::${String(item.id)}` : String(item.id);
    const existing = byMessageId.get(idKey);
    if (!existing) {
      byMessageId.set(idKey, item);
    } else {
      const existingTs = resolveEmailTimestampMs(existing, referenceNowMs);
      const nextTs = resolveEmailTimestampMs(item, referenceNowMs);
      const mergedRawLabels = Array.from(
        new Set([...(existing.rawLabelIds || []), ...(item.rawLabelIds || [])]),
      );
      const winner =
        nextTs > existingTs
          ? item
          : existingTs > nextTs
          ? existing
          : (item.body || '').length > (existing.body || '').length
          ? item
          : existing;
      const richestBody = (item.body || '').length > (existing.body || '').length ? item.body : existing.body;
      const richestPreview = winner.preview || existing.preview || item.preview;
      byMessageId.set(idKey, {
        ...existing,
        ...winner,
        body: richestBody,
        preview: richestPreview,
        bodyLoaded: Boolean(existing.bodyLoaded || item.bodyLoaded),
        threadHistoryId: item.threadHistoryId || existing.threadHistoryId,
        draftId: winner.draftId || existing.draftId || item.draftId,
        accountId: winner.accountId || existing.accountId,
        accountEmail: winner.accountEmail || existing.accountEmail,
        rawLabelIds: mergedRawLabels.length > 0 ? mergedRawLabels : winner.rawLabelIds,
        labels: Array.from(new Set([...(existing.labels || []), ...(item.labels || [])])),
      });
    }
  }

  // Step 2: Group deduplicated messages by (accountId + threadId) first
  const threadsMap = new Map<string, EmailItem[]>();
  for (const item of byMessageId.values()) {
    const accScope = (item.accountId || item.accountEmail || '').trim().toLowerCase();
    const rawThreadKey = isPendingLocalItem(item) ? `solo::${item.id}` : String(item.threadId || item.id);
    const threadKey = accScope ? `${accScope}::${rawThreadKey}` : rawThreadKey;
    const bucket = threadsMap.get(threadKey);
    if (bucket) bucket.push(item);
    else threadsMap.set(threadKey, [item]);
  }

  // Step 2b: threads of one account merge only when they carry the same RFC Message-ID, never by subject
  const mergedBuckets: Array<{ key: string; items: EmailItem[] }> = [];
  const messageIdIndex = new Map<string, number>();

  for (const [threadKey, items] of threadsMap.entries()) {
    const rep = items[items.length - 1];
    const accScope = (rep.accountId || rep.accountEmail || '').trim().toLowerCase();
    const repFolderScope =
      rep.folder === 'trash' ? 'trash' : rep.folder === 'spam' ? 'spam' : rep.folder === 'drafts' ? 'drafts' : 'active';
    const canMerge = repFolderScope !== 'drafts' && !items.some(isPendingLocalItem);
    const sigs = canMerge
      ? items.flatMap((it) => (it.messageIdHeader ? [`${accScope}|${repFolderScope}|${it.messageIdHeader}`] : []))
      : [];

    let target = sigs.map((sig) => messageIdIndex.get(sig)).find((idx) => idx !== undefined);
    if (target === undefined) {
      target = mergedBuckets.push({ key: threadKey, items: [...items] }) - 1;
    } else {
      mergedBuckets[target].items.push(...items);
    }
    for (const sig of sigs) messageIdIndex.set(sig, target);
  }

  // Step 3: Build one canonical EmailItem per conversation bucket
  const grouped: EmailItem[] = [];
  for (const { key: initialThreadKey, items } of mergedBuckets) {
    items.sort((a, b) => {
      const diff = resolveEmailTimestampMs(a, referenceNowMs) - resolveEmailTimestampMs(b, referenceNowMs);
      if (diff !== 0) return diff;
      return String(a.id).localeCompare(String(b.id));
    });

    const latest = items[items.length - 1];
    const threadKey = String(latest.threadId || initialThreadKey);
    const allThreadIds = Array.from(
      new Set(
        items.flatMap((it) => [
          ...(it.threadIds || []),
          String(it.threadId || it.id),
        ]),
      ),
    );

    const messageMap = new Map<string, EmailThreadMessage>();
    for (const item of items) {
      if (item.messages && item.messages.length > 0) {
        for (const msg of item.messages) {
          const msgKey = String(msg.id);
          const msgTs =
            typeof msg.timestampMs === 'number' && Number.isFinite(msg.timestampMs) && msg.timestampMs > 0
              ? msg.timestampMs
              : parseEmailDateTimeString(msg.date, referenceNowMs) || resolveEmailTimestampMs(item, referenceNowMs);
          const normalizedMsg: EmailThreadMessage = {
            ...msg,
            timestampMs: msgTs > 0 ? msgTs : msg.timestampMs,
            date: msgTs > 0 ? formatEmailFullDateTime(msgTs) : msg.date,
          };
          const prev = messageMap.get(msgKey);
          if (!prev || (normalizedMsg.body && normalizedMsg.body.length >= (prev.body || '').length)) {
            messageMap.set(msgKey, normalizedMsg);
          }
        }
      } else {
        messageMap.set(String(item.id), toThreadMessageFromItem(item, referenceNowMs));
      }
    }

    const threadMessages = Array.from(messageMap.values()).sort((a, b) => {
      const diff = (a.timestampMs ?? 0) - (b.timestampMs ?? 0);
      if (diff !== 0) return diff;
      return String(a.id).localeCompare(String(b.id));
    });

    const mergedRawLabels = Array.from(
      new Set(items.flatMap((it) => it.rawLabelIds || [])),
    );
    const mergedUserLabels = Array.from(
      new Set(items.flatMap((it) => it.labels || [])),
    );

    const attachmentMap = new Map<string, EmailAttachmentItem>();
    for (const item of items) {
      for (const att of item.attachments || []) {
        const attKey = `${att.messageId || item.id}:${att.id || att.name}`;
        if (!attachmentMap.has(attKey)) {
          attachmentMap.set(attKey, { ...att, messageId: att.messageId || String(item.id) });
        }
      }
    }
    for (const msg of threadMessages) {
      for (const att of msg.attachments || []) {
        const attKey = `${att.messageId || msg.id}:${att.id || att.name}`;
        if (!attachmentMap.has(attKey)) {
          attachmentMap.set(attKey, { ...att, messageId: att.messageId || String(msg.id) });
        }
      }
    }
    const mergedAttachments = Array.from(attachmentMap.values());

    const maxTs = Math.max(
      ...items.map((it) => resolveEmailTimestampMs(it, referenceNowMs)),
      ...threadMessages.map((m) => m.timestampMs ?? 0),
    );

    const hasExplicitSnooze = items.find((it) => it.folder === 'snoozed' || Boolean(it.snoozedUntil));
    const hasExplicitScheduled = items.find((it) => it.folder === 'scheduled');
    const msgsWithLabels = threadMessages.filter((m) => Array.isArray(m.labelIds) && m.labelIds.length > 0);
    const allMsgsTrashed =
      msgsWithLabels.length > 0 ? msgsWithLabels.every((m) => (m.labelIds || []).includes('TRASH')) : undefined;
    const allMsgsSpam =
      msgsWithLabels.length > 0 ? msgsWithLabels.every((m) => (m.labelIds || []).includes('SPAM')) : undefined;
    const folder = hasExplicitSnooze
      ? 'snoozed'
      : hasExplicitScheduled
      ? 'scheduled'
      : resolveFolderFromLabels(mergedRawLabels, latest.folder, {
          allTrashed: allMsgsTrashed,
          allSpam: allMsgsSpam,
        });

    const category =
      items.find((it) => it.category && it.category !== 'primary')?.category ||
      latest.category ||
      'primary';

    const messageIds = Array.from(
      new Set([
        ...items.flatMap((it) => it.messageIds || [String(it.id)]),
        ...threadMessages.map((m) => String(m.id)),
      ]),
    );
    const timeLabel =
      maxTs > 0
        ? formatEmailDateTime(maxTs, referenceNowMs)
        : latest.time;

    const cleanedPreview = cleanEmailSnippet(latest.preview, latest.body);
    const richestBody = items.reduce(
      (best, it) => ((it.body || '').length > best.length ? (it.body || '') : best),
      latest.body || '',
    );
    const hasLoadedBody =
      items.every((it) => it.bodyLoaded !== false) &&
      items.some((it) => it.bodyLoaded === true);
    const resolvedThreadHistoryId =
      latest.threadHistoryId || items.find((it) => it.threadHistoryId)?.threadHistoryId;
    grouped.push({
      ...latest,
      id: String(latest.id),
      threadId: threadKey,
      threadIds: allThreadIds.length > 1 ? allThreadIds : undefined,
      preview: cleanedPreview,
      body: richestBody || latest.body,
      bodyLoaded: hasLoadedBody ? true : latest.bodyLoaded,
      threadHistoryId: resolvedThreadHistoryId,
      messageIds,
      messageCount: Math.max(threadMessages.length, messageIds.length),
      timestampMs: maxTs > 0 ? maxTs : latest.timestampMs,
      dateIso: maxTs > 0 ? new Date(maxTs).toISOString() : latest.dateIso,
      time: timeLabel,
      folder,
      category,
      read: items.every((it) => it.read),
      isStarred: items.some((it) => Boolean(it.isStarred)),
      isImportant: items.some((it) => Boolean(it.isImportant)),
      isPinned: items.some((it) => Boolean(it.isPinned)),
      isMuted: items.every((it) => Boolean(it.isMuted)),
      hasAttachment: items.some((it) => Boolean(it.hasAttachment)) || mergedAttachments.length > 0,
      attachments: mergedAttachments.length > 0 ? mergedAttachments : undefined,
      labels: mergedUserLabels,
      rawLabelIds: mergedRawLabels.length > 0 ? mergedRawLabels : latest.rawLabelIds,
      snoozedUntil: hasExplicitSnooze?.snoozedUntil,
      snoozedUntilMs: hasExplicitSnooze?.snoozedUntilMs,
      scheduledFor: hasExplicitScheduled?.scheduledFor || latest.scheduledFor,
      queuedForSend: items.some((it) => it.queuedForSend),
      localPendingSync: items.some((it) => it.localPendingSync),
      clientQueueId: items.find((it) => it.clientQueueId)?.clientQueueId,
      draftId: items.find((it) => it.draftId)?.draftId,
      messages: threadMessages.length > 0 ? threadMessages : latest.messages,
    });
  }

  return sortEmailsDescending(grouped, referenceNowMs);
}

export function sortEmailsDescending(emails: EmailItem[], referenceNowMs = Date.now()): EmailItem[] {
  return [...emails].sort((a, b) => {
    const pinDiff = (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0);
    if (pinDiff !== 0) return pinDiff;
    const tsA = resolveEmailTimestampMs(a, referenceNowMs);
    const tsB = resolveEmailTimestampMs(b, referenceNowMs);
    if (tsA !== tsB) return tsB - tsA;
    return 0;
  });
}

export function emailBelongsToFolder(email: EmailItem, folder: MailFolderId): boolean {
  const rawSet = email.rawLabelIds && email.rawLabelIds.length > 0 ? new Set(email.rawLabelIds) : null;
  const hasActiveInbox = email.folder === 'inbox' && Boolean(rawSet?.has('INBOX'));
  const isTrash = hasActiveInbox
    ? false
    : rawSet
    ? rawSet.has('TRASH') || email.folder === 'trash'
    : email.folder === 'trash';
  const isSpam = hasActiveInbox
    ? false
    : rawSet
    ? rawSet.has('SPAM') || email.folder === 'spam'
    : email.folder === 'spam';
  const isSnoozed = email.folder === 'snoozed' || Boolean(email.snoozedUntil);
  const isScheduled = email.folder === 'scheduled' || Boolean(email.scheduledFor);

  if (folder === 'anywhere') return true;
  if (folder === 'trash') return isTrash;
  if (folder === 'spam') return isSpam;
  if (folder === 'snoozed') return isSnoozed && !isTrash && !isSpam;
  if (folder === 'scheduled') return isScheduled && !isTrash && !isSpam;
  if (folder === 'inbox') {
    if (isTrash || isSpam || isSnoozed || isScheduled) return false;
    return rawSet ? rawSet.has('INBOX') || email.folder === 'inbox' : email.folder === 'inbox';
  }
  if (folder === 'starred') {
    if (isTrash || isSpam) return false;
    return Boolean(email.isStarred) || Boolean(rawSet?.has('STARRED'));
  }
  if (folder === 'important') {
    if (isTrash || isSpam) return false;
    return Boolean(email.isImportant) || Boolean(rawSet?.has('IMPORTANT'));
  }
  if (folder === 'sent') {
    if (isTrash || isSpam) return false;
    return email.folder === 'sent' || Boolean(rawSet?.has('SENT'));
  }
  if (folder === 'drafts') {
    if (isTrash || isSpam) return false;
    return email.folder === 'drafts' || Boolean(rawSet?.has('DRAFT')) || Boolean(email.draftId);
  }
  if (folder === 'all') {
    return !isTrash && !isSpam;
  }
  // Any custom label ID (works for both local "label_*" and real Gmail "Label_*")
  if (!SYSTEM_FOLDER_IDS.has(folder)) {
    if (isTrash || isSpam) return false;
    return (email.labels || []).includes(folder) || Boolean(rawSet?.has(folder));
  }
  return false;
}

export function computeFolderCounts(
  emails: EmailItem[],
  remoteCounts?: GmailRemoteFolderCounts | null,
): MailFolderCounts {
  const localInboxUnread = emails.filter((e) => emailBelongsToFolder(e, 'inbox') && !e.read).length;
  const localStarred = emails.filter((e) => emailBelongsToFolder(e, 'starred')).length;
  const localSnoozed = emails.filter((e) => emailBelongsToFolder(e, 'snoozed')).length;
  const localImportant = emails.filter((e) => emailBelongsToFolder(e, 'important')).length;
  const localSent = emails.filter((e) => emailBelongsToFolder(e, 'sent')).length;
  const localScheduled = emails.filter((e) => emailBelongsToFolder(e, 'scheduled')).length;
  const localDrafts = emails.filter((e) => emailBelongsToFolder(e, 'drafts')).length;
  const localSpam = emails.filter((e) => emailBelongsToFolder(e, 'spam')).length;
  const localTrash = emails.filter((e) => emailBelongsToFolder(e, 'trash')).length;
  const localAll = emails.filter((e) => emailBelongsToFolder(e, 'all')).length;

  const pick = (remoteVal: number | undefined, localVal: number): number =>
    typeof remoteVal === 'number' && Number.isFinite(remoteVal) && remoteVal >= 0 ? remoteVal : localVal;

  return {
    inboxUnread: pick(remoteCounts?.inboxUnread, localInboxUnread),
    starred: pick(remoteCounts?.starred, localStarred),
    snoozed: localSnoozed,
    important: pick(remoteCounts?.important, localImportant),
    sent: pick(remoteCounts?.sent, localSent),
    scheduled: localScheduled,
    drafts: pick(remoteCounts?.drafts, localDrafts),
    spam: pick(remoteCounts?.spam, localSpam),
    trash: pick(remoteCounts?.trash, localTrash),
    all: pick(remoteCounts?.all, localAll),
  };
}

export function mergeRemoteFolderCounts(
  prev: GmailRemoteFolderCounts | null | undefined,
  next: GmailRemoteFolderCounts | null | undefined,
): GmailRemoteFolderCounts | null {
  if (!prev && !next) return null;
  const merged: GmailRemoteFolderCounts = { ...(prev || {}) };
  if (next) {
    const keys: Array<keyof GmailRemoteFolderCounts> = [
      'inboxUnread',
      'inboxTotal',
      'starred',
      'important',
      'sent',
      'drafts',
      'spam',
      'trash',
      'all',
      'categoryPrimaryUnread',
      'categoryPromotionsUnread',
      'categorySocialUnread',
      'categoryUpdatesUnread',
    ];
    for (const key of keys) {
      const val = next[key];
      if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
        merged[key] = val;
      }
    }
  }
  return merged;
}

/**
 * Compacts cached emails when localStorage hits QuotaExceededError, preserving 100% of
 * conversation metadata, labels, folders, and timestamps while trimming heavy HTML bodies
 * and inline base64 attachment payloads from older threads (marking bodyLoaded = false).
 */
export function compactEmailsForLocalStorage(
  emails: EmailItem[],
  options?: { keepRecentBodies?: number; maxEmails?: number },
): EmailItem[] {
  const keepRecentBodies = Math.max(0, options?.keepRecentBodies ?? 15);
  const maxEmails = Math.max(25, options?.maxEmails ?? 200);
  const isPending = (e: EmailItem) => Boolean(e.folder === 'scheduled' || e.localPendingSync || e.queuedForSend);
  // Pending sends are never evicted, however old.
  const sorted = sortEmailsDescending(emails).filter((e, i) => i < maxEmails || isPending(e));
  return sorted.map((email, index) => {
    const keepBody = index < keepRecentBodies || isPending(email);
    const stripAttachmentData = (atts?: EmailAttachmentItem[]): EmailAttachmentItem[] | undefined => {
      if (!atts || atts.length === 0) return atts;
      return atts.map((att) => {
        if (!att.data || att.data.length <= 4096) return att;
        const { data: _omitted, ...rest } = att;
        return rest;
      });
    };

    if (keepBody) {
      const safeBody = email.body && email.body.length > 60_000 ? email.body.slice(0, 60_000) : email.body;
      return {
        ...email,
        body: safeBody,
        attachments: stripAttachmentData(email.attachments),
        messages: email.messages?.map((m) => ({
          ...m,
          body: m.body && m.body.length > 40_000 ? m.body.slice(0, 40_000) : m.body,
          attachments: stripAttachmentData(m.attachments),
        })),
      };
    }

    return {
      ...email,
      body: undefined,
      bodyLoaded: false,
      attachments: stripAttachmentData(email.attachments),
      messages: email.messages?.map((m) => ({
        ...m,
        body: m.plainBody ? `<p>${m.plainBody.slice(0, 300)}</p>` : '',
        attachments: stripAttachmentData(m.attachments),
      })),
    };
  });
}

function parseSearchDateBoundaryMs(raw: string, endOfDay: boolean): number | null {
  const clean = (raw || '').trim().replace(/\//g, '-');
  const m = clean.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const d = endOfDay
    ? new Date(year, month, day, 23, 59, 59, 999)
    : new Date(year, month, day, 0, 0, 0, 0);
  const ms = d.getTime();
  return Number.isFinite(ms) ? ms : null;
}

export function parseSizeOperatorBytes(raw?: string): number | null {
  if (!raw) return null;
  const m = raw.trim().match(/^(\d+(?:[.,]\d+)?)\s*([kmgt]?b?)?$/i);
  if (!m) return null;
  const num = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(num) || num < 0) return null;
  const unit = (m[2] || '').toUpperCase();
  if (unit.startsWith('G')) return num * 1024 * 1024 * 1024;
  if (unit.startsWith('M')) return num * 1024 * 1024;
  if (unit.startsWith('K')) return num * 1024;
  return num;
}

function estimateEmailBytes(email: EmailItem): number {
  let bytes = (email.body || '').length + (email.preview || '').length + (email.subject || '').length;
  const parseAttSize = (sizeStr?: string, data?: string): number => {
    if (data) return Math.ceil((data.length * 3) / 4);
    const parsed = parseSizeOperatorBytes(sizeStr);
    return parsed ?? 0;
  };
  for (const att of email.attachments || []) {
    bytes += parseAttSize(att.size, att.data);
  }
  for (const msg of email.messages || []) {
    bytes += (msg.body || '').length;
    for (const att of msg.attachments || []) {
      bytes += parseAttSize(att.size, att.data);
    }
  }
  return bytes;
}

function tokenizeGmailSearchQuery(rawQuery: string): string[] {
  const tokens: string[] = [];
  const regex = /(-?[a-z_]+:"[^"]*"|"[^"]+"|\S+)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rawQuery)) !== null) {
    if (match[1]) tokens.push(match[1]);
  }
  return tokens;
}

function stripWrappingQuotes(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function parseGmailSearchTokens(rawQuery: string): {
  from?: string;
  to?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  filename?: string;
  after?: string;
  before?: string;
  larger?: string;
  smaller?: string;
  inFolder?: string;
  hasAttachment?: boolean;
  isUnread?: boolean;
  isRead?: boolean;
  isStarred?: boolean;
  isImportant?: boolean;
  isMuted?: boolean;
  label?: string;
  freeText: string[];
  excludeText: string[];
} {
  const result: {
    from?: string;
    to?: string;
    cc?: string;
    bcc?: string;
    subject?: string;
    filename?: string;
    after?: string;
    before?: string;
    larger?: string;
    smaller?: string;
    inFolder?: string;
    hasAttachment?: boolean;
    isUnread?: boolean;
    isRead?: boolean;
    isStarred?: boolean;
    isImportant?: boolean;
    isMuted?: boolean;
    label?: string;
    freeText: string[];
    excludeText: string[];
  } = { freeText: [], excludeText: [] };

  const tokens = tokenizeGmailSearchQuery(rawQuery || '');
  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (lower.startsWith('from:')) {
      result.from = stripWrappingQuotes(lower.slice(5));
    } else if (lower.startsWith('to:')) {
      result.to = stripWrappingQuotes(lower.slice(3));
    } else if (lower.startsWith('cc:')) {
      result.cc = stripWrappingQuotes(lower.slice(3));
    } else if (lower.startsWith('bcc:')) {
      result.bcc = stripWrappingQuotes(lower.slice(4));
    } else if (lower.startsWith('subject:')) {
      result.subject = stripWrappingQuotes(lower.slice(8));
    } else if (lower.startsWith('filename:')) {
      result.filename = stripWrappingQuotes(lower.slice(9));
    } else if (lower.startsWith('after:')) {
      result.after = stripWrappingQuotes(lower.slice(6));
    } else if (lower.startsWith('before:')) {
      result.before = stripWrappingQuotes(lower.slice(7));
    } else if (lower.startsWith('larger:')) {
      result.larger = stripWrappingQuotes(lower.slice(7));
    } else if (lower.startsWith('smaller:')) {
      result.smaller = stripWrappingQuotes(lower.slice(8));
    } else if (lower.startsWith('in:')) {
      result.inFolder = stripWrappingQuotes(lower.slice(3));
    } else if (lower === 'has:attachment' || lower === 'has:attachments' || lower === 'tem:anexo') {
      result.hasAttachment = true;
    } else if (lower === 'is:unread') {
      result.isUnread = true;
    } else if (lower === 'is:read') {
      result.isRead = true;
    } else if (lower === 'is:starred') {
      result.isStarred = true;
    } else if (lower === 'is:important') {
      result.isImportant = true;
    } else if (lower === 'is:muted') {
      result.isMuted = true;
    } else if (lower.startsWith('label:')) {
      result.label = stripWrappingQuotes(lower.slice(6));
    } else if (lower.startsWith('-') && lower.length > 1) {
      const excluded = stripWrappingQuotes(lower.slice(1));
      if (excluded) result.excludeText.push(excluded);
    } else {
      const cleaned = stripWrappingQuotes(lower);
      if (cleaned) result.freeText.push(cleaned);
    }
  }
  return result;
}

export function buildRemoteGmailSearchQuery(
  searchQuery: string,
  criteria?: MailFilterCriteria,
): string {
  const parts: string[] = [];
  const trimmed = (searchQuery || '').trim();
  const quoteIfNeeded = (val: string) => (/\s/.test(val) ? `"${val.replace(/"/g, '')}"` : val);
  if (trimmed) {
    parts.push(trimmed.replace(/\b(has:attachments|tem:anexo)\b/gi, 'has:attachment'));
  }
  if (criteria?.from?.trim()) parts.push(`from:${quoteIfNeeded(criteria.from.trim())}`);
  if (criteria?.to?.trim()) parts.push(`to:${quoteIfNeeded(criteria.to.trim())}`);
  if (criteria?.cc?.trim()) parts.push(`cc:${quoteIfNeeded(criteria.cc.trim())}`);
  if (criteria?.bcc?.trim()) parts.push(`bcc:${quoteIfNeeded(criteria.bcc.trim())}`);
  if (criteria?.subject?.trim()) parts.push(`subject:${quoteIfNeeded(criteria.subject.trim())}`);
  if (criteria?.hasWords?.trim()) parts.push(criteria.hasWords.trim());
  if (criteria?.excludeWords?.trim()) {
    for (const w of criteria.excludeWords.trim().split(/\s+/).filter(Boolean)) {
      parts.push(w.startsWith('-') ? w : `-${w}`);
    }
  }
  if (criteria?.filename?.trim()) parts.push(`filename:${quoteIfNeeded(criteria.filename.trim())}`);
  if (criteria?.after?.trim()) parts.push(`after:${criteria.after.trim().replace(/-/g, '/')}`);
  if (criteria?.before?.trim()) parts.push(`before:${criteria.before.trim().replace(/-/g, '/')}`);
  if (criteria?.larger?.trim()) parts.push(`larger:${criteria.larger.trim()}`);
  if (criteria?.smaller?.trim()) parts.push(`smaller:${criteria.smaller.trim()}`);
  if (criteria?.hasAttachment && !/\bhas:attachment\b/i.test(trimmed)) parts.push('has:attachment');
  if (criteria?.unreadOnly && !/\bis:unread\b/i.test(trimmed)) parts.push('is:unread');
  return parts.join(' ').trim();
}

export function filterEmails(
  emails: EmailItem[],
  options: {
    folder: MailFolderId;
    category?: InboxCategory;
    searchQuery?: string;
    criteria?: MailFilterCriteria;
    labels?: MailLabel[];
    accountId?: string;
  }
): EmailItem[] {
  const { folder, category = 'all', searchQuery = '', criteria, labels = [], accountId = 'all' } = options;
  const normalizedAccFilter = (accountId || 'all').trim().toLowerCase();
  const parsed = parseGmailSearchTokens(searchQuery);
  const hasActiveSearch =
    Boolean(searchQuery.trim()) ||
    Boolean(criteria?.from?.trim()) ||
    Boolean(criteria?.to?.trim()) ||
    Boolean(criteria?.cc?.trim()) ||
    Boolean(criteria?.bcc?.trim()) ||
    Boolean(criteria?.subject?.trim()) ||
    Boolean(criteria?.hasWords?.trim()) ||
    Boolean(criteria?.excludeWords?.trim()) ||
    Boolean(criteria?.filename?.trim()) ||
    Boolean(criteria?.after?.trim()) ||
    Boolean(criteria?.before?.trim()) ||
    Boolean(criteria?.larger?.trim()) ||
    Boolean(criteria?.smaller?.trim()) ||
    Boolean(criteria?.hasAttachment) ||
    Boolean(criteria?.unreadOnly);

  // When searching without an explicit in:folder operator (e.g. has:attachment), search across all non-trash/spam mail like Gmail
  const effectiveFolder: MailFolderId = parsed.inFolder
    ? parsed.inFolder === 'anywhere'
      ? 'anywhere'
      : parsed.inFolder
    : hasActiveSearch && folder === 'inbox'
    ? 'all'
    : folder;

  const afterMs = parseSearchDateBoundaryMs(criteria?.after || parsed.after || '', false);
  const beforeMs = parseSearchDateBoundaryMs(criteria?.before || parsed.before || '', true);
  const largerBytes = parseSizeOperatorBytes(criteria?.larger || parsed.larger);
  const smallerBytes = parseSizeOperatorBytes(criteria?.smaller || parsed.smaller);
  const extraIncludeWords = (criteria?.hasWords || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const extraExcludeWords = (criteria?.excludeWords || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/^-+/, ''))
    .filter(Boolean);
  const allFreeTerms = [...parsed.freeText, ...extraIncludeWords];
  const allExcludeTerms = [...parsed.excludeText, ...extraExcludeWords];

  const filtered = emails.filter((email) => {
    if (normalizedAccFilter && normalizedAccFilter !== 'all') {
      const emailAcc = (email.accountId || email.accountEmail || 'local').trim().toLowerCase();
      if (emailAcc !== normalizedAccFilter) return false;
    }

    if (!emailBelongsToFolder(email, effectiveFolder)) {
      return false;
    }

    if (effectiveFolder === 'inbox') {
      if (!hasActiveSearch && email.isMuted) return false;
      if (!hasActiveSearch && category !== 'all') {
        const emailCat = email.category || 'primary';
        if (emailCat !== category) return false;
      }
    }

    const fromFilter = (criteria?.from || parsed.from || '').trim().toLowerCase();
    if (fromFilter) {
      const senderMatch =
        email.sender.toLowerCase().includes(fromFilter) ||
        (email.senderEmail || '').toLowerCase().includes(fromFilter);
      if (!senderMatch) return false;
    }

    const toFilter = (criteria?.to || parsed.to || '').trim().toLowerCase();
    if (toFilter) {
      const toMatch = (email.to || '').toLowerCase().includes(toFilter);
      if (!toMatch) return false;
    }

    const ccFilter = (criteria?.cc || parsed.cc || '').trim().toLowerCase();
    if (ccFilter) {
      const ccMatch =
        (email.cc || '').toLowerCase().includes(ccFilter) ||
        (email.messages || []).some((m) => (m.cc || '').toLowerCase().includes(ccFilter));
      if (!ccMatch) return false;
    }

    const bccFilter = (criteria?.bcc || parsed.bcc || '').trim().toLowerCase();
    if (bccFilter) {
      if (!(email.bcc || '').toLowerCase().includes(bccFilter)) return false;
    }

    const subjectFilter = (criteria?.subject || parsed.subject || '').trim().toLowerCase();
    if (subjectFilter) {
      if (!email.subject.toLowerCase().includes(subjectFilter)) return false;
    }

    const filenameFilter = (criteria?.filename || parsed.filename || '').trim().toLowerCase();
    if (filenameFilter) {
      const attNames = [
        ...(email.attachments || []).map((a) => a.name.toLowerCase()),
        ...(email.messages || []).flatMap((m) => (m.attachments || []).map((a) => a.name.toLowerCase())),
      ];
      if (!attNames.some((n) => n.includes(filenameFilter))) return false;
    }

    if (afterMs !== null || beforeMs !== null) {
      const ts = resolveEmailTimestampMs(email);
      if (afterMs !== null && ts < afterMs) return false;
      if (beforeMs !== null && ts > beforeMs) return false;
    }

    if (largerBytes !== null || smallerBytes !== null) {
      const bytes = estimateEmailBytes(email);
      if (largerBytes !== null && bytes < largerBytes) return false;
      if (smallerBytes !== null && bytes > smallerBytes) return false;
    }

    if (criteria?.hasAttachment || parsed.hasAttachment) {
      const hasAtt =
        Boolean(email.hasAttachment) ||
        Boolean(email.attachments && email.attachments.length > 0) ||
        Boolean((email.messages || []).some((m) => m.attachments && m.attachments.length > 0));
      if (!hasAtt) return false;
    }

    if (criteria?.unreadOnly || parsed.isUnread) {
      if (email.read) return false;
    }

    if (parsed.isRead && !email.read) return false;
    if (parsed.isStarred && !email.isStarred) return false;
    if (parsed.isImportant && !email.isImportant) return false;
    if (parsed.isMuted && !email.isMuted) return false;

    if (parsed.label) {
      const labelNames = (email.labels || []).map((id) => {
        const found = labelsForAccount(labels, email.accountId).find((l) => l.id === id);
        return (found ? found.name : id).toLowerCase();
      });
      if (!labelNames.some((n) => n.includes(parsed.label!))) return false;
    }

    if (allFreeTerms.length > 0 || allExcludeTerms.length > 0) {
      const haystack = [
        email.sender,
        email.senderEmail || '',
        email.accountEmail || '',
        email.to || '',
        email.cc || '',
        email.subject,
        extractReadableEmailText(email.preview),
        extractReadableEmailText(email.body || ''),
        ...(email.attachments || []).map((a) => a.name),
        ...(email.messages || []).map(
          (m) =>
            `${m.from} ${extractReadableEmailText(m.body || m.plainBody || '')} ${(m.attachments || [])
              .map((a) => a.name)
              .join(' ')}`,
        ),
      ]
        .join(' ')
        .toLowerCase();

      for (const term of allFreeTerms) {
        if (!haystack.includes(term)) return false;
      }
      for (const term of allExcludeTerms) {
        if (haystack.includes(term)) return false;
      }
    }

    return true;
  });

  return sortEmailsDescending(filtered);
}

export type BatchEmailAction =
  | 'archive'
  | 'trash'
  | 'spam'
  | 'restore'
  | 'delete_forever'
  | 'read'
  | 'unread'
  | 'star'
  | 'unstar'
  | 'important'
  | 'unimportant'
  | 'pin'
  | 'unpin'
  | 'mute'
  | 'unmute'
  | 'snooze'
  | 'add_label'
  | 'remove_label';

function mutateRawLabels(
  existing: string[] | undefined,
  add: string[] = [],
  remove: string[] = [],
): string[] | undefined {
  if (!existing && add.length === 0) return existing;
  const set = new Set(existing || []);
  for (const r of remove) set.delete(r);
  for (const a of add) set.add(a);
  return Array.from(set);
}

export function applyBatchEmailAction(
  emails: EmailItem[],
  targetIds: Array<string | number>,
  action: BatchEmailAction,
  payload?: { snoozedUntil?: string; snoozedUntilMs?: number; labelId?: string }
): EmailItem[] {
  const idSet = new Set(targetIds.map(String));

  const matchesTarget = (email: EmailItem) =>
    idSet.has(String(email.id)) ||
    (email.threadId ? idSet.has(String(email.threadId)) : false) ||
    Boolean(email.messageIds?.some((mid) => idSet.has(String(mid))));

  if (action === 'delete_forever') {
    return emails.filter((e) => !matchesTarget(e));
  }

  return emails.map((email) => {
    if (!matchesTarget(email)) return email;

    switch (action) {
      case 'archive':
        return {
          ...email,
          folder: 'all',
          snoozedUntil: undefined,
          snoozedUntilMs: undefined,
          rawLabelIds: mutateRawLabels(email.rawLabelIds, [], ['INBOX']),
        };
      case 'trash':
        return {
          ...email,
          folder: 'trash',
          snoozedUntil: undefined,
          snoozedUntilMs: undefined,
          rawLabelIds: mutateRawLabels(email.rawLabelIds, ['TRASH'], ['INBOX', 'SPAM']),
        };
      case 'spam':
        return {
          ...email,
          folder: 'spam',
          snoozedUntil: undefined,
          snoozedUntilMs: undefined,
          rawLabelIds: mutateRawLabels(email.rawLabelIds, ['SPAM'], ['INBOX', 'TRASH']),
        };
      case 'restore':
        return {
          ...email,
          folder: 'inbox',
          isMuted: false,
          snoozedUntil: undefined,
          snoozedUntilMs: undefined,
          rawLabelIds: mutateRawLabels(email.rawLabelIds, ['INBOX'], ['TRASH', 'SPAM']),
        };
      case 'read':
        return {
          ...email,
          read: true,
          rawLabelIds: mutateRawLabels(email.rawLabelIds, [], ['UNREAD']),
        };
      case 'unread':
        return {
          ...email,
          read: false,
          rawLabelIds: mutateRawLabels(email.rawLabelIds, ['UNREAD'], []),
        };
      case 'star':
        return {
          ...email,
          isStarred: true,
          rawLabelIds: mutateRawLabels(email.rawLabelIds, ['STARRED'], []),
        };
      case 'unstar':
        return {
          ...email,
          isStarred: false,
          rawLabelIds: mutateRawLabels(email.rawLabelIds, [], ['STARRED']),
        };
      case 'important':
        return {
          ...email,
          isImportant: true,
          rawLabelIds: mutateRawLabels(email.rawLabelIds, ['IMPORTANT'], []),
        };
      case 'unimportant':
        return {
          ...email,
          isImportant: false,
          rawLabelIds: mutateRawLabels(email.rawLabelIds, [], ['IMPORTANT']),
        };
      case 'pin':
        return { ...email, isPinned: true };
      case 'unpin':
        return { ...email, isPinned: false };
      case 'mute':
        return { ...email, isMuted: true };
      case 'unmute':
        return { ...email, isMuted: false };
      case 'snooze':
        return {
          ...email,
          folder: 'snoozed',
          snoozedUntil: payload?.snoozedUntil || 'Amanhã, 08:00',
          snoozedUntilMs: payload?.snoozedUntilMs,
          rawLabelIds: mutateRawLabels(email.rawLabelIds, [], ['INBOX']),
        };
      case 'add_label': {
        if (!payload?.labelId) return email;
        const nextLabels = Array.from(new Set([...(email.labels || []), payload.labelId]));
        return {
          ...email,
          labels: nextLabels,
          rawLabelIds: mutateRawLabels(email.rawLabelIds, [payload.labelId], []),
        };
      }
      case 'remove_label': {
        if (!payload?.labelId) return email;
        return {
          ...email,
          labels: (email.labels || []).filter((l) => l !== payload.labelId),
          rawLabelIds: mutateRawLabels(email.rawLabelIds, [], [payload.labelId]),
        };
      }
      default:
        return email;
    }
  });
}

export function buildReplyAllRecipients(params: {
  senderEmail?: string;
  sender?: string;
  to?: string;
  cc?: string;
  selfEmail?: string;
}): { to: string; cc: string } {
  const extractEmail = (raw: string): string => {
    const match = raw.match(/<([^>]+)>/);
    return (match ? match[1] : raw).trim().toLowerCase();
  };
  const primaryTo = (params.senderEmail || params.sender || '').trim();
  const primaryNorm = extractEmail(primaryTo);
  const selfNorm = (params.selfEmail || '').trim().toLowerCase();

  const rawList = [params.to || '', params.cc || '']
    .join(',')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const seen = new Set<string>([primaryNorm, selfNorm].filter(Boolean));
  const ccList: string[] = [];
  for (const addr of rawList) {
    const norm = extractEmail(addr);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    ccList.push(addr);
  }
  return {
    to: primaryTo,
    cc: ccList.join(', '),
  };
}

export function resolveReplyRecipients(params: {
  senderEmail?: string;
  sender?: string;
  to?: string;
  cc?: string;
  selfEmails: (string | undefined)[];
  replyAll?: boolean;
}): { to: string; cc: string } {
  const extractEmail = (raw: string): string => (raw.match(/<([^>]+)>/)?.[1] || raw).trim().toLowerCase();
  const self = new Set(params.selfEmails.map((e) => extractEmail(e || '')).filter(Boolean));
  const withoutSelf = (list: string) =>
    list
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && !self.has(extractEmail(s)))
      .join(', ');
  const from = (params.senderEmail || params.sender || '').trim();
  if (self.has(extractEmail(from)) && params.to?.trim()) {
    return { to: params.to.trim(), cc: params.replyAll ? withoutSelf(params.cc || '') : '' };
  }
  if (!params.replyAll) return { to: from, cc: '' };
  const all = buildReplyAllRecipients(params);
  return { to: all.to, cc: withoutSelf(all.cc) };
}

export function detectLikelyPortuguese(text: string): boolean {
  const sample = (text || '').toLowerCase();
  if (!sample) return true;
  const ptSignals = (sample.match(/\b(você|para|com|não|uma|seu|sua|obrigado|olá|prezado|fatura|conta|reunião|envio|mensagem|está|também|pelo|pela|dos|das|mais|sobre)\b/g) || []).length;
  const enSignals = (sample.match(/\b(the|and|for|with|your|you|this|that|from|have|pull|request|commit|issue|review|merge|repository|notification|unsubscribe|hello|thanks)\b/g) || []).length;
  return ptSignals >= enSignals;
}

export function applyAutoFilterRules(
  emails: EmailItem[],
  rule: MailAutoFilterRule
): EmailItem[] {
  const fromTerm = (rule.from || '').trim().toLowerCase();
  const toTerm = (rule.to || '').trim().toLowerCase();
  const subjTerm = (rule.subject || '').trim().toLowerCase();
  const wordsTerm = (rule.hasWords || '').trim().toLowerCase();
  const excludeTerm = (rule.excludeWords || '').trim().toLowerCase();

  return emails.map((email) => {
    if (fromTerm) {
      const matchFrom =
        email.sender.toLowerCase().includes(fromTerm) ||
        (email.senderEmail || '').toLowerCase().includes(fromTerm);
      if (!matchFrom) return email;
    }
    if (toTerm && !(email.to || '').toLowerCase().includes(toTerm)) {
      return email;
    }
    if (subjTerm && !email.subject.toLowerCase().includes(subjTerm)) {
      return email;
    }
    if (wordsTerm || excludeTerm) {
      const hay = `${email.subject} ${extractReadableEmailText(email.preview)} ${extractReadableEmailText(email.body || '')}`.toLowerCase();
      if (wordsTerm && !hay.includes(wordsTerm)) return email;
      if (excludeTerm && hay.includes(excludeTerm)) return email;
    }
    if (rule.hasAttachment && !email.hasAttachment && !(email.attachments && email.attachments.length > 0)) {
      return email;
    }

    const updated = { ...email };
    if (rule.applyLabelId) {
      updated.labels = Array.from(new Set([...(updated.labels || []), rule.applyLabelId]));
      updated.rawLabelIds = mutateRawLabels(updated.rawLabelIds, [rule.applyLabelId], []);
    }
    if (rule.markImportant) {
      updated.isImportant = true;
      updated.rawLabelIds = mutateRawLabels(updated.rawLabelIds, ['IMPORTANT'], []);
    }
    if (rule.markStarred) {
      updated.isStarred = true;
      updated.rawLabelIds = mutateRawLabels(updated.rawLabelIds, ['STARRED'], []);
    }
    if (rule.archiveImmediately && updated.folder === 'inbox') {
      updated.folder = 'all';
      updated.rawLabelIds = mutateRawLabels(updated.rawLabelIds, [], ['INBOX']);
    }
    return updated;
  });
}

export function getSmartRepliesForEmail(email?: Partial<EmailItem> | null): string[] {
  if (!email) return [];
  const text = `${email.subject || ''} ${email.preview || ''} ${email.body || ''}`.toLowerCase();

  if (text.includes('dashboard') || text.includes('kpi') || text.includes('métrica') || text.includes('relatório')) {
    return [
      'Obrigado! Vou revisar os KPIs ainda hoje.',
      'Excelente trabalho! Dados validados da minha parte ✓',
      'Pode compartilhar o link atualizado da planilha?',
    ];
  }
  if (text.includes('protótipo') || text.includes('design') || text.includes('figma')) {
    return [
      'Ficou excelente! Deixei meus comentários no Figma.',
      'Vou revisar o fluxo e envio feedback até quarta.',
      'Aprovado! Podemos seguir para implementação.',
    ];
  }
  if (text.includes('reunião') || text.includes('sprint') || text.includes('convite') || text.includes('10h')) {
    return [
      'Confirmado! Estarei presente no horário.',
      'Obrigado! Vou revisar a pauta antes da reunião.',
      'Podemos reagendar para o período da tarde?',
    ];
  }
  return [
    'Recebido, muito obrigado pelo envio!',
    'Vou analisar os detalhes e retorno em breve.',
    'Perfeito, estou de acordo!',
  ];
}

export const GMAIL_BACKOFF_BASE_MS = 15_000;
export const GMAIL_BACKOFF_MAX_MS = 120_000;

export function computeGmailBackoffMs(attempt: number, retryAfterSec?: number): number {
  const safeAttempt = Math.max(1, Math.floor(Number.isFinite(attempt) ? attempt : 1));
  const expMs = Math.min(GMAIL_BACKOFF_MAX_MS, GMAIL_BACKOFF_BASE_MS * Math.pow(2, safeAttempt - 1));
  if (typeof retryAfterSec === 'number' && Number.isFinite(retryAfterSec) && retryAfterSec > 0) {
    return Math.min(GMAIL_BACKOFF_MAX_MS, Math.max(expMs, Math.ceil(retryAfterSec * 1000)));
  }
  return expMs;
}

export function isQuotaOrRateLimitResponse(status: number, bodyText = ''): boolean {
  if (status === 429) return true;
  if (status === 403) {
    return /(quota\s*exceeded|rate\s*limit|rateLimitExceeded|userRateLimitExceeded|dailyLimitExceeded|units\s*per\s*minute|total\s*query\s*cost|too\s*many\s*concurrent\s*requests)/i.test(
      bodyText || '',
    );
  }
  return false;
}

export function formatGmailSyncPauseLabel(backoffUntilMs?: number | null, nowMs = Date.now()): string | null {
  if (typeof backoffUntilMs !== 'number' || !Number.isFinite(backoffUntilMs) || backoffUntilMs <= nowMs) {
    return null;
  }
  const remainingSec = Math.max(1, Math.ceil((backoffUntilMs - nowMs) / 1000));
  return `Sincronização pausada — tentando novamente em ${remainingSec}s`;
}

function decodeQuotedPrintable(input: string): string {
  const unfolded = (input || '').replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < unfolded.length; i++) {
    if (unfolded[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))) {
      bytes.push(parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(unfolded.charCodeAt(i) & 0xff);
    }
  }
  try {
    return new TextDecoder('utf-8').decode(new Uint8Array(bytes));
  } catch {
    return unfolded;
  }
}

function decodeRfc2047Words(headerValue: string): string {
  if (!headerValue) return '';
  return headerValue.replace(/=\?([^?]+)\?([BQbq])\?([^?]+)\?=/g, (_full, charset: string, enc: string, payload: string) => {
    try {
      if (enc.toUpperCase() === 'B') {
        const binary = typeof atob === 'function' ? atob(payload) : Buffer.from(payload, 'base64').toString('binary');
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return new TextDecoder(charset.toLowerCase().includes('8859') ? 'iso-8859-1' : 'utf-8').decode(bytes);
      }
      return decodeQuotedPrintable(payload.replace(/_/g, ' '));
    } catch {
      return payload;
    }
  });
}

function parseEmlHeaders(rawHeaderBlock: string): Record<string, string> {
  const unfolded = rawHeaderBlock.replace(/\r?\n[ \t]+/g, ' ');
  const headers: Record<string, string> = {};
  for (const line of unfolded.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = decodeRfc2047Words(line.slice(idx + 1).trim());
    headers[key] = headers[key] ? `${headers[key]}, ${val}` : val;
  }
  return headers;
}

function decodeEmlBody(body: string, transferEncoding: string): string {
  const enc = (transferEncoding || '').trim().toLowerCase();
  if (enc === 'base64') {
    try {
      const cleaned = body.replace(/\s+/g, '');
      const binary = typeof atob === 'function' ? atob(cleaned) : Buffer.from(cleaned, 'base64').toString('binary');
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return new TextDecoder('utf-8').decode(bytes);
    } catch {
      return body;
    }
  }
  if (enc === 'quoted-printable') {
    return decodeQuotedPrintable(body);
  }
  return body;
}

/**
 * Pure RFC 2822 .eml parser so users can import email files offline with zero API dependency.
 */
export function parseEmlContent(
  rawEml: string,
  filename = 'mensagem.eml',
  account?: { id?: string; email?: string; provider?: AccountProviderId },
): EmailItem {
  const normalized = (rawEml || '').replace(/\r\n/g, '\n');
  const splitIdx = normalized.indexOf('\n\n');
  const headerRaw = splitIdx >= 0 ? normalized.slice(0, splitIdx) : normalized;
  const bodyRaw = splitIdx >= 0 ? normalized.slice(splitIdx + 2) : '';
  const headers = parseEmlHeaders(headerRaw);

  const fromRaw = headers['from'] || 'Remetente importado';
  const addrMatch = fromRaw.match(/^(.*?)\s*<([^>]+)>$/);
  const sender = (addrMatch ? addrMatch[1].replace(/^"|"$/g, '').trim() : fromRaw.split('@')[0]) || 'Remetente';
  const senderEmail = (addrMatch ? addrMatch[2].trim() : fromRaw.includes('@') ? fromRaw.trim() : '');
  const senderInit =
    sender
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0])
      .join('')
      .toUpperCase() || 'EM';

  const subject = headers['subject'] || filename.replace(/\.eml$/i, '') || '(Sem assunto)';
  const dateMs = headers['date'] ? Date.parse(headers['date']) : NaN;
  const timestampMs = Number.isFinite(dateMs) && dateMs > 0 ? dateMs : Date.now();
  const contentType = headers['content-type'] || 'text/plain';
  const boundaryMatch = contentType.match(/boundary\s*=\s*"?([^";\r\n]+)"?/i);

  let htmlBody = '';
  let plainBody = '';
  const attachments: EmailAttachmentItem[] = [];

  if (boundaryMatch?.[1]) {
    const boundary = boundaryMatch[1].trim();
    const parts = bodyRaw.split(`--${boundary}`).slice(1);
    for (const part of parts) {
      const trimmed = part.trim();
      if (!trimmed || trimmed === '--') continue;
      const pSplit = trimmed.indexOf('\n\n');
      if (pSplit < 0) continue;
      const pHeaders = parseEmlHeaders(trimmed.slice(0, pSplit));
      const pBody = trimmed.slice(pSplit + 2).replace(/\n--$/, '').trim();
      const pCt = (pHeaders['content-type'] || 'text/plain').toLowerCase();
      const pDisp = (pHeaders['content-disposition'] || '').toLowerCase();
      const pEnc = pHeaders['content-transfer-encoding'] || '';
      const fnMatch =
        (pHeaders['content-disposition'] || '').match(/filename\s*=\s*"?([^";\r\n]+)"?/i) ||
        (pHeaders['content-type'] || '').match(/name\s*=\s*"?([^";\r\n]+)"?/i);

      if (pDisp.startsWith('attachment') || fnMatch?.[1]) {
        const cleanB64 = pEnc.toLowerCase() === 'base64' ? pBody.replace(/\s+/g, '') : undefined;
        attachments.push({
          id: `eml_att_${attachments.length + 1}`,
          name: fnMatch?.[1]?.trim() || `anexo-${attachments.length + 1}`,
          size: `${Math.max(1, Math.round(pBody.length / 1024))} KB`,
          mimeType: pCt.split(';')[0].trim() || 'application/octet-stream',
          data: cleanB64,
        });
      } else if (pCt.includes('text/html') && !htmlBody) {
        htmlBody = decodeEmlBody(pBody, pEnc);
      } else if (pCt.includes('text/plain') && !plainBody) {
        plainBody = decodeEmlBody(pBody, pEnc);
      }
    }
  } else {
    const decoded = decodeEmlBody(bodyRaw, headers['content-transfer-encoding'] || '');
    if (contentType.toLowerCase().includes('text/html')) htmlBody = decoded;
    else plainBody = decoded;
  }

  const finalHtml =
    htmlBody ||
    `<div style="white-space:pre-wrap;line-height:1.6;">${plainBody
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')}</div>`;
  const preview = cleanEmailSnippet(plainBody || '', finalHtml);
  const id = `eml_${timestampMs}_${Math.random().toString(36).slice(2, 7)}`;
  const accountId = account?.id || 'local';
  const accountEmail = account?.email || 'Modo local';

  return {
    id,
    threadId: id,
    messageIds: [id],
    messageCount: 1,
    messageIdHeader: headers['message-id'],
    sender,
    senderInit,
    senderEmail,
    to: headers['to'] || accountEmail,
    cc: headers['cc'],
    subject,
    preview: preview || `Arquivo importado: ${filename}`,
    body: finalHtml,
    bodyLoaded: true,
    time: formatEmailDateTime(timestampMs),
    timestampMs,
    dateIso: new Date(timestampMs).toISOString(),
    folder: 'inbox',
    category: 'primary',
    read: false,
    hasAttachment: attachments.length > 0,
    attachments: attachments.length > 0 ? attachments : undefined,
    rawLabelIds: ['INBOX', 'UNREAD'],
    accountId,
    accountEmail,
    provider: account?.provider || 'local',
    messages: [
      {
        id,
        threadId: id,
        from: sender,
        fromEmail: senderEmail,
        senderInit,
        to: headers['to'] || accountEmail,
        cc: headers['cc'],
        date: formatEmailFullDateTime(timestampMs),
        timestampMs,
        body: finalHtml,
        plainBody: preview,
        attachments,
      },
    ],
  };
}

/**
 * Curated offline / demo inbox (15 inbox conversations across Principal, Atualizações,
 * Promoções and Social + sent & draft) so the app is immediately useful without API access.
 */
export function createDemoMailBundle(nowMs = Date.now()): { emails: EmailItem[]; labels: MailLabel[] } {
  const min = 60_000;
  const hr = 60 * min;
  const encodeDemoBase64 = (text: string): string =>
    typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(text))) : Buffer.from(text, 'utf-8').toString('base64');

  const DEMO_ACCOUNTS = [
    'produto@empresa.com',
    'consultoria@studio.dev',
    'exemplo@demo.local',
  ] as const;

  const mkInbox = (cfg: {
    idx: number;
    offsetMs: number;
    sender: string;
    init: string;
    senderEmail: string;
    subject: string;
    preview: string;
    body: string;
    category: 'primary' | 'promotions' | 'social' | 'updates';
    read: boolean;
    starred?: boolean;
    important?: boolean;
    labels?: string[];
    accountEmail?: string;
    attachment?: { name: string; size: string; mimeType: string; text: string };
  }): EmailItem => {
    const accountEmail = cfg.accountEmail || DEMO_ACCOUNTS[(cfg.idx - 1) % DEMO_ACCOUNTS.length];
    const ts = nowMs - cfg.offsetMs;
    const catLabel =
      cfg.category === 'promotions'
        ? 'CATEGORY_PROMOTIONS'
        : cfg.category === 'social'
        ? 'CATEGORY_SOCIAL'
        : cfg.category === 'updates'
        ? 'CATEGORY_UPDATES'
        : 'CATEGORY_PERSONAL';
    const rawLabels = ['INBOX', catLabel];
    if (!cfg.read) rawLabels.push('UNREAD');
    if (cfg.starred) rawLabels.push('STARRED');
    if (cfg.important) rawLabels.push('IMPORTANT');
    const id = `demo_m_${cfg.idx}`;
    const attachments: EmailAttachmentItem[] | undefined = cfg.attachment
      ? [
          {
            id: `demo_att_${cfg.idx}`,
            messageId: id,
            name: cfg.attachment.name,
            size: cfg.attachment.size,
            mimeType: cfg.attachment.mimeType,
            data: encodeDemoBase64(cfg.attachment.text),
          },
        ]
      : undefined;
    return {
      id,
      threadId: `demo_thr_${cfg.idx}`,
      messageIds: [id],
      messageCount: 1,
      sender: cfg.sender,
      senderInit: cfg.init,
      senderEmail: cfg.senderEmail,
      to: accountEmail,
      subject: cfg.subject,
      preview: cfg.preview,
      body: cfg.body,
      bodyLoaded: true,
      time: formatEmailDateTime(ts, nowMs),
      timestampMs: ts,
      dateIso: new Date(ts).toISOString(),
      folder: 'inbox',
      category: cfg.category,
      read: cfg.read,
      isStarred: Boolean(cfg.starred),
      isImportant: Boolean(cfg.important),
      hasAttachment: Boolean(attachments),
      attachments,
      labels: cfg.labels,
      rawLabelIds: rawLabels,
      accountId: accountEmail,
      accountEmail,
      isDemo: true,
    };
  };

  const ts1 = nowMs - 14 * min;
  const ts1Prev = nowMs - 48 * min;

  const emails: EmailItem[] = [
    // 1. Primary (thread with 2 messages)
    {
      id: 'demo_m_1b',
      threadId: 'demo_thr_1',
      messageIds: ['demo_m_1a', 'demo_m_1b'],
      messageCount: 2,
      sender: 'Mariana Costa',
      senderInit: 'MC',
      senderEmail: 'mariana.costa@produto.demo',
      to: 'produto@empresa.com',
      cc: 'equipe@produto.demo',
      subject: 'Revisão do lançamento Q1 e metas da semana',
      preview: 'Perfeito! Subi o cronograma atualizado com os marcos da entrega.',
      body: '<p>Oi! Subi o cronograma atualizado com os marcos da entrega desta semana.</p><table><thead><tr><th>Etapa</th><th>Responsável</th><th>Status</th></tr></thead><tbody><tr><td>Design unificado</td><td>Produto</td><td>Concluído</td></tr><tr><td>Sincronização multi-conta</td><td>Engenharia</td><td>Em revisão</td></tr></tbody></table><p>Me avisa se quiser ajustar alguma prioridade.</p>',
      bodyLoaded: true,
      time: formatEmailDateTime(ts1, nowMs),
      timestampMs: ts1,
      dateIso: new Date(ts1).toISOString(),
      folder: 'inbox',
      category: 'primary',
      read: false,
      isStarred: true,
      isImportant: true,
      labels: ['demo_lbl_projetos', 'demo_lbl_projetos_q1'],
      rawLabelIds: ['INBOX', 'UNREAD', 'STARRED', 'IMPORTANT', 'CATEGORY_PERSONAL'],
      accountId: 'produto@empresa.com',
      accountEmail: 'produto@empresa.com',
      isDemo: true,
      messages: [
        {
          id: 'demo_m_1a',
          threadId: 'demo_thr_1',
          from: 'Mariana Costa',
          fromEmail: 'mariana.costa@produto.demo',
          senderInit: 'MC',
          to: 'voce@demo.local',
          cc: 'equipe@produto.demo',
          date: formatEmailFullDateTime(ts1Prev),
          timestampMs: ts1Prev,
          body: '<p>Oi! Podemos revisar os marcos do lançamento Q1 ainda hoje?</p>',
          plainBody: 'Oi! Podemos revisar os marcos do lançamento Q1 ainda hoje?',
        },
        {
          id: 'demo_m_1b',
          threadId: 'demo_thr_1',
          from: 'Mariana Costa',
          fromEmail: 'mariana.costa@produto.demo',
          senderInit: 'MC',
          to: 'voce@demo.local',
          cc: 'equipe@produto.demo',
          date: formatEmailFullDateTime(ts1),
          timestampMs: ts1,
          body: '<p>Oi! Subi o cronograma atualizado com os marcos da entrega desta semana.</p><table><thead><tr><th>Etapa</th><th>Responsável</th><th>Status</th></tr></thead><tbody><tr><td>Design unificado</td><td>Produto</td><td>Concluído</td></tr><tr><td>Sincronização multi-conta</td><td>Engenharia</td><td>Em revisão</td></tr></tbody></table><p>Me avisa se quiser ajustar alguma prioridade.</p>',
          plainBody: 'Subi o cronograma atualizado com os marcos da entrega desta semana.',
        },
      ],
    },
    // 2. Updates (attachment PDF)
    mkInbox({
      idx: 2,
      offsetMs: 42 * min,
      sender: 'Financeiro Nuvem',
      init: 'FN',
      senderEmail: 'fatura@financeiro.demo',
      subject: 'Fatura mensal disponível (PDF em anexo)',
      preview: 'Sua fatura de dezembro já está pronta para conferência — vencimento dia 15.',
      body: '<p>Olá! Sua fatura mensal de dezembro está disponível em anexo.</p><p><strong>Valor:</strong> R$ 189,90<br/><strong>Vencimento:</strong> 15/12</p>',
      category: 'updates',
      read: false,
      important: true,
      labels: ['demo_lbl_financeiro'],
      attachment: {
        name: 'fatura-dezembro.pdf',
        size: '240 KB',
        mimeType: 'application/pdf',
        text: 'Resumo da fatura de dezembro - R$ 189,90 - Vencimento 15/12',
      },
    }),
    // 3. Updates (GitHub Actions HTML table)
    mkInbox({
      idx: 3,
      offsetMs: 1.5 * hr,
      sender: 'GitHub Actions',
      init: 'GA',
      senderEmail: 'notifications@github.demo',
      subject: '[workspace/google-os] Build concluído com sucesso — main',
      preview: 'Todos os testes automatizados passaram na branch main.',
      body: '<h3>Resumo do workflow</h3><table><thead><tr><th>Status</th><th>Job</th><th>Annotations</th></tr></thead><tbody><tr><td>Success</td><td>unit-tests-and-build</td><td>0 errors</td></tr></tbody></table>',
      category: 'updates',
      read: false,
      labels: ['demo_lbl_projetos'],
    }),
    // 4. Primary (attachment spreadsheet)
    mkInbox({
      idx: 4,
      offsetMs: 2.3 * hr,
      sender: 'Rafael Mendes',
      init: 'RM',
      senderEmail: 'rafael.mendes@operacoes.demo',
      subject: 'Planilha de KPIs e orçamento 2027 para validação',
      preview: 'Segue a planilha consolidada com a projeção de receita e custos do próximo trimestre.',
      body: '<p>Oi! Segue em anexo a planilha consolidada com a projeção do Q1.</p><p>Podemos revisar na reunião das 15h?</p>',
      category: 'primary',
      read: false,
      starred: true,
      important: true,
      labels: ['demo_lbl_financeiro'],
      attachment: {
        name: 'orcamento-q1-2027.csv',
        size: '48 KB',
        mimeType: 'text/csv',
        text: 'Area,Previsto,Realizado\nProduto,42000,39800\nInfra,18500,16200',
      },
    }),
    // 5. Primary (design review)
    mkInbox({
      idx: 5,
      offsetMs: 3.2 * hr,
      sender: 'Camila Duarte',
      init: 'CD',
      senderEmail: 'camila@design.demo',
      subject: 'Protótipo do fluxo de busca avançada atualizado',
      preview: 'Ajustei o contraste dos chips de filtro e validei a versão mobile em 390px.',
      body: '<p>Atualizei o protótipo no Figma com os novos operadores de pesquisa e o seletor de cor dos marcadores.</p>',
      category: 'primary',
      read: true,
      labels: ['demo_lbl_projetos'],
    }),
    // 6. Updates (bank statement)
    mkInbox({
      idx: 6,
      offsetMs: 4.5 * hr,
      sender: 'Itaú Empresas',
      init: 'IE',
      senderEmail: 'avisos@itau.demo',
      subject: 'Comprovante de pagamento agendado confirmado',
      preview: 'Seu pagamento via Pix de R$ 1.250,00 foi concluído com sucesso.',
      body: '<p>Confirmamos o processamento do seu pagamento agendado.</p><p><strong>Autenticação:</strong> 8492-AD09-331B</p>',
      category: 'updates',
      read: true,
      labels: ['demo_lbl_financeiro'],
    }),
    // 7. Social
    mkInbox({
      idx: 7,
      offsetMs: 5.5 * hr,
      sender: 'LinkedIn',
      init: 'LI',
      senderEmail: 'updates@linkedin.demo',
      subject: '3 novas conexões na sua rede de produto e engenharia',
      preview: 'Ana Paula, Lucas Ferreira e Bruno Lima aceitaram seu convite esta semana.',
      body: '<p>Veja quem se conectou com você nos últimos dias e acompanhe as atualizações da sua rede.</p>',
      category: 'social',
      read: true,
    }),
    // 8. Promotions
    mkInbox({
      idx: 8,
      offsetMs: 6.5 * hr,
      sender: 'Clube Viagens',
      init: 'CV',
      senderEmail: 'ofertas@viagens.demo',
      subject: 'Passagens com até 35% off para o feriado',
      preview: 'Confira os destinos em destaque selecionados para o próximo mês.',
      body: '<p>Aproveite condições especiais para planejar sua próxima viagem com antecedência.</p>',
      category: 'promotions',
      read: true,
    }),
    // 9. Updates (cloud deploy)
    mkInbox({
      idx: 9,
      offsetMs: 8 * hr,
      sender: 'Neon Postgres',
      init: 'NP',
      senderEmail: 'status@neon.demo',
      subject: 'Branch de preview criada com sucesso — pr-42',
      preview: 'Sua branch serverless copy-on-write está pronta com scale-to-zero ativo.',
      body: '<p>A branch <strong>pr-42</strong> foi criada em 1,4s com extensão pgvector habilitada.</p>',
      category: 'updates',
      read: true,
      labels: ['demo_lbl_projetos'],
    }),
    // 10. Primary (client contract attachment)
    mkInbox({
      idx: 10,
      offsetMs: 10 * hr,
      sender: 'Juliana Rocha',
      init: 'JR',
      senderEmail: 'juliana@juridico.demo',
      subject: 'Minuta revisada do contrato de parceria',
      preview: 'Incluí as cláusulas de LGPD e confidencialidade solicitadas na última call.',
      body: '<p>Olá! Segue a minuta revisada com os ajustes de proteção de dados.</p>',
      category: 'primary',
      read: false,
      important: true,
      attachment: {
        name: 'minuta-parceria-v2.txt',
        size: '16 KB',
        mimeType: 'text/plain',
        text: 'Minuta de Contrato de Parceria v2 - Clausulas de Privacidade e LGPD.',
      },
    }),
    // 11. Updates (delivery)
    mkInbox({
      idx: 11,
      offsetMs: 12 * hr,
      sender: 'Keeta Entregas',
      init: 'KE',
      senderEmail: 'pedidos@keeta.demo',
      subject: 'Seu pedido chegou. Bom apetite!',
      preview: 'Pedido #8421 entregue na portaria. Avalie sua experiência em 1 clique.',
      body: '<p>Seu pedido foi entregue com sucesso. Esperamos que aproveite!</p>',
      category: 'updates',
      read: true,
    }),
    // 12. Social
    mkInbox({
      idx: 12,
      offsetMs: 14 * hr,
      sender: 'Comunidade Design BR',
      init: 'CD',
      senderEmail: 'eventos@designbr.demo',
      subject: 'Convite: Meetup de Design Systems nesta quinta às 19h',
      preview: 'Garanta sua vaga gratuita para o bate-papo sobre sistemas multiplataforma.',
      body: '<p>Nesta quinta-feira teremos 3 talks rápidas sobre acessibilidade e performance.</p>',
      category: 'social',
      read: true,
    }),
    // 13. Promotions
    mkInbox({
      idx: 13,
      offsetMs: 16 * hr,
      sender: 'Livraria Técnica',
      init: 'LT',
      senderEmail: 'newsletter@livraria.demo',
      subject: 'Seleção da semana: livros de arquitetura e produto com frete grátis',
      preview: 'Confira os 5 títulos mais recomendados por líderes de produto e engenharia.',
      body: '<p>Use o cupom PRODUTO20 até domingo para ganhar 20% de desconto na coleção.</p>',
      category: 'promotions',
      read: true,
    }),
    // 14. Updates (MEI)
    mkInbox({
      idx: 14,
      offsetMs: 18 * hr,
      sender: 'Equipe Mei Nacional',
      init: 'EM',
      senderEmail: 'aviso@meinacional.demo',
      subject: 'Lembrete mensal da guia DAS — competência atual',
      preview: 'Mantenha suas obrigações em dia conferindo a guia disponível no portal.',
      body: '<p>A guia DAS deste mês já está disponível para consulta e pagamento.</p>',
      category: 'updates',
      read: true,
      labels: ['demo_lbl_financeiro'],
    }),
    // 15. Primary (weekly summary)
    mkInbox({
      idx: 15,
      offsetMs: 21 * hr,
      sender: 'Lucas Andrade',
      init: 'LA',
      senderEmail: 'lucas.andrade@produto.demo',
      subject: 'Pauta da reunião de planejamento da próxima sprint',
      preview: 'Adicionei os pontos de Gmail, Agenda e Drive para decidirmos as prioridades.',
      body: '<p>Pessoal, organizei a pauta da reunião de amanhã às 10h. Comentem se quiserem incluir algo.</p>',
      category: 'primary',
      read: true,
      starred: true,
      labels: ['demo_lbl_projetos'],
    }),
    // Sent
    {
      id: 'demo_m_sent_1',
      threadId: 'demo_thr_sent_1',
      messageIds: ['demo_m_sent_1'],
      messageCount: 1,
      sender: 'Você',
      senderInit: 'V',
      senderEmail: 'voce@demo.local',
      to: 'equipe@produto.demo',
      subject: 'Alinhamento de sprint — entregas confirmadas',
      preview: 'Pessoal, segue o resumo das entregas confirmadas para sexta-feira.',
      body: '<p>Pessoal, segue o resumo das entregas confirmadas para sexta-feira.</p><p>Qualquer impedimento, me chamem aqui.</p>',
      bodyLoaded: true,
      time: formatEmailDateTime(nowMs - 22 * hr, nowMs),
      timestampMs: nowMs - 22 * hr,
      dateIso: new Date(nowMs - 22 * hr).toISOString(),
      folder: 'sent',
      category: 'primary',
      read: true,
      rawLabelIds: ['SENT'],
      accountId: 'produto@empresa.com',
      accountEmail: 'produto@empresa.com',
      isDemo: true,
    },
    // Draft
    {
      id: 'demo_m_draft_1',
      threadId: 'demo_thr_draft_1',
      draftId: 'demo_draft_1',
      messageIds: ['demo_m_draft_1'],
      messageCount: 1,
      sender: 'Rascunho',
      senderInit: 'R',
      to: 'contato@parceiro.demo',
      subject: 'Proposta comercial — revisão final',
      preview: 'Olá, segue a versão revisada da proposta para avaliação...',
      body: '<p>Olá,</p><p>Segue a versão revisada da proposta para avaliação da equipe.</p>',
      bodyLoaded: true,
      time: formatEmailDateTime(nowMs - 26 * hr, nowMs),
      timestampMs: nowMs - 26 * hr,
      dateIso: new Date(nowMs - 26 * hr).toISOString(),
      folder: 'drafts',
      category: 'primary',
      read: true,
      rawLabelIds: ['DRAFT'],
      accountId: 'consultoria@studio.dev',
      accountEmail: 'consultoria@studio.dev',
      isDemo: true,
    },
  ];

  const labels: MailLabel[] = [
    { id: 'demo_lbl_projetos', name: 'Projetos', colorClass: 'text-blue-400', type: 'user', accountId: 'demo' },
    { id: 'demo_lbl_projetos_q1', name: 'Projetos/Q1', colorClass: 'text-purple-400', type: 'user', accountId: 'demo' },
    { id: 'demo_lbl_financeiro', name: 'Financeiro', colorClass: 'text-emerald-400', type: 'user', accountId: 'demo' },
  ];

  return { emails: deduplicateAndGroupEmailsByThread(emails, nowMs), labels };
}

export function extractPlainTextFromHtml(html: string): string {
  if (!html) return '';
  let text = String(html)
    .replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '');

  text = text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });

  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface ParsedListUnsubscribe {
  url?: string;
  mailto?: string;
}

export function parseListUnsubscribeHeader(headerValue?: string | null): ParsedListUnsubscribe | null {
  const raw = (headerValue || '').trim();
  if (!raw) return null;

  const bracketMatches = Array.from(raw.matchAll(/<([^>]+)>/g)).map((m) => m[1].trim());
  const candidates =
    bracketMatches.length > 0
      ? bracketMatches
      : raw
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean);

  let url: string | undefined;
  let mailto: string | undefined;

  for (const candidate of candidates) {
    if (!candidate || /[\r\n]/.test(candidate)) continue;
    if (!url && /^https:\/\//i.test(candidate)) {
      try {
        const parsed = new URL(candidate);
        if (parsed.protocol === 'https:' && parsed.hostname) {
          url = parsed.toString();
        }
      } catch {
        // Ignore malformed URL
      }
      continue;
    }
    if (!mailto && /^mailto:/i.test(candidate)) {
      const withoutScheme = candidate.slice(7);
      const qIdx = withoutScheme.indexOf('?');
      const addr = (qIdx >= 0 ? withoutScheme.slice(0, qIdx) : withoutScheme).trim();
      const queryPart = qIdx >= 0 ? withoutScheme.slice(qIdx + 1).trim() : '';
      if (/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(addr)) {
        let safeQuery = '';
        if (queryPart) {
          const params = new URLSearchParams(queryPart);
          const subj = params.get('subject');
          if (subj) {
            safeQuery = `?subject=${encodeURIComponent(subj.replace(/[\r\n]/g, ' ').slice(0, 140))}`;
          }
        }
        mailto = `mailto:${addr}${safeQuery}`;
      }
    }
  }

  if (!url && !mailto) return null;
  return { ...(url ? { url } : {}), ...(mailto ? { mailto } : {}) };
}

export function formatSignatureBlockHtml(rawSignature?: string | null): string {
  const trimmed = (rawSignature || '').trim();
  if (!trimmed) return '';
  const innerHtml = /<[a-z][\s\S]*>/i.test(trimmed)
    ? sanitizeHtml(trimmed).trim()
    : escapeHtml(trimmed).replace(/\r\n?/g, '\n').replace(/\n/g, '<br/>');
  if (!innerHtml) return '';
  return `<div data-gmail-signature="true" class="text-xs opacity-70 border-t border-gray-300/20 pt-2 mt-4">${innerHtml}</div>`;
}

function stripTrailingBreaksAndWhitespace(html: string): string {
  return html.replace(/(?:<br\s*\/?>|\s|<div>\s*<br\s*\/?>\s*<\/div>)+$/gi, '').trimEnd();
}

export function swapComposerSignatureHtml(currentHtml: string, nextRawSignature?: string | null): string {
  let body = String(currentHtml || '');
  const openRe = /<div\b[^>]*\bdata-gmail-signature=["']true["'][^>]*>/i;

  let safety = 0;
  while (safety < 10) {
    safety += 1;
    const openMatch = openRe.exec(body);
    if (!openMatch || openMatch.index === undefined) break;

    const startIdx = openMatch.index;
    let cursor = startIdx + openMatch[0].length;
    let depth = 1;
    const tagRe = /<\/?div\b[^>]*>/gi;
    tagRe.lastIndex = cursor;

    let endIdx = body.length;
    let tagMatch: RegExpExecArray | null;
    while ((tagMatch = tagRe.exec(body)) !== null) {
      if (tagMatch[0].startsWith('</')) {
        depth -= 1;
        if (depth === 0) {
          endIdx = tagMatch.index + tagMatch[0].length;
          break;
        }
      } else {
        depth += 1;
      }
    }

    const before = body.slice(0, startIdx);
    const after = body.slice(endIdx);
    body = `${stripTrailingBreaksAndWhitespace(before)}${after ? after : ''}`;
  }

  const nextBlock = formatSignatureBlockHtml(nextRawSignature);
  if (!nextBlock) {
    return stripTrailingBreaksAndWhitespace(body);
  }
  const cleanBody = stripTrailingBreaksAndWhitespace(body);
  if (!cleanBody) {
    return `<br/><br/>${nextBlock}`;
  }
  return `${cleanBody}<br/><br/>${nextBlock}`;
}


