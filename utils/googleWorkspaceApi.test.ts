import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORKSPACE_SCOPES,
  encodeBase64UrlUtf8,
  decodeBase64UrlUtf8,
  buildRfc2822Base64UrlEmail,
  parseGmailMessageToEmailItem,
  parseDriveFileToItem,
  parseCalendarEventFromGoogle,
  parseGoogleTaskToItem,
  extractHtmlFromGoogleDoc,
  buildGoogleDocsRichRequests,
  extractGridFromGoogleSheet,
  extractSlidesFromGooglePresentation,
  extractPlainTextFromHtmlOrBase64,
  extractMatrixFromSheetCells,
  buildSlidesBatchUpdateRequests,
  mapBatchEmailActionToGmailMutation,
  setOnWorkspaceUnauthorized,
  GoogleApiAuthError,
  fetchDriveFilesRemote,
  isScopeOrPermission401Error,
} from './googleWorkspaceApi';

test('WORKSPACE_SCOPES includes all 27 approved Google Workspace scopes', () => {
  assert.equal(WORKSPACE_SCOPES.length, 27);
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/gmail.modify'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/gmail.settings.basic'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/drive'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/drive.file'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/drive.metadata.readonly'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/calendar.events'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/calendar.calendarlist.readonly'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/calendar.freebusy'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/tasks'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/documents'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/spreadsheets'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/presentations'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/forms.body'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/forms.body.readonly'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/forms.responses.readonly'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/meetings.space.created'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/contacts.readonly'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/contacts.other.readonly'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/chat.spaces'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/chat.spaces.readonly'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/chat.messages'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/chat.messages.readonly'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/chat.messages.create'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/chat.messages.reactions'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/chat.memberships'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/chat.memberships.readonly'));
  assert.ok(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/chat.users.readstate'));
});

test('buildRfc2822Base64UrlEmail encodes UTF-8 headers safely without CRLF injection and supports multipart attachments', () => {
  const encoded = buildRfc2822Base64UrlEmail({
    to: 'ana@empresa.com\r\nBcc: evil@attacker.test',
    subject: 'Relatório Q2',
    body: '<p>Olá mundo!</p>',
  });
  const decoded = decodeBase64UrlUtf8(encoded);
  assert.ok(decoded.includes('To: ana@empresa.com Bcc: evil@attacker.test'));
  assert.ok(!decoded.includes('\r\nBcc: evil@attacker.test'));
  assert.ok(decoded.includes('<p>Olá mundo!</p>'));

  const withAttachment = buildRfc2822Base64UrlEmail({
    to: 'ana@empresa.com',
    subject: 'Proposta com anexo',
    body: '<p>Segue em anexo.</p>',
    attachments: [
      {
        name: 'contrato.txt',
        mimeType: 'text/plain',
        data: Buffer.from('Conteudo anexo', 'utf8').toString('base64'),
      },
    ],
  });
  const decodedMulti = decodeBase64UrlUtf8(withAttachment);
  assert.ok(decodedMulti.includes('multipart/mixed'));
  assert.ok(decodedMulti.includes('filename="contrato.txt"'));
  assert.ok(decodedMulti.includes('Content-Transfer-Encoding: base64'));
});

test('parseGmailMessageToEmailItem maps Gmail REST v1 payload and attachments accurately', () => {
  const item = parseGmailMessageToEmailItem({
    id: 'msg-1',
    threadId: 'thr-1',
    snippet: 'Resumo do sprint',
    labelIds: ['INBOX', 'UNREAD', 'STARRED', 'IMPORTANT'],
    internalDate: String(Date.UTC(2026, 10, 21, 14, 30)),
    payload: {
      headers: [
        { name: 'From', value: '"Gabriel Silva" <gabriel@empresa.com>' },
        { name: 'To', value: 'eu@gmail.com' },
        { name: 'Subject', value: 'Sprint Review' },
      ],
      parts: [
        { mimeType: 'text/html', body: { data: encodeBase64UrlUtf8('<p>Tudo pronto!</p>') } },
        {
          filename: 'planilha.pdf',
          mimeType: 'application/pdf',
          body: { attachmentId: 'att-42', size: 2048 },
        },
      ],
    },
  });
  assert.equal(item.sender, 'Gabriel Silva');
  assert.equal(item.senderInit, 'GS');
  assert.equal(item.senderEmail, 'gabriel@empresa.com');
  assert.equal(item.subject, 'Sprint Review');
  assert.equal(item.preview, 'Resumo do sprint');
  assert.equal(item.read, false);
  assert.equal(item.isStarred, true);
  assert.equal(item.isImportant, true);
  assert.equal(item.folder, 'inbox');
  assert.equal(item.body, '<p>Tudo pronto!</p>');
  assert.equal(item.attachments?.length, 1);
  assert.equal(item.attachments?.[0].id, 'att-42');
  assert.equal(item.attachments?.[0].name, 'planilha.pdf');
});

test('parseDriveFileToItem, parseCalendarEventFromGoogle, and parseGoogleTaskToItem map API payloads', () => {
  const driveItem = parseDriveFileToItem({
    id: 'file-1',
    name: 'Orçamento 2026',
    mimeType: 'application/vnd.google-apps.spreadsheet',
    size: '4096',
    starred: true,
    owners: [{ displayName: 'Chrisllan' }],
  });
  assert.equal(driveItem.type, 'sheet');
  assert.equal(driveItem.size, '4.0 KB');
  assert.equal(driveItem.isStarred, true);

  const calEv = parseCalendarEventFromGoogle({
    id: 'ev-1',
    summary: 'Daily Standup',
    hangoutLink: 'https://meet.google.com/abc-defg-hij',
    start: { dateTime: '2026-11-21T12:00:00.000Z' },
    end: { dateTime: '2026-11-21T12:30:00.000Z' },
    recurrence: ['RRULE:FREQ=WEEKLY'],
  });
  assert.equal(calEv.title, 'Daily Standup');
  assert.equal(calEv.meetLink, 'https://meet.google.com/abc-defg-hij');

  const task = parseGoogleTaskToItem(
    { id: 't-1', title: 'Revisar PR', status: 'completed', due: '2026-11-22T00:00:00.000Z' },
    'list-1',
  );
  assert.equal(task.completed, true);
  assert.equal(task.date, '2026-11-22');
  assert.equal(task.listId, 'list-1');
});

test('extractHtmlFromGoogleDoc, buildGoogleDocsRichRequests, extractGridFromGoogleSheet, and extractSlidesFromGooglePresentation parse rich content', () => {
  const html = extractHtmlFromGoogleDoc({
    title: 'Plano',
    body: {
      content: [
        {
          paragraph: {
            paragraphStyle: { namedStyleType: 'HEADING_1' },
            elements: [{ textRun: { content: 'Meta Q4\n' } }],
          },
        },
        {
          paragraph: {
            elements: [
              {
                textRun: {
                  content: 'Entregar <seguro>\n',
                  textStyle: { bold: true, strikethrough: true },
                },
              },
            ],
          },
        },
        {
          paragraph: {
            bullet: { listId: 'list-1' },
            elements: [
              {
                textRun: {
                  content: 'Documentação\n',
                  textStyle: { link: { url: 'https://example.com' } },
                },
              },
            ],
          },
        },
      ],
    },
  });
  assert.ok(html.includes('<h1>Meta Q4</h1>'));
  assert.ok(html.includes('<strong>Entregar &lt;seguro&gt;</strong>'));
  assert.ok(html.includes('<s>'));
  assert.ok(html.includes('<ul>'));
  assert.ok(html.includes('href="https://example.com"'));

  const docReqs = buildGoogleDocsRichRequests(
    '<h1>Título</h1><p>Texto <strong>forte</strong> e <em>itálico</em></p><ul><li>Item 1</li></ul>',
  );
  assert.ok(docReqs.some((r) => 'insertText' in r));
  assert.ok(docReqs.some((r) => 'updateParagraphStyle' in r));
  assert.ok(docReqs.some((r) => 'updateTextStyle' in r));
  assert.ok(docReqs.some((r) => 'createParagraphBullets' in r));

  const sheet = extractGridFromGoogleSheet('Vendas Q4', [
    ['Produto', 'Valor'],
    ['Plano Pro', '199'],
  ]);
  assert.equal(sheet.sheetName, 'Vendas Q4');
  assert.equal(sheet.grid.A1, 'Produto');
  assert.equal(sheet.grid.B2, '199');

  const slides = extractSlidesFromGooglePresentation({
    slides: [
      {
        objectId: 's1',
        pageElements: [
          { objectId: 'e1', shape: { text: { textElements: [{ textRun: { content: 'Capa' } }] } } },
        ],
      },
    ],
  });
  assert.equal(slides.length, 1);
  assert.equal(slides[0].elements[0].content, 'Capa');
});

