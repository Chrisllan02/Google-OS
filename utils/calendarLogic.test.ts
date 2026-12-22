import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EnrichedCalendarEvent,
  deduplicateCrossAccountCalendars,
  deduplicateUnifiedCalendarEvents,
  detectCrossAccountConflicts,
  expandEventsForDay,
  arrangeEventsForDay,
  filterCalendarEvents,
  findConflictingEvents,
  formatFreeSlotsSummaryText,
  suggestAvailableSlots,
  exportEventsToICS,
  parseICSContent,
} from './calendarLogic';

const SAMPLE_EVENTS: EnrichedCalendarEvent[] = [
  {
    id: 'ev1',
    title: 'Daily Stand-up',
    start: new Date(2026, 10, 11, 9, 0).toISOString(),
    end: new Date(2026, 10, 11, 9, 45).toISOString(),
    calendarId: 'primary',
    recurrenceRule: 'daily',
    guests: [{ name: 'Gabriel Silva', email: 'gabriel@example.com', responseStatus: 'accepted' }],
  },
  {
    id: 'ev2',
    title: 'Arquitetura Conflitante',
    start: new Date(2026, 10, 11, 9, 15).toISOString(),
    end: new Date(2026, 10, 11, 10, 0).toISOString(),
    calendarId: 'work',
  },
  {
    id: 'ev3',
    title: 'Alinhamento Tarde (Solo)',
    start: new Date(2026, 10, 11, 15, 0).toISOString(),
    end: new Date(2026, 10, 11, 16, 0).toISOString(),
    calendarId: 'primary',
  },
  {
    id: 'ev_free',
    title: 'Lembrete Livre',
    start: new Date(2026, 10, 11, 11, 0).toISOString(),
    end: new Date(2026, 10, 11, 12, 0).toISOString(),
    calendarId: 'primary',
    busyStatus: 'free',
  },
  {
    id: 'ev_multi',
    title: 'Offsite Produto',
    start: new Date(2026, 10, 13, 0, 0).toISOString(),
    end: new Date(2026, 10, 15, 23, 59).toISOString(),
    isAllDay: true,
    calendarId: 'work',
  },
];

test('expandEventsForDay expands recurring daily events, multi-day spans, and tasks', () => {
  const nextDay = new Date(2026, 10, 12, 12, 0);
  const expanded = expandEventsForDay(
    SAMPLE_EVENTS,
    nextDay,
    [
      {
        id: 'tk1',
        title: 'Entregar Relatório',
        completed: false,
        date: nextDay.toISOString(),
        time: '14:00',
      },
    ],
    true
  );

  assert.equal(expanded.length, 2);
  assert.ok(expanded.some((e) => e.title === 'Daily Stand-up'));
  assert.ok(expanded.some((e) => e.entryType === 'task'));

  // Multi-day span must appear on Day 2 (Nov 14)
  const midOffsite = expandEventsForDay(SAMPLE_EVENTS, new Date(2026, 10, 14, 12, 0), [], false);
  assert.ok(midOffsite.some((e) => e.title === 'Offsite Produto' && e.isAllDay));
});

test('arrangeEventsForDay computes totalCols per overlap cluster so solo events get full width', () => {
  const dayDate = new Date(2026, 10, 11, 12, 0);
  const dayEvents = expandEventsForDay(SAMPLE_EVENTS, dayDate, [], false);
  const positioned = arrangeEventsForDay(dayEvents);

  const morning1 = positioned.find((e) => e.id === 'ev1');
  const morning2 = positioned.find((e) => e.id === 'ev2');
  const afternoonSolo = positioned.find((e) => e.id === 'ev3');

  assert.equal(morning1?.totalCols, 2);
  assert.equal(morning2?.totalCols, 2);
  assert.notEqual(morning1?.colIndex, morning2?.colIndex);
  assert.equal(afternoonSolo?.totalCols, 1);
  assert.equal(afternoonSolo?.colIndex, 0);
});

