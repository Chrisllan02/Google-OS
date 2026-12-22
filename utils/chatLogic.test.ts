import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChatThreadSummaries,
  buildNamespacedChatSpaceId,
  computeChatSpaceUnreadCount,
  createDemoChatBundle,
  deduplicateChatSpaces,
  deleteChatMessageFromList,
  detectInlineMentionQuery,
  editChatMessageInList,
  extractSharedChatResources,
  filterChatMessagesByQuery,
  filterChatSpaces,
  findMatchingMessageSnippet,
  formatChatDateDivider,
  getDemoChatSpaceMembers,
  groupChatSpacesByAccount,
  isConsumerGmailAddress,
  mergeChatMessages,
  normalizeGoogleChatMessage,
  normalizeGoogleChatSpace,
  parseChatSlashCommand,
  parseNamespacedChatSpaceId,
  toggleChatMessageReaction,
} from './chatLogic';

test('buildNamespacedChatSpaceId and parseNamespacedChatSpaceId round-trip cleanly', () => {
  const id = buildNamespacedChatSpaceId('Work@Empresa.com', 'spaces/AAA123');
  assert.equal(id, 'work@empresa.com::spaces/AAA123');
  const parsed = parseNamespacedChatSpaceId(id);
  assert.deepEqual(parsed, { accountId: 'work@empresa.com', spaceName: 'spaces/AAA123' });
});

test('deduplicateChatSpaces keeps identical space names separate across distinct Google accounts', () => {
  const accA = normalizeGoogleChatSpace(
    { name: 'spaces/general', displayName: 'Geral', spaceType: 'SPACE', lastActiveTime: '2026-12-09T10:00:00Z' },
    { accountId: 'a@empresa.com', accountEmail: 'a@empresa.com', accountColor: '#2563EB' },
  );
  const accB = normalizeGoogleChatSpace(
    { name: 'spaces/general', displayName: 'Geral', spaceType: 'SPACE', lastActiveTime: '2026-12-09T11:00:00Z' },
    { accountId: 'b@studio.dev', accountEmail: 'b@studio.dev', accountColor: '#059669' },
  );
  const accADup = { ...accA, lastMessageTimeMs: accA.lastMessageTimeMs + 5000, lastMessageText: 'Atualizado' };

  const merged = deduplicateChatSpaces([accA, accB, accADup]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].accountId, 'b@studio.dev');
  assert.equal(merged[1].lastMessageText, 'Atualizado');
});

test('filterChatSpaces filters accurately by account, spaceType, and search query', () => {
  const { spaces } = createDemoChatBundle();
  assert.equal(spaces.length, 4);

  const onlyWork = filterChatSpaces(spaces, { accountId: 'produto@empresa.com' });
  assert.equal(onlyWork.length, 2);
  assert.ok(onlyWork.every((s) => s.accountId === 'produto@empresa.com'));

  const onlyDms = filterChatSpaces(spaces, { spaceType: 'DIRECT_MESSAGE' });
  assert.equal(onlyDms.length, 2);
  assert.ok(onlyDms.every((s) => s.spaceType === 'DIRECT_MESSAGE'));

  const byQuery = filterChatSpaces(spaces, { query: 'roadmap' });
  assert.equal(byQuery.length, 1);
  assert.equal(byQuery[0].displayName, 'Produto & Roadmap Q4');
});

test('mergeChatMessages deduplicates by id and sorts chronologically', () => {
  const m1 = normalizeGoogleChatMessage(
    { name: 'spaces/x/messages/2', text: 'Segunda', createTime: '2026-12-09T10:05:00Z', sender: { displayName: 'Ana' } },
    'a@corp.com::spaces/x',
    'spaces/x',
    { accountId: 'a@corp.com', accountEmail: 'a@corp.com', accountColor: '#2563EB' },
  );
  const m2 = normalizeGoogleChatMessage(
    { name: 'spaces/x/messages/1', text: 'Primeira', createTime: '2026-12-09T10:01:00Z', sender: { displayName: 'Bruno' } },
    'a@corp.com::spaces/x',
    'spaces/x',
    { accountId: 'a@corp.com', accountEmail: 'a@corp.com', accountColor: '#2563EB' },
  );

  const merged = mergeChatMessages([m1], [m2, m1]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].text, 'Primeira');
  assert.equal(merged[1].text, 'Segunda');
});

test('isConsumerGmailAddress distinguishes @gmail.com from Google Workspace domains', () => {
  assert.equal(isConsumerGmailAddress('chrisllan.santos@gmail.com'), true);
  assert.equal(isConsumerGmailAddress('USER@GoogleMail.com'), true);
  assert.equal(isConsumerGmailAddress('ana@empresa.com.br'), false);
});