test('extractPlainTextFromHtmlOrBase64 decodes both raw HTML and UTF-8 base64 payloads cleanly', () => {
  const rawHtml = '<h1>Título Q4</h1><p>Olá &amp; bem-vindo<br/>Segunda linha</p>';
  const fromHtml = extractPlainTextFromHtmlOrBase64(rawHtml);
  assert.equal(fromHtml, 'Título Q4\nOlá & bem-vindo\nSegunda linha');

  const b64 = Buffer.from(rawHtml, 'utf8').toString('base64');
  const fromB64 = extractPlainTextFromHtmlOrBase64(b64);
  assert.equal(fromB64, 'Título Q4\nOlá & bem-vindo\nSegunda linha');
});

test('extractMatrixFromSheetCells builds dense 2D matrix preserving sparse coordinates and formulas', () => {
  assert.deepEqual(extractMatrixFromSheetCells({}), [['']]);
  const matrix = extractMatrixFromSheetCells({
    A1: { raw: 'Item' },
    C1: { raw: 'Total' },
    A2: { raw: 'Licença' },
    C2: { raw: '=10*20' },
  });
  assert.deepEqual(matrix, [
    ['Item', '', 'Total'],
    ['Licença', '', '=10*20'],
  ]);
});

test('buildSlidesBatchUpdateRequests preserves backgrounds, text styles, shapes, and HTTPS images before deleting old slides', () => {
  const reqs = buildSlidesBatchUpdateRequests(
    [
      {
        id: 's1',
        background: '#1a73e8',
        elements: [
          { id: 't1', type: 'text', content: 'Abertura', x: 50, y: 60, w: 600, h: 90, style: { fontWeight: 'bold', fontSize: 28, color: '#ffffff' } },
          { id: 'sh1', type: 'shape', content: 'circle', x: 20, y: 20, w: 120, h: 120, style: { backgroundColor: '#fbbc04' } },
          { id: 'img1', type: 'image', content: 'https://example.com/banner.png', x: 0, y: 0, w: 100, h: 100, style: {} },
          { id: 'img2', type: 'image', content: 'data:image/png;base64,abc', x: 0, y: 0, w: 100, h: 100, style: {} },
        ],
      },
    ],
    ['old_slide_1'],
    'test1',
  );
  assert.ok('createSlide' in reqs[0]);
  assert.ok(reqs.some((r) => 'updatePageProperties' in r));
  assert.ok(reqs.some((r) => 'insertText' in r));
  assert.ok(reqs.some((r) => 'updateTextStyle' in r));
  assert.ok(reqs.some((r) => 'createImage' in r));
  assert.deepEqual(reqs[reqs.length - 1], { deleteObject: { objectId: 'old_slide_1' } });
});

test('mapBatchEmailActionToGmailMutation maps every inbox action to Gmail REST labels', () => {
  assert.deepEqual(mapBatchEmailActionToGmailMutation('archive'), { kind: 'modify', removeLabelIds: ['INBOX'] });
  assert.deepEqual(mapBatchEmailActionToGmailMutation('read'), { kind: 'modify', removeLabelIds: ['UNREAD'] });
  assert.deepEqual(mapBatchEmailActionToGmailMutation('unread'), { kind: 'modify', addLabelIds: ['UNREAD'] });
  assert.deepEqual(mapBatchEmailActionToGmailMutation('star'), { kind: 'modify', addLabelIds: ['STARRED'] });
  assert.deepEqual(mapBatchEmailActionToGmailMutation('unstar'), { kind: 'modify', removeLabelIds: ['STARRED'] });
  assert.deepEqual(mapBatchEmailActionToGmailMutation('spam'), { kind: 'modify', addLabelIds: ['SPAM'], removeLabelIds: ['INBOX'] });
  assert.deepEqual(mapBatchEmailActionToGmailMutation('restore'), { kind: 'untrash', addLabelIds: ['INBOX'], removeLabelIds: ['SPAM'] });
  assert.deepEqual(mapBatchEmailActionToGmailMutation('trash'), { kind: 'trash' });
  assert.deepEqual(mapBatchEmailActionToGmailMutation('pin'), { kind: 'noop' });
});

test('googleFetch triggers unauthorized callback and throws GoogleApiAuthError on HTTP 401', async () => {
  const origFetch = globalThis.fetch;
  let notified = false;
  setOnWorkspaceUnauthorized(() => {
    notified = true;
  });
  globalThis.fetch = (async () => new Response('Unauthorized', { status: 401 })) as typeof fetch;
  try {
    await assert.rejects(() => fetchDriveFilesRemote('expired-token'), GoogleApiAuthError);
    assert.equal(notified, true);
  } finally {
    globalThis.fetch = origFetch;
    setOnWorkspaceUnauthorized(null);
  }
});

test('buildCalendarCreateRequest requests real Google Meet conferenceData and filters invalid attendee emails', async () => {
  const { buildCalendarCreateRequest } = await import('./googleWorkspaceApi');

  const meetReq = buildCalendarCreateRequest('primary', {
    title: 'Reunião de Produto',
    calendarId: 'primary',
    color: '#4285F4',
    start: '2026-12-07T14:00:00.000Z',
    end: '2026-12-07T15:00:00.000Z',
    location: 'Google Meet',
    meetLink: 'https://meet.google.com/abc-defg-hij',
    guests: [
      { name: 'Maria', email: 'maria@empresa.com' },
      { name: 'Sem email', email: '' },
    ],
  });
  assert.ok(meetReq.url.endsWith('/calendars/primary/events?conferenceDataVersion=1'));
  const conf = meetReq.body.conferenceData as { createRequest?: { conferenceSolutionKey?: { type?: string } } };
  assert.equal(conf?.createRequest?.conferenceSolutionKey?.type, 'hangoutsMeet');
  assert.deepEqual(meetReq.body.attendees, [{ email: 'maria@empresa.com' }]);

  const plainReq = buildCalendarCreateRequest('primary', {
    title: 'Almoço presencial',
    calendarId: 'primary',
    color: '#4285F4',
    start: '2026-12-07T12:00:00.000Z',
    end: '2026-12-07T13:00:00.000Z',
    location: 'Escritório Central',
  });
  assert.ok(!plainReq.url.includes('conferenceDataVersion=1'));
  assert.equal(plainReq.body.conferenceData, undefined);
});

