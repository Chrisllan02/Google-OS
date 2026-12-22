import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNamespacedCalendarId,
  computeAccountSummaryMetrics,
  computeUnifiedHubTotals,
  extractAccountOrganization,
  filterAccountsByOrganization,
  filterCalendarsByAccount,
  filterChatSpacesByOrganization,
  filterEmailsByOrganization,
  filterEventsByAccount,
  filterEventsByOrganization,
  filterLauncherAppsByOrganization,
  formatUnifiedAccountPillLabel,
  groupAccountsByOrganization,
  parseNamespacedCalendarId,
  resolveCalendarListOriginAccount,
  resolveCalendarOriginAccount,
  tagCalendarWithAccount,
  tagEventWithAccount,
} from './multiAccountLogic';
import type { ConnectedAccountRecord } from './accountsStore';
import type { CalendarEvent, CalendarListEntry } from './GASBridge';
import type { EmailItem } from './mailLogic';
import type { ChatSpace } from './chatLogic';

test('calendar ID namespacing prevents primary calendar collisions across accounts', () => {
  const calWork = tagCalendarWithAccount(
    { id: 'primary', name: 'Agenda Trabalho', color: '#2563EB', checked: true, accessRole: 'owner' },
    { accountId: 'ana@empresa.com', accountEmail: 'ana@empresa.com', accountColor: '#2563EB' },
  );
  const calPersonal = tagCalendarWithAccount(
    { id: 'primary', name: 'Agenda Pessoal', color: '#059669', checked: true, accessRole: 'owner' },
    { accountId: 'ana@gmail.com', accountEmail: 'ana@gmail.com', accountColor: '#059669' },
  );

  assert.equal(calWork.id, 'ana@empresa.com::primary');
  assert.equal(calPersonal.id, 'ana@gmail.com::primary');
  assert.notEqual(calWork.id, calPersonal.id);
  assert.equal(calWork.rawCalendarId, 'primary');
  assert.deepEqual(parseNamespacedCalendarId(calPersonal.id), {
    accountId: 'ana@gmail.com',
    rawCalendarId: 'primary',
  });
});

test('filterEventsByAccount and filterCalendarsByAccount isolate selected Google account', () => {
  const cals: CalendarListEntry[] = [
    tagCalendarWithAccount(
      { id: 'primary', name: 'Trabalho', color: '#2563EB', checked: true, accessRole: 'owner' },
      { accountId: 'a@corp.com', accountEmail: 'a@corp.com' },
    ),
    tagCalendarWithAccount(
      { id: 'primary', name: 'Pessoal', color: '#059669', checked: true, accessRole: 'owner' },
      { accountId: 'b@gmail.com', accountEmail: 'b@gmail.com' },
    ),
  ];

  const evs: CalendarEvent[] = [
    tagEventWithAccount(
      {
        id: 'ev1',
        title: 'Reunião Corp',
        start: '2026-12-09T10:00:00Z',
        end: '2026-12-09T11:00:00Z',
        calendarId: 'primary',
      },
      { accountId: 'a@corp.com', accountEmail: 'a@corp.com' },
    ),
    tagEventWithAccount(
      {
        id: 'ev2',
        title: 'Dentista',
        start: '2026-12-09T14:00:00Z',
        end: '2026-12-09T15:00:00Z',
        calendarId: 'primary',
      },
      { accountId: 'b@gmail.com', accountEmail: 'b@gmail.com' },
    ),
  ];

  assert.equal(filterCalendarsByAccount(cals, 'all').length, 2);
  assert.equal(filterCalendarsByAccount(cals, 'a@corp.com').length, 1);
  assert.equal(filterEventsByAccount(evs, 'b@gmail.com').length, 1);
  assert.equal(filterEventsByAccount(evs, 'b@gmail.com')[0].title, 'Dentista');
  assert.equal(buildNamespacedCalendarId('a@corp.com', 'primary'), 'a@corp.com::primary');
});

