import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  sanitizeHtml,
  sanitizeSafeUrl,
  isSafeImageUrl,
  isSafeRasterImageMime,
  sanitizeCsvCell,
  encodeBase64Utf8,
  decodeBase64Utf8,
} from './sanitize';

test('escapeHtml neutralizes HTML special characters', () => {
  assert.equal(
    escapeHtml('<img src=x onerror="alert(1)"> & \'test\''),
    '&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;test&#39;'
  );
});

test('sanitizeHtml strips scripts, iframes, event handlers, and javascript URIs while keeping safe formatting', () => {
  const payload =
    '<p>Olá <strong>Chrisllan</strong></p><script>alert(1)</script><img src="x" onerror="alert(2)" /><a href="javascript:alert(3)">Link</a><iframe src="https://evil.test"></iframe>';
  const clean = sanitizeHtml(payload);

  assert.ok(clean.includes('<p>Olá <strong>Chrisllan</strong></p>'));
  assert.ok(!clean.includes('<script'));
  assert.ok(!clean.includes('onerror'));
  assert.ok(!clean.includes('javascript:'));
  assert.ok(!clean.includes('<iframe'));
});

test('sanitizeHtml blocks slash-separated event handlers, entity-encoded javascript URIs, SVG data URIs, and triple-nested scripts', () => {
  const slashPayload = '<img src="https://example.com/a.png"/onerror=alert(1)>';
  assert.equal(/onerror/i.test(sanitizeHtml(slashPayload)), false);

  const entityPayload = '<a href="&#106;avascript:alert(1)">Fatura</a>';
  assert.equal(/href=/i.test(sanitizeHtml(entityPayload)), false);

  const tabObfuscated = '<a href="java&#x09;script:alert(1)">Clique</a>';
  assert.equal(/href=/i.test(sanitizeHtml(tabObfuscated)), false);

  const svgDataUri = '<a href="data:image/svg+xml,<svg onload=alert(1)>">SVG</a>';
  assert.equal(/data:image\/svg/i.test(sanitizeHtml(svgDataUri)), false);

  const detailsToggle = '<details open/ontoggle=alert(1)>x</details>';
  assert.equal(/ontoggle|<details/i.test(sanitizeHtml(detailsToggle)), false);

  const tripleNested = '<scr<scr<script>ipt>ipt>alert(1)</scr</scr</script>ipt>ipt>';
  assert.equal(/<script/i.test(sanitizeHtml(tripleNested)), false);
});

