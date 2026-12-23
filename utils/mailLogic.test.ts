import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EmailItem,
  filterEmails,
  applyBatchEmailAction,
  parseGmailSearchTokens,
  getSmartRepliesForEmail,
  deduplicateAndGroupEmailsByThread,
  sortEmailsDescending,
  formatEmailDateTime,
  cleanEmailSnippet,
  extractReadableEmailText,
  sanitizeSidebarLabels,
  filterVisibleEmailLabels,
  labelsForAccount,
  computeFolderCounts,
  buildReplyAllRecipients,
  resolveReplyRecipients,
  detectLikelyPortuguese,
  parseEmlContent,
  emailBelongsToFolder,
} from './mailLogic';

const SAMPLE_EMAILS: EmailItem[] = [
  {
    id: '1',
    threadId: 'th-1',
    sender: 'Gabriel Silva',
    senderInit: 'G',
    senderEmail: 'gabriel@example.com',
    subject: 'Dashboard de métricas — revisão urgente',
    preview: 'Precisamos revisitar os KPIs antes da reunião...',
    time: '07/12 10:32',
    timestampMs: Date.UTC(2026, 11, 7, 13, 32),
    folder: 'inbox',
    category: 'primary',
    read: false,
    isStarred: true,
    isImportant: true,
    hasAttachment: true,
    labels: ['label_project'],
  },
  {
    id: '2',
    threadId: 'th-2',
    sender: 'Ana Lima',
    senderInit: 'A',
    senderEmail: 'ana@example.com',
    subject: 'Convite para revisão de design',
    preview: 'Compartilhei o novo protótipo do Figma...',
    time: '07/12 09:15',
    timestampMs: Date.UTC(2026, 11, 7, 12, 15),
    folder: 'inbox',
    category: 'social',
    read: true,
    isStarred: false,
    isImportant: true,
    hasAttachment: false,
    labels: [],
  },
  {
    id: '3',
    threadId: 'th-3',
    sender: 'Ofertas Cloud',
    senderInit: 'O',
    senderEmail: 'promo@cloud.io',
    subject: 'Desconto de 40% no plano anual',
    preview: 'Aproveite créditos extras para sua equipe...',
    time: '06/12 18:00',
    timestampMs: Date.UTC(2026, 11, 6, 21, 0),
    folder: 'inbox',
    category: 'promotions',
    read: false,
    isStarred: false,
    isImportant: false,
    hasAttachment: false,
    labels: ['label_finance'],
  },
  {
    id: '4',
    threadId: 'th-4',
    sender: 'Rascunho',
    senderInit: 'R',
    subject: 'Proposta Q3',
    preview: 'Resumo executivo...',
    time: '06/12 10:00',
    timestampMs: Date.UTC(2026, 11, 6, 13, 0),
    folder: 'drafts',
    read: true,
  },
];

test('filterEmails filters by folder, category, and custom labels accurately', () => {
  const primaryOnly = filterEmails(SAMPLE_EMAILS, { folder: 'inbox', category: 'primary' });
  assert.equal(primaryOnly.length, 1);
  assert.equal(primaryOnly[0].id, '1');

  const socialOnly = filterEmails(SAMPLE_EMAILS, { folder: 'inbox', category: 'social' });
  assert.equal(socialOnly.length, 1);
  assert.equal(socialOnly[0].id, '2');

  const starred = filterEmails(SAMPLE_EMAILS, { folder: 'starred' });
  assert.equal(starred.length, 1);
  assert.equal(starred[0].id, '1');

  const drafts = filterEmails(SAMPLE_EMAILS, { folder: 'drafts' });
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].id, '4');

  const projectLabel = filterEmails(SAMPLE_EMAILS, { folder: 'label_project' });
  assert.equal(projectLabel.length, 1);
  assert.equal(projectLabel[0].id, '1');
});

test('parseGmailSearchTokens and filterEmails support Gmail search operators including has:attachment across folders', () => {
  const parsed = parseGmailSearchTokens('from:gabriel has:attachment is:unread kpis');
  assert.equal(parsed.from, 'gabriel');
  assert.equal(parsed.hasAttachment, true);
  assert.equal(parsed.isUnread, true);
  assert.deepEqual(parsed.freeText, ['kpis']);

  const matched = filterEmails(SAMPLE_EMAILS, {
    folder: 'inbox',
    searchQuery: 'from:gabriel has:attachment is:unread kpis',
  });
  assert.equal(matched.length, 1);
  assert.equal(matched[0].id, '1');

  const archivedWithAttachment: EmailItem = {
    id: '5',
    threadId: 'th-5',
    sender: 'Financeiro',
    senderInit: 'F',
    subject: 'Nota Fiscal Dezembro',
    preview: 'NF-e anexada',
    time: '05/12 15:20',
    timestampMs: Date.UTC(2026, 11, 5, 18, 20),
    folder: 'archive',
    read: true,
    hasAttachment: true,
    attachments: [{ id: 'a1', name: 'nfe.pdf', mimeType: 'application/pdf', size: '120 KB' }],
  };
  const withArchived = filterEmails([...SAMPLE_EMAILS, archivedWithAttachment], {
    folder: 'inbox',
    searchQuery: 'has:attachment',
  });
  assert.equal(withArchived.length, 2);
  assert.deepEqual(withArchived.map((e) => e.id), ['1', '5']);
});

test('applyBatchEmailAction handles archive, snooze, labels, star, and trash', () => {
  const snoozed = applyBatchEmailAction(SAMPLE_EMAILS, ['1'], 'snooze', {
    snoozedUntil: 'Amanhã, 08:00',
  });
  const item1 = snoozed.find((e) => e.id === '1')!;
  assert.equal(item1.folder, 'snoozed');
  assert.equal(item1.snoozedUntil, 'Amanhã, 08:00');

  const labeled = applyBatchEmailAction(snoozed, ['2'], 'add_label', {
    labelId: 'label_project',
  });
  assert.ok(labeled.find((e) => e.id === '2')!.labels?.includes('label_project'));

  const trashed = applyBatchEmailAction(labeled, ['3'], 'trash');
  assert.equal(trashed.find((e) => e.id === '3')!.folder, 'trash');

  const deleted = applyBatchEmailAction(trashed, ['3'], 'delete_forever');
  assert.equal(deleted.find((e) => e.id === '3'), undefined);
});

test('getSmartRepliesForEmail returns context-aware replies', () => {
  const replies = getSmartRepliesForEmail(SAMPLE_EMAILS[0]);
  assert.equal(replies.length, 3);
  assert.ok(replies[0].includes('KPIs'));
});

