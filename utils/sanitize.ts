/**
 * Security utilities for HTML sanitization, URL validation, escaping, and UTF-8 Base64 encoding.
 * Uses a strict DOMParser allowlist in the browser and a hardened iterative sanitizer in Node.
 */

const ALLOWED_TAGS = new Set([
  'p', 'br', 'div', 'span', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del',
  'blockquote', 'pre', 'code', 'ul', 'ol', 'li',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'a', 'img', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'hr', 'sub', 'sup', 'mark', 'font', 'small', 'caption',
]);

const DROP_WITH_CONTENT_TAGS = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'applet', 'meta', 'link',
  'base', 'form', 'input', 'button', 'textarea', 'select', 'svg', 'math',
  'template', 'noscript', 'audio', 'video', 'source', 'track', 'frame', 'frameset',
]);

const GLOBAL_ALLOWED_ATTRS = new Set(['title', 'dir', 'lang', 'align']);
const TAG_ALLOWED_ATTRS: Record<string, Set<string>> = {
  a: new Set(['href', 'target', 'rel']),
  img: new Set(['src', 'alt', 'width', 'height']),
  td: new Set(['colspan', 'rowspan', 'width', 'valign']),
  th: new Set(['colspan', 'rowspan', 'width', 'valign', 'scope']),
  table: new Set(['width', 'cellpadding', 'cellspacing', 'border']),
  font: new Set(['color', 'size', 'face']),
};

const ALLOWED_CSS_PROPERTIES = new Set([
  'color',
  'background-color',
  'font-size',
  'font-weight',
  'font-style',
  'font-family',
  'text-align',
  'text-decoration',
  'line-height',
  'letter-spacing',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'border',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'border-color',
  'border-radius',
  'border-collapse',
  'width',
  'max-width',
  'vertical-align',
  'list-style-type',
  'white-space',
]);

export const SAFE_RASTER_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
]);

export function isSafeRasterImageMime(mimeType: string | undefined | null): boolean {
  if (!mimeType || typeof mimeType !== 'string') return false;
  return SAFE_RASTER_IMAGE_MIMES.has(mimeType.split(';')[0].trim().toLowerCase());
}

const BLOCKED_TAG_BLOCKS =
  /<(script|style|iframe|object|embed|applet|meta|link|base|form|input|button|textarea|select|svg|math|template|noscript|audio|video|source|details)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const BLOCKED_STANDALONE_TAGS =
  /<\/?(script|style|iframe|object|embed|applet|meta|link|base|form|input|button|textarea|select|svg|math|template|noscript|audio|video|source|details)\b[^>]*\/?>/gi;
