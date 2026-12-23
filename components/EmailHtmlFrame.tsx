import React, { useEffect, useMemo, useRef, useState } from 'react';
import { sanitizeEmailHtml } from '../utils/sanitize';

interface EmailHtmlFrameProps {
  html: string;
  isDarkMode?: boolean;
  title?: string;
}

const MIN_FRAME_HEIGHT = 72;
const MAX_FRAME_HEIGHT = 4800;

function isRichHtmlDocument(raw: string): boolean {
  return /<(table|tr|td|style|div|img|h[1-6]|ul|ol|blockquote|section|header|footer|center|hr)\b/i.test(raw);
}

export const EmailHtmlFrame: React.FC<EmailHtmlFrameProps> = ({
  html,
  isDarkMode = false,
  title = 'Conteúdo do e-mail',
}) => {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [frameHeight, setFrameHeight] = useState<number>(140);

  const rich = useMemo(() => isRichHtmlDocument(html || ''), [html]);

  const srcDoc = useMemo(() => {
    const { styles, bodyHtml } = sanitizeEmailHtml(html || '');
    // Rich HTML emails (GitHub, Itaú, newsletters) are designed for a crisp light canvas.
    // Simple plain/short messages blend naturally with the current light/dark reading pane.
    const useLightCanvas = rich || !isDarkMode;
    const bg = useLightCanvas ? '#ffffff' : 'transparent';
    const fg = useLightCanvas ? '#1f2328' : '#e8eaed';
    const linkColor = useLightCanvas ? '#0969da' : '#64b5ff';
    const borderColor = useLightCanvas ? '#d0d7de' : 'rgba(255,255,255,0.14)';
    const quoteBg = useLightCanvas ? '#f6f8fa' : 'rgba(255,255,255,0.04)';

    return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data: cid:; style-src 'unsafe-inline'; font-src https: data:;" />
<base target="_blank" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: ${rich ? '14px 16px' : '4px 2px'};
    background: ${bg};
    color: ${fg};
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    font-size: 13.5px;
    line-height: 1.55;
    word-wrap: break-word;
    overflow-wrap: break-word;
    overflow-x: auto;
    overflow-y: hidden;
  }
  img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; max-width: 100%; }
  th {
    white-space: nowrap;
    word-break: normal;
    overflow-wrap: normal;
    padding: 6px 10px;
  }
  td {
    word-break: normal;
    overflow-wrap: anywhere;
  }
  table:has(th) {
    width: 100%;
    table-layout: auto;
  }
  pre {
    white-space: pre-wrap;
    word-break: break-word;
    overflow-x: auto;
    padding: 10px 12px;
    border-radius: 8px;
    background: ${quoteBg};
    border: 1px solid ${borderColor};
  }
  code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 12px;
  }
  blockquote {
    margin: 8px 0;
    padding: 4px 12px;
    border-left: 3px solid ${borderColor};
    color: ${useLightCanvas ? '#57606a' : 'rgba(255,255,255,0.72)'};
  }
  a { color: ${linkColor}; text-decoration: underline; }
  hr { border: 0; border-top: 1px solid ${borderColor}; margin: 12px 0; }
  p { margin: 0 0 10px 0; }
  p:last-child { margin-bottom: 0; }
</style>
${styles ? `<style>${styles}</style>` : ''}
</head>
<body>${bodyHtml}</body>
</html>`;
  }, [html, isDarkMode, rich]);

  const measureHeight = () => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    try {
      const doc = iframe.contentDocument;
      if (!doc || !doc.body) return;
      const hasHorizontalScroll =
        (doc.documentElement?.scrollWidth || 0) > (doc.documentElement?.clientWidth || 0) + 2;
      const measured = Math.max(
        doc.body.scrollHeight || 0,
        doc.documentElement?.scrollHeight || 0,
      );
      if (measured > 0) {
        const extra = hasHorizontalScroll ? 24 : 12;
        setFrameHeight(Math.max(MIN_FRAME_HEIGHT, Math.min(MAX_FRAME_HEIGHT, measured + extra)));
      }
    } catch {
      // ignore cross-origin guard if sandbox restricts access
    }
  };

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    let observer: ResizeObserver | null = null;
    let timer1: ReturnType<typeof setTimeout> | null = null;
    let timer2: ReturnType<typeof setTimeout> | null = null;

    const attachObserver = () => {
      measureHeight();
      try {
        const body = iframe.contentDocument?.body;
        if (body && typeof ResizeObserver !== 'undefined') {
          observer?.disconnect();
          observer = new ResizeObserver(() => measureHeight());
          observer.observe(body);
        }
        const imgs = iframe.contentDocument?.querySelectorAll('img') || [];
        imgs.forEach((img) => {
          img.addEventListener('load', measureHeight, { once: true });
          img.addEventListener('error', measureHeight, { once: true });
        });
      } catch {
        // ignore
      }
      timer1 = setTimeout(measureHeight, 120);
      timer2 = setTimeout(measureHeight, 450);
    };

    iframe.addEventListener('load', attachObserver);
    return () => {
      iframe.removeEventListener('load', attachObserver);
      observer?.disconnect();
      if (timer1) clearTimeout(timer1);
      if (timer2) clearTimeout(timer2);
    };
  }, [srcDoc]);

  return (
    <div
      className={`w-full overflow-x-auto ${
        rich
          ? `rounded-xl border ${isDarkMode ? 'border-white/10 bg-white' : 'border-gray-200/80 bg-white'}`
          : ''
      }`}
    >
      <iframe
        ref={iframeRef}
        title={title}
        srcDoc={srcDoc}
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        scrolling="auto"
        className="w-full block border-0"
        style={{ height: `${frameHeight}px`, minHeight: `${MIN_FRAME_HEIGHT}px` }}
      />
    </div>
  );
};
