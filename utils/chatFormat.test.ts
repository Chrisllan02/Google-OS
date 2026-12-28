import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyChatMentions,
  applyCodeBlock,
  applyInlineWrap,
  applyLinePrefix,
  clearChatFormatting,
  extractChatRichPreviews,
  insertFormattedLink,
  insertTextAtCursor,
  parseChatMessageBlocks,
  resolveDirectGifOrImageUrl,
  sanitizeChatHttpUrl,
  stripChatMarkupForPreview,
} from './chatFormat';

test('applyInlineWrap wraps selection, inserts placeholder when empty, and toggles off cleanly', () => {
  const wrapped = applyInlineWrap('Oi mundo', 3, 8, '*');
  assert.equal(wrapped.text, 'Oi *mundo*');
  assert.equal(wrapped.selectionStart, 4);
  assert.equal(wrapped.selectionEnd, 9);

  const unwrapped = applyInlineWrap(wrapped.text, wrapped.selectionStart, wrapped.selectionEnd, '*');
  assert.equal(unwrapped.text, 'Oi mundo');
  assert.equal(unwrapped.selectionStart, 3);
  assert.equal(unwrapped.selectionEnd, 8);

  const placeholderRes = applyInlineWrap('Olá ', 4, 4, '_', 'itálico');
  assert.equal(placeholderRes.text, 'Olá _itálico_');
  assert.equal(placeholderRes.selectionStart, 5);
  assert.equal(placeholderRes.selectionEnd, 12);
});

test('applyCodeBlock wraps multiline snippets and toggles off cleanly', () => {
  const res = applyCodeBlock('const x = 1;', 0, 12);
  assert.equal(res.text, '```\nconst x = 1;\n```');
  const toggled = applyCodeBlock(res.text, 0, res.text.length);
  assert.equal(toggled.text, 'const x = 1;');
});

test('applyLinePrefix formats bullets, ordered lists, and quotes cleanly and toggles off', () => {
  const bullets = applyLinePrefix('um\ndois', 0, 7, 'bullet');
  assert.equal(bullets.text, '- um\n- dois');
  const bulletsOff = applyLinePrefix(bullets.text, 0, bullets.text.length, 'bullet');
  assert.equal(bulletsOff.text, 'um\ndois');

  const ordered = applyLinePrefix('primeiro\nsegundo', 0, 16, 'ordered');
  assert.equal(ordered.text, '1. primeiro\n2. segundo');

  const quote = applyLinePrefix('nota importante', 0, 15, 'quote');
  assert.equal(quote.text, '> nota importante');
});

test('insertFormattedLink validates safe URLs, rejects XSS schemes, and supports Google Chat link markup', () => {
  assert.equal(sanitizeChatHttpUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeChatHttpUrl('data:text/html,<script>'), null);
  assert.equal(insertFormattedLink('oi', 2, 2, 'javascript:alert(1)', 'clique'), null);

  const autoHttps = insertFormattedLink('Veja ', 5, 5, 'docs.google.com/doc1', 'Documento');
  assert.ok(autoHttps);
  assert.equal(autoHttps.text, 'Veja <https://docs.google.com/doc1|Documento>');
});

test('insertTextAtCursor and clearChatFormatting operate accurately on cursor and selection', () => {
  const inserted = insertTextAtCursor('Olá time!', 4, 4, '@Ana ');
  assert.equal(inserted.text, 'Olá @Ana time!');
  assert.equal(inserted.selectionStart, 9);

  const raw = '> *Negrito* com `código` e <https://a.com|link>';
  const cleared = clearChatFormatting(raw, 0, raw.length);
  assert.equal(cleared.text, 'Negrito com código e link');
});