test('pinning sorts emails to top and muting hides from default inbox unless searched', () => {
  const pinned = applyBatchEmailAction(SAMPLE_EMAILS, ['3'], 'pin');
  const inboxList = filterEmails(pinned, { folder: 'inbox', category: 'all' });
  assert.equal(inboxList[0].id, '3');

  const muted = applyBatchEmailAction(pinned, ['1'], 'mute');
  const afterMute = filterEmails(muted, { folder: 'inbox', category: 'all' });
  assert.equal(afterMute.some((e) => e.id === '1'), false);

  const searchedMuted = filterEmails(muted, { folder: 'inbox', searchQuery: 'is:muted' });
  assert.equal(searchedMuted.length, 1);
  assert.equal(searchedMuted[0].id, '1');
});

test('in:folder and in:anywhere operators override active folder cleanly', () => {
  const inDrafts = filterEmails(SAMPLE_EMAILS, { folder: 'inbox', searchQuery: 'in:drafts proposta' });
  assert.equal(inDrafts.length, 1);
  assert.equal(inDrafts[0].id, '4');

  const trashedList = applyBatchEmailAction(SAMPLE_EMAILS, ['3'], 'trash');
  const inAnywhere = filterEmails(trashedList, { folder: 'inbox', searchQuery: 'in:anywhere desconto' });
  assert.equal(inAnywhere.length, 1);
  assert.equal(inAnywhere[0].id, '3');
});

test('deduplicateAndGroupEmailsByThread merges duplicates by message ID and threadId and sorts descending', () => {
  const raw: EmailItem[] = [
    {
      id: 'msg-old',
      threadId: 'thr-same',
      sender: 'Maria',
      senderInit: 'M',
      subject: 'Contrato',
      preview: 'Primeira mensagem',
      body: '<p>Primeira mensagem</p>',
      time: '01/12 09:00',
      timestampMs: Date.UTC(2026, 11, 1, 12, 0),
      folder: 'inbox',
      read: true,
    },
    {
      id: 'msg-new',
      threadId: 'thr-same',
      sender: 'Carlos',
      senderInit: 'C',
      subject: 'Re: Contrato',
      preview: 'Segunda mensagem',
      body: '<p>Segunda mensagem</p>',
      time: '07/12 11:45',
      timestampMs: Date.UTC(2026, 11, 7, 14, 45),
      folder: 'inbox',
      read: false,
      isStarred: true,
    },
    {
      // Exact duplicate of msg-new
      id: 'msg-new',
      threadId: 'thr-same',
      sender: 'Carlos',
      senderInit: 'C',
      subject: 'Re: Contrato',
      preview: 'Segunda mensagem',
      body: '<p>Segunda mensagem</p>',
      time: '07/12 11:45',
      timestampMs: Date.UTC(2026, 11, 7, 14, 45),
      folder: 'inbox',
      read: false,
    },
    {
      id: 'msg-mid',
      threadId: 'thr-other',
      sender: 'GitHub',
      senderInit: 'G',
      subject: 'PR #42 merged',
      preview: 'Merged cleanly',
      time: '05/12 16:30',
      timestampMs: Date.UTC(2026, 11, 5, 19, 30),
      folder: 'inbox',
      read: true,
    },
  ];

  const grouped = deduplicateAndGroupEmailsByThread(raw);
  assert.equal(grouped.length, 2);
  // Newest first
  assert.equal(grouped[0].threadId, 'thr-same');
  assert.equal(grouped[0].id, 'msg-new');
  assert.equal(grouped[0].messages?.length, 2);
  assert.equal(grouped[0].read, false);
  assert.equal(grouped[0].isStarred, true);
  assert.equal(grouped[1].threadId, 'thr-other');

  const sorted = sortEmailsDescending([...grouped].reverse());
  assert.equal(sorted[0].threadId, 'thr-same');
});

test('formatEmailDateTime always outputs both date and time (dd/mm HH:mm)', () => {
  const ts = new Date(2026, 11, 7, 14, 5).getTime();
  assert.equal(formatEmailDateTime(ts), '07/12 14:05');
});

test('cleanEmailSnippet fixes Itaú HTML entities, invisible preheader spacers, and CSS leakage', () => {
  const itauRaw =
    'Fatura dispon&iacute;vel &#8212; R$&nbsp;1.240,50 &zwnj;&nbsp;&zwnj;&nbsp;\u200c\u200b\u034f\u00ad   Veja os detalhes';
  const cleaned = cleanEmailSnippet(itauRaw);
  assert.equal(cleaned, 'Fatura disponível — R$ 1.240,50 Veja os detalhes');

  const withStyleFallback = cleanEmailSnippet(
    '&zwnj;&nbsp;&zwnj;',
    '<html><head><style>.itau-table { width: 100%; }</style></head><body><p>Sua fatura Ita&uacute; vence em 10/12.</p></body></html>'
  );
  assert.ok(withStyleFallback.includes('Sua fatura Itaú vence em 10/12.'));
  assert.ok(!withStyleFallback.includes('.itau-table'));

  const readable = extractReadableEmailText(
    '<style>body { color: red; }</style><div>Olá <strong>cliente</strong></div>'
  );
  assert.equal(readable, 'Olá cliente');
});

test('sanitizeSidebarLabels and filterVisibleEmailLabels remove internal/IMAP/weird labels while keeping real user labels', () => {
  const rawLabels = [
    { id: 'INBOX', name: 'INBOX', colorClass: 'bg-blue-500', type: 'system' as const },
    { id: 'Label_1', name: '[Imap]/Trash', colorClass: 'bg-gray-500', type: 'user' as const },
    { id: 'Label_2', name: '[Gmail]/All Mail', colorClass: 'bg-gray-500', type: 'user' as const },
    { id: 'Label_3', name: 'Notes', colorClass: 'bg-gray-500', type: 'user' as const },
    { id: 'Label_4', name: 'Oculto', colorClass: 'bg-gray-500', type: 'user' as const, labelListVisibility: 'labelHide' },
    { id: 'Label_5', name: 'Financeiro', colorClass: 'bg-emerald-500', type: 'user' as const },
    { id: 'Label_6', name: 'Financeiro', colorClass: 'bg-emerald-500', type: 'user' as const }, // duplicate name
    { id: 'Label_7', name: 'Projetos', colorClass: 'bg-blue-500', type: 'user' as const },
  ];

  const clean = sanitizeSidebarLabels(rawLabels);
  assert.deepEqual(clean.map((l) => l.name), ['Financeiro', 'Projetos']);

  const badges = filterVisibleEmailLabels(['Label_1', 'Label_5', 'INBOX'], clean);
  assert.equal(badges.length, 1);
  assert.equal(badges[0].name, 'Financeiro');
});