test('sanitizeSafeUrl and isSafeImageUrl allow safe protocols and block dangerous schemes', () => {
  assert.equal(sanitizeSafeUrl('https://google.com/docs'), 'https://google.com/docs');
  assert.equal(sanitizeSafeUrl('mailto:oi@exemplo.com', { allowMailto: true }), 'mailto:oi@exemplo.com');
  assert.equal(sanitizeSafeUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeSafeUrl('&#x6a;avascript:alert(1)'), '');
  assert.equal(sanitizeSafeUrl('//evil.com/phish'), '');
  assert.equal(sanitizeSafeUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(isSafeImageUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeImageUrl('data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+'), false);
});

test('encodeBase64Utf8 and decodeBase64Utf8 round-trip Portuguese accents and emojis cleanly', () => {
  const original = 'Relatório Q2 — Revisão rápida ✓ 🚀';
  const encoded = encodeBase64Utf8(original);
  assert.equal(decodeBase64Utf8(encoded), original);
});

test('sanitizeHtml blocks UI redressing classes and positioning CSS while keeping safe text styling', () => {
  const overlay =
    '<div class="fixed inset-0 z-50 bg-white" style="position: fixed; z-index: 999999; top: 0; color: #1a73e8; font-weight: bold">Phish</div>';
  const clean = sanitizeHtml(overlay);
  assert.equal(/class=/i.test(clean), false);
  assert.equal(/position\s*:/i.test(clean), false);
  assert.equal(/z-index\s*:/i.test(clean), false);
  assert.equal(/top\s*:/i.test(clean), false);
  assert.ok(clean.includes('color: #1a73e8'));
  assert.ok(clean.includes('font-weight: bold'));
});

test('sanitizeCsvCell neutralizes spreadsheet formula payloads and isSafeRasterImageMime blocks SVG', () => {
  assert.equal(sanitizeCsvCell('=CMD|\' /C calc\'!A0'), "'=CMD|' /C calc'!A0");
  assert.equal(sanitizeCsvCell('+1+1'), "'+1+1");
  assert.equal(sanitizeCsvCell('@SUM(A1:A5)'), "'@SUM(A1:A5)");
  assert.equal(sanitizeCsvCell('-2+3', { allowNegativeNumbers: true }), "'-2+3");
  assert.equal(sanitizeCsvCell('-1.250,50', { allowNegativeNumbers: true }), '-1.250,50');
  assert.equal(sanitizeCsvCell('Relatório normal'), 'Relatório normal');

  assert.equal(isSafeRasterImageMime('image/png'), true);
  assert.equal(isSafeRasterImageMime('image/webp'), true);
  assert.equal(isSafeRasterImageMime('image/svg+xml'), false);
  assert.equal(isSafeRasterImageMime('text/html'), false);
});

test('sanitizeEmailHtml preserves GitHub HTML tables and safe style blocks while blocking XSS, imports, and fixed overlays', async () => {
  const { sanitizeEmailHtml } = await import('./sanitize');
  const githubHtml = `
    <html>
      <head>
        <style>
          @import url("https://evil.test/x.css");
          .gh-card { border: 1px solid #d0d7de; border-radius: 6px; padding: 12px; position: fixed; }
          .gh-badge { background-color: #1f883d; color: #ffffff; }
        </style>
      </head>
      <body>
        <table class="gh-card" width="100%" cellpadding="8">
          <tr>
            <td><span class="gh-badge">Merged</span></td>
            <td><a href="https://github.com/org/repo/pull/42" onclick="alert(1)">Fix sync</a></td>
          </tr>
        </table>
        <script>alert('xss')</script>
        <img src="https://avatars.githubusercontent.com/u/1" onerror="alert(2)" />
        <a href="javascript:alert(3)">Bad</a>
      </body>
    </html>
  `;

  const result = sanitizeEmailHtml(githubHtml);
  assert.ok(result.styles.includes('.gh-card'));
  assert.ok(result.styles.includes('border: 1px solid #d0d7de'));
  assert.ok(!result.styles.includes('@import'));
  assert.ok(!/position\s*:\s*fixed/i.test(result.styles));

  assert.ok(result.bodyHtml.includes('<table'));
  assert.ok(result.bodyHtml.includes('class="gh-card"'));
  assert.ok(result.bodyHtml.includes('href="https://github.com/org/repo/pull/42"'));
  assert.ok(!result.bodyHtml.includes('<script'));
  assert.ok(!result.bodyHtml.includes('onclick'));
  assert.ok(!result.bodyHtml.includes('onerror'));
  assert.ok(!result.bodyHtml.includes('javascript:'));
});

test('sanitizeHtml and sanitizeEmailCssBlock defeat tight-quote handlers, non-allowlisted tags, and nested style breakouts', async () => {
  const { sanitizeHtml, sanitizeEmailCssBlock } = await import('./sanitize');

  const tightHandler = '<a title="x"onmouseover=alert(1) href="https://example.com">link</a>';
  const cleanedTight = sanitizeHtml(tightHandler);
  assert.ok(!/onmouseover/i.test(cleanedTight));
  assert.ok(cleanedTight.includes('href="https://example.com/"'));

  const disallowedTags = '<marquee>alerta</marquee><xmp>cru</xmp><p>ok</p>';
  const cleanedTags = sanitizeHtml(disallowedTags);
  assert.ok(!/<marquee/i.test(cleanedTags));
  assert.ok(!/<xmp/i.test(cleanedTags));
  assert.ok(cleanedTags.includes('<p>ok</p>'));

  const nestedStyle = '.a{color:red}</sty</stylele><script>alert(1)</script>';
  const cleanedCss = sanitizeEmailCssBlock(nestedStyle);
  assert.ok(!cleanedCss.includes('<'));
  assert.ok(!cleanedCss.includes('>'));
  assert.ok(!/\/style/i.test(cleanedCss));
});