test('parseChatMessageBlocks produces XSS-safe AST blocks and stripChatMarkupForPreview cleans preview', () => {
  const raw = [
    '*Resumo* de _sprint_ ~antigo~ `v2` para @Ana:',
    '- Item 1 com <https://example.com|relatório>',
    '1. Primeiro passo',
    '> Atenção no prazo',
    '```ts',
    'console.log("ok")',
    '```',
  ].join('\n');

  const blocks = parseChatMessageBlocks(raw);
  assert.equal(blocks[0].type, 'paragraph');
  if (blocks[0].type === 'paragraph') {
    const types = blocks[0].lines[0].map((t) => t.type);
    assert.ok(types.includes('bold'));
    assert.ok(types.includes('italic'));
    assert.ok(types.includes('strike'));
    assert.ok(types.includes('code'));
    assert.ok(types.includes('mention'));
  }
  assert.equal(blocks[1].type, 'ul');
  assert.equal(blocks[2].type, 'ol');
  assert.equal(blocks[3].type, 'quote');
  assert.equal(blocks[4].type, 'codeblock');
  if (blocks[4].type === 'codeblock') {
    assert.equal(blocks[4].language, 'ts');
    assert.equal(blocks[4].code, 'console.log("ok")');
  }

  const preview = stripChatMarkupForPreview('*Oi* ~tudo~ <https://x.com|Doc>');
  assert.equal(preview, 'Oi tudo Doc');
});

test('resolveDirectGifOrImageUrl and extractChatRichPreviews support GIFs, YouTube thumbnails, Docs/GitHub cards, and XSS URL rejection', () => {
  assert.deepEqual(resolveDirectGifOrImageUrl('https://cdn.example.com/party.gif?size=sm'), {
    url: 'https://cdn.example.com/party.gif?size=sm',
    kind: 'gif',
  });
  assert.deepEqual(resolveDirectGifOrImageUrl('https://giphy.com/gifs/happy-dance-3o7abB06u9bNzA8lu8'), {
    url: 'https://media.giphy.com/media/3o7abB06u9bNzA8lu8/giphy.gif',
    kind: 'gif',
  });
  assert.equal(resolveDirectGifOrImageUrl('javascript:alert(1)'), null);

  const gifOnly = extractChatRichPreviews('https://media.giphy.com/media/abc123/giphy.gif');
  assert.equal(gifOnly.media.length, 1);
  assert.equal(gifOnly.media[0].kind, 'gif');
  assert.equal(gifOnly.links.length, 0);
  assert.equal(gifOnly.isMediaOnlyMessage, true);

  const richLinks = extractChatRichPreviews(
    'Confira https://www.youtube.com/watch?v=dQw4w9WgXcQ e https://docs.google.com/document/d/demo e https://github.com/Chrisllan02/Google-OS',
  );
  assert.equal(richLinks.isMediaOnlyMessage, false);
  assert.equal(richLinks.links.length, 3);
  assert.equal(richLinks.links[0].thumbnailUrl, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  assert.equal(richLinks.links[0].provider, 'YouTube');
  assert.equal(richLinks.links[1].provider, 'Google Docs');
  assert.equal(richLinks.links[2].provider, 'GitHub');
});

test('applyChatMentions transforma o @ em menção real e deixa e-mail e desconhecido como estão', () => {
  const people = [{ userName: 'users/42', displayName: 'Ana Lima' }];
  assert.equal(
    applyChatMentions('@Ana.Lima, veja com @todos e a@todos.com ou @Outro', people),
    '<users/42>, veja com <users/all> e a@todos.com ou @Outro',
  );
});

test('applyChatMentions não avisa ninguém quando duas pessoas têm o mesmo nome', () => {
  const people = [
    { userName: 'users/1', displayName: 'João Silva' },
    { userName: 'users/2', displayName: 'João Silva' },
    { userName: 'users/3', displayName: 'Todos' },
    { userName: 'users/4', displayName: 'Ana' },
  ];
  assert.equal(applyChatMentions('@João.Silva @todos @Ana', people), '@João.Silva <users/all> <users/4>');
});