test('computeFolderCounts prefers accurate remote Gmail counts and stays consistent locally', () => {
  const localCounts = computeFolderCounts(SAMPLE_EMAILS, null);
  assert.equal(localCounts.inboxUnread, 2);
  assert.equal(localCounts.starred, 1);
  assert.equal(localCounts.important, 2);
  assert.equal(localCounts.drafts, 1);
  assert.equal(localCounts.all, 4);

  const remoteCounts = computeFolderCounts(SAMPLE_EMAILS, {
    inboxUnread: 14,
    inboxTotal: 120,
    starred: 9,
    important: 33,
    sent: 84,
    drafts: 3,
    spam: 2,
    trash: 11,
    all: 540,
  });
  assert.equal(remoteCounts.inboxUnread, 14);
  assert.equal(remoteCounts.sent, 84);
  assert.equal(remoteCounts.spam, 2);
  assert.equal(remoteCounts.trash, 11);
  assert.equal(remoteCounts.all, 540);
});

test('buildReplyAllRecipients excludes current user and deduplicates Cc, and detectLikelyPortuguese distinguishes PT vs EN', () => {
  const recipients = buildReplyAllRecipients({
    senderEmail: 'alice@empresa.com',
    to: 'eu@gmail.com, bob@empresa.com',
    cc: 'carol@empresa.com, alice@empresa.com, eu@gmail.com',
    selfEmail: 'eu@gmail.com',
  });
  assert.equal(recipients.to, 'alice@empresa.com');
  assert.equal(recipients.cc, 'bob@empresa.com, carol@empresa.com');

  assert.equal(detectLikelyPortuguese('Olá, precisamos confirmar a reunião para amanhã de manhã.'), true);
  assert.equal(detectLikelyPortuguese('Hi team, please review the pull request and merge it today.'), false);
});

test('legacy cached emails without timestampMs sort descending (Keeta 23:04 above 21:10), show dd/mm HH:mm, and never show sync time in tooltip', async () => {
  const { parseEmailDateTimeString, formatEmailFullDateTime, resolveEmailTimestampMs } = await import('./mailLogic');
  // Reference clock: 07/12/2026 at 16:12 local time
  const refNow = new Date(2026, 11, 7, 16, 12, 0).getTime();

  const legacyInbox: EmailItem[] = [
    {
      id: 'e-0311',
      sender: 'Nubank',
      senderInit: 'N',
      subject: 'Fatura disponível',
      preview: 'Sua fatura chegou',
      time: '03:11',
      folder: 'inbox',
      category: 'primary',
      read: true,
    },
    {
      id: 'e-2110',
      sender: 'GitHub',
      senderInit: 'G',
      subject: 'Dependabot alert',
      preview: 'Security update',
      time: '21:10',
      folder: 'inbox',
      category: 'primary',
      read: false,
    },
    {
      id: 'e-2304',
      sender: 'Keeta',
      senderInit: 'K',
      subject: 'Seu pedido chegou. Bom apetite!',
      preview: 'Aproveite sua refeição',
      time: '23:04',
      folder: 'inbox',
      category: 'primary',
      read: false,
    },
  ];

  const grouped = deduplicateAndGroupEmailsByThread(legacyInbox, refNow);
  // At 16:12 on 07/12: 03:11 is today (07/12 03:11), 23:04 is yesterday (06/12 23:04), 21:10 is yesterday (06/12 21:10)
  assert.deepEqual(
    grouped.map((e) => e.id),
    ['e-0311', 'e-2304', 'e-2110'],
  );
  // Every email has BOTH date and time (dd/mm HH:mm)
  assert.equal(grouped[0].time, '07/12 03:11');
  assert.equal(grouped[1].time, '06/12 23:04');
  assert.equal(grouped[2].time, '06/12 21:10');

  // Tooltips must reflect each email's own timestamp — never identical sync clock time (16:12)
  const t0 = formatEmailFullDateTime(resolveEmailTimestampMs(grouped[0], refNow));
  const t1 = formatEmailFullDateTime(resolveEmailTimestampMs(grouped[1], refNow));
  assert.equal(t0, '07/12/2026 às 03:11');
  assert.equal(t1, '06/12/2026 às 23:04');
  assert.notEqual(t0, t1);
  // Missing timestamp returns fallback, NEVER Date.now()
  assert.equal(formatEmailFullDateTime(undefined, ''), '');
  assert.equal(parseEmailDateTimeString('05/12 14:30', refNow), new Date(2026, 11, 5, 14, 30).getTime());
});

test('received e-mails with the same sender and subject stay apart unless they share a Message-ID', () => {
  const refNow = new Date(2026, 11, 7, 19, 0, 0).getTime();
  const runs: EmailItem[] = [
    {
      id: 'gh-run-1',
      threadId: 'thr-run-1',
      sender: 'Chrisllan02',
      senderInit: 'C',
      senderEmail: 'notifications@github.com',
      subject: '[Chrisllan02/Papo-Reto] Run failed: README widgets - main (90c9186)',
      preview: 'Workflow run #1 failed',
      body: '<p>Run #1</p>',
      time: '17:44',
      folder: 'inbox',
      category: 'updates',
      read: false,
    },
    {
      id: 'gh-run-2',
      threadId: 'thr-run-2',
      sender: 'Chrisllan02',
      senderInit: 'C',
      senderEmail: 'notifications@github.com',
      subject: '[Chrisllan02/Papo-Reto] Run failed: README widgets - main (90c9186)',
      preview: 'Workflow run #2 failed',
      body: '<p>Run #2</p>',
      time: '17:46',
      folder: 'inbox',
      category: 'updates',
      read: false,
    },
  ];

  assert.equal(deduplicateAndGroupEmailsByThread(runs, refNow).length, 2);

  const copies = runs.map((run) => ({ ...run, messageIdHeader: '<run@github.com>' }));
  const grouped = deduplicateAndGroupEmailsByThread(copies, refNow);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].messageCount, 2);
  assert.deepEqual(grouped[0].threadIds?.sort(), ['thr-run-1', 'thr-run-2']);
});