test('computeAccountSummaryMetrics and computeUnifiedHubTotals report exact counts without drift', () => {
  const now = new Date('2026-12-09T12:00:00');
  const accounts: ConnectedAccountRecord[] = [
    {
      id: 'a@corp.com',
      provider: 'google',
      identifier: 'a@corp.com',
      email: 'a@corp.com',
      name: 'Corp',
      avatar: '',
      color: '#2563EB',
      addedAt: 1,
      status: 'connected',
      capabilities: ['mail', 'calendar', 'chat'],
    },
    {
      id: 'b@studio.dev',
      provider: 'google',
      identifier: 'b@studio.dev',
      email: 'b@studio.dev',
      name: 'Studio',
      avatar: '',
      color: '#059669',
      addedAt: 2,
      status: 'connected',
      capabilities: ['mail', 'calendar', 'chat'],
    },
  ];

  const emails: EmailItem[] = [
    {
      id: 'm1',
      sender: 'Maria',
      senderInit: 'M',
      subject: 'Contrato',
      preview: 'Segue contrato',
      body: '<p>Oi</p>',
      time: '10:00',
      read: false,
      folder: 'inbox',
      accountId: 'a@corp.com',
      accountEmail: 'a@corp.com',
    },
    {
      id: 'm2',
      sender: 'João',
      senderInit: 'J',
      subject: 'Lido',
      preview: 'Ok',
      body: '<p>Ok</p>',
      time: '09:00',
      read: true,
      folder: 'inbox',
      accountId: 'a@corp.com',
      accountEmail: 'a@corp.com',
    },
    {
      id: 'm3',
      sender: 'Cliente',
      senderInit: 'C',
      subject: 'Briefing',
      preview: 'Novo briefing',
      body: '<p>Novo</p>',
      time: '11:00',
      read: false,
      folder: 'inbox',
      accountId: 'b@studio.dev',
      accountEmail: 'b@studio.dev',
    },
  ];

  const events: CalendarEvent[] = [
    {
      id: 'e1',
      title: 'Sync',
      start: new Date('2026-12-09T14:00:00').toISOString(),
      end: new Date('2026-12-09T15:00:00').toISOString(),
      calendarId: 'a@corp.com::primary',
      accountId: 'a@corp.com',
      accountEmail: 'a@corp.com',
    },
  ];

  const chatSpaces: ChatSpace[] = [
    {
      id: 'b@studio.dev::spaces/1',
      spaceName: 'spaces/1',
      displayName: 'Design',
      spaceType: 'SPACE',
      accountId: 'b@studio.dev',
      accountEmail: 'b@studio.dev',
      accountColor: '#059669',
      lastMessageTimeMs: now.getTime(),
      unreadCount: 3,
    },
  ];

  const byAcc = computeAccountSummaryMetrics(accounts, { emails, events, chatSpaces }, now);
  assert.equal(byAcc['a@corp.com'].unreadEmails, 1);
  assert.equal(byAcc['a@corp.com'].todayEvents, 1);
  assert.equal(byAcc['a@corp.com'].unreadChats, 0);
  assert.equal(byAcc['b@studio.dev'].unreadEmails, 1);
  assert.equal(byAcc['b@studio.dev'].todayEvents, 0);
  assert.equal(byAcc['b@studio.dev'].unreadChats, 3);

  const allTotals = computeUnifiedHubTotals({ emails, events, chatSpaces }, 'all', now);
  assert.equal(allTotals.unreadEmails, 2);
  assert.equal(allTotals.totalInboxEmails, 3);
  assert.equal(allTotals.todayEvents, 1);
  assert.equal(allTotals.unreadChats, 3);

  const studioTotals = computeUnifiedHubTotals({ emails, events, chatSpaces }, 'b@studio.dev', now);
  assert.equal(studioTotals.unreadEmails, 1);
  assert.equal(studioTotals.todayEvents, 0);
  assert.equal(studioTotals.unreadChats, 3);
});

test('extractAccountOrganization and groupAccountsByOrganization separate Workspace domains from personal Gmail', () => {
  assert.deepEqual(extractAccountOrganization('joao@gmail.com'), {
    id: 'personal',
    domain: 'gmail.com',
    label: 'Pessoal',
    kind: 'personal',
  });
  assert.deepEqual(extractAccountOrganization('ana@acme-corp.com.br'), {
    id: 'org:acme-corp.com.br',
    domain: 'acme-corp.com.br',
    label: 'Acme Corp',
    kind: 'workspace',
  });

  const accounts: ConnectedAccountRecord[] = [
    {
      id: 'joao@gmail.com',
      provider: 'google',
      identifier: 'joao@gmail.com',
      email: 'joao@gmail.com',
      name: 'João Pessoal',
      avatar: '',
      color: '#059669',
      addedAt: 1,
      status: 'connected',
      capabilities: ['mail', 'calendar'],
    },
    {
      id: 'ana@acme.com',
      provider: 'google',
      identifier: 'ana@acme.com',
      email: 'ana@acme.com',
      name: 'Ana Acme',
      avatar: '',
      color: '#1A73E8',
      addedAt: 2,
      status: 'connected',
      capabilities: ['mail', 'calendar', 'chat'],
    },
    {
      id: 'ops@acme.com',
      provider: 'google',
      identifier: 'ops@acme.com',
      email: 'ops@acme.com',
      name: 'Ops Acme',
      avatar: '',
      color: '#7C3AED',
      addedAt: 3,
      status: 'connected',
      capabilities: ['mail', 'calendar', 'chat'],
    },
  ];

  const orgs = groupAccountsByOrganization(accounts);
  assert.equal(orgs.length, 2);
  assert.equal(orgs[0].id, 'org:acme.com');
  assert.equal(orgs[0].label, 'Acme');
  assert.equal(orgs[0].accountIds.length, 2);
  assert.equal(orgs[1].id, 'personal');
  assert.equal(orgs[1].accountIds.length, 1);

  assert.equal(filterAccountsByOrganization(accounts, 'org:acme.com').length, 2);
  assert.equal(filterAccountsByOrganization(accounts, 'personal').length, 1);
  assert.equal(filterAccountsByOrganization(accounts, 'all').length, 3);
});