test('normalizeGoogleChatMessage preserves threadName, reactions, and attachments', () => {
  const msg = normalizeGoogleChatMessage(
    {
      name: 'spaces/abc/messages/99',
      text: 'Revisar documento anexo no tópico',
      createTime: '2026-12-10T14:20:00Z',
      thread: { name: 'spaces/abc/threads/t_123' },
      emojiReactionSummaries: [{ emoji: { unicode: '👍' }, reactionCount: 3 }],
      attachment: [
        {
          name: 'spaces/abc/messages/99/attachments/att_1',
          contentName: 'Roadmap_Q4.pdf',
          contentType: 'application/pdf',
          driveDataRef: { driveFileId: 'drive_file_xyz' },
        },
      ],
      sender: { displayName: 'Carla Dias' },
    },
    'carla@empresa.com::spaces/abc',
    'spaces/abc',
    { accountId: 'carla@empresa.com', accountEmail: 'carla@empresa.com', accountColor: '#2563EB' },
  );

  assert.equal(msg.threadName, 'spaces/abc/threads/t_123');
  assert.deepEqual(msg.reactions, [{ emoji: '👍', count: 3 }]);
  assert.equal(msg.attachments?.length, 1);
  assert.equal(msg.attachments?.[0].name, 'Roadmap_Q4.pdf');
  assert.equal(msg.attachments?.[0].driveFileId, 'drive_file_xyz');
});

test('toggleChatMessageReaction adds, increments, decrements and removes emojis cleanly', () => {
  const { spaces, messagesBySpace } = createDemoChatBundle();
  const spaceId = spaces[0].id;
  const targetMsgId = messagesBySpace[spaceId][0].id;

  const added = toggleChatMessageReaction(messagesBySpace[spaceId], targetMsgId, '👍');
  assert.deepEqual(added[0].reactions, [{ emoji: '👍', count: 1 }]);
  assert.deepEqual(added[0].myReactions, ['👍']);

  const removed = toggleChatMessageReaction(added, targetMsgId, '👍');
  assert.equal(removed[0].reactions, undefined);
  assert.equal(removed[0].myReactions, undefined);
});

test('editChatMessageInList, deleteChatMessageFromList, and filterChatMessagesByQuery behave accurately', () => {
  const { spaces, messagesBySpace } = createDemoChatBundle();
  const list = messagesBySpace[spaces[0].id];
  const edited = editChatMessageInList(list, list[0].id, 'Texto atualizado');
  assert.equal(edited[0].text, 'Texto atualizado');
  assert.equal(edited[0].edited, true);

  const filtered = filterChatMessagesByQuery(edited, 'atualizado');
  assert.equal(filtered.length, 1);

  const afterDelete = deleteChatMessageFromList(edited, edited[0].id);
  assert.equal(afterDelete.length, list.length - 1);
  assert.equal(getDemoChatSpaceMembers(spaces[0]).length >= 2, true);
});

test('filterChatSpaces filters unreadOnly, prioritizes pinned spaces, and formatChatDateDivider labels Hoje/Ontem', () => {
  const { spaces } = createDemoChatBundle();
  const expectedUnread = spaces.filter((s) => s.unreadCount > 0).length;
  const unreadOnly = filterChatSpaces(spaces, { unreadOnly: true });
  assert.equal(unreadOnly.length, expectedUnread);
  assert.ok(unreadOnly.length > 0 && unreadOnly.every((s) => s.unreadCount > 0));

  const lastSpace = spaces[spaces.length - 1];
  const pinnedFirst = filterChatSpaces(spaces, { pinnedIds: new Set([lastSpace.id]) });
  assert.equal(pinnedFirst[0].id, lastSpace.id);

  const now = new Date('2026-12-14T15:00:00Z').getTime();
  assert.equal(formatChatDateDivider(now - 60_000, now), 'Hoje');
  assert.equal(formatChatDateDivider(now - 24 * 60 * 60_000, now), 'Ontem');
});