test('sanitizeSidebarLabels hides Problemas de Sincronização hierarchy, Scheduled, and triado without touching real labels', () => {
  const dirtyLabels = [
    { id: 'L1', name: 'Problemas de Sincronização', colorClass: 'bg-gray-500', type: 'user' as const },
    { id: 'L2', name: 'Problemas de Sincronização/Conflitos', colorClass: 'bg-gray-500', type: 'user' as const },
    { id: 'L3', name: 'Problemas de Sincronização/Falhas de Servidor', colorClass: 'bg-gray-500', type: 'user' as const },
    { id: 'L4', name: 'Problemas de Sincronização/Falhas Locais', colorClass: 'bg-gray-500', type: 'user' as const },
    { id: 'L5', name: 'Scheduled', colorClass: 'bg-gray-500', type: 'user' as const },
    { id: 'L6', name: 'triado', colorClass: 'bg-gray-500', type: 'user' as const },
    { id: 'L7', name: 'Sync Issues/Conflicts', colorClass: 'bg-gray-500', type: 'user' as const },
    { id: 'L8', name: 'Clientes', colorClass: 'bg-blue-500', type: 'user' as const },
  ];

  const clean = sanitizeSidebarLabels(dirtyLabels);
  assert.deepEqual(clean.map((l) => l.name), ['Clientes']);
});

test('computeGmailBackoffMs grows exponentially with cap and respects Retry-After', async () => {
  const { computeGmailBackoffMs, isQuotaOrRateLimitResponse, formatGmailSyncPauseLabel } = await import('./mailLogic');

  assert.equal(computeGmailBackoffMs(1), 15_000);
  assert.equal(computeGmailBackoffMs(2), 30_000);
  assert.equal(computeGmailBackoffMs(3), 60_000);
  assert.equal(computeGmailBackoffMs(4), 120_000);
  assert.equal(computeGmailBackoffMs(8), 120_000);
  assert.equal(computeGmailBackoffMs(1, 45), 45_000);
  assert.equal(computeGmailBackoffMs(1, 300), 120_000);

  assert.equal(
    isQuotaOrRateLimitResponse(
      403,
      "Quota exceeded for quota metric 'Total Query Cost' and limit 'Units per minute per user' of service 'gmail.googleapis.com'",
    ),
    true,
  );
  assert.equal(isQuotaOrRateLimitResponse(429, 'Too Many Requests'), true);
  assert.equal(isQuotaOrRateLimitResponse(403, 'Insufficient permissions'), false);

  const now = 1_700_000_000_000;
  assert.equal(
    formatGmailSyncPauseLabel(now + 14_200, now),
    'Sincronização pausada — tentando novamente em 15s',
  );
  assert.equal(formatGmailSyncPauseLabel(now - 1000, now), null);
  assert.equal(formatGmailSyncPauseLabel(null, now), null);
});

test('multi-account deduplication isolates identical threadIds across different Google accounts and filterEmails scopes by accountId', () => {
  const refNow = new Date(2026, 11, 7, 19, 0, 0).getTime();
  const multi: EmailItem[] = [
    {
      id: 'm-1',
      threadId: 'thr-shared-id',
      accountId: 'pessoal@gmail.com',
      accountEmail: 'pessoal@gmail.com',
      sender: 'Nubank',
      senderInit: 'N',
      subject: 'Fatura pessoal',
      preview: 'Conta pessoal',
      time: '07/12 18:00',
      timestampMs: Date.UTC(2026, 11, 7, 21, 0),
      folder: 'inbox',
      category: 'primary',
      read: false,
    },
    {
      id: 'm-1',
      threadId: 'thr-shared-id',
      accountId: 'trabalho@empresa.com',
      accountEmail: 'trabalho@empresa.com',
      sender: 'RH',
      senderInit: 'R',
      subject: 'Holerite trabalho',
      preview: 'Conta corporativa',
      time: '07/12 17:30',
      timestampMs: Date.UTC(2026, 11, 7, 20, 30),
      folder: 'inbox',
      category: 'primary',
      read: true,
    },
  ];

  const unified = deduplicateAndGroupEmailsByThread(multi, refNow);
  assert.equal(unified.length, 2, 'Two accounts with same threadId must remain distinct conversations');

  const allView = filterEmails(unified, { folder: 'inbox', accountId: 'all' });
  assert.equal(allView.length, 2);

  const personalOnly = filterEmails(unified, { folder: 'inbox', accountId: 'pessoal@gmail.com' });
  assert.equal(personalOnly.length, 1);
  assert.equal(personalOnly[0].subject, 'Fatura pessoal');

  const workOnly = filterEmails(unified, { folder: 'inbox', accountId: 'trabalho@empresa.com' });
  assert.equal(workOnly.length, 1);
  assert.equal(workOnly[0].subject, 'Holerite trabalho');

  const crossSearch = filterEmails(unified, { folder: 'inbox', accountId: 'all', searchQuery: 'holerite' });
  assert.equal(crossSearch.length, 1);
  assert.equal(crossSearch[0].accountEmail, 'trabalho@empresa.com');
});

test('parseEmlContent decodes RFC 2047 subjects, multipart HTML/text bodies, and attachments cleanly', async () => {
  const { parseEmlContent } = await import('./mailLogic');
  const eml = [
    'From: "Equipe Financeira" <financeiro@empresa.com.br>',
    'To: usuario@gmail.com',
    'Subject: =?UTF-8?B?UmVsYXTDs3JpbyBkZSBGZXZlcmVpcm8=?=',
    'Date: Mon, 07 Dec 2026 15:20:00 -0300',
    'Message-ID: <fin-2026@empresa.com.br>',
    'Content-Type: multipart/mixed; boundary="BOUND42"',
    '',
    '--BOUND42',
    'Content-Type: text/html; charset="UTF-8"',
    '',
    '<div><p>Segue o relat&oacute;rio mensal consolidado.</p></div>',
    '--BOUND42',
    'Content-Type: application/pdf; name="relatorio.pdf"',
    'Content-Disposition: attachment; filename="relatorio.pdf"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from('PDFDATA', 'utf8').toString('base64'),
    '--BOUND42--',
  ].join('\r\n');

  const parsed = parseEmlContent(eml, 'relatorio.eml');
  assert.equal(parsed.sender, 'Equipe Financeira');
  assert.equal(parsed.senderEmail, 'financeiro@empresa.com.br');
  assert.equal(parsed.subject, 'Relatório de Fevereiro');
  assert.equal(parsed.hasAttachment, true);
  assert.equal(parsed.attachments?.length, 1);
  assert.equal(parsed.attachments?.[0].name, 'relatorio.pdf');
  assert.ok(parsed.body?.includes('relat&oacute;rio mensal'));
  assert.equal(parsed.accountId, 'local');
  assert.equal(parsed.bodyLoaded, true);
});