test('findConflictingEvents ignores free events and detects busy overlaps and all-day OOO', () => {
  const conflictBusy = findConflictingEvents(
    SAMPLE_EVENTS,
    new Date(2026, 10, 11, 9, 30),
    new Date(2026, 10, 11, 10, 15)
  );
  assert.equal(conflictBusy.length, 2);

  // Free event at 11:00 should NOT conflict
  const conflictFree = findConflictingEvents(
    SAMPLE_EVENTS,
    new Date(2026, 10, 11, 11, 0),
    new Date(2026, 10, 11, 11, 45)
  );
  assert.equal(conflictFree.length, 0);

  // Exclude self when editing
  const selfExcluded = findConflictingEvents(
    SAMPLE_EVENTS,
    new Date(2026, 10, 11, 15, 0),
    new Date(2026, 10, 11, 16, 0),
    'ev3'
  );
  assert.equal(selfExcluded.length, 0);
});

test('suggestAvailableSlots, exportEventsToICS, and parseICSContent handle OOO, RRULE, and all-day', () => {
  const dayDate = new Date(2026, 10, 11, 12, 0);
  const slots = suggestAvailableSlots(SAMPLE_EVENTS, dayDate, 45);
  assert.ok(slots.length > 0);
  // 09:00 is busy, 08:00 is free, 11:00 is marked free so available too
  assert.ok(slots[0].label.startsWith('08:00'));
  assert.ok(slots.some((s) => s.label.startsWith('11:00')));

  // All-day Out-of-Office blocks all slots
  const oooDay = new Date(2026, 10, 16, 12, 0);
  const oooEvents: EnrichedCalendarEvent[] = [
    {
      id: 'ooo1',
      title: 'Férias',
      start: new Date(2026, 10, 16, 0, 0).toISOString(),
      end: new Date(2026, 10, 16, 23, 59).toISOString(),
      isAllDay: true,
      entryType: 'outOfOffice',
      calendarId: 'primary',
    },
  ];
  assert.equal(suggestAvailableSlots(oooEvents, oooDay, 45).length, 0);

  const filtered = filterCalendarEvents(SAMPLE_EVENTS, {
    visibleCalendarIds: new Set(['primary']),
    searchQuery: 'gabriel',
  });
  assert.equal(filtered.length, 1);

  const ics = exportEventsToICS([...filtered, SAMPLE_EVENTS[4]]);
  assert.ok(ics.includes('BEGIN:VCALENDAR'));
  assert.ok(ics.includes('RRULE:FREQ=DAILY'));
  assert.ok(ics.includes('DTSTART;VALUE=DATE:'));

  const imported = parseICSContent(ics);
  assert.equal(imported.length, 2);
  assert.equal(imported[0].title, 'Daily Stand-up');
  assert.equal(imported[0].recurrenceRule, 'daily');
  assert.equal(imported[1].isAllDay, true);
});

test('parseAllDayDateRange and toGoogleAllDayDateRange handle Google exclusive end.date without next-day spill', async () => {
  const {
    parseAllDayDateRange,
    toGoogleAllDayDateRange,
    formatLocalDateKey,
  } = await import('./calendarLogic');

  // 1-day Google Calendar all-day event: start=2026-12-08, end=2026-12-09 (exclusive)
  const singleDay = parseAllDayDateRange('2026-12-08', '2026-12-09');
  const singleEvent: EnrichedCalendarEvent = {
    id: 'gcal_allday_1',
    title: 'Aniversário',
    start: singleDay.startIso,
    end: singleDay.endIso,
    isAllDay: true,
    calendarId: 'primary',
  };

  assert.equal(formatLocalDateKey(new Date(singleDay.startIso)), '2026-12-08');
  assert.equal(formatLocalDateKey(new Date(singleDay.endIso)), '2026-12-08');

  const onDec8 = expandEventsForDay([singleEvent], new Date(2026, 11, 8, 12, 0), [], false);
  const onDec9 = expandEventsForDay([singleEvent], new Date(2026, 11, 9, 12, 0), [], false);
  assert.equal(onDec8.length, 1);
  assert.equal(onDec9.length, 0, '1-day all-day event must NOT spill into the next day');

  // Round-trip back to Google API exclusive end date
  const backToGoogle = toGoogleAllDayDateRange(singleDay.startIso, singleDay.endIso);
  assert.deepEqual(backToGoogle, { startDate: '2026-12-08', endDate: '2026-12-09' });

  // 3-day all-day event: Dec 8..10 -> Google exclusive end=2026-12-11
  const multiDay = parseAllDayDateRange('2026-12-08', '2026-12-11');
  const multiEv: EnrichedCalendarEvent = {
    id: 'gcal_allday_3',
    title: 'Conferência',
    start: multiDay.startIso,
    end: multiDay.endIso,
    isAllDay: true,
    calendarId: 'primary',
  };
  assert.equal(expandEventsForDay([multiEv], new Date(2026, 11, 8, 12, 0), [], false).length, 1);
  assert.equal(expandEventsForDay([multiEv], new Date(2026, 11, 10, 12, 0), [], false).length, 1);
  assert.equal(expandEventsForDay([multiEv], new Date(2026, 11, 11, 12, 0), [], false).length, 0);
  assert.deepEqual(toGoogleAllDayDateRange(multiDay.startIso, multiDay.endIso), {
    startDate: '2026-12-08',
    endDate: '2026-12-11',
  });
});