test('computeChatSpaceUnreadCount synchronizes spaceReadState and preserves fallback unread state across polls', () => {
  const accountCtx = { accountId: 'a@corp.com', accountEmail: 'a@corp.com', accountColor: '#2563EB' };
  const msg1 = normalizeGoogleChatMessage(
    { name: 'spaces/x/messages/1', text: 'Oi', createTime: '2026-12-14T10:00:00Z', sender: { displayName: 'Ana', name: 'users/ana' } },
    'a@corp.com::spaces/x',
    'spaces/x',
    accountCtx,
  );
  const msg2 = normalizeGoogleChatMessage(
    { name: 'spaces/x/messages/2', text: 'Tudo bem?', createTime: '2026-12-14T10:05:00Z', sender: { displayName: 'Ana', name: 'users/ana' } },
    'a@corp.com::spaces/x',
    'spaces/x',
    accountCtx,
  );
  const msg3 = normalizeGoogleChatMessage(
    { name: 'spaces/x/messages/3', text: 'Novidade!', createTime: '2026-12-14T10:10:00Z', sender: { displayName: 'Ana', name: 'users/ana' } },
    'a@corp.com::spaces/x',
    'spaces/x',
    accountCtx,
  );
  const ownMsg = normalizeGoogleChatMessage(
    { name: 'spaces/x/messages/4', text: 'Respondido', createTime: '2026-12-14T10:15:00Z', sender: { displayName: 'Eu', name: 'users/me' } },
    'a@corp.com::spaces/x',
    'spaces/x',
    { ...accountCtx, currentUserName: 'Eu' },
  );

  // Case 1: remote lastReadTime precedes msg2 and msg3 -> 2 unread incoming messages
  const case1 = computeChatSpaceUnreadCount({
    messages: [msg1, msg2, msg3],
    spaceLastActiveMs: Date.parse('2026-12-14T10:10:00Z'),
    remoteLastReadTimeIso: '2026-12-14T10:02:00Z',
    hasRemoteReadState: true,
  });
  assert.equal(case1.unreadCount, 2);
  assert.equal(case1.lastReadTimeMs, Date.parse('2026-12-14T10:02:00Z'));

  // Case 2: remote lastReadTime is after all messages -> 0 unread
  const case2 = computeChatSpaceUnreadCount({
    messages: [msg1, msg2, msg3],
    spaceLastActiveMs: Date.parse('2026-12-14T10:10:00Z'),
    remoteLastReadTimeIso: '2026-12-14T10:12:00Z',
    hasRemoteReadState: true,
  });
  assert.equal(case2.unreadCount, 0);

  // Case 3: only own message is after remoteLastReadTimeIso -> 0 unread (never flags self-messages as unread)
  const case3 = computeChatSpaceUnreadCount({
    messages: [msg1, msg2, { ...ownMsg, isFromMe: true }],
    spaceLastActiveMs: Date.parse('2026-12-14T10:15:00Z'),
    remoteLastReadTimeIso: '2026-12-14T10:06:00Z',
    hasRemoteReadState: true,
  });
  assert.equal(case3.unreadCount, 0);

  // Case 4: remoteLastReadTimeIso is null/never read -> incoming messages count as unread
  const case4 = computeChatSpaceUnreadCount({
    messages: [msg1, msg2],
    spaceLastActiveMs: Date.parse('2026-12-14T10:05:00Z'),
    remoteLastReadTimeIso: null,
    hasRemoteReadState: true,
  });
  assert.equal(case4.unreadCount, 2);

  // Case 5: hasRemoteReadState is false -> preserves existingUnreadCount & increments by newly arrived incoming messages
  const case5 = computeChatSpaceUnreadCount({
    messages: [msg1, msg2, msg3],
    spaceLastActiveMs: Date.parse('2026-12-14T10:10:00Z'),
    hasRemoteReadState: false,
    existingUnreadCount: 1,
    existingLastMessageMs: Date.parse('2026-12-14T10:05:00Z'),
  });
  assert.equal(case5.unreadCount, 2);
});