test('createDemoMailBundle produces realistic descending inbox with unread items, attachments, and GitHub HTML table', async () => {
  const { createDemoMailBundle } = await import('./mailLogic');
  const bundle = createDemoMailBundle(new Date(2026, 11, 7, 18, 0, 0).getTime());
  assert.ok(bundle.emails.length >= 6);
  const inbox = bundle.emails.filter((e) => e.folder === 'inbox');
  assert.ok(inbox.length >= 4);
  assert.ok(inbox.some((e) => !e.read));
  assert.ok(inbox.some((e) => e.hasAttachment && (e.attachments?.length || 0) > 0));
  assert.ok(inbox.some((e) => (e.body || '').includes('<table')));
  assert.ok(inbox.every((e) => e.isDemo === true));
  for (let i = 1; i < inbox.length; i += 1) {
    assert.ok((inbox[i - 1].timestampMs || 0) >= (inbox[i].timestampMs || 0), 'Demo emails must be sorted descending');
  }
});

test('accountsStore assigns deterministic colors, formats short tags, and manages multi-account list', async () => {
  const { pickAccountColor, formatShortAccountTag, normalizeAccountId } = await import('./accountsStore');
  assert.equal(normalizeAccountId('  Alice@Gmail.COM '), 'alice@gmail.com');
  assert.equal(pickAccountColor('alice@gmail.com'), pickAccountColor('ALICE@GMAIL.COM'));
  assert.equal(formatShortAccountTag('chrisllan.santos@gmail.com'), 'chrisllan.sa…');
  assert.equal(formatShortAccountTag('alice@gmail.com'), 'alice');
  assert.equal(formatShortAccountTag('contato@empresa.com.br'), 'contato@empresa');
});

test('accountsStore supports multiple providers, filters by capability, and migrates legacy Google key', async () => {
  const {
    CONNECTED_ACCOUNTS_STORAGE_KEY,
    LEGACY_GOOGLE_ACCOUNTS_STORAGE_KEY,
    filterAccounts,
    loadStoredAccounts,
    saveStoredAccounts,
    upsertAccountRecord,
    removeAccountRecord,
  } = await import('./accountsStore');

  const backing = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => backing.get(k) ?? null,
    setItem: (k: string, v: string) => {
      backing.set(k, v);
    },
  };

  // 1. Transparent migration from legacy workspace_google_accounts_v1
  mockStorage.setItem(
    LEGACY_GOOGLE_ACCOUNTS_STORAGE_KEY,
    JSON.stringify([
      {
        id: 'pessoal@gmail.com',
        uid: 'uid_google_1',
        email: 'pessoal@gmail.com',
        name: 'Pessoal',
        color: '#2563EB',
        addedAt: 1700000000000,
      },
    ]),
  );

  const migrated = loadStoredAccounts(undefined, mockStorage);
  assert.equal(migrated.length, 1);
  assert.equal(migrated[0].id, 'pessoal@gmail.com');
  assert.equal(migrated[0].provider, 'google');
  assert.equal(migrated[0].externalId, 'uid_google_1');
  assert.ok(migrated[0].capabilities.includes('mail'));
  assert.ok(backing.has(CONNECTED_ACCOUNTS_STORAGE_KEY), 'Migration must populate unified storage key');

  // 2. Coexistence of Google + future non-Google providers (Anthropic, OpenAI)
  let next = upsertAccountRecord(migrated, {
    provider: 'anthropic',
    identifier: 'equipe-claude',
    email: 'dev@empresa.com',
    name: 'Claude Code Pro',
    capabilities: ['ai', 'billing'],
  });
  next = upsertAccountRecord(next, {
    provider: 'openai',
    identifier: 'org-openai',
    email: 'ops@empresa.com',
    name: 'OpenAI Plus',
    capabilities: ['ai', 'billing'],
  });
  saveStoredAccounts(next, mockStorage);

  const allLoaded = loadStoredAccounts(undefined, mockStorage);
  assert.equal(allLoaded.length, 3);

  const mailOnly = loadStoredAccounts({ capability: 'mail' }, mockStorage);
  assert.equal(mailOnly.length, 1);
  assert.equal(mailOnly[0].provider, 'google');

  const aiOnly = filterAccounts(allLoaded, { capability: 'ai' });
  assert.equal(aiOnly.length, 2);
  assert.deepEqual(
    aiOnly.map((a) => a.provider).sort(),
    ['anthropic', 'openai'],
  );

  // 3. Removing one provider account preserves all others
  const afterRemove = removeAccountRecord(allLoaded, 'anthropic:equipe-claude');
  assert.equal(afterRemove.length, 2);
  assert.ok(afterRemove.some((a) => a.id === 'pessoal@gmail.com'));
  assert.ok(afterRemove.some((a) => a.provider === 'openai'));
});

test('connectorRegistry registers pluggable service connectors and resolves status by provider', async () => {
  const {
    registerConnector,
    unregisterConnector,
    getConnector,
    listConnectors,
    resolveAccountStatus,
  } = await import('./connectorRegistry');

  const testProviderId = 'anthropic_test_plugin';
  registerConnector({
    id: testProviderId,
    label: 'Claude Code',
    shortLabel: 'Claude',
    capabilities: ['ai', 'billing'],
    async connect() {
      return { account: null };
    },
    disconnect() {},
    getAccountStatus(accountId) {
      return accountId === 'anthropic_test_plugin:org1' ? 'connected' : 'disconnected';
    },
  });

  try {
    assert.ok(getConnector(testProviderId));
    assert.ok(listConnectors('ai').some((c) => c.id === testProviderId));
    assert.ok(!listConnectors('mail').some((c) => c.id === testProviderId));

    assert.equal(
      resolveAccountStatus({ id: 'anthropic_test_plugin:org1', provider: testProviderId, status: 'disconnected' }),
      'connected',
    );
    assert.equal(
      resolveAccountStatus({ id: 'anthropic_test_plugin:org2', provider: testProviderId, status: 'connected' }),
      'disconnected',
    );
  } finally {
    unregisterConnector(testProviderId);
  }
});

test('EmailItem preserves provider across parseEmlContent and deduplicateAndGroupEmailsByThread', () => {
  const eml = [
    'From: Parceiro <parceiro@dominio.com>',
    'To: voce@empresa.com',
    'Subject: Contrato assinado',
    'Date: Mon, 07 Dec 2026 14:20:00 -0300',
    'Content-Type: text/plain; charset="utf-8"',
    '',
    'Segue o contrato confirmado.',
  ].join('\r\n');

  const parsed = parseEmlContent(eml, 'contrato.eml', {
    id: 'microsoft:voce@empresa.com',
    email: 'voce@empresa.com',
    provider: 'microsoft',
  });
  assert.equal(parsed.provider, 'microsoft');

  const grouped = deduplicateAndGroupEmailsByThread([parsed]);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].provider, 'microsoft');
});