test('biweekly recurrence, UNTIL boundary, and recurringEventId non-double-expansion work accurately', async () => {
  const { parseRRuleToRecurrence, buildRRuleFromRecurrence } = await import('./calendarLogic');

  const rrule = buildRRuleFromRecurrence('biweekly', '2026-12-22');
  assert.deepEqual(rrule, ['RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20261222T235959Z']);
  assert.deepEqual(parseRRuleToRecurrence(rrule), { rule: 'biweekly', until: '2026-12-22' });

  const biweeklyEv: EnrichedCalendarEvent = {
    id: 'ev_biweekly',
    title: '1:1 Quinzenal',
    start: new Date(2026, 11, 1, 15, 0).toISOString(),
    end: new Date(2026, 11, 1, 15, 45).toISOString(),
    calendarId: 'primary',
    recurrenceRule: 'biweekly',
    recurrenceUntil: '2026-12-20',
  };

  // Day +7 must NOT match, Day +14 MUST match, Day +28 is past UNTIL so must NOT match
  assert.equal(expandEventsForDay([biweeklyEv], new Date(2026, 11, 8, 12, 0), [], false).length, 0);
  assert.equal(expandEventsForDay([biweeklyEv], new Date(2026, 11, 15, 12, 0), [], false).length, 1);
  assert.equal(expandEventsForDay([biweeklyEv], new Date(2026, 11, 29, 12, 0), [], false).length, 0);

  // Google singleEvents=true instance (has recurringEventId) must NOT expand onto future days
  const singleInstanceEv: EnrichedCalendarEvent = {
    id: 'g_inst_1',
    recurringEventId: 'g_master_1',
    title: 'Instância Google',
    start: new Date(2026, 11, 1, 10, 0).toISOString(),
    end: new Date(2026, 11, 1, 10, 30).toISOString(),
    calendarId: 'primary',
    recurrence: ['RRULE:FREQ=DAILY'],
  };
  assert.equal(expandEventsForDay([singleInstanceEv], new Date(2026, 11, 2, 12, 0), [], false).length, 0);
});

test('deduplicateCalendarEvents, colorId mapping, timezone formatting, and createDemoCalendarBundle work cleanly', async () => {
  const {
    deduplicateCalendarEvents,
    getBaseCalendarEventId,
    mapGoogleColorIdToHex,
    mapHexToGoogleColorId,
    formatTimezoneShortGmt,
    formatHourInTimeZone,
    createDemoCalendarBundle,
  } = await import('./calendarLogic');

  assert.equal(getBaseCalendarEventId('ev_1_occ_2026-12-08'), 'ev_1');
  assert.equal(getBaseCalendarEventId('ev_1_span_2026-12-09'), 'ev_1');

  assert.equal(mapGoogleColorIdToHex('7'), '#039BE5');
  assert.equal(mapHexToGoogleColorId('#33B679'), '2');

  const deduped = deduplicateCalendarEvents([
    {
      id: 'dup1',
      title: 'Later',
      start: '2026-12-08T15:00:00.000Z',
      end: '2026-12-08T16:00:00.000Z',
      calendarId: 'primary',
    },
    {
      id: 'dup1',
      title: 'Later (updated)',
      start: '2026-12-08T15:00:00.000Z',
      end: '2026-12-08T16:00:00.000Z',
      calendarId: 'primary',
      meetLink: 'https://meet.google.com/abc-defg-hij',
    },
    {
      id: 'early1',
      title: 'Earlier',
      start: '2026-12-08T09:00:00.000Z',
      end: '2026-12-08T10:00:00.000Z',
      calendarId: 'primary',
    },
  ]);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].id, 'early1');
  assert.equal(deduped[1].meetLink, 'https://meet.google.com/abc-defg-hij');

  assert.ok(formatTimezoneShortGmt('America/New_York').length > 0);
  assert.match(formatHourInTimeZone(10, new Date(2026, 11, 8), 'UTC'), /^\d{2}:\d{2}$/);

  const demo = createDemoCalendarBundle(new Date(2026, 11, 8, 10, 0).getTime());
  assert.ok(demo.calendars.length >= 3);
  assert.ok(demo.events.length >= 8);
  assert.ok(demo.events.every((e) => e.id.startsWith('demo_ev_') && e.isDemo === true));
  assert.ok(demo.events.some((e) => e.entryType === 'focusTime'));
  assert.ok(demo.events.some((e) => e.entryType === 'outOfOffice'));
  assert.ok(demo.events.some((e) => e.recurrenceRule === 'biweekly'));
  assert.ok(demo.events.some((e) => (e.attachments?.length || 0) > 0));
});