test('organization filters scope active widgets and Google-OS launcher apps accurately', () => {
  const apps = [
    { id: 'unified', label: 'Central' },
    { id: 'mail', label: 'Gmail' },
    { id: 'chat', label: 'Chat' },
    { id: 'calendar', label: 'Agenda' },
  ];

  const allApps = filterLauncherAppsByOrganization(apps, 'all');
  assert.equal(allApps.length, 4);

  const personalApps = filterLauncherAppsByOrganization(apps, 'personal');
  assert.equal(personalApps.some((a) => a.id === 'chat'), false);
  assert.equal(personalApps.length, 3);

  const corpApps = filterLauncherAppsByOrganization(apps, 'org:acme.com');
  assert.equal(corpApps.some((a) => a.id === 'chat'), true);
  assert.equal(corpApps.length, 4);

  const emails: EmailItem[] = [
    {
      id: 'e1',
      sender: 'RH',
      senderInit: 'R',
      subject: 'Política interna',
      preview: 'Atualização',
      body: '<p>Oi</p>',
      time: '09:00',
      read: false,
      folder: 'inbox',
      accountId: 'ana@acme.com',
      accountEmail: 'ana@acme.com',
    },
    {
      id: 'e2',
      sender: 'Família',
      senderInit: 'F',
      subject: 'Almoço domingo',
      preview: 'Vamos?',
      body: '<p>Vamos</p>',
      time: '10:00',
      read: false,
      folder: 'inbox',
      accountId: 'joao@gmail.com',
      accountEmail: 'joao@gmail.com',
    },
  ];

  const events: CalendarEvent[] = [
    tagEventWithAccount(
      {
        id: 'ev-acme',
        title: 'All-hands Acme',
        start: '2026-12-09T11:00:00Z',
        end: '2026-12-09T12:00:00Z',
        calendarId: 'primary',
      },
      { accountId: 'ana@acme.com', accountEmail: 'ana@acme.com' },
    ),
    tagEventWithAccount(
      {
        id: 'ev-pessoal',
        title: 'Academia',
        start: '2026-12-09T18:00:00Z',
        end: '2026-12-09T19:00:00Z',
        calendarId: 'primary',
      },
      { accountId: 'joao@gmail.com', accountEmail: 'joao@gmail.com' },
    ),
  ];

  const spaces: ChatSpace[] = [
    {
      id: 'ana@acme.com::spaces/1',
      spaceName: 'spaces/1',
      displayName: 'Produto',
      spaceType: 'SPACE',
      accountId: 'ana@acme.com',
      accountEmail: 'ana@acme.com',
      accountColor: '#1A73E8',
      lastMessageTimeMs: 1000,
      unreadCount: 4,
    },
  ];

  assert.equal(filterEmailsByOrganization(emails, 'org:acme.com').length, 1);
  assert.equal(filterEmailsByOrganization(emails, 'personal')[0].subject, 'Almoço domingo');
  assert.equal(filterEventsByOrganization(events, 'org:acme.com')[0].title, 'All-hands Acme');
  assert.equal(filterEventsByOrganization(events, 'personal')[0].title, 'Academia');
  assert.equal(filterChatSpacesByOrganization(spaces, 'org:acme.com').length, 1);
  assert.equal(filterChatSpacesByOrganization(spaces, 'personal').length, 0);
});

test('formatUnifiedAccountPillLabel formats clean short labels for personal and workspace accounts', () => {
  const emails = [
    'chrisllan.santos@gmail.com',
    'chris@gobots.com.br',
    'site@diaestudio.com',
    'contato@lojaexemplo.com.br',
  ];
  assert.equal(formatUnifiedAccountPillLabel('chrisllan.santos@gmail.com', emails), 'Pessoal');
  assert.equal(formatUnifiedAccountPillLabel('chris@gobots.com.br', emails), 'Gobots');
  assert.equal(formatUnifiedAccountPillLabel('site@diaestudio.com', emails), 'Diaestudio');
  assert.equal(formatUnifiedAccountPillLabel('contato@lojaexemplo.com.br', emails), 'Lojaexemplo');

  const dupEmails = ['ana@gobots.com.br', 'chris@gobots.com.br', 'a@gmail.com', 'b@gmail.com'];
  assert.equal(formatUnifiedAccountPillLabel('ana@gobots.com.br', dupEmails), 'Gobots (ana)');
  assert.equal(formatUnifiedAccountPillLabel('a@gmail.com', dupEmails), 'A');
});