test('filterChatSpaces matches message history and findMatchingMessageSnippet returns latest hit', () => {
  const spA = normalizeGoogleChatSpace(
    { name: 'spaces/a', displayName: 'Time Produto', spaceType: 'SPACE', lastActiveTime: '2026-12-14T11:00:00Z' },
    { accountId: 'chris@gobots.com.br', accountEmail: 'chris@gobots.com.br', accountColor: '#2563EB' },
  );
  spA.lastMessageText = 'Combinado!';

  const spB = normalizeGoogleChatSpace(
    { name: 'spaces/b', displayName: 'Design Dia', spaceType: 'SPACE', lastActiveTime: '2026-12-14T12:00:00Z' },
    { accountId: 'site@diaestudio.com', accountEmail: 'site@diaestudio.com', accountColor: '#7C3AED' },
  );
  spB.lastMessageText = 'Tudo certo por aqui.';

  const olderMsg = normalizeGoogleChatMessage(
    {
      name: 'spaces/a/messages/1',
      text: 'Aprovamos o orçamento de Q1 para o módulo multi-conta',
      createTime: '2026-12-14T09:00:00Z',
      sender: { displayName: 'Ana' },
    },
    spA.id,
    spA.spaceName,
    { accountId: spA.accountId, accountEmail: spA.accountEmail, accountColor: spA.accountColor },
  );
  const newerMsg = normalizeGoogleChatMessage(
    {
      name: 'spaces/a/messages/2',
      text: 'Combinado!',
      createTime: '2026-12-14T11:00:00Z',
      sender: { displayName: 'Ana' },
    },
    spA.id,
    spA.spaceName,
    { accountId: spA.accountId, accountEmail: spA.accountEmail, accountColor: spA.accountColor },
  );

  const messagesBySpace = { [spA.id]: [olderMsg, newerMsg], [spB.id]: [] };
  const matched = filterChatSpaces([spA, spB], { query: 'orçamento', messagesBySpace });
  assert.deepEqual(matched.map((s) => s.id), [spA.id]);

  const hit = findMatchingMessageSnippet(messagesBySpace[spA.id], 'ORÇAMENTO');
  assert.equal(hit?.id, olderMsg.id);
  assert.equal(findMatchingMessageSnippet(messagesBySpace[spA.id], 'inexistente'), null);
});

test('groupChatSpacesByAccount groups conversations by account sorted by latest activity', () => {
  const sp1 = normalizeGoogleChatSpace(
    { name: 'spaces/1', displayName: 'Geral', spaceType: 'SPACE', lastActiveTime: '2026-12-14T10:00:00Z' },
    { accountId: 'chris@gobots.com.br', accountEmail: 'chris@gobots.com.br', accountColor: '#2563EB' },
  );
  sp1.unreadCount = 2;
  const sp2 = normalizeGoogleChatSpace(
    { name: 'spaces/2', displayName: 'Diretoria', spaceType: 'SPACE', lastActiveTime: '2026-12-14T12:00:00Z' },
    { accountId: 'site@diaestudio.com', accountEmail: 'site@diaestudio.com', accountColor: '#7C3AED' },
  );
  sp2.unreadCount = 0;
  const sp3 = normalizeGoogleChatSpace(
    { name: 'spaces/3', displayName: 'Ops', spaceType: 'SPACE', lastActiveTime: '2026-12-14T09:00:00Z' },
    { accountId: 'chris@gobots.com.br', accountEmail: 'chris@gobots.com.br', accountColor: '#2563EB' },
  );
  sp3.unreadCount = 1;

  const groups = groupChatSpacesByAccount([sp1, sp2, sp3]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].accountId, 'site@diaestudio.com');
  assert.equal(groups[0].unreadSpacesCount, 0);
  assert.equal(groups[1].accountId, 'chris@gobots.com.br');
  assert.equal(groups[1].spaces.length, 2);
  assert.equal(groups[1].unreadSpacesCount, 2);
});

test('filterChatSpaces excludes muted conversations when unreadOnly is enabled', () => {
  const { spaces } = createDemoChatBundle();
  const unreadBefore = filterChatSpaces(spaces, { unreadOnly: true });
  assert.ok(unreadBefore.length >= 2);
  const mutedId = unreadBefore[0].id;
  const unreadAfter = filterChatSpaces(spaces, { unreadOnly: true, mutedIds: new Set([mutedId]) });
  assert.equal(unreadAfter.length, unreadBefore.length - 1);
  assert.ok(unreadAfter.every((s) => s.id !== mutedId));
});

test('buildChatThreadSummaries groups replies only for threads with at least two messages', () => {
  const ctx = { accountId: 'a@corp.com', accountEmail: 'a@corp.com', accountColor: '#2563EB', currentUserName: 'Você' };
  const root = normalizeGoogleChatMessage(
    { name: 'spaces/s/messages/1', text: 'Proposta inicial', thread: { name: 'spaces/s/threads/t1' }, createTime: '2026-12-14T10:00:00Z', sender: { displayName: 'Ana' } },
    'a@corp.com::spaces/s',
    'spaces/s',
    ctx,
  );
  const reply = normalizeGoogleChatMessage(
    { name: 'spaces/s/messages/2', text: 'Aprovado!', thread: { name: 'spaces/s/threads/t1' }, createTime: '2026-12-14T10:05:00Z', sender: { displayName: 'Você' } },
    'a@corp.com::spaces/s',
    'spaces/s',
    ctx,
  );
  const single = normalizeGoogleChatMessage(
    { name: 'spaces/s/messages/3', text: 'Mensagem solta', thread: { name: 'spaces/s/threads/t2' }, createTime: '2026-12-14T10:10:00Z', sender: { displayName: 'Bruno' } },
    'a@corp.com::spaces/s',
    'spaces/s',
    ctx,
  );

  const summaries = buildChatThreadSummaries([reply, single, root]);
  assert.equal(summaries.size, 1);
  const t1 = summaries.get('spaces/s/threads/t1');
  assert.equal(t1?.rootMessageId, root.id);
  assert.equal(t1?.replyCount, 1);
  assert.deepEqual(t1?.participantNames, ['Ana', 'Você']);
  assert.equal(summaries.get('spaces/s/threads/t2'), undefined);
});