test('getCalendarEventKey produces unique React keys when same recurring event ID appears in multiple calendars or accounts', async () => {
  const { deduplicateCalendarEvents, expandEventsForDay, getCalendarEventKey } = await import('./calendarLogic');
  const sharedRecurringId = 'tcco0719qniev7ul75732p02u4_20261209T150000Z';
  const sameDayStart = '2026-12-09T15:00:00.000Z';
  const sameDayEnd = '2026-12-09T16:00:00.000Z';

  const events = deduplicateCalendarEvents([
    {
      id: sharedRecurringId,
      title: 'Reunião Semanal',
      start: sameDayStart,
      end: sameDayEnd,
      calendarId: 'conta1@gmail.com::primary',
      accountId: 'conta1@gmail.com',
    },
    {
      id: sharedRecurringId,
      title: 'Reunião Semanal',
      start: sameDayStart,
      end: sameDayEnd,
      calendarId: 'conta2@empresa.com::primary',
      accountId: 'conta2@empresa.com',
    },
    {
      id: sharedRecurringId,
      title: 'Reunião Semanal (duplicada na mesma agenda)',
      start: sameDayStart,
      end: sameDayEnd,
      calendarId: 'conta1@gmail.com::primary',
      accountId: 'conta1@gmail.com',
    },
  ]);

  assert.equal(events.length, 2);
  const keys = events.map((ev) => getCalendarEventKey(ev));
  assert.equal(new Set(keys).size, 2);
  assert.notEqual(keys[0], keys[1]);

  const expanded = expandEventsForDay([...events, events[0]], new Date('2026-12-09T12:00:00.000Z'), [], false);
  assert.equal(expanded.length, 2);
  assert.equal(new Set(expanded.map((ev) => getCalendarEventKey(ev))).size, 2);
});

test('findConflictingEvents expands multi-day candidate ranges, monthly recurrence clamps day 31, tasks support 00:xx, and parseICSContent parses parameters and escapes', () => {
  // Multi-day conflict: candidate spans Nov 10..Nov 12, hitting ev3 on Nov 11
  const multiDayConflicts = findConflictingEvents(
    SAMPLE_EVENTS,
    new Date(2026, 10, 10, 22, 0),
    new Date(2026, 10, 12, 10, 0),
  );
  assert.ok(multiDayConflicts.some((e) => e.id === 'ev3'));

  // Monthly recurrence starting Jan 31 clamps to Feb 28 (2026) and Apr 30 (2026)
  const monthly31: EnrichedCalendarEvent = {
    id: 'ev_m31',
    title: 'Fechamento Mensal',
    start: new Date(2026, 0, 31, 10, 0).toISOString(),
    end: new Date(2026, 0, 31, 11, 0).toISOString(),
    calendarId: 'primary',
    recurrenceRule: 'monthly',
  };
  assert.equal(expandEventsForDay([monthly31], new Date(2026, 1, 28, 12, 0), [], false).length, 1);
  assert.equal(expandEventsForDay([monthly31], new Date(2026, 1, 27, 12, 0), [], false).length, 0);
  assert.equal(expandEventsForDay([monthly31], new Date(2026, 3, 30, 12, 0), [], false).length, 1);
  assert.equal(expandEventsForDay([monthly31], new Date(2026, 2, 31, 12, 0), [], false).length, 1);

  // Task at 00:15 must stay at 00:15, not become 09:15
  const midnightTaskDay = new Date(2026, 10, 20, 12, 0);
  const midnightExpanded = expandEventsForDay(
    [],
    midnightTaskDay,
    [{ id: 'tk_mid', title: 'Deploy 00:15', completed: false, date: midnightTaskDay.toISOString(), time: '00:15' }],
    true,
  );
  assert.equal(midnightExpanded.length, 1);
  const taskStart = new Date(midnightExpanded[0].start);
  assert.equal(taskStart.getHours(), 0);
  assert.equal(taskStart.getMinutes(), 15);

  // ICS with property parameters and escaped characters
  const icsRaw = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'DTSTART:20261215T140000Z',
    'DTEND:20261215T150000Z',
    'SUMMARY;LANGUAGE=pt-BR:Reunião\\, Q4\\; Produto',
    'DESCRIPTION;ALTREP="https://example.com":Linha 1\\nLinha 2\\, detalhes\\\\obs',
    'LOCATION;LANGUAGE=pt-BR:Sala Paulista\\, 4º andar',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const parsedIcs = parseICSContent(icsRaw);
  assert.equal(parsedIcs.length, 1);
  assert.equal(parsedIcs[0].title, 'Reunião, Q4; Produto');
  assert.equal(parsedIcs[0].description, 'Linha 1\nLinha 2, detalhes\\obs');
  assert.equal(parsedIcs[0].location, 'Sala Paulista, 4º andar');
});