test('resolveCalendarOriginAccount and account filters isolate subscribed corporate sub-calendars', () => {
  const cals: CalendarListEntry[] = [
    {
      id: 'chrisllan.santos@gmail.com::primary',
      rawCalendarId: 'primary',
      name: 'Pessoal',
      color: '#2563EB',
      checked: true,
      accessRole: 'owner',
      accountId: 'chrisllan.santos@gmail.com',
      accountEmail: 'chrisllan.santos@gmail.com',
    },
    {
      id: 'chrisllan.santos@gmail.com::chris@gobots.com.br',
      rawCalendarId: 'chris@gobots.com.br',
      name: 'GoBots compartilhada',
      color: '#0891B2',
      checked: true,
      accessRole: 'reader',
      accountId: 'chrisllan.santos@gmail.com',
      accountEmail: 'chrisllan.santos@gmail.com',
    },
    {
      id: 'chrisllan.santos@gmail.com::pt.brazilian#holiday@group.v.calendar.google.com',
      rawCalendarId: 'pt.brazilian#holiday@group.v.calendar.google.com',
      name: 'Feriados',
      color: '#059669',
      checked: true,
      accessRole: 'reader',
      accountId: 'chrisllan.santos@gmail.com',
      accountEmail: 'chrisllan.santos@gmail.com',
    },
  ];

  assert.equal(resolveCalendarListOriginAccount(cals[0]), 'chrisllan.santos@gmail.com');
  assert.equal(resolveCalendarListOriginAccount(cals[1]), 'chris@gobots.com.br');
  assert.equal(resolveCalendarListOriginAccount(cals[2]), 'chrisllan.santos@gmail.com');

  const icsCal: CalendarListEntry = {
    id: 'chrisllan.santos@gmail.com::abc@import.calendar.google.com',
    rawCalendarId: 'abc@import.calendar.google.com',
    name: 'Feed ICS',
    color: '#D97706',
    checked: true,
    accessRole: 'reader',
    accountId: 'chrisllan.santos@gmail.com',
    accountEmail: 'chrisllan.santos@gmail.com',
  };
  assert.equal(resolveCalendarListOriginAccount(icsCal), 'chrisllan.santos@gmail.com');
  assert.equal(filterCalendarsByAccount(cals, '   ').length, 3);

  const eventWithEmailLikeId: CalendarEvent = {
    id: 'uid-123@google.com',
    title: 'Evento sem calendarId',
    start: '2026-12-19T14:00:00Z',
    end: '2026-12-19T15:00:00Z',
    calendarId: '',
    accountId: 'chrisllan.santos@gmail.com',
    accountEmail: 'chrisllan.santos@gmail.com',
  };
  assert.equal(resolveCalendarOriginAccount(eventWithEmailLikeId), 'chrisllan.santos@gmail.com');
  assert.equal(filterEventsByAccount([eventWithEmailLikeId], 'chrisllan.santos@gmail.com').length, 1);
  assert.equal(filterEventsByAccount([eventWithEmailLikeId], '   ').length, 1);

  const gobotsCals = filterCalendarsByAccount(cals, 'chris@gobots.com.br');
  assert.deepEqual(gobotsCals.map((c) => c.rawCalendarId), ['chris@gobots.com.br']);

  const personalCals = filterCalendarsByAccount(cals, 'chrisllan.santos@gmail.com');
  assert.equal(personalCals.some((c) => c.rawCalendarId === 'chris@gobots.com.br'), false);
  assert.equal(personalCals.length, 2);

  const evs: CalendarEvent[] = [
    {
      id: 'e_pessoal',
      title: 'Almoço',
      start: '2026-12-19T12:00:00Z',
      end: '2026-12-19T13:00:00Z',
      calendarId: 'chrisllan.santos@gmail.com::primary',
      rawCalendarId: 'primary',
      accountId: 'chrisllan.santos@gmail.com',
      accountEmail: 'chrisllan.santos@gmail.com',
    },
    {
      id: 'e_gobots',
      title: 'Ocupado',
      start: '2026-12-19T12:00:00Z',
      end: '2026-12-19T13:00:00Z',
      calendarId: 'chrisllan.santos@gmail.com::chris@gobots.com.br',
      rawCalendarId: 'chris@gobots.com.br',
      accountId: 'chrisllan.santos@gmail.com',
      accountEmail: 'chrisllan.santos@gmail.com',
    },
  ];
  assert.deepEqual(filterEventsByAccount(evs, 'chris@gobots.com.br').map((e) => e.id), ['e_gobots']);
  assert.deepEqual(filterEventsByAccount(evs, 'chrisllan.santos@gmail.com').map((e) => e.id), ['e_pessoal']);
});