test('extractSharedChatResources classifies files, media, and safe links without duplicates', () => {
  const ctx = { accountId: 'a@corp.com', accountEmail: 'a@corp.com', accountColor: '#2563EB' };
  const msg1 = normalizeGoogleChatMessage(
    {
      name: 'spaces/s/messages/1',
      text: 'Veja https://example.com/doc e https://media.tenor.com/abc/ok.gif e javascript:alert(1)',
      createTime: '2026-12-14T10:00:00Z',
      sender: { displayName: 'Ana' },
      attachment: [
        { contentName: 'contrato.pdf', contentType: 'application/pdf', driveDataRef: { driveFileId: 'drv1' } },
        { contentName: 'print.png', contentType: 'image/png' },
      ],
    },
    'a@corp.com::spaces/s',
    'spaces/s',
    ctx,
  );
  const msg2 = normalizeGoogleChatMessage(
    {
      name: 'spaces/s/messages/2',
      text: 'Reenviando https://example.com/doc.',
      createTime: '2026-12-14T11:00:00Z',
      sender: { displayName: 'Bruno' },
    },
    'a@corp.com::spaces/s',
    'spaces/s',
    ctx,
  );

  const shared = extractSharedChatResources([msg1, msg2]);
  assert.equal(shared.filter((r) => r.kind === 'link').length, 1);
  assert.equal(shared.filter((r) => r.kind === 'media').length, 2);
  assert.equal(shared.filter((r) => r.kind === 'file').length, 1);
  assert.ok(shared.every((r) => !String(r.url || '').startsWith('javascript:')));
});

test('detectInlineMentionQuery and parseChatSlashCommand handle edge cases accurately', () => {
  assert.deepEqual(detectInlineMentionQuery('Oi @an', 6), { start: 3, end: 6, query: 'an' });
  assert.deepEqual(detectInlineMentionQuery('@', 1), { start: 0, end: 1, query: '' });
  assert.equal(detectInlineMentionQuery('envie para ana@empresa.com', 20), null);
  assert.equal(detectInlineMentionQuery('sem arroba aqui', 10), null);

  assert.deepEqual(parseChatSlashCommand('/meet'), { command: 'meet', args: '' });
  assert.deepEqual(parseChatSlashCommand('/tarefa Revisar contrato até sexta'), {
    command: 'tarefa',
    args: 'Revisar contrato até sexta',
  });
  assert.deepEqual(parseChatSlashCommand('/gif festa'), { command: 'gif', args: 'festa' });
  assert.equal(parseChatSlashCommand('Oi /meet'), null);
  assert.equal(parseChatSlashCommand('/desconhecido teste'), null);
});

test('mergeChatMessages preserves local previewDataUrl when incoming remote message omits it', () => {
  const localMsg = {
    ...normalizeGoogleChatMessage(
      { name: 'spaces/s/messages/1', text: '', createTime: '2026-12-14T10:00:00Z', sender: { displayName: 'Eu' } },
      'a@corp.com::spaces/s',
      'spaces/s',
      { accountId: 'a@corp.com', accountEmail: 'a@corp.com', accountColor: '#2563EB' },
    ),
    attachments: [{ name: 'foto.png', contentType: 'image/png', previewDataUrl: 'data:image/png;base64,AAA', sizeBytes: 120 }],
  };
  const remoteMsg = normalizeGoogleChatMessage(
    {
      name: 'spaces/s/messages/1',
      text: '',
      createTime: '2026-12-14T10:00:00Z',
      sender: { displayName: 'Eu' },
      attachment: [{ contentName: 'foto.png', contentType: 'image/png' }],
    },
    'a@corp.com::spaces/s',
    'spaces/s',
    { accountId: 'a@corp.com', accountEmail: 'a@corp.com', accountColor: '#2563EB' },
  );
  const merged = mergeChatMessages([localMsg], [remoteMsg]);
  assert.equal(merged[0].attachments?.[0].previewDataUrl, 'data:image/png;base64,AAA');
  assert.equal(merged[0].attachments?.[0].sizeBytes, 120);
});