test('detectCrossAccountConflicts flags overlapping events across different accounts and ignores same-account or adjacent slots', async () => {
  const { detectCrossAccountConflicts, getCalendarEventKey } = await import('./calendarLogic');
  const dayEvents: EnrichedCalendarEvent[] = [
    {
      id: 'ev-a1',
      title: 'Roadmap Q4',
      start: '2026-12-10T10:30:00.000Z',
      end: '2026-12-10T11:30:00.000Z',
      calendarId: 'cal_projetos',
      accountId: 'consultoria@studio.dev',
      accountEmail: 'consultoria@studio.dev',
      busyStatus: 'busy',
    },
    {
      id: 'ev-b1',
      title: 'Sync Design',
      start: '2026-12-10T11:00:00.000Z',
      end: '2026-12-10T11:45:00.000Z',
      calendarId: 'primary',
      accountId: 'produto@empresa.com',
      accountEmail: 'produto@empresa.com',
      busyStatus: 'busy',
    },
    {
      id: 'ev-b2-same-acc',
      title: 'Interno Produto',
      start: '2026-12-10T11:15:00.000Z',
      end: '2026-12-10T12:00:00.000Z',
      calendarId: 'primary',
      accountId: 'produto@empresa.com',
      accountEmail: 'produto@empresa.com',
      busyStatus: 'busy',
    },
    {
      id: 'ev-a2-free',
      title: 'Almoço livre',
      start: '2026-12-10T11:00:00.000Z',
      end: '2026-12-10T12:00:00.000Z',
      calendarId: 'cal_projetos',
      accountId: 'consultoria@studio.dev',
      busyStatus: 'free',
    },
    {
      id: 'ev-a3-adjacent',
      title: 'Próxima call sem conflito',
      start: '2026-12-10T12:00:00.000Z',
      end: '2026-12-10T12:30:00.000Z',
      calendarId: 'cal_projetos',
      accountId: 'consultoria@studio.dev',
      busyStatus: 'busy',
    },
  ];

  const conflicts = detectCrossAccountConflicts(dayEvents);
  const keyA1 = getCalendarEventKey(dayEvents[0]);
  const keyB1 = getCalendarEventKey(dayEvents[1]);
  const keyB2 = getCalendarEventKey(dayEvents[2]);
  const keyFree = getCalendarEventKey(dayEvents[3]);
  const keyAdj = getCalendarEventKey(dayEvents[4]);

  assert.equal(conflicts.get(keyA1)?.length, 2, 'ev-a1 conflicts with ev-b1 and ev-b2 across account boundary');
  assert.equal(conflicts.get(keyB1)?.length, 1, 'ev-b1 conflicts only with ev-a1, not same-account ev-b2');
  assert.equal(conflicts.get(keyB1)?.[0].id, 'ev-a1');
  assert.equal(conflicts.get(keyB2)?.length, 1);
  assert.equal(conflicts.has(keyFree), false, 'Free events must be ignored');
  assert.equal(conflicts.has(keyAdj), false, 'Adjacent slots (12:00 == 12:00) must not conflict');
});