test('parseGmailThreadToEmailItem deduplicates messages, extracts HTML + cid inline images, and formats date+time', async () => {
  const { parseGmailThreadToEmailItem, extractEmailBodyFromPayload } = await import('./googleWorkspaceApi');

  const htmlWithCid = '<table><tr><td><img src="cid:logo123@github.com" /></td><td>Pull Request #99</td></tr></table>';
  const extracted = extractEmailBodyFromPayload({
    mimeType: 'multipart/related',
    parts: [
      {
        mimeType: 'multipart/alternative',
        parts: [
          { mimeType: 'text/plain', body: { data: encodeBase64UrlUtf8('Pull Request #99 plain') } },
          { mimeType: 'text/html', body: { data: encodeBase64UrlUtf8(htmlWithCid) } },
        ],
      },
      {
        mimeType: 'image/png',
        headers: [{ name: 'Content-ID', value: '<logo123@github.com>' }],
        body: { data: encodeBase64UrlUtf8('PNGDATA') },
      },
    ],
  });
  assert.ok(extracted.html.includes('data:image/png;base64,'));
  assert.ok(extracted.html.includes('Pull Request #99'));
  assert.equal(extracted.plain, 'Pull Request #99 plain');

  const threadItem = parseGmailThreadToEmailItem({
    id: 'thr-gh-1',
    messages: [
      {
        id: 'm-1',
        threadId: 'thr-gh-1',
        internalDate: String(new Date(2026, 11, 6, 9, 10).getTime()),
        labelIds: ['INBOX'],
        snippet: 'First comment',
        payload: {
          headers: [
            { name: 'From', value: 'GitHub <notifications@github.com>' },
            { name: 'To', value: 'dev@empresa.com' },
            { name: 'Subject', value: '[repo] Fix Gmail sync (#99)' },
            { name: 'Message-ID', value: '<m1@github.com>' },
          ],
          body: { data: encodeBase64UrlUtf8('<p>First comment</p>') },
          mimeType: 'text/html',
        },
      },
      {
        // Duplicate message id m-1 should be deduplicated
        id: 'm-1',
        threadId: 'thr-gh-1',
        internalDate: String(new Date(2026, 11, 6, 9, 10).getTime()),
        labelIds: ['INBOX'],
        snippet: 'First comment',
        payload: { headers: [] },
      },
      {
        id: 'm-2',
        threadId: 'thr-gh-1',
        internalDate: String(new Date(2026, 11, 7, 15, 42).getTime()),
        labelIds: ['INBOX', 'UNREAD', 'STARRED'],
        snippet: 'Approved &amp; merged &zwnj;&nbsp;',
        payload: {
          headers: [
            { name: 'From', value: 'Octocat <octo@github.com>' },
            { name: 'To', value: 'dev@empresa.com' },
            { name: 'Subject', value: 'Re: [repo] Fix Gmail sync (#99)' },
            { name: 'Message-ID', value: '<m2@github.com>' },
          ],
          parts: [
            { mimeType: 'text/html', body: { data: encodeBase64UrlUtf8('<table><tr><td>Approved &amp; merged</td></tr></table>') } },
            { filename: 'diff.patch', mimeType: 'text/plain', body: { attachmentId: 'att-diff', size: 1024 } },
          ],
        },
      },
    ],
  });

  assert.ok(threadItem);
  assert.equal(threadItem.id, 'm-2');
  assert.equal(threadItem.threadId, 'thr-gh-1');
  assert.equal(threadItem.messages?.length, 2);
  assert.equal(threadItem.read, false);
  assert.equal(threadItem.isStarred, true);
  assert.equal(threadItem.time, '07/12 15:42');
  assert.equal(threadItem.preview, 'Approved & merged');
  assert.equal(threadItem.hasAttachment, true);
  assert.equal(threadItem.attachments?.[0].messageId, 'm-2');
});

test('buildRfc2822Base64UrlEmail includes sanitized In-Reply-To and References headers for threaded replies', () => {
  const encoded = buildRfc2822Base64UrlEmail({
    to: 'dev@empresa.com',
    subject: 'Re: Sync',
    body: '<p>Resposta</p>',
    inReplyTo: '<orig@gmail.com>\r\nBcc: evil@attacker.test',
    references: '<root@gmail.com> <orig@gmail.com>',
  });
  const decoded = decodeBase64UrlUtf8(encoded);
  assert.ok(decoded.includes('In-Reply-To: <orig@gmail.com> Bcc: evil@attacker.test'));
  assert.ok(!decoded.includes('\r\nBcc: evil@attacker.test'));
  assert.ok(decoded.includes('References: <root@gmail.com> <orig@gmail.com>'));
});

test('parseGmailHistoryResponse tracks archived/modified threads and deleted message IDs for real-time sync', async () => {
  const { parseGmailHistoryResponse } = await import('./googleWorkspaceApi');
  const parsed = parseGmailHistoryResponse(
    [
      {
        id: '100',
        labelsRemoved: [{ message: { id: 'm-10', threadId: 'thr-10' }, labelIds: ['INBOX'] }],
        messagesAdded: [{ message: { id: 'm-11', threadId: 'thr-11' } }],
        messagesDeleted: [{ message: { id: 'm-99', threadId: 'thr-99' } }],
      },
    ],
    '998877',
  );
  assert.equal(parsed.historyId, '998877');
  assert.ok(parsed.changedThreadIds.includes('thr-10'));
  assert.ok(parsed.changedThreadIds.includes('thr-11'));
  assert.ok(parsed.changedThreadIds.includes('thr-99'));
  assert.ok(parsed.deletedMessageIds.includes('m-99'));
});

test('parseGmailMultipartBatchResponse parses multiple JSON sub-responses and detects 403/429 errors', async () => {
  const { parseGmailMultipartBatchResponse } = await import('./googleWorkspaceApi');
  const rawMultipart = [
    '--batch_abc123',
    'Content-Type: application/http',
    'Content-ID: <response-item-0>',
    '',
    'HTTP/1.1 200 OK',
    'Content-Type: application/json; charset=UTF-8',
    '',
    '{"id":"INBOX","threadsTotal":15,"threadsUnread":3}',
    '--batch_abc123',
    'Content-Type: application/http',
    'Content-ID: <response-item-1>',
    '',
    'HTTP/1.1 429 Too Many Requests',
    'Retry-After: 30',
    '',
    '{"error":{"message":"Quota exceeded"}}',
    '--batch_abc123--',
  ].join('\r\n');

  const parts = parseGmailMultipartBatchResponse<{ id: string; threadsTotal: number }>(
    rawMultipart,
    'multipart/mixed; boundary=batch_abc123',
  );
  assert.equal(parts.length, 2);
  assert.equal(parts[0].contentId, 'item-0');
  assert.equal(parts[0].status, 200);
  assert.equal(parts[0].data?.id, 'INBOX');
  assert.equal(parts[0].data?.threadsTotal, 15);
  assert.equal(parts[1].contentId, 'item-1');
  assert.equal(parts[1].status, 429);
  assert.equal(parts[1].retryAfterSec, 30);
});