test('mixed-label thread with 1 old trashed message and 1 active INBOX message stays in inbox while fully trashed thread stays in trash', () => {
  const mixedInboxThread: EmailItem = {
    id: 'm-new',
    threadId: 'thr-mixed',
    sender: 'GitHub',
    senderInit: 'G',
    senderEmail: 'notifications@github.com',
    subject: 'Run failed: main',
    preview: 'Latest build',
    body: '<p>Latest build</p>',
    time: '07/12 23:21',
    timestampMs: Date.UTC(2026, 11, 7, 23, 21),
    read: false,
    folder: 'inbox',
    category: 'updates',
    rawLabelIds: ['TRASH', 'INBOX', 'UNREAD', 'CATEGORY_UPDATES'],
    messages: [
      {
        id: 'm-old',
        threadId: 'thr-mixed',
        from: 'GitHub',
        fromEmail: 'notifications@github.com',
        to: 'user@gmail.com',
        date: '07/12/2026 às 10:00',
        timestampMs: Date.UTC(2026, 11, 7, 10, 0),
        body: '<p>Old deleted run</p>',
        labelIds: ['TRASH'],
      },
      {
        id: 'm-new',
        threadId: 'thr-mixed',
        from: 'GitHub',
        fromEmail: 'notifications@github.com',
        to: 'user@gmail.com',
        date: '07/12/2026 às 23:21',
        timestampMs: Date.UTC(2026, 11, 7, 23, 21),
        body: '<p>Latest build</p>',
        labelIds: ['INBOX', 'UNREAD', 'CATEGORY_UPDATES'],
      },
    ],
  };

  const fullyTrashedThread: EmailItem = {
    id: 'm-del',
    threadId: 'thr-del',
    sender: 'Promo',
    senderInit: 'P',
    subject: 'Deleted thread',
    preview: 'Deleted',
    body: '<p>Deleted</p>',
    time: '07/12 12:00',
    timestampMs: Date.UTC(2026, 11, 7, 12, 0),
    read: true,
    folder: 'trash',
    rawLabelIds: ['TRASH'],
    messages: [
      {
        id: 'm-del',
        threadId: 'thr-del',
        from: 'Promo',
        fromEmail: 'promo@example.com',
        to: 'user@gmail.com',
        date: '07/12/2026 às 12:00',
        timestampMs: Date.UTC(2026, 11, 7, 12, 0),
        body: '<p>Deleted</p>',
        labelIds: ['TRASH'],
      },
    ],
  };

  const grouped = deduplicateAndGroupEmailsByThread([mixedInboxThread, fullyTrashedThread]);
  const mixedOut = grouped.find((e) => e.threadId === 'thr-mixed');
  const trashedOut = grouped.find((e) => e.threadId === 'thr-del');
  assert.ok(mixedOut);
  assert.ok(trashedOut);
  assert.equal(mixedOut.folder, 'inbox');
  assert.equal(emailBelongsToFolder(mixedOut, 'inbox'), true);
  assert.equal(emailBelongsToFolder(mixedOut, 'trash'), false);
  assert.equal(trashedOut.folder, 'trash');
  assert.equal(emailBelongsToFolder(trashedOut, 'trash'), true);
  assert.equal(emailBelongsToFolder(trashedOut, 'inbox'), false);

  const inboxVisible = filterEmails(grouped, { folder: 'inbox', category: 'all' });
  assert.deepEqual(inboxVisible.map((e) => e.threadId), ['thr-mixed']);
});

test('mergeRemoteFolderCounts preserves existing valid counts when partial updates contain undefined', async () => {
  const { mergeRemoteFolderCounts } = await import('./mailLogic');
  const prev = {
    inboxUnread: 7,
    inboxTotal: 15,
    starred: 20,
    important: 811,
    sent: 671,
    drafts: 2,
    spam: 261,
    trash: 103,
    all: 14424,
  };
  const merged = mergeRemoteFolderCounts(prev, {
    inboxUnread: undefined,
    inboxTotal: undefined,
    starred: 21,
    all: 14425,
  });
  assert.equal(merged.inboxUnread, 7);
  assert.equal(merged.inboxTotal, 15);
  assert.equal(merged.starred, 21);
  assert.equal(merged.all, 14425);
  assert.equal(merged.sent, 671);
});

test('compactEmailsForLocalStorage trims old heavy HTML bodies and base64 attachments while keeping all 15+ thread metadata intact', async () => {
  const { compactEmailsForLocalStorage } = await import('./mailLogic');
  const heavyBody = `<p>${'X'.repeat(20_000)}</p>`;
  const base64Data = 'A'.repeat(30_000);
  const items: EmailItem[] = Array.from({ length: 18 }, (_, idx) => ({
    id: `m-${idx}`,
    threadId: `thr-${idx}`,
    sender: `Remetente ${idx}`,
    senderInit: 'R',
    subject: `Assunto ${idx}`,
    preview: `Preview ${idx}`,
    body: heavyBody,
    bodyLoaded: true,
    time: '07/12 12:00',
    timestampMs: Date.UTC(2026, 11, 7, 23 - idx, 0),
    folder: 'inbox',
    category: 'primary',
    read: idx % 2 === 0,
    hasAttachment: idx === 0 || idx === 15,
    attachments:
      idx === 0 || idx === 15
        ? [{ id: `att-${idx}`, name: `doc-${idx}.pdf`, mimeType: 'application/pdf', size: '30 KB', data: base64Data }]
        : undefined,
    messages: [
      {
        id: `m-${idx}`,
        threadId: `thr-${idx}`,
        from: `Remetente ${idx}`,
        to: 'eu@gmail.com',
        date: '07/12/2026 às 12:00',
        timestampMs: Date.UTC(2026, 11, 7, 23 - idx, 0),
        body: heavyBody,
        labelIds: ['INBOX'],
      },
    ],
  }));

  const compacted = compactEmailsForLocalStorage(items, { keepRecentBodies: 12 });
  assert.equal(compacted.length, 18, 'Compaction must never drop threads');
  // Recent thread keeps full body but drops giant base64 attachment payload
  assert.equal(compacted[0].bodyLoaded, true);
  assert.equal(compacted[0].attachments?.[0].name, 'doc-0.pdf');
  assert.equal(compacted[0].attachments?.[0].data, undefined);
  // Older thread (> 12) clears heavy body and marks bodyLoaded = false for on-demand re-hydration
  assert.equal(compacted[15].bodyLoaded, false);
  assert.equal(compacted[15].body, undefined);
  assert.equal(compacted[15].folder, 'inbox');
  assert.equal(compacted[15].subject, 'Assunto 15');
  assert.equal(compacted[15].hasAttachment, true);
  assert.equal(compacted[15].attachments?.[0].name, 'doc-15.pdf');
});