test('buildCrossAccountHoldEvents creates private busy holds without leaking title/guests and stays idempotent', async () => {
  const { buildCrossAccountHoldEvents } = await import('./calendarLogic');
  const source: EnrichedCalendarEvent = {
    id: 'ev_secret_1',
    title: 'Negociação Confidencial Salário',
    description: 'Detalhes confidenciais',
    guests: [{ email: 'ceo@empresa.com' }],
    start: '2026-12-10T14:00:00.000Z',
    end: '2026-12-10T15:00:00.000Z',
    calendarId: 'produto@empresa.com::primary',
    accountId: 'produto@empresa.com',
    accountEmail: 'produto@empresa.com',
    busyStatus: 'busy',
  };
  const accounts = [
    { id: 'produto@empresa.com', email: 'produto@empresa.com', color: '#2563EB' },
    { id: 'consultoria@studio.dev', email: 'consultoria@studio.dev', color: '#059669' },
    { id: 'freela@agencia.io', email: 'freela@agencia.io', color: '#D97706' },
  ];
  const existing: EnrichedCalendarEvent[] = [
    source,
    {
      id: 'ev_already_blocked',
      title: 'Ocupado (Compromisso em outra conta)',
      start: '2026-12-10T14:00:00.000Z',
      end: '2026-12-10T15:00:00.000Z',
      calendarId: 'freela@agencia.io::primary',
      accountId: 'freela@agencia.io',
      accountEmail: 'freela@agencia.io',
      busyStatus: 'busy',
    },
  ];

  const holds = buildCrossAccountHoldEvents(source, accounts, existing);
  assert.equal(holds.length, 1);
  assert.equal(holds[0].accountId, 'consultoria@studio.dev');
  assert.equal(holds[0].visibility, 'private');
  assert.equal(holds[0].sendUpdates, 'none');
  assert.equal(holds[0].title, 'Ocupado (Compromisso em outra conta)');
  assert.equal(holds[0].guests, undefined);
  assert.equal(holds[0].title.includes('Confidencial'), false);
  assert.equal(holds[0].mirroredFromEventId, 'ev_secret_1');
});

test('findNextFreeSlotsAcrossAccounts merges busy times from multiple accounts and ignores free events', async () => {
  const { findNextFreeSlotsAcrossAccounts } = await import('./calendarLogic');
  const day = new Date(2026, 11, 10, 0, 0, 0, 0);
  const mkLocal = (h: number, m = 0) => new Date(2026, 11, 10, h, m, 0, 0).toISOString();

  const events: EnrichedCalendarEvent[] = [
    {
      id: 'b1',
      title: 'Daily Conta A',
      start: mkLocal(8, 0),
      end: mkLocal(9, 0),
      calendarId: 'primary',
      accountId: 'a@empresa.com',
      busyStatus: 'busy',
    },
    {
      id: 'b2',
      title: 'Call Conta B',
      start: mkLocal(8, 45),
      end: mkLocal(10, 15),
      calendarId: 'cal_b',
      accountId: 'b@studio.dev',
      busyStatus: 'busy',
    },
    {
      id: 'free_lunch',
      title: 'Lembrete livre',
      start: mkLocal(10, 15),
      end: mkLocal(11, 30),
      calendarId: 'primary',
      accountId: 'a@empresa.com',
      busyStatus: 'free',
    },
  ];

  const slots = findNextFreeSlotsAcrossAccounts(events, {
    date: day,
    durationMinutes: 60,
    workStartHour: 8,
    workEndHour: 18,
    maxSlots: 2,
  });

  assert.equal(slots.length, 2);
  assert.equal(slots[0].dateStr, '2026-12-10');
  assert.equal(slots[0].startTime, '10:15');
  assert.equal(slots[0].endTime, '11:15');
});