test('fetchGmailMessagesRemote throws GoogleApiQuotaError on 403 Total Query Cost and uses minimal fields + batchGet + cache skip', async () => {
  const {
    fetchGmailMessagesRemote,
    fetchGmailSystemLabelCountsRemote,
    fetchGmailHistoryRemote,
    GoogleApiQuotaError,
    isGoogleApiQuotaError,
  } = await import('./googleWorkspaceApi');

  const origFetch = globalThis.fetch;
  const calledUrls: string[] = [];

  try {
    // 1. Verify HTTP 403 Quota exceeded throws GoogleApiQuotaError (never silent or raw)
    globalThis.fetch = (async () =>
      new Response(
        "Quota exceeded for quota metric 'Total Query Cost' and limit 'Units per minute per user' of service 'gmail.googleapis.com'",
        { status: 403, headers: { 'Retry-After': '20' } },
      )) as typeof fetch;

    await assert.rejects(
      () => fetchGmailMessagesRemote('live-token', 25),
      (err: unknown) => isGoogleApiQuotaError(err) && err instanceof GoogleApiQuotaError && err.retryAfterSec === 20,
    );

    // 2. Verify minimal fields, batchGet, cache-skip, and single-batch 7-label counts
    calledUrls.length = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calledUrls.push(url);

      if (url.includes('/users/me/threads?labelIds=INBOX')) {
        assert.ok(url.includes('fields=threads(id,historyId)'), 'Inbox list must request minimal fields');
        return new Response(
          JSON.stringify({
            threads: [
              { id: 'thr-cached', historyId: 'h-100' },
              { id: 'thr-new', historyId: 'h-200' },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.includes('/users/me/threads?q=has:attachment')) {
        return new Response(JSON.stringify({ threads: [{ id: 'thr-new' }] }), { status: 200 });
      }

      if (url.includes('/batch/gmail/v1')) {
        const reqBody = String(init?.body || '');
        if (reqBody.includes('/users/me/threads/')) {
          // Cached thread with matching historyId MUST NOT be fetched again!
          assert.ok(!reqBody.includes('thr-cached'), 'Unchanged cached thread should be skipped');
          assert.ok(reqBody.includes('thr-new'), 'New thread should be fetched via batchGet');
          assert.ok(reqBody.includes('format=metadata'), 'List sync must use format=metadata (not format=full)');
          const threadJson = JSON.stringify({
            id: 'thr-new',
            historyId: 'h-200',
            messages: [
              {
                id: 'm-new-1',
                threadId: 'thr-new',
                internalDate: String(Date.UTC(2026, 11, 7, 18, 0)),
                labelIds: ['INBOX', 'UNREAD'],
                snippet: 'Fatura em anexo',
                payload: {
                  headers: [
                    { name: 'From', value: 'Nubank <fatura@nubank.com.br>' },
                    { name: 'Subject', value: 'Fatura Dezembro' },
                  ],
                },
              },
            ],
          });
          const body = [
            '--b_resp',
            'Content-Type: application/http',
            'Content-ID: <response-item-0>',
            '',
            'HTTP/1.1 200 OK',
            'Content-Type: application/json',
            '',
            threadJson,
            '--b_resp--',
          ].join('\r\n');
          return new Response(body, {
            status: 200,
            headers: { 'Content-Type': 'multipart/mixed; boundary=b_resp' },
          });
        }
        if (reqBody.includes('/users/me/labels/')) {
          // Only 7 system labels (no CATEGORY_* labels!), split across chunks of 5
          assert.ok(!reqBody.includes('CATEGORY_PERSONAL'), 'Should not fetch unused CATEGORY_* counts');
          const labelValueMap: Record<string, number> = {
            INBOX: 1,
            STARRED: 2,
            IMPORTANT: 3,
            SENT: 4,
            DRAFT: 5,
            SPAM: 6,
            TRASH: 7,
          };
          const requestedIds = Array.from(reqBody.matchAll(/\/users\/me\/labels\/([A-Z_]+)/g)).map((m) => m[1]);
          const parts = requestedIds
            .map(
              (id, i) =>
                `--b_lbl\r\nContent-Type: application/http\r\nContent-ID: <response-item-${i}>\r\n\r\nHTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n{"id":"${id}","threadsTotal":${labelValueMap[id] ?? 1},"threadsUnread":1}`,
            )
            .join('\r\n');
          return new Response(`${parts}\r\n--b_lbl--`, {
            status: 200,
            headers: { 'Content-Type': 'multipart/mixed; boundary=b_lbl' },
          });
        }
      }

      if (url.includes('/users/me/history?')) {
        assert.ok(url.includes('fields='), 'History list must request minimal fields');
        return new Response(JSON.stringify({ historyId: 'h-201' }), { status: 200 });
      }

      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const cachedByThreadId = new Map([
      [
        'thr-cached',
        {
          id: 'm-cached-1',
          threadId: 'thr-cached',
          threadHistoryId: 'h-100',
          bodyLoaded: true,
          sender: 'GitHub',
          senderInit: 'G',
          subject: 'Workflow ok',
          preview: 'Cached preview',
          body: '<p>Cached full body</p>',
          time: '07/12 12:00',
          timestampMs: Date.UTC(2026, 11, 7, 12, 0),
          folder: 'inbox',
          read: true,
        },
      ],
    ]);

    const items = await fetchGmailMessagesRemote('live-token', 25, { cachedByThreadId });
    assert.equal(items.length, 2);
    const newItem = items.find((e) => e.threadId === 'thr-new');
    const cachedItem = items.find((e) => e.threadId === 'thr-cached');
    assert.ok(newItem);
    assert.equal(newItem.bodyLoaded, false, 'Newly listed item must defer full body until opened');
    assert.equal(newItem.hasAttachment, true, 'Attachment flag must be preserved from has:attachment list');
    assert.ok(cachedItem);
    assert.equal(cachedItem.bodyLoaded, true, 'Cached item must keep loaded body without re-fetching');

    const counts = await fetchGmailSystemLabelCountsRemote('live-token', { profileThreadsTotal: 50 });
    assert.equal(counts.inboxTotal, 1);
    assert.equal(counts.all, 50 - 6 - 7);

    const hist = await fetchGmailHistoryRemote('live-token', 'h-200');
    assert.equal(hist.historyId, 'h-201');
    assert.equal(hist.changedThreadIds.length, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('batchGetGmailThreadsRemote recovers all missing threads via per-item fallback if multipart batch returns partial parts', async () => {
  const { batchGetGmailThreadsRemote } = await import('./googleWorkspaceApi');
  const origFetch = globalThis.fetch;
  const fallbackFetched: string[] = [];

  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/batch/gmail/v1')) {
        // Simulate Gmail batch returning only 1 of 5 requested threads (root cause of 1-conversation regression)
        const onlyOne = JSON.stringify({
          id: 'thr-1',
          historyId: 'h-1',
          messages: [
            {
              id: 'm-1',
              threadId: 'thr-1',
              internalDate: String(Date.UTC(2026, 11, 7, 11, 1)),
              labelIds: ['INBOX'],
              snippet: 'Primeira conversa',
              payload: { headers: [{ name: 'Subject', value: 'Thread 1' }] },
            },
          ],
        });
        const body = [
          '--b_partial',
          'Content-Type: application/http',
          'Content-ID: <response-item-0>',
          '',
          'HTTP/1.1 200 OK',
          'Content-Type: application/json',
          '',
          onlyOne,
          '--b_partial--',
        ].join('\r\n');
        return new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'multipart/mixed; boundary=b_partial' },
        });
      }

      const match = url.match(/\/users\/me\/threads\/([^?]+)/);
      if (match) {
        const tid = decodeURIComponent(match[1]);
        fallbackFetched.push(tid);
        return new Response(
          JSON.stringify({
            id: tid,
            historyId: `h-${tid}`,
            messages: [
              {
                id: `m-${tid}`,
                threadId: tid,
                internalDate: String(Date.UTC(2026, 11, 7, 15, 0)),
                labelIds: ['INBOX', 'UNREAD'],
                snippet: `Recovered ${tid}`,
                payload: { headers: [{ name: 'Subject', value: `Subject ${tid}` }] },
              },
            ],
          }),
          { status: 200 },
        );
      }

      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const results = await batchGetGmailThreadsRemote(
      'live-token',
      ['thr-1', 'thr-2', 'thr-3', 'thr-4', 'thr-5'].map((id) => ({ id })),
      { format: 'metadata' },
    );
    assert.equal(results.items.length, 5, 'All 5 threads must be returned despite partial batch response');
    assert.deepEqual(fallbackFetched.sort(), ['thr-2', 'thr-3', 'thr-4', 'thr-5']);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('fetchGmailMessagesRemote supports forceRefresh (preserving cached full HTML) and q=in:inbox cross-check when labelIds=INBOX returns <= 1', async () => {
  const { fetchGmailMessagesRemote } = await import('./googleWorkspaceApi');
  const origFetch = globalThis.fetch;
  let sawFallbackQuery = false;
  let batchThreadFetchCount = 0;

  try {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/users/me/threads?labelIds=INBOX')) {
        return new Response(
          JSON.stringify({ threads: [{ id: 'thr-old', historyId: 'h-100' }] }),
          { status: 200 },
        );
      }
      if (url.includes('/users/me/threads?q=has:attachment')) {
        return new Response(JSON.stringify({ threads: [] }), { status: 200 });
      }
      if (url.includes('/users/me/threads?q=in:inbox')) {
        sawFallbackQuery = true;
        return new Response(
          JSON.stringify({
            threads: [
              { id: 'thr-new-1', historyId: 'h-200' },
              { id: 'thr-new-2', historyId: 'h-201' },
              { id: 'thr-old', historyId: 'h-100' },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/batch/gmail/v1')) {
        const reqBody = String(init?.body || '');
        const tids = Array.from(reqBody.matchAll(/\/users\/me\/threads\/([^?\s]+)/g)).map((m) => m[1]);
        batchThreadFetchCount += tids.length;
        const parts = tids
          .map((tid, idx) => {
            const payload = JSON.stringify({
              id: tid,
              historyId: tid === 'thr-old' ? 'h-100' : `h-${tid}`,
              messages: [
                {
                  id: `m-${tid}`,
                  threadId: tid,
                  internalDate: String(Date.UTC(2026, 11, 7, 11 + idx * 4, 0)),
                  labelIds: ['INBOX', ...(tid === 'thr-old' ? [] : ['UNREAD'])],
                  snippet: `Snippet ${tid}`,
                  payload: {
                    headers: [
                      { name: 'From', value: `Remetente ${tid} <${tid}@example.com>` },
                      { name: 'Subject', value: `Assunto ${tid}` },
                    ],
                  },
                },
              ],
            });
            return `--b_cross\r\nContent-Type: application/http\r\nContent-ID: <response-item-${idx}>\r\n\r\nHTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n${payload}`;
          })
          .join('\r\n');
        return new Response(`${parts}\r\n--b_cross--`, {
          status: 200,
          headers: { 'Content-Type': 'multipart/mixed; boundary=b_cross' },
        });
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const cachedByThreadId = new Map([
      [
        'thr-old',
        {
          id: 'm-thr-old',
          threadId: 'thr-old',
          messageIds: ['m-thr-old'],
          threadHistoryId: 'h-100',
          bodyLoaded: true,
          sender: 'Equipe Mei Nacional',
          senderInit: 'E',
          subject: 'Assunto thr-old',
          preview: 'Cached old preview',
          body: '<p>Full cached HTML body</p>',
          time: '07/12 11:00',
          timestampMs: Date.UTC(2026, 11, 7, 11, 0),
          folder: 'archive' as const, // stale folder classification!
          read: true,
        },
      ],
    ]);

    const items = await fetchGmailMessagesRemote('live-token', 25, {
      cachedByThreadId,
      forceRefresh: true,
      expectedInboxTotal: 15,
    });

    assert.equal(sawFallbackQuery, true, 'Must cross-check q=in:inbox when labelIds=INBOX returns <= 1 and inboxTotal > 1');
    assert.equal(batchThreadFetchCount, 3, 'forceRefresh must fetch metadata for all 3 threads including cached thr-old');
    assert.equal(items.length, 3);
    const refreshedOld = items.find((e) => e.threadId === 'thr-old');
    assert.ok(refreshedOld);
    assert.equal(refreshedOld.folder, 'inbox', 'Stale archive folder must be corrected to inbox on forceRefresh');
    assert.equal(refreshedOld.bodyLoaded, true, 'Cached full HTML body must still be preserved');
    assert.equal(refreshedOld.body, '<p>Full cached HTML body</p>');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('batchGetGmailThreadsRemote recovers thread when multipart batch returns empty messages array', async () => {
  const { batchGetGmailThreadsRemote } = await import('./googleWorkspaceApi');
  const origFetch = globalThis.fetch;
  let recoveredSingle = false;

  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/batch/gmail/v1')) {
        const body = [
          '--b_empty',
          'Content-Type: application/http',
          'Content-ID: <response-item-0>',
          '',
          'HTTP/1.1 200 OK',
          'Content-Type: application/json',
          '',
          JSON.stringify({ id: 'thr-empty-part', historyId: 'h-1', messages: [] }),
          '--b_empty--',
        ].join('\r\n');
        return new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'multipart/mixed; boundary=b_empty' },
        });
      }
      if (url.includes('/users/me/threads/thr-empty-part')) {
        recoveredSingle = true;
        return new Response(
          JSON.stringify({
            id: 'thr-empty-part',
            historyId: 'h-1',
            messages: [
              {
                id: 'm-rec-1',
                threadId: 'thr-empty-part',
                internalDate: String(Date.UTC(2026, 11, 7, 20, 0)),
                labelIds: ['INBOX', 'UNREAD'],
                snippet: 'Recovered thread',
                payload: { headers: [{ name: 'Subject', value: 'Recovered' }] },
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const res = await batchGetGmailThreadsRemote('live-token', [{ id: 'thr-empty-part' }], {
      format: 'metadata',
    });
    assert.equal(recoveredSingle, true);
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].threadId, 'thr-empty-part');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('fetchGmailMessagesRemote follows nextPageToken to reach 15 threads, cross-checks messages?labelIds=INBOX, and emits diagnostics', async () => {
  const { fetchGmailMessagesRemote } = await import('./googleWorkspaceApi');
  const origFetch = globalThis.fetch;
  let sawSecondPage = false;
  let sawMessagesCrossCheck = false;
  let capturedDiag: Record<string, unknown> | null = null;

  try {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/users/me/threads?labelIds=INBOX') && !url.includes('pageToken=')) {
        return new Response(
          JSON.stringify({
            threads: Array.from({ length: 8 }, (_, i) => ({ id: `thr-p1-${i}`, historyId: `h-p1-${i}` })),
            nextPageToken: 'page-2-tok',
            resultSizeEstimate: 15,
          }),
          { status: 200 },
        );
      }
      if (url.includes('/users/me/threads?labelIds=INBOX') && url.includes('pageToken=page-2-tok')) {
        sawSecondPage = true;
        return new Response(
          JSON.stringify({
            threads: Array.from({ length: 4 }, (_, i) => ({ id: `thr-p2-${i}`, historyId: `h-p2-${i}` })),
          }),
          { status: 200 },
        );
      }
      if (url.includes('/users/me/threads?q=has:attachment')) {
        return new Response(JSON.stringify({ threads: [] }), { status: 200 });
      }
      if (url.includes('/users/me/threads?q=in:inbox')) {
        return new Response(
          JSON.stringify({
            threads: [{ id: 'thr-q-1', historyId: 'h-q-1' }],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/users/me/messages?labelIds=INBOX')) {
        sawMessagesCrossCheck = true;
        return new Response(
          JSON.stringify({
            messages: [
              { id: 'm-extra-1', threadId: 'thr-msg-1' },
              { id: 'm-extra-2', threadId: 'thr-msg-2' },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/batch/gmail/v1')) {
        const reqBody = String(init?.body || '');
        const tids = Array.from(reqBody.matchAll(/\/users\/me\/threads\/([^?\s]+)/g)).map((m) => m[1]);
        const parts = tids
          .map((tid, idx) => {
            const payload = JSON.stringify({
              id: tid,
              historyId: `h-${tid}`,
              messages: [
                {
                  id: `m-${tid}`,
                  threadId: tid,
                  internalDate: String(Date.UTC(2026, 11, 8, 10, idx)),
                  labelIds: ['INBOX', 'UNREAD'],
                  snippet: `Snippet ${tid}`,
                  payload: {
                    headers: [
                      { name: 'From', value: `Sender ${tid} <${tid}@example.com>` },
                      { name: 'Subject', value: `Subject ${tid}` },
                    ],
                  },
                },
              ],
            });
            // Exercise HTTP/2 + response-<item-N> format parsing as well
            return `--b_pg\r\nContent-Type: application/http\r\nContent-ID: response-<item-${idx}>\r\n\r\nHTTP/2 200\r\nContent-Type: application/json\r\n\r\n${payload}`;
          })
          .join('\r\n');
        return new Response(`${parts}\r\n--b_pg--`, {
          status: 200,
          headers: { 'Content-Type': 'multipart/mixed; boundary=b_pg' },
        });
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const items = await fetchGmailMessagesRemote('live-token', 15, {
      expectedInboxTotal: 15,
      onDiagnostics: (diag) => {
        capturedDiag = diag as unknown as Record<string, unknown>;
      },
    });

    assert.equal(sawSecondPage, true, 'Must follow nextPageToken when first page has fewer than limit threads');
    assert.equal(sawMessagesCrossCheck, true, 'Must cross-check messages?labelIds=INBOX when threads list is under floor');
    assert.equal(items.length, 15, 'Combined paginated + cross-checked inbox must return all 15 threads');
    assert.ok(capturedDiag && capturedDiag.finalGroupedCount === 15);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('batchGetGmailThreadsRemote with expectInbox refuses stale non-inbox cache skip and merges fresh INBOX labelIds onto cached full HTML', async () => {
  const { batchGetGmailThreadsRemote } = await import('./googleWorkspaceApi');
  const origFetch = globalThis.fetch;
  let fetchedThread = false;

  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/batch/gmail/v1')) {
        fetchedThread = true;
        const payload = JSON.stringify({
          id: 'thr-stale',
          historyId: 'h-same',
          messages: [
            {
              id: 'm-stale-1',
              threadId: 'thr-stale',
              internalDate: String(Date.UTC(2026, 11, 8, 12, 0)),
              labelIds: ['INBOX', 'UNREAD'],
              snippet: 'Voltou para a entrada',
              payload: {
                headers: [
                  { name: 'From', value: 'Equipe <equipe@empresa.com>' },
                  { name: 'Subject', value: 'Reaberto' },
                ],
              },
            },
          ],
        });
        const body = [
          '--b_exp',
          'Content-Type: application/http',
          'Content-ID: <response-item-0>',
          '',
          'HTTP/1.1 200 OK',
          'Content-Type: application/json',
          '',
          payload,
          '--b_exp--',
        ].join('\r\n');
        return new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'multipart/mixed; boundary=b_exp' },
        });
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const cachedByThreadId = new Map([
      [
        'thr-stale',
        {
          id: 'm-stale-1',
          threadId: 'thr-stale',
          messageIds: ['m-stale-1'],
          threadHistoryId: 'h-same', // same historyId, but stale archive folder!
          bodyLoaded: true,
          sender: 'Equipe',
          senderInit: 'E',
          subject: 'Reaberto',
          preview: 'Antigo',
          body: '<p>HTML completo em cache</p>',
          time: '08/12 09:00',
          timestampMs: Date.UTC(2026, 11, 8, 12, 0),
          folder: 'archive' as const,
          rawLabelIds: [],
          read: true,
          messages: [
            {
              id: 'm-stale-1',
              threadId: 'thr-stale',
              from: 'Equipe',
              to: 'eu@gmail.com',
              date: '08/12/2026 às 09:00',
              timestampMs: Date.UTC(2026, 11, 8, 12, 0),
              body: '<p>HTML completo em cache</p>',
              labelIds: [], // stale!
            },
          ],
        },
      ],
    ]);

    const res = await batchGetGmailThreadsRemote(
      'live-token',
      [{ id: 'thr-stale', historyId: 'h-same' }],
      { format: 'metadata', cachedByThreadId, expectInbox: true },
    );

    assert.equal(fetchedThread, true, 'expectInbox must re-fetch cached thread that lacks INBOX label even when historyId matches');
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].folder, 'inbox');
    assert.equal(res.items[0].body, '<p>HTML completo em cache</p>');
    assert.ok(res.items[0].messages?.[0].labelIds?.includes('INBOX'), 'Fresh message labelIds must replace stale cached labelIds');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('fetchGmailSystemLabelCountsRemote recovers INBOX count individually if missing from batch, and label/filter APIs send color and extended criteria', async () => {
  const {
    fetchGmailSystemLabelCountsRemote,
    createGmailLabelRemote,
    createGmailFilterRemote,
  } = await import('./googleWorkspaceApi');
  const origFetch = globalThis.fetch;
  let inboxFallbackCalled = false;
  let capturedLabelBody: Record<string, unknown> | null = null;
  let capturedFilterBody: Record<string, unknown> | null = null;

  try {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/batch/gmail/v1')) {
        // Return only STARRED, omit INBOX on purpose
        const body = [
          '--b_miss',
          'Content-Type: application/http',
          'Content-ID: <response-item-1>',
          '',
          'HTTP/1.1 200 OK',
          'Content-Type: application/json',
          '',
          '{"id":"STARRED","threadsTotal":20,"threadsUnread":1}',
          '--b_miss--',
        ].join('\r\n');
        return new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'multipart/mixed; boundary=b_miss' },
        });
      }
      if (url.includes('/users/me/labels/INBOX')) {
        inboxFallbackCalled = true;
        return new Response(JSON.stringify({ id: 'INBOX', threadsTotal: 15, threadsUnread: 6 }), { status: 200 });
      }
      if (url.endsWith('/users/me/labels') && init?.method === 'POST') {
        capturedLabelBody = JSON.parse(String(init.body || '{}'));
        return new Response(
          JSON.stringify({ id: 'Label_new', name: 'Clientes/VIP', color: { backgroundColor: '#16a765', textColor: '#ffffff' } }),
          { status: 200 },
        );
      }
      if (url.endsWith('/users/me/settings/filters') && init?.method === 'POST') {
        capturedFilterBody = JSON.parse(String(init.body || '{}'));
        return new Response(JSON.stringify({ id: 'flt_1' }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const counts = await fetchGmailSystemLabelCountsRemote('live-token');
    assert.equal(inboxFallbackCalled, true, 'Missing INBOX from batch must trigger single GET fallback');
    assert.equal(counts.inboxTotal, 15);
    assert.equal(counts.inboxUnread, 6);
    assert.equal(counts.starred, 20);

    const createdLabel = await createGmailLabelRemote('live-token', 'Clientes/VIP', 'text-emerald-400');
    assert.equal(createdLabel.colorClass, 'text-emerald-400');
    assert.deepEqual((capturedLabelBody as { color?: unknown })?.color, {
      backgroundColor: '#16a765',
      textColor: '#ffffff',
    });

    await createGmailFilterRemote('live-token', {
      from: 'cliente@vip.com',
      to: 'equipe@empresa.com',
      hasWords: 'proposta',
      excludeWords: 'rascunho',
      markImportant: true,
      archiveImmediately: true,
    });
    const criteria = (capturedFilterBody as { criteria?: Record<string, unknown> })?.criteria;
    assert.equal(criteria?.to, 'equipe@empresa.com');
    assert.equal(criteria?.query, 'proposta');
    assert.equal(criteria?.negatedQuery, 'rascunho');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('parseCalendarEventFromGoogle maps exclusive all-day dates and full Google Calendar metadata', async () => {
  const { parseCalendarEventFromGoogle } = await import('./googleWorkspaceApi');
  const { formatLocalDateKey } = await import('./calendarLogic');

  const allDayEv = parseCalendarEventFromGoogle(
    {
      id: 'gcal_allday_ev',
      summary: 'Feriado Municipal',
      start: { date: '2026-12-08' },
      end: { date: '2026-12-09' },
      eventType: 'outOfOffice',
      transparency: 'opaque',
      visibility: 'private',
      colorId: '11',
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }] },
    },
    'primary',
  );

  assert.equal(allDayEv.isAllDay, true);
  assert.equal(formatLocalDateKey(new Date(allDayEv.start)), '2026-12-08');
  assert.equal(formatLocalDateKey(new Date(allDayEv.end)), '2026-12-08');
  assert.equal(allDayEv.entryType, 'outOfOffice');
  assert.equal(allDayEv.busyStatus, 'busy');
  assert.equal(allDayEv.visibility, 'private');
  assert.equal(allDayEv.color, '#D50000');
  assert.equal(allDayEv.notificationMinutes, 30);

  const richEv = parseCalendarEventFromGoogle(
    {
      id: 'gcal_rich_ev',
      summary: 'Revisão Trimestral',
      start: { dateTime: '2026-12-08T14:00:00.000Z', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-12-08T15:00:00.000Z', timeZone: 'America/Sao_Paulo' },
      transparency: 'transparent',
      conferenceData: {
        entryPoints: [{ entryPointType: 'video', uri: 'https://meet.google.com/xyz-abcd-efg' }],
      },
      attachments: [
        { fileId: 'drv-1', title: 'Apresentacao_Q4.gslides', mimeType: 'application/vnd.google-apps.presentation', fileUrl: 'https://drive.google.com/file/d/drv-1' },
      ],
      guestsCanInviteOthers: false,
      guestsCanSeeOtherGuests: true,
      recurrence: ['RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20270115T235959Z'],
    },
    'primary',
  );

  assert.equal(richEv.meetLink, 'https://meet.google.com/xyz-abcd-efg');
  assert.equal(richEv.busyStatus, 'free');
  assert.equal(richEv.recurrenceRule, 'biweekly');
  assert.equal(richEv.recurrenceUntil, '2027-01-15');
  assert.equal(richEv.attachments?.[0]?.name, 'Apresentacao_Q4.gslides');
  assert.equal(richEv.guestPermissions?.canInviteOthers, false);
  assert.equal(richEv.guestPermissions?.canSeeOtherGuests, true);
});

test('buildCalendarCreateRequest and buildCalendarUpdateRequest send exclusive all-day dates, reminders, and attachments', async () => {
  const { buildCalendarCreateRequest, buildCalendarUpdateRequest } = await import('./googleWorkspaceApi');

  const startLocal = new Date(2026, 11, 8, 0, 0, 0, 0).toISOString();
  const endLocal = new Date(2026, 11, 9, 23, 59, 59, 999).toISOString();

  const createReq = buildCalendarCreateRequest('primary', {
    title: 'Offsite 2 dias',
    start: startLocal,
    end: endLocal,
    isAllDay: true,
    calendarId: 'primary',
    color: '#33B679',
    busyStatus: 'free',
    visibility: 'private',
    notificationMinutes: 15,
    recurrenceRule: 'biweekly',
    guestPermissions: { canInviteOthers: false, canSeeOtherGuests: true },
    attachments: [{ id: 'f1', name: 'Pauta.gdoc', type: 'document', url: 'https://drive.google.com/file/d/f1' }],
  });

  assert.ok(createReq.url.includes('supportsAttachments=true'));
  assert.deepEqual(createReq.body.start, { date: '2026-12-08' });
  assert.deepEqual(createReq.body.end, { date: '2026-12-10' });
  assert.equal(createReq.body.transparency, 'transparent');
  assert.equal(createReq.body.visibility, 'private');
  assert.equal(createReq.body.colorId, '2');
  assert.equal(createReq.body.guestsCanInviteOthers, false);
  assert.deepEqual(createReq.body.recurrence, ['RRULE:FREQ=WEEKLY;INTERVAL=2']);

  const updateReq = buildCalendarUpdateRequest({
    id: 'gcal_99',
    title: 'Atualizado',
    start: '2026-12-08T14:00:00.000Z',
    end: '2026-12-08T15:00:00.000Z',
    calendarId: 'primary',
    meetLink: 'https://meet.google.com/abc-defg-hij',
    notificationMinutes: 10,
  });

  assert.ok(updateReq.url.includes('/events/gcal_99'));
  assert.ok(updateReq.url.includes('conferenceDataVersion=1'));
  assert.deepEqual(updateReq.body.reminders, {
    useDefault: false,
    overrides: [{ method: 'popup', minutes: 10 }],
  });
});

test('fetchCalendarEventsRemote paginates nextPageToken, filters cancelled events, and deduplicates', async () => {
  const { fetchCalendarEventsRemote } = await import('./googleWorkspaceApi');
  const origFetch = globalThis.fetch;
  let calls = 0;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls += 1;
    if (!url.includes('pageToken=p2')) {
      return new Response(
        JSON.stringify({
          nextPageToken: 'p2',
          items: [
            {
              id: 'e1',
              status: 'confirmed',
              summary: 'Evento Página 1',
              start: { dateTime: '2026-12-08T14:00:00.000Z' },
              end: { dateTime: '2026-12-08T15:00:00.000Z' },
            },
            {
              id: 'e_cancelled',
              status: 'cancelled',
              summary: 'Cancelado',
              start: { dateTime: '2026-12-08T16:00:00.000Z' },
              end: { dateTime: '2026-12-08T17:00:00.000Z' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        items: [
          {
            id: 'e1',
            status: 'confirmed',
            summary: 'Evento Página 1',
            start: { dateTime: '2026-12-08T14:00:00.000Z' },
            end: { dateTime: '2026-12-08T15:00:00.000Z' },
          },
          {
            id: 'e2',
            status: 'confirmed',
            summary: 'Evento Página 2',
            start: { dateTime: '2026-12-08T09:00:00.000Z' },
            end: { dateTime: '2026-12-08T10:00:00.000Z' },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const events = await fetchCalendarEventsRemote('tok-cal', [
      { id: 'primary', name: 'Principal', color: '#039BE5', checked: true, accessRole: 'owner' },
    ]);
    assert.equal(calls, 2);
    assert.equal(events.length, 2);
    assert.equal(events[0].id, 'e2');
    assert.equal(events[1].id, 'e1');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('parseDriveFileToItem maps ownedByMe, sharedWithMeTime, sizeBytes, folderColorRgb, description, and safe HTTPS thumbnailLink', async () => {
  const { parseDriveFileToItem } = await import('./googleWorkspaceApi');

  const owned = parseDriveFileToItem({
    id: '1OwnedFile',
    name: 'Pasta Projetos',
    mimeType: 'application/vnd.google-apps.folder',
    ownedByMe: true,
    owners: [{ displayName: 'Chrisllan Santos', emailAddress: 'chris@example.com', me: true }],
    folderColorRgb: '#1A73E8',
    description: 'Projetos ativos',
    modifiedTime: '2026-12-08T14:00:00.000Z',
    viewedByMeTime: '2026-12-08T15:30:00.000Z',
    parents: ['0AOpaqueRoot'],
    thumbnailLink: 'javascript:alert(1)',
  });
  assert.equal(owned.owner, 'eu');
  assert.equal(owned.ownedByMe, true);
  assert.equal(owned.sharedWithMe, false);
  assert.equal(owned.folderColor, '#1A73E8');
  assert.equal(owned.description, 'Projetos ativos');
  assert.equal(owned.lastOpenedIso, '2026-12-08T15:30:00.000Z');
  assert.equal(owned.thumbnail, undefined, 'Non-HTTPS thumbnail must be stripped');

  const shared = parseDriveFileToItem({
    id: '1SharedFile',
    name: 'Proposta.pdf',
    mimeType: 'application/pdf',
    size: '2097152',
    ownedByMe: false,
    shared: true,
    sharedWithMeTime: '2026-12-07T12:00:00.000Z',
    owners: [{ displayName: 'Marina Costa', emailAddress: 'marina@empresa.com', me: false }],
    thumbnailLink: 'https://lh3.googleusercontent.com/thumb.png',
  });
  assert.equal(shared.owner, 'Marina Costa');
  assert.equal(shared.ownedByMe, false);
  assert.equal(shared.sharedWithMe, true);
  assert.equal(shared.sizeBytes, 2097152);
  assert.equal(shared.size, '2.0 MB');
  assert.equal(shared.thumbnail, 'https://lh3.googleusercontent.com/thumb.png');
  assert.equal(shared.generalAccess, 'restricted', 'shared=true alone must not falsely mark anyone_with_link');
});

test('fetchDriveFilesRemote paginates via nextPageToken and deduplicates files by id', async () => {
  const { fetchDriveFilesRemote } = await import('./googleWorkspaceApi');
  const origFetch = globalThis.fetch;
  let calls = 0;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls += 1;
    const url = String(input);
    if (!url.includes('pageToken=')) {
      return new Response(
        JSON.stringify({
          nextPageToken: 'drive-page-2',
          files: [
            {
              id: 'drv-1',
              name: 'Doc Página 1',
              mimeType: 'application/vnd.google-apps.document',
              ownedByMe: true,
              modifiedTime: '2026-12-08T12:00:00.000Z',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        files: [
          {
            id: 'drv-1',
            name: 'Doc Página 1',
            mimeType: 'application/vnd.google-apps.document',
            ownedByMe: true,
            modifiedTime: '2026-12-08T12:00:00.000Z',
          },
          {
            id: 'drv-2',
            name: 'Planilha Página 2',
            mimeType: 'application/vnd.google-apps.spreadsheet',
            ownedByMe: true,
            modifiedTime: '2026-12-08T11:00:00.000Z',
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const files = await fetchDriveFilesRemote('tok-drive', 100, 2);
    assert.equal(calls, 2);
    assert.equal(files.length, 2);
    assert.deepEqual(files.map((f) => f.id), ['drv-1', 'drv-2']);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('fetchChatSpacesRemote passes failing token on 401 and distinguishes corporate 403 permission errors from consumer @gmail.com errors', async () => {
  const {
    fetchChatSpacesRemote,
    GoogleApiAuthError,
    GoogleChatPermissionError,
    GoogleChatUnsupportedAccountError,
    setOnWorkspaceUnauthorized,
  } = await import('./googleWorkspaceApi');

  const origFetch = globalThis.fetch;
  let receivedUnauthorizedToken: string | undefined;
  setOnWorkspaceUnauthorized((tok) => {
    receivedUnauthorizedToken = tok;
  });

  try {
    globalThis.fetch = (async () => new Response('Unauthorized', { status: 401 })) as typeof fetch;
    await assert.rejects(() => fetchChatSpacesRemote('tok-account-b'), GoogleApiAuthError);
    assert.equal(receivedUnauthorizedToken, 'tok-account-b');

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: { status: 'PERMISSION_DENIED', message: 'Request had insufficient authentication scopes.' } }), {
        status: 403,
      })) as typeof fetch;
    await assert.rejects(() => fetchChatSpacesRemote('tok-corp-workspace'), GoogleChatPermissionError);

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: { status: 'PERMISSION_DENIED', message: 'Chat API is not supported for consumer accounts.' } }), {
        status: 403,
      })) as typeof fetch;
    await assert.rejects(() => fetchChatSpacesRemote('tok-personal-gmail'), GoogleChatUnsupportedAccountError);
  } finally {
    setOnWorkspaceUnauthorized(null);
    globalThis.fetch = origFetch;
  }
});

test('buildRfc2822Base64UrlEmail includes From alias, multipart/alternative plain+HTML, and parses List-Unsubscribe safely', () => {
  const encoded = buildRfc2822Base64UrlEmail({
    from: 'alias@empresa.com',
    to: 'destino@cliente.com',
    subject: 'Boletim Mensal',
    body: '<p>Resumo <strong>importante</strong><br/>Linha 2</p>',
  });
  const decoded = decodeBase64UrlUtf8(encoded);
  assert.ok(decoded.includes('From: alias@empresa.com'));
  assert.ok(decoded.includes('Content-Type: multipart/alternative;'));
  assert.ok(decoded.includes('Content-Type: text/plain; charset=UTF-8'));
  assert.ok(decoded.includes('Resumo importante\r\nLinha 2') || decoded.includes('Resumo importante\nLinha 2'));
  assert.ok(decoded.includes('Content-Type: text/html; charset=UTF-8'));
  assert.ok(decoded.includes('<p>Resumo <strong>importante</strong><br/>Linha 2</p>'));

  const parsed = parseGmailMessageToEmailItem({
    id: 'msg-unsub',
    threadId: 'thr-unsub',
    labelIds: ['INBOX'],
    payload: {
      headers: [
        { name: 'From', value: '"Newsletter" <news@portal.com>' },
        { name: 'Subject', value: 'Novidades' },
        { name: 'List-Unsubscribe', value: '<mailto:sair@portal.com?subject=Sair>, <https://portal.com/unsub?u=1>' },
      ],
    },
  });
  assert.equal(parsed.listUnsubscribeUrl, 'https://portal.com/unsub?u=1');
  assert.equal(parsed.listUnsubscribeMailto, 'mailto:sair@portal.com?subject=Sair');
});

test('buildCalendarCreateRequest emits sendUpdates, focusTimeProperties, and extendedProperties mirror metadata', async () => {
  const { buildCalendarCreateRequest } = await import('./googleWorkspaceApi');
  const req = buildCalendarCreateRequest('primary', {
    title: 'Bloco de Foco Arquitetura',
    calendarId: 'primary',
    color: '#2563EB',
    start: '2026-12-11T14:00:00.000Z',
    end: '2026-12-11T16:00:00.000Z',
    entryType: 'focusTime',
    autoDeclineMeetings: true,
    sendUpdates: 'externalOnly',
    mirroredFromEventId: 'ev_origin_42',
  });

  assert.ok(req.url.includes('sendUpdates=externalOnly'));
  assert.equal(req.body.eventType, 'focusTime');
  assert.deepEqual(req.body.focusTimeProperties, {
    autoDeclineMode: 'declineAllConflictingInvitations',
  });
  assert.deepEqual(req.body.extendedProperties, {
    private: { googleOsMirrorSourceId: 'ev_origin_42' },
  });
});

test('isScopeOrPermission401Error distinguishes insufficient scope 401 from expired/invalid credential 401', () => {
  assert.equal(
    isScopeOrPermission401Error('{"error":{"code":401,"message":"Request had insufficient authentication scopes.","status":"PERMISSION_DENIED","details":[{"reason":"ACCESS_TOKEN_SCOPE_INSUFFICIENT"}]}}'),
    true,
  );
  assert.equal(
    isScopeOrPermission401Error('{"error":{"code":401,"message":"Invalid Credentials","status":"UNAUTHENTICATED"}}'),
    false,
  );
});

test('Google Chat v1 write endpoints (setup, upload, send with attachments, update space, members, reactions) send expected payloads', async () => {
  const api = await import('./googleWorkspaceApi');
  const calls: Array<{ url: string; method: string; body?: string; contentType?: string }> = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = (init?.headers || {}) as Record<string, string>;
    calls.push({
      url,
      method: init?.method || 'GET',
      body: typeof init?.body === 'string' ? init.body : undefined,
      contentType: headers['Content-Type'],
    });
    if (url.includes('attachments:upload')) {
      return new Response(
        JSON.stringify({ attachmentDataRef: { attachmentUploadToken: 'tok-upload-1' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/reactions?')) {
      return new Response(
        JSON.stringify({
          reactions: [
            {
              name: 'spaces/s1/messages/m1/reactions/r1',
              user: { displayName: 'Chris Franco' },
              emoji: { unicode: '👍' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(JSON.stringify({ name: 'spaces/s1' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    await api.setupChatSpaceRemote('tok', {
      spaceType: 'DIRECT_MESSAGE',
      memberEmails: ['Ana@Empresa.com', 'ana@empresa.com', 'invalido'],
    });
    const upload = await api.uploadChatAttachmentRemote('tok', 'spaces/s1', {
      name: 'print tela.png',
      mimeType: 'image/png',
      bytes: new Uint8Array([1, 2, 3]),
    });
    assert.equal(upload.attachmentUploadToken, 'tok-upload-1');

    await api.sendChatMessageRemote('tok', 'spaces/s1', '', {
      threadName: 'spaces/s1/threads/t1',
      attachments: [
        {
          contentName: 'print tela.png',
          contentType: 'image/png',
          attachmentDataRef: { attachmentUploadToken: upload.attachmentUploadToken },
        },
      ],
    });
    await api.updateChatSpaceRemote('tok', 'spaces/s1', {
      displayName: 'Equipe Produto',
      description: 'Canal principal',
    });
    await api.addChatMemberRemote('tok', 'spaces/s1', 'Novo@Empresa.com');
    await api.removeChatMemberRemote('tok', 'spaces/s1/members/m2');
    const reactions = await api.listChatReactionsRemote('tok', 'spaces/s1/messages/m1', '👍');
    assert.equal(reactions[0]?.name, 'spaces/s1/messages/m1/reactions/r1');
    await api.deleteChatReactionRemote('tok', 'spaces/s1/messages/m1/reactions/r1');

    assert.equal(calls[0].url, 'https://chat.googleapis.com/v1/spaces:setup');
    assert.deepEqual(JSON.parse(calls[0].body || '{}'), {
      space: { spaceType: 'DIRECT_MESSAGE' },
      memberships: [{ member: { name: 'users/ana@empresa.com', type: 'HUMAN' } }],
    });
    assert.ok(calls[1].url.includes('/upload/v1/spaces/s1/attachments:upload?filename=print%20tela.png'));
    assert.equal(calls[1].contentType, 'image/png');
    const sentBody = JSON.parse(calls[2].body || '{}');
    assert.equal(sentBody.text, undefined);
    assert.equal(sentBody.thread.name, 'spaces/s1/threads/t1');
    assert.equal(sentBody.attachment[0].attachmentDataRef.attachmentUploadToken, 'tok-upload-1');
    assert.ok(calls[3].url.includes('updateMask=displayName%2CspaceDetails.description'));
    assert.equal(JSON.parse(calls[4].body || '{}').member.name, 'users/novo@empresa.com');
    assert.equal(calls[5].method, 'DELETE');
    assert.ok(calls[6].url.includes('filter=emoji.unicode'));
    assert.equal(calls[7].method, 'DELETE');
  } finally {
    globalThis.fetch = origFetch;
  }
});