test('advanced Gmail search operators support after, before, filename, larger, smaller, cc, bcc, -exclude, and quoted phrases', async () => {
  const { buildRemoteGmailSearchQuery, parseSizeOperatorBytes } = await import('./mailLogic');
  assert.equal(parseSizeOperatorBytes('500KB'), 500 * 1024);
  assert.equal(parseSizeOperatorBytes('2M'), 2 * 1024 * 1024);

  const parsed = parseGmailSearchTokens(
    'after:2026/12/05 before:2026/12/08 filename:pdf larger:50KB smaller:5MB cc:ana@empresa.com -viagens "revisão urgente"',
  );
  assert.equal(parsed.after, '2026/12/05');
  assert.equal(parsed.before, '2026/12/08');
  assert.equal(parsed.filename, 'pdf');
  assert.equal(parsed.larger, '50kb');
  assert.equal(parsed.smaller, '5mb');
  assert.equal(parsed.cc, 'ana@empresa.com');
  assert.deepEqual(parsed.excludeText, ['viagens']);
  assert.deepEqual(parsed.freeText, ['revisão urgente']);

  const remoteQ = buildRemoteGmailSearchQuery('', {
    to: 'equipe@empresa.com',
    filename: 'orcamento.csv',
    hasWords: 'fatura',
    excludeWords: 'cancelado',
    after: '2026-12-01',
    before: '2026-12-08',
    larger: '100KB',
    smaller: '10MB',
  });
  assert.ok(remoteQ.includes('to:equipe@empresa.com'));
  assert.ok(remoteQ.includes('filename:orcamento.csv'));
  assert.ok(remoteQ.includes('after:2026/12/01'));
  assert.ok(remoteQ.includes('before:2026/12/08'));
  assert.ok(remoteQ.includes('-cancelado'));

  const emails: EmailItem[] = [
    {
      id: 'adv-1',
      threadId: 'thr-adv-1',
      sender: 'Gabriel',
      senderInit: 'G',
      senderEmail: 'gabriel@empresa.com',
      cc: 'ana@empresa.com',
      subject: 'Dashboard — revisão urgente',
      preview: 'Anexo de fatura consolidada',
      time: '07/12 10:30',
      timestampMs: new Date(2026, 11, 7, 10, 30).getTime(),
      folder: 'inbox',
      read: false,
      hasAttachment: true,
      attachments: [{ id: 'a1', name: 'fatura-dezembro.pdf', mimeType: 'application/pdf', size: '420 KB' }],
    },
    {
      id: 'adv-2',
      threadId: 'thr-adv-2',
      sender: 'Viagens Corp',
      senderInit: 'V',
      senderEmail: 'viagens@corp.com',
      cc: 'ana@empresa.com',
      subject: 'Revisão urgente de viagens',
      preview: 'Roteiro aéreo',
      time: '07/12 09:00',
      timestampMs: new Date(2026, 11, 7, 9, 0).getTime(),
      folder: 'inbox',
      read: true,
      hasAttachment: true,
      attachments: [{ id: 'a2', name: 'bilhete.pdf', mimeType: 'application/pdf', size: '420 KB' }],
    },
  ];

  const matched = filterEmails(emails, {
    folder: 'inbox',
    searchQuery: 'after:2026/12/05 before:2026/12/08 filename:pdf larger:100KB smaller:2MB cc:ana@empresa.com -viagens "revisão urgente"',
  });
  assert.deepEqual(matched.map((e) => e.id), ['adv-1']);
});

test('applyAutoFilterRules handles to/hasWords/excludeWords and cleanly archives by removing INBOX label', async () => {
  const { applyAutoFilterRules } = await import('./mailLogic');
  const incoming: EmailItem = {
    id: 'rule-1',
    threadId: 'thr-rule-1',
    sender: 'Banco Itaú',
    senderInit: 'B',
    senderEmail: 'fatura@itau.com.br',
    to: 'financeiro@empresa.com',
    subject: 'Fatura fechada Dezembro',
    preview: 'Confira o boleto anexo',
    time: '08/12 10:00',
    timestampMs: Date.UTC(2026, 11, 8, 13, 0),
    folder: 'inbox',
    read: false,
    rawLabelIds: ['INBOX', 'UNREAD'],
    labels: [],
  };

  const [result] = applyAutoFilterRules([incoming], {
    id: 'f-1',
    from: 'itau.com.br',
    to: 'financeiro@empresa.com',
    hasWords: 'boleto',
    excludeWords: 'cancelado',
    markImportant: true,
    markStarred: true,
    applyLabelId: 'label_finance',
    archiveImmediately: true,
  });

  assert.equal(result.folder, 'all');
  assert.equal(emailBelongsToFolder(result, 'inbox'), false);
  assert.equal(emailBelongsToFolder(result, 'all'), true);
  assert.equal(result.isImportant, true);
  assert.equal(result.isStarred, true);
  assert.ok(result.labels?.includes('label_finance'));
  assert.ok(!result.rawLabelIds?.includes('INBOX'));
  assert.ok(result.rawLabelIds?.includes('IMPORTANT'));
  assert.ok(result.rawLabelIds?.includes('STARRED'));
});

test('createDemoMailBundle delivers 15 descending inbox conversations with consistent category totals and nested labels', async () => {
  const { createDemoMailBundle } = await import('./mailLogic');
  const bundle = createDemoMailBundle(new Date(2026, 11, 8, 12, 0, 0).getTime());
  const inbox = filterEmails(bundle.emails, { folder: 'inbox', category: 'all' });
  const primary = filterEmails(bundle.emails, { folder: 'inbox', category: 'primary' });
  const promotions = filterEmails(bundle.emails, { folder: 'inbox', category: 'promotions' });
  const social = filterEmails(bundle.emails, { folder: 'inbox', category: 'social' });
  const updates = filterEmails(bundle.emails, { folder: 'inbox', category: 'updates' });

  assert.equal(inbox.length, 15, 'Default inbox demo must showcase 15 conversations');
  const uniqueAccounts = new Set(inbox.map((e) => e.accountEmail).filter(Boolean));
  assert.ok(uniqueAccounts.size >= 2, 'Default inbox demo should span multiple accounts for unified view');
  assert.equal(
    primary.length + promotions.length + social.length + updates.length,
    inbox.length,
    'Category totals must sum to inbox total',
  );
  assert.ok(bundle.labels.some((l) => l.name.includes('/')), 'Demo labels must include a nested label');
  for (let i = 1; i < inbox.length; i += 1) {
    assert.ok((inbox[i - 1].timestampMs || 0) >= (inbox[i].timestampMs || 0));
  }
});