test('deduplicateCrossAccountCalendars removes shared primary copies, duplicate holidays, and keeps owner copy', () => {
  const cals = [
    {
      id: 'chris@gmail.com::primary',
      rawCalendarId: 'primary',
      name: 'Chris Pessoal',
      color: '#2563EB',
      checked: true,
      accessRole: 'owner' as const,
      accountId: 'chris@gmail.com',
      accountEmail: 'chris@gmail.com',
    },
    {
      id: 'chris@gobots.com.br::chris@gmail.com',
      rawCalendarId: 'chris@gmail.com',
      name: 'Chris Pessoal (compartilhada)',
      color: '#7C3AED',
      checked: true,
      accessRole: 'reader' as const,
      accountId: 'chris@gobots.com.br',
      accountEmail: 'chris@gobots.com.br',
    },
    {
      id: 'chris@gmail.com::pt.brazilian#holiday@group.v.calendar.google.com',
      rawCalendarId: 'pt.brazilian#holiday@group.v.calendar.google.com',
      name: 'Feriados no Brasil',
      color: '#0B8043',
      checked: true,
      accessRole: 'reader' as const,
      accountId: 'chris@gmail.com',
      accountEmail: 'chris@gmail.com',
    },
    {
      id: 'chris@gobots.com.br::pt.brazilian#holiday@group.v.calendar.google.com',
      rawCalendarId: 'pt.brazilian#holiday@group.v.calendar.google.com',
      name: 'Feriados no Brasil',
      color: '#0B8043',
      checked: false,
      accessRole: 'reader' as const,
      accountId: 'chris@gobots.com.br',
      accountEmail: 'chris@gobots.com.br',
    },
    {
      id: 'chris@gobots.com.br::equipe@group.calendar.google.com',
      rawCalendarId: 'equipe@group.calendar.google.com',
      name: 'Equipe Engenharia',
      color: '#EA580C',
      checked: true,
      accessRole: 'reader' as const,
      accountId: 'chris@gobots.com.br',
      accountEmail: 'chris@gobots.com.br',
    },
    {
      id: 'site@diaestudio.com::equipe@group.calendar.google.com',
      rawCalendarId: 'equipe@group.calendar.google.com',
      name: 'Equipe Engenharia',
      color: '#EA580C',
      checked: true,
      accessRole: 'owner' as const,
      accountId: 'site@diaestudio.com',
      accountEmail: 'site@diaestudio.com',
    },
  ];

  const deduped = deduplicateCrossAccountCalendars(cals);
  assert.equal(deduped.length, 3);
  assert.ok(deduped.some((c) => c.id === 'chris@gmail.com::primary'));
  assert.ok(!deduped.some((c) => c.id === 'chris@gobots.com.br::chris@gmail.com'));
  assert.equal(
    deduped.filter((c) => c.rawCalendarId === 'pt.brazilian#holiday@group.v.calendar.google.com').length,
    1,
  );
  const team = deduped.find((c) => c.rawCalendarId === 'equipe@group.calendar.google.com');
  assert.equal(team?.accessRole, 'owner');
  assert.equal(team?.accountEmail, 'site@diaestudio.com');
});

test('deduplicateUnifiedCalendarEvents collapses cross-invited iCalUID events and holidays while preserving distinct conflicts', () => {
  const start = new Date(2026, 11, 14, 15, 0).toISOString();
  const end = new Date(2026, 11, 14, 16, 0).toISOString();
  const events: EnrichedCalendarEvent[] = [
    {
      id: 'ev_work',
      title: 'Sync Semanal Produto',
      start,
      end,
      calendarId: 'chris@gobots.com.br::primary',
      accountId: 'chris@gobots.com.br',
      accountEmail: 'chris@gobots.com.br',
      iCalUID: 'uid-sync-123@google.com',
      meetLink: 'https://meet.google.com/abc-defg-hij',
    },
    {
      id: 'ev_dia',
      title: 'Sync Semanal Produto',
      start,
      end,
      calendarId: 'site@diaestudio.com::primary',
      accountId: 'site@diaestudio.com',
      accountEmail: 'site@diaestudio.com',
      iCalUID: 'uid-sync-123@google.com',
    },
    {
      id: 'ev_other_meeting',
      title: 'Dentista Pessoal',
      start,
      end,
      calendarId: 'chris@gmail.com::primary',
      accountId: 'chris@gmail.com',
      accountEmail: 'chris@gmail.com',
      iCalUID: 'uid-dentista-999@google.com',
    },
  ];

  const unified = deduplicateUnifiedCalendarEvents(events);
  assert.equal(unified.length, 2);
  const synced = unified.find((e) => e.iCalUID === 'uid-sync-123@google.com');
  assert.ok(synced);
  assert.equal(synced.meetLink, 'https://meet.google.com/abc-defg-hij');
  assert.deepEqual(synced.alsoInAccounts, ['site@diaestudio.com']);
});