const EVENT_HANDLER_ATTR = /(?:[\s/]+|(?<=["']))on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|`[^`]*`|[^\s>]+)/gi;
const SRCDOC_ATTR = /(?:[\s/]+|(?<=["']))srcdoc\s*=\s*(?:"[^"]*"|'[^']*'|`[^`]*`|[^\s>]+)/gi;
const CLASS_ATTR = /(?:[\s/]+|(?<=["']))class\s*=\s*(?:"[^"]*"|'[^']*'|`[^`]*`|[^\s>]+)/gi;
const URL_ATTR_REGEX =
  /((?:[\s/]+|(?<=["']))(?:href|src|xlink:href|formaction|action)\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const STYLE_ATTR_REGEX = /((?:[\s/]+|(?<=["']))style\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi;

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);?/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&colon;/gi, ':')
    .replace(/&tab;/gi, '\t')
    .replace(/&newline;/gi, '\n')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'");
}

function sanitizeInlineStyle(rawStyle: string): string {
  const decoded = decodeHtmlEntities(rawStyle || '');
  if (/expression\s*\(|url\s*\(|@import|behavior\s*:|-moz-binding|javascript\s*:/i.test(decoded)) {
    return '';
  }
  const safeDeclarations: string[] = [];
  for (const decl of decoded.split(';')) {
    const trimmed = decl.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = trimmed.slice(0, colonIdx).trim().toLowerCase();
    const val = trimmed.slice(colonIdx + 1).trim();
    if (!ALLOWED_CSS_PROPERTIES.has(prop)) continue;
    if (!val || /[<>]|url\s*\(|expression\s*\(|javascript\s*:/i.test(val)) continue;
    safeDeclarations.push(`${prop}: ${val}`);
  }
  return safeDeclarations.join('; ');
}

/**
 * Validates and normalizes untrusted URLs before rendering in href/src attributes.
 * Blocks javascript:, vbscript:, data:text/html, data:image/svg+xml, and obfuscated entities.
 */
export function sanitizeSafeUrl(
  rawUrl: string,
  options: { allowMailto?: boolean; allowDataImage?: boolean; allowRelativeHash?: boolean } = {},
): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const decoded = decodeHtmlEntities(rawUrl)
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
    .trim();
  if (!decoded) return '';

  // Reject protocol-relative URLs (//evil.com)
  if (decoded.startsWith('//')) return '';

  if (options.allowRelativeHash && /^#[a-zA-Z0-9_-]+$/.test(decoded)) {
    return decoded;
  }

  // Allow safe raster data URLs only when explicitly enabled (never SVG/HTML)
  if (options.allowDataImage && /^data:image\/(png|jpeg|jpg|gif|webp);base64,[a-zA-Z0-9+/=\s]+$/i.test(decoded)) {
    return decoded;
  }

  try {
    const parsed = new URL(decoded);
    const proto = parsed.protocol.toLowerCase();
    if (proto === 'http:' || proto === 'https:') {
      return parsed.href;
    }
    if (options.allowMailto && (proto === 'mailto:' || proto === 'tel:')) {
      return decoded;
    }
    return '';
  } catch {
    return '';
  }
}

export function isSafeImageUrl(rawUrl: string): boolean {
  return Boolean(sanitizeSafeUrl(rawUrl, { allowDataImage: true }));
}

export function escapeHtml(raw: string): string {
  if (!raw) return '';
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Neutralizes spreadsheet formula injection (CSV/TSV) for untrusted cell values.
 * Allows plain negative numbers (e.g. "-42.50" or "-1.200,50") when allowNegativeNumbers is true.
 */
export function sanitizeCsvCell(raw: string, options: { allowNegativeNumbers?: boolean } = {}): string {
  const str = String(raw ?? '');
  if (!str) return '';
  const trimmedStart = str.replace(/^ +/, '');
  if (!trimmedStart) return str;
  const first = trimmedStart[0];
  if (first === '=' || first === '+' || first === '@' || first === '\t' || first === '\r' || first === '\n') {
    return `'${str}`;
  }
  if (first === '-') {
    if (options.allowNegativeNumbers && /^-\d[\d.,\s%]*$/.test(trimmedStart)) {
      return str;
    }
    return `'${str}`;
  }
  return str;
}

function sanitizeDomNode(node: Node): void {
  const children = Array.from(node.childNodes);
  for (const child of children) {
    if (child.nodeType === 8 /* COMMENT_NODE */) {
      node.removeChild(child);
      continue;
    }
    if (child.nodeType !== 1 /* ELEMENT_NODE */) {
      continue;
    }

    const el = child as Element;
    const tag = el.tagName.toLowerCase();

    if (DROP_WITH_CONTENT_TAGS.has(tag)) {
      node.removeChild(el);
      continue;
    }

    if (!ALLOWED_TAGS.has(tag)) {
      sanitizeDomNode(el);
      while (el.firstChild) {
        node.insertBefore(el.firstChild, el);
      }
      node.removeChild(el);
      continue;
    }

    const tagAllowed = TAG_ALLOWED_ATTRS[tag];
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on') || name === 'srcdoc') {
        el.removeAttribute(attr.name);
        continue;
      }

      if (name === 'style') {
        const cleanStyle = sanitizeInlineStyle(attr.value);
        if (cleanStyle) el.setAttribute('style', cleanStyle);
        else el.removeAttribute('style');
        continue;
      }

      const permitted = GLOBAL_ALLOWED_ATTRS.has(name) || Boolean(tagAllowed?.has(name));
      if (!permitted) {
        el.removeAttribute(attr.name);
        continue;
      }

      if (name === 'href') {
        const safe = sanitizeSafeUrl(attr.value, { allowMailto: true, allowRelativeHash: true });
        if (safe) el.setAttribute('href', safe);
        else el.removeAttribute('href');
      } else if (name === 'src') {
        const safe = sanitizeSafeUrl(attr.value, { allowDataImage: true });
        if (safe) el.setAttribute('src', safe);
        else el.removeAttribute('src');
      } else if (name === 'target') {
        if (attr.value === '_blank') {
          el.setAttribute('rel', 'noopener noreferrer');
        } else {
          el.removeAttribute('target');
        }
      }
    }

    sanitizeDomNode(el);
  }
}

function sanitizeHtmlFallback(dirty: string): string {
  let cleaned = dirty;
  for (let pass = 0; pass < 6; pass += 1) {
    const prev = cleaned;
    cleaned = cleaned
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(BLOCKED_TAG_BLOCKS, '')
      .replace(BLOCKED_STANDALONE_TAGS, '')
      .replace(EVENT_HANDLER_ATTR, '')
      .replace(SRCDOC_ATTR, '')
      .replace(CLASS_ATTR, '')
      .replace(URL_ATTR_REGEX, (full, prefix: string, dq?: string, sq?: string, bare?: string) => {
        const rawVal = dq ?? sq ?? bare ?? '';
        const isSrc = /\bsrc\s*=/i.test(prefix);
        const safe = sanitizeSafeUrl(rawVal, {
          allowMailto: !isSrc,
          allowDataImage: isSrc,
          allowRelativeHash: !isSrc,
        });
        if (!safe) return '';
        return `${prefix}"${escapeHtml(safe)}"`;
      })
      .replace(STYLE_ATTR_REGEX, (_full, prefix: string, dq?: string, sq?: string) => {
        const rawVal = dq ?? sq ?? '';
        const safeStyle = sanitizeInlineStyle(rawVal);
        if (!safeStyle) return '';
        return `${prefix}"${escapeHtml(safeStyle)}"`;
      })
      .replace(/<\/?([a-z][a-z0-9-]*)\b[^>]*>/gi, (full, tagName: string) => {
        return ALLOWED_TAGS.has(tagName.toLowerCase()) ? full : '';
      });
    if (cleaned === prev) break;
  }
  return cleaned;
}

export function sanitizeHtml(dirty: string): string {
  if (!dirty || typeof dirty !== 'string') return '';

  if (typeof DOMParser !== 'undefined') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(dirty, 'text/html');
      sanitizeDomNode(doc.body);
      return doc.body.innerHTML;
    } catch {
      return sanitizeHtmlFallback(dirty);
    }
  }

  return sanitizeHtmlFallback(dirty);
}

const EMAIL_ALLOWED_TAGS = new Set([
  ...ALLOWED_TAGS,
  'center', 'header', 'footer', 'section', 'article', 'main', 'nav', 'aside',
  'figure', 'figcaption', 'picture', 'colgroup', 'col', 'abbr', 'cite', 'q',
  'dl', 'dt', 'dd', 'ins', 'kbd', 'samp', 'var', 'time', 'address', 'bdi', 'bdo',
  'wbr', 'big', 'tt', 'style',
]);

const EMAIL_GLOBAL_ALLOWED_ATTRS = new Set([
  'title', 'dir', 'lang', 'align', 'valign', 'bgcolor', 'width', 'height',
  'class', 'id', 'role', 'aria-label',
]);

const EMAIL_TAG_ALLOWED_ATTRS: Record<string, Set<string>> = {
  a: new Set(['href', 'target', 'rel', 'name']),
  img: new Set(['src', 'alt', 'width', 'height', 'border', 'hspace', 'vspace']),
  td: new Set(['colspan', 'rowspan', 'width', 'height', 'valign', 'align', 'bgcolor', 'nowrap']),
  th: new Set(['colspan', 'rowspan', 'width', 'height', 'valign', 'align', 'bgcolor', 'scope', 'nowrap']),
  tr: new Set(['align', 'valign', 'bgcolor']),
  table: new Set(['width', 'height', 'cellpadding', 'cellspacing', 'border', 'align', 'bgcolor', 'summary']),
  col: new Set(['span', 'width']),
  colgroup: new Set(['span', 'width']),
  font: new Set(['color', 'size', 'face']),
  hr: new Set(['size', 'width', 'color', 'noshade']),
};

const EMAIL_ALLOWED_CSS_PROPERTIES = new Set([
  ...ALLOWED_CSS_PROPERTIES,
  'background',
  'display',
  'height',
  'min-height',
  'max-height',
  'min-width',
  'box-sizing',
  'table-layout',
  'border-spacing',
  'border-width',
  'border-style',
  'word-break',
  'word-wrap',
  'overflow-wrap',
  'overflow',
  'overflow-x',
  'overflow-y',
  'text-transform',
  'text-indent',
  'list-style',
  'opacity',
  'float',
  'clear',
  'gap',
  'row-gap',
  'column-gap',
  'flex',
  'flex-direction',
  'flex-wrap',
  'justify-content',
  'align-items',
  'align-self',
  'box-shadow',
  'outline',
  'mso-table-lspace',
  'mso-table-rspace',
]);

function sanitizeEmailInlineStyle(rawStyle: string): string {
  const decoded = decodeHtmlEntities(rawStyle || '');
  if (/expression\s*\(|@import|behavior\s*:|-moz-binding|javascript\s*:|vbscript\s*:/i.test(decoded)) {
    return '';
  }
  const safeDeclarations: string[] = [];
  for (const decl of decoded.split(';')) {
    const trimmed = decl.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = trimmed.slice(0, colonIdx).trim().toLowerCase();
    const val = trimmed.slice(colonIdx + 1).trim();
    if (!EMAIL_ALLOWED_CSS_PROPERTIES.has(prop)) continue;
    if (!val || /[<>]|expression\s*\(|javascript\s*:|vbscript\s*:|url\s*\(\s*["']?\s*(?!https?:)/i.test(val)) {
      continue;
    }
    safeDeclarations.push(`${prop}: ${val}`);
  }
  return safeDeclarations.join('; ');
}

export function sanitizeEmailCssBlock(rawCss: string): string {
  if (!rawCss || typeof rawCss !== 'string') return '';
  let css = rawCss;
  for (let pass = 0; pass < 6; pass += 1) {
    const prev = css;
    css = css
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/@import[^;]*;?/gi, '')
      .replace(/@charset[^;]*;?/gi, '')
      .replace(/expression\s*\([^)]*\)/gi, '')
      .replace(/behavior\s*:[^;}\n]+;?/gi, '')
      .replace(/-moz-binding\s*:[^;}\n]+;?/gi, '')
      .replace(/javascript\s*:/gi, '')
      .replace(/vbscript\s*:/gi, '')
      .replace(/position\s*:\s*(fixed|sticky|absolute)\b[^;}\n]*;?/gi, '')
      .replace(/z-index\s*:[^;}\n]*;?/gi, '')
      .replace(/url\s*\(\s*(['"]?)\s*(?!https?:\/\/)[^)]*\)/gi, 'none')
      .replace(/<\/?style[^>]*>?/gi, '');
    if (css === prev) break;
  }
  // Neutralize any remaining angle brackets so nested `</sty</stylele>` can never break out of <style>
  css = css.replace(/[<>]/g, '');
  return css.trim();
}

function sanitizeEmailDomNode(node: Node): void {
  const children = Array.from(node.childNodes);
  for (const child of children) {
    if (child.nodeType === 8 /* COMMENT_NODE */) {
      node.removeChild(child);
      continue;
    }
    if (child.nodeType !== 1 /* ELEMENT_NODE */) {
      continue;
    }

    const el = child as Element;
    const tag = el.tagName.toLowerCase();

    if (tag === 'style') {
      const cleanedCss = sanitizeEmailCssBlock(el.textContent || '');
      if (cleanedCss) {
        el.textContent = cleanedCss;
        for (const attr of Array.from(el.attributes)) {
          if (attr.name.toLowerCase() !== 'type') el.removeAttribute(attr.name);
        }
      } else {
        node.removeChild(el);
      }
      continue;
    }

    if (DROP_WITH_CONTENT_TAGS.has(tag)) {
      node.removeChild(el);
      continue;
    }

    if (!EMAIL_ALLOWED_TAGS.has(tag)) {
      sanitizeEmailDomNode(el);
      while (el.firstChild) {
        node.insertBefore(el.firstChild, el);
      }
      node.removeChild(el);
      continue;
    }

    const tagAllowed = EMAIL_TAG_ALLOWED_ATTRS[tag];
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on') || name === 'srcdoc') {
        el.removeAttribute(attr.name);
        continue;
      }

      if (name === 'style') {
        const cleanStyle = sanitizeEmailInlineStyle(attr.value);
        if (cleanStyle) el.setAttribute('style', cleanStyle);
        else el.removeAttribute('style');
        continue;
      }

      const permitted = EMAIL_GLOBAL_ALLOWED_ATTRS.has(name) || Boolean(tagAllowed?.has(name));
      if (!permitted) {
        el.removeAttribute(attr.name);
        continue;
      }

      if (name === 'href') {
        const safe = sanitizeSafeUrl(attr.value, { allowMailto: true, allowRelativeHash: true });
        if (safe) {
          el.setAttribute('href', safe);
          if (!safe.startsWith('#')) {
            el.setAttribute('target', '_blank');
            el.setAttribute('rel', 'noopener noreferrer');
          }
        } else {
          el.removeAttribute('href');
        }
      } else if (name === 'src') {
        const safe = sanitizeSafeUrl(attr.value, { allowDataImage: true });
        if (safe) el.setAttribute('src', safe);
        else el.removeAttribute('src');
      } else if (name === 'target') {
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener noreferrer');
      }
    }

    sanitizeEmailDomNode(el);
  }
}

/**
 * Sanitizes full HTML email bodies for safe rendering inside an isolated sandboxed iframe.
 * Preserves email <style> blocks, tables, classes, and safe inline CSS (GitHub, Itaú, newsletters)
 * while stripping scripts, forms, iframes, event handlers, dangerous URLs, and fixed overlays.
 */
export function sanitizeEmailHtml(dirty: string): { styles: string; bodyHtml: string } {
  if (!dirty || typeof dirty !== 'string') return { styles: '', bodyHtml: '' };

  if (typeof DOMParser !== 'undefined') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(dirty, 'text/html');
      const styleChunks: string[] = [];
      for (const st of Array.from(doc.head.querySelectorAll('style'))) {
        const cleaned = sanitizeEmailCssBlock(st.textContent || '');
        if (cleaned) styleChunks.push(cleaned);
      }
      sanitizeEmailDomNode(doc.body);
      for (const st of Array.from(doc.body.querySelectorAll('style'))) {
        const cleaned = sanitizeEmailCssBlock(st.textContent || '');
        if (cleaned) styleChunks.push(cleaned);
        st.remove();
      }
      return {
        styles: styleChunks.join('\n'),
        bodyHtml: doc.body.innerHTML,
      };
    } catch {
      // fallback below
    }
  }

  // Node / SSR fallback: extract safe styles, sanitize body without stripping classes/tables
  const styles: string[] = [];
  let stripped = dirty.replace(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi, (_m, css: string) => {
    const cleaned = sanitizeEmailCssBlock(css);
    if (cleaned) styles.push(cleaned);
    return '';
  });

  const bodyMatch = stripped.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch) {
    stripped = bodyMatch[1];
  } else {
    stripped = stripped.replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, '');
  }

  const EMAIL_BLOCKED_BLOCKS =
    /<(script|iframe|object|embed|applet|meta|link|base|form|input|button|textarea|select|svg|math|template|noscript|audio|video|source|details|frame|frameset)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
  const EMAIL_BLOCKED_STANDALONE =
    /<\/?(script|iframe|object|embed|applet|meta|link|base|form|input|button|textarea|select|svg|math|template|noscript|audio|video|source|details|frame|frameset|html|head|body|!doctype)\b[^>]*\/?>/gi;

  for (let pass = 0; pass < 6; pass += 1) {
    const prev = stripped;
    stripped = stripped
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(EMAIL_BLOCKED_BLOCKS, '')
      .replace(EMAIL_BLOCKED_STANDALONE, '')
      .replace(EVENT_HANDLER_ATTR, '')
      .replace(SRCDOC_ATTR, '')
      .replace(URL_ATTR_REGEX, (_full, prefix: string, dq?: string, sq?: string, bare?: string) => {
        const rawVal = dq ?? sq ?? bare ?? '';
        const isSrc = /\bsrc\s*=/i.test(prefix);
        const safe = sanitizeSafeUrl(rawVal, {
          allowMailto: !isSrc,
          allowDataImage: isSrc,
          allowRelativeHash: !isSrc,
        });
        if (!safe) return '';
        return `${prefix}"${escapeHtml(safe)}"`;
      })
      .replace(STYLE_ATTR_REGEX, (_full, prefix: string, dq?: string, sq?: string) => {
        const rawVal = dq ?? sq ?? '';
        const safeStyle = sanitizeEmailInlineStyle(rawVal);
        if (!safeStyle) return '';
        return `${prefix}"${escapeHtml(safeStyle)}"`;
      });
    if (stripped === prev) break;
  }

  return {
    styles: styles.join('\n'),
    bodyHtml: stripped.trim(),
  };
}

export function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

export function decodeBase64Utf8(base64: string): string {
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(base64, 'base64').toString('utf8');
}