test('filterEmails and applyAutoFilterRules ignore HTML tags/attributes/styles during text search and archive rules map to folder all', async () => {
  const { applyAutoFilterRules } = await import('./mailLogic');
  const htmlEmail: EmailItem = {
    id: 'html-1',
    threadId: 'thr-html-1',
    sender: 'Portal Bancário',
    senderInit: 'PB',
    senderEmail: 'avisos@banco.com.br',
    subject: 'Comprovante mensal',
    preview: 'Pagamento confirmado',
    body: '<html><head><style>.box { color: red; }</style></head><body><table style="color: blue;"><tr><td><a href="https://banco.com.br/recibo">Pagamento confirmado em 08/12</a></td></tr></table></body></html>',
    time: '08/12 11:00',
    timestampMs: Date.UTC(2026, 11, 8, 14, 0),
    folder: 'inbox',
    read: false,
    rawLabelIds: ['INBOX', 'UNREAD'],
  };

  // HTML tag/style/attribute tokens must NOT trigger false positives
  for (const noiseTerm of ['table', 'style', 'color', 'https']) {
    const noiseRes = filterEmails([htmlEmail], { folder: 'inbox', searchQuery: noiseTerm });
    assert.equal(noiseRes.length, 0, `Search for "${noiseTerm}" should not match HTML markup`);
  }

  // Real visible body text must still match
  const realMatch = filterEmails([htmlEmail], { folder: 'inbox', searchQuery: 'confirmado' });
  assert.equal(realMatch.length, 1);

  // applyAutoFilterRules must also ignore HTML markup and archive into folder 'all'
  const [noMatchRule] = applyAutoFilterRules([htmlEmail], {
    id: 'rule-noise',
    hasWords: 'table',
    archiveImmediately: true,
  });
  assert.equal(noMatchRule.folder, 'inbox');

  const [archivedRule] = applyAutoFilterRules([htmlEmail], {
    id: 'rule-real',
    hasWords: 'confirmado',
    archiveImmediately: true,
  });
  assert.equal(archivedRule.folder, 'all');
  assert.ok(!archivedRule.rawLabelIds?.includes('INBOX'));

  const replies = getSmartRepliesForEmail(SAMPLE_EMAILS[0]);
  assert.equal(replies.some((r) => r.includes('Gabriel')), false);
});

test('extractPlainTextFromHtml, parseListUnsubscribeHeader, formatSignatureBlockHtml, and swapComposerSignatureHtml work cleanly', async () => {
  const {
    extractPlainTextFromHtml,
    parseListUnsubscribeHeader,
    formatSignatureBlockHtml,
    swapComposerSignatureHtml,
  } = await import('./mailLogic');

  const plain = extractPlainTextFromHtml(
    '<style>.x{color:red}</style><p>Olá &amp; bem-vindo,<br/>Linha 2</p><div><ul><li>Item A</li><li>Item B</li></ul></div>',
  );
  assert.equal(plain.includes('<'), false);
  assert.match(plain, /Olá & bem-vindo,\nLinha 2/);
  assert.match(plain, /- Item A/);

  const parsedBoth = parseListUnsubscribeHeader(
    '<javascript:alert(1)>, <http://insecure.example/unsub>, <mailto:unsub@news.example?subject=Cancelar&extra=ignored>, <https://news.example/unsub?token=abc>',
  );
  assert.deepEqual(parsedBoth, {
    url: 'https://news.example/unsub?token=abc',
    mailto: 'mailto:unsub@news.example?subject=Cancelar',
  });
  assert.equal(parseListUnsubscribeHeader('<javascript:alert(1)>, <http://only-http.example>'), null);

  const sigHtml = formatSignatureBlockHtml('<div dir="ltr"><script>alert(1)</script><div>Chris</div></div>');
  assert.match(sigHtml, /data-gmail-signature="true"/);
  assert.match(sigHtml, /Chris/);
  assert.equal(sigHtml.includes('<script>'), false);

  const step1 = swapComposerSignatureHtml('<p>Corpo do e-mail</p>', 'Atenciosamente,\nConta 1');
  assert.match(step1, /Corpo do e-mail/);
  assert.match(step1, /Conta 1/);

  const step2 = swapComposerSignatureHtml(step1, '<div><div>Abraços,</div><div>Conta 2</div></div>');
  assert.equal(step2.includes('Conta 1'), false);
  assert.match(step2, /Conta 2/);
  assert.equal((step2.match(/data-gmail-signature="true"/g) || []).length, 1);

  const step3 = swapComposerSignatureHtml(step2, '');
  assert.equal(step3, '<p>Corpo do e-mail</p>');
});

test('resolveReplyRecipients does not reply to yourself when the last message is yours', () => {
  const selfEmails = ['eu@example.com', 'alias@example.com'];
  assert.deepEqual(
    resolveReplyRecipients({ senderEmail: 'Alias@example.com', to: 'Ana <ana@example.com>', cc: 'eu@example.com, bia@example.com', selfEmails }),
    { to: 'Ana <ana@example.com>', cc: '' },
  );
  assert.deepEqual(
    resolveReplyRecipients({ senderEmail: 'eu@example.com', to: 'ana@example.com', cc: 'alias@example.com, bia@example.com', selfEmails, replyAll: true }),
    { to: 'ana@example.com', cc: 'bia@example.com' },
  );
  assert.deepEqual(
    resolveReplyRecipients({ senderEmail: 'ana@example.com', to: 'alias@example.com, bia@example.com', selfEmails, replyAll: true }),
    { to: 'ana@example.com', cc: 'bia@example.com' },
  );
});

test('labels with the same id or name in different accounts never merge or cross', () => {
  const labels = sanitizeSidebarLabels([
    { id: 'Label_1', name: 'Clientes', colorClass: '', accountId: 'a@example.com' },
    { id: 'Label_1', name: 'Pessoal', colorClass: '', accountId: 'b@example.com' },
    { id: 'Label_2', name: 'Clientes', colorClass: '', accountId: 'b@example.com' },
  ]);
  assert.equal(labels.length, 3);
  assert.deepEqual(filterVisibleEmailLabels(['Label_1'], labels, 'a@example.com').map((l) => l.name), ['Clientes']);
  assert.deepEqual(filterVisibleEmailLabels(['Label_1'], labels, 'b@example.com').map((l) => l.name), ['Pessoal']);
  assert.deepEqual(labelsForAccount(labels, 'a@example.com').map((l) => l.id), ['Label_1']);
});