test('deduplicateUnifiedCalendarEvents collapses mirrored busy holds into mirroredInAccounts', () => {
  const start = new Date(2026, 11, 14, 14, 0).toISOString();
  const end = new Date(2026, 11, 14, 15, 0).toISOString();
  const events: EnrichedCalendarEvent[] = [
    {
      id: 'ev_real_gobots',
      title: 'Planning Sprint 12',
      start,
      end,
      calendarId: 'chris@gobots.com.br::primary',
      accountId: 'chris@gobots.com.br',
      accountEmail: 'chris@gobots.com.br',
      meetLink: 'https://meet.google.com/pln-sp12-ok',
    },
    {
      id: 'ev_hold_dia',
      title: 'Ocupado (Compromisso em outra conta)',
      start,
      end,
      calendarId: 'site@diaestudio.com::primary',
      accountId: 'site@diaestudio.com',
      accountEmail: 'site@diaestudio.com',
      mirroredFromEventId: 'ev_real_gobots',
      busyStatus: 'busy',
    },
    {
      id: 'ev_hold_personal_by_title',
      title: 'Ocupado (Compromisso em outra conta)',
      start,
      end,
      calendarId: 'chris@gmail.com::primary',
      accountId: 'chris@gmail.com',
      accountEmail: 'chris@gmail.com',
      busyStatus: 'busy',
    },
  ];

  const unified = deduplicateUnifiedCalendarEvents(events);
  assert.equal(unified.length, 1);
  assert.equal(unified[0].id, 'ev_real_gobots');
  assert.deepEqual(
    [...(unified[0].mirroredInAccounts || [])].sort(),
    ['chris@gmail.com', 'site@diaestudio.com'],
  );
  assert.equal(unified[0].alsoInAccounts, undefined);
});

test('deduplicateUnifiedCalendarEvents merges identical cross-account titles without iCalUID and formats free slots', () => {
  const start = new Date(2026, 11, 15, 11, 0).toISOString();
  const end = new Date(2026, 11, 15, 12, 0).toISOString();
  const input: EnrichedCalendarEvent[] = [
    {
      id: 'ev_a',
      title: '1:1 Produto',
      start,
      end,
      calendarId: 'chris@gobots.com.br::primary',
      accountId: 'chris@gobots.com.br',
      accountEmail: 'chris@gobots.com.br',
    },
    {
      id: 'ev_b',
      title: '1:1 Produto',
      start,
      end,
      calendarId: 'site@diaestudio.com::primary',
      accountId: 'site@diaestudio.com',
      accountEmail: 'site@diaestudio.com',
      description: 'Pauta detalhada',
    },
  ];
  const unified = deduplicateUnifiedCalendarEvents(input);

  assert.equal(unified.length, 1);
  assert.equal(unified[0].description, 'Pauta detalhada');
  assert.deepEqual(unified[0].alsoInAccounts, ['chris@gobots.com.br']);

  const emptySummary = formatFreeSlotsSummaryText([]);
  assert.match(emptySummary, /Não há horários livres/);

  const filledSummary = formatFreeSlotsSummaryText([
    {
      dateStr: '2026-12-15',
      startTime: '14:00',
      endTime: '15:00',
      startIso: start,
      endIso: end,
      label: 'Hoje 14:00 - 15:00',
    },
  ]);
  assert.match(filledSummary, /• Hoje 14:00 - 15:00/);
});

test('detectCrossAccountConflicts flags overlap between personal event and subscribed corporate sub-calendar', () => {
  const start = new Date(2026, 11, 19, 12, 0).toISOString();
  const end = new Date(2026, 11, 19, 13, 0).toISOString();
  const conflicts = detectCrossAccountConflicts([
    {
      id: 'ev_lunch',
      title: 'Almoço',
      start,
      end,
      calendarId: 'chrisllan.santos@gmail.com::primary',
      rawCalendarId: 'primary',
      accountId: 'chrisllan.santos@gmail.com',
      accountEmail: 'chrisllan.santos@gmail.com',
    },
    {
      id: 'ev_gobots_sub',
      title: 'Ocupado',
      start,
      end,
      calendarId: 'chrisllan.santos@gmail.com::chris@gobots.com.br',
      rawCalendarId: 'chris@gobots.com.br',
      accountId: 'chrisllan.santos@gmail.com',
      accountEmail: 'chrisllan.santos@gmail.com',
    },
  ]);

  assert.equal(conflicts.size, 2);
});




