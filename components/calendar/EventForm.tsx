import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, Bell, Check, Clock, FileText, HardDrive, Paperclip, Repeat, Video, X,
} from 'lucide-react';
import MinimalSelect from '../MinimalSelect';
import {
  bridge,
  type CalendarListEntry,
  type ContactItem,
  type EventGuest,
  type TaskItem,
  type TaskRecurrence,
} from '../../utils/GASBridge';
import type { ConnectedAccountRecord } from '../../utils/accountsStore';
import type { EnrichedDriveItem } from '../../utils/driveLogic';
import {
  CALENDAR_EVENT_COLORS,
  CalendarAttachment,
  CalendarEntryType,
  CalendarGuestPermissions,
  CalendarRecurrenceRule,
  EnrichedCalendarEvent,
  buildRRuleFromRecurrence,
  deduplicateUnifiedCalendarEvents,
  findConflictingEvents,
  findNextFreeSlotsAcrossAccounts,
  getBaseCalendarEventId,
  isLocalCalendarId,
} from '../../utils/calendarLogic';
import { toTaskDay } from '../../utils/tasksLogic';
import CalendarPicker from './CalendarPicker';
import Dialog from './Dialog';
import FindTime from './FindTime';
import { ENTRY_TYPE_META } from './entryTypes';
import {
  accountIdOf,
  calendarOf,
  dateFromInput,
  errorText,
  inputDate,
  inputTime,
  pickDefaultCalendar,
  recurringMoveNote,
  type ThemeTokens,
} from './calendarUi';
import type { EventActions } from './useEventActions';

export interface EventFormInit {
  original?: EnrichedCalendarEvent;
  type: CalendarEntryType;
  start: Date;
  end: Date;
  title?: string;
  calendarId: string;
  guest?: ContactItem;
}

interface Props {
  init: EventFormInit;
  events: EnrichedCalendarEvent[];
  calendars: CalendarListEntry[];
  accounts: ConnectedAccountRecord[];
  files: EnrichedDriveItem[];
  selectedAccountId: string;
  actions: EventActions;
  isDarkMode: boolean;
  t: ThemeTokens;
  showToast?: (msg: string) => void;
  onTasksChanged: (tasks: TaskItem[]) => void;
  onClose: () => void;
}

const DEFAULT_DESCRIPTION: Partial<Record<CalendarEntryType, string>> = {
  focusTime: 'Horário reservado para concentração profunda. Notificações silenciadas.',
  outOfOffice: 'Estarei ausente do escritório neste período. Convites serão recusados automaticamente.',
};
const DEFAULT_TITLE: Partial<Record<CalendarEntryType, string>> = {
  focusTime: 'Bloco de Foco (Deep Work)',
  outOfOffice: 'Ausente do escritório',
};

export default function EventForm({
  init,
  events,
  calendars,
  accounts,
  files,
  selectedAccountId,
  actions,
  isDarkMode,
  t,
  showToast,
  onTasksChanged,
  onClose,
}: Props) {
  const { borderSubtle, textMuted, hoverItem, cardSurface } = t;
  const original = init.original;
  const editingId = original?.id || null;
  const [entryType, setEntryType] = useState<CalendarEntryType>(init.type);
  const [modalTab, setModalTab] = useState<'details' | 'findTime'>('details');
  const [evTitle, setEvTitle] = useState(original?.title ?? (init.title || DEFAULT_TITLE[init.type] || ''));
  const [evDate, setEvDate] = useState(inputDate(init.start));
  const [evEndDate, setEvEndDate] = useState(inputDate(init.end));
  const [evStartTime, setEvStartTime] = useState(inputTime(init.start));
  const [evEndTime, setEvEndTime] = useState(inputTime(init.end));
  const [evIsAllDay, setEvIsAllDay] = useState(original ? Boolean(original.isAllDay) : init.type === 'outOfOffice');
  const [evRecurrence, setEvRecurrence] = useState<CalendarRecurrenceRule>(original?.recurrenceRule || 'none');
  const [evRecurrenceUntil, setEvRecurrenceUntil] = useState(original?.recurrenceUntil || '');
  const [evCalendarId, setEvCalendarId] = useState(init.calendarId);
  const [evColor, setEvColor] = useState(original?.color || ENTRY_TYPE_META[init.type].defaultColor);
  const [evLocation, setEvLocation] = useState(original?.location || '');
  const [evDesc, setEvDesc] = useState(original ? original.description || '' : DEFAULT_DESCRIPTION[init.type] || '');
  const [evMeetLink, setEvMeetLink] = useState(original?.meetLink || '');
  const [evGuests, setEvGuests] = useState<EventGuest[]>(
    original?.guests ||
      (init.guest
        ? [{ name: init.guest.name, email: init.guest.email, avatar: init.guest.avatar, responseStatus: 'needsAction' }]
        : []),
  );
  const [evGuestPermissions, setEvGuestPermissions] = useState<CalendarGuestPermissions>(
    original?.guestPermissions || { canModify: false, canInviteOthers: true, canSeeOtherGuests: true },
  );
  const [evAttachments, setEvAttachments] = useState<CalendarAttachment[]>(original?.attachments || []);
  const [showDrivePicker, setShowDrivePicker] = useState(false);
  const [openingGooglePicker, setOpeningGooglePicker] = useState(false);
  const [drivePickerFiles, setDrivePickerFiles] = useState<EnrichedDriveItem[]>(files);
  const [findTimeDurationMins, setFindTimeDurationMins] = useState<number | null>(null);
  const [guestSearch, setGuestSearch] = useState('');
  const [guestResults, setGuestResults] = useState<ContactItem[]>([]);
  const [evAutoDecline, setEvAutoDecline] = useState(original?.autoDeclineMeetings ?? true);
  const [evNotificationMins, setEvNotificationMins] = useState(original?.notificationMinutes);
  const [evVisibility, setEvVisibility] = useState<'default' | 'public' | 'private'>(original?.visibility || 'default');
  const [evBusyStatus, setEvBusyStatus] = useState<'busy' | 'free'>(original?.busyStatus || 'busy');
  const [evSendUpdates, setEvSendUpdates] = useState<'all' | 'externalOnly' | 'none'>('all');
  const [evMirrorBusyHold, setEvMirrorBusyHold] = useState(false);
  const [creatingMeetSpace, setCreatingMeetSpace] = useState(false);
  const [saving, setSaving] = useState(false);
  const chosenCalendar = calendarOf(calendars, evCalendarId);
  const chosenAccountId = chosenCalendar ? accountIdOf(chosenCalendar) || undefined : undefined;

  useEffect(() => {
    if (guestSearch.trim().length < 2) {
      setGuestResults([]);
      return;
    }
    let stale = false;
    bridge.searchContacts(guestSearch).then((res) => {
      if (!stale) setGuestResults(res);
    });
    return () => {
      stale = true;
    };
  }, [guestSearch]);

  useEffect(() => {
    if (!showDrivePicker) return;
    bridge
      .getAllDriveItems()
      .then((items) => {
        if (items && items.length > 0) setDrivePickerFiles(items.filter((i) => !i.trashed && i.type !== 'folder'));
      })
      .catch(() => {
        /* keeps the files already loaded */
      });
  }, [showDrivePicker]);

  const handleAttachViaGooglePicker = async () => {
    if (openingGooglePicker) return;
    setOpeningGooglePicker(true);
    try {
      const result = await bridge.openDrivePicker({
        accountId: chosenAccountId || (selectedAccountId !== 'all' ? selectedAccountId : undefined),
        multiSelect: true,
        title: 'Anexar arquivos do Google Drive',
      });
      if (result.requiresAuth) {
        showToast?.('Conecte uma conta Google para abrir o Google Picker.');
        return;
      }
      if (result.cancelled || result.pickedItems.length === 0) return;

      setDrivePickerFiles(result.allItems.filter((i) => !i.trashed && i.type !== 'folder'));
      setEvAttachments((prev) => {
        const existingIds = new Set(prev.map((a) => a.id));
        const added: CalendarAttachment[] = result.pickedItems
          .filter((item) => !existingIds.has(item.id))
          .map((item) => ({ id: item.id, name: item.name, type: item.type, url: item.webViewLink || item.url }));
        return [...prev, ...added];
      });
      showToast?.(
        result.pickedItems.length === 1
          ? `"${result.pickedItems[0].name}" anexado via Google Picker.`
          : `${result.pickedItems.length} arquivos anexados via Google Picker.`,
      );
    } catch (err) {
      showToast?.(errorText(err, 'Não foi possível abrir o Google Picker.'));
    } finally {
      setOpeningGooglePicker(false);
    }
  };

  const handleCreateMeetSpace = async () => {
    if (creatingMeetSpace) return;
    setCreatingMeetSpace(true);
    try {
      const space = await bridge.createRealMeetSpace({ accountId: chosenAccountId });
      if (space?.meetingUri) {
        setEvMeetLink(space.meetingUri);
        showToast?.('Videoconferência do Google Meet adicionada.');
      } else {
        showToast?.('A sala do Google Meet não foi criada.');
      }
    } catch (err) {
      showToast?.(errorText(err, 'Não foi possível criar a sala do Google Meet.'));
    } finally {
      setCreatingMeetSpace(false);
    }
  };

  const range = () => {
    const start = dateFromInput(evDate, evIsAllDay ? '00:00' : evStartTime);
    const end = dateFromInput(evEndDate || evDate, evIsAllDay ? '00:00' : evEndTime);
    if (!start || !end) return null;
    if (evIsAllDay) {
      if (end < start) end.setTime(start.getTime());
      end.setHours(23, 59, 59, 999);
    } else if (end <= start) {
      end.setTime(start.getTime() + 45 * 60000);
    }
    return { start, end };
  };

  const handleSaveEvent = async () => {
    if (saving) return;
    const times = range();
    if (!times) {
      showToast?.('Informe uma data válida.');
      return;
    }
    const title = evTitle.trim() || ENTRY_TYPE_META[entryType].label;
    setSaving(true);
    try {
      if (entryType === 'task' && !editingId) {
        const recurrence: TaskRecurrence =
          evRecurrence === 'weekdays' ? 'daily' : evRecurrence === 'biweekly' ? 'weekly' : (evRecurrence as TaskRecurrence);
        const res = await bridge.createTask(title, evDesc, '@default', toTaskDay(times.start.toISOString()), undefined, {
          time: evIsAllDay ? undefined : evStartTime,
          recurrence,
        });
        if (!res.success) return;
        onTasksChanged(await bridge.getTasks('all'));
        showToast?.(res.task.accountId ? 'Tarefa criada no Google Tarefas.' : 'Tarefa salva somente neste dispositivo.');
        onClose();
        return;
      }

      const payload: EnrichedCalendarEvent = {
        id: editingId || `ev_${Date.now()}`,
        title,
        start: times.start.toISOString(),
        end: times.end.toISOString(),
        isAllDay: evIsAllDay,
        calendarId: evCalendarId,
        rawCalendarId: chosenCalendar?.rawCalendarId,
        accountId: chosenAccountId,
        accountEmail: chosenCalendar?.accountEmail,
        accountColor: chosenCalendar?.accountColor || chosenCalendar?.color,
        color: evColor,
        location: evLocation,
        description: evDesc,
        meetLink: evMeetLink || undefined,
        guests: evGuests,
        guestPermissions: evGuests.length > 0 ? evGuestPermissions : undefined,
        attachments: evAttachments.length > 0 ? evAttachments : undefined,
        entryType,
        recurrenceRule: evRecurrence,
        recurrenceUntil: evRecurrence !== 'none' && evRecurrenceUntil ? evRecurrenceUntil : undefined,
        recurrence: buildRRuleFromRecurrence(evRecurrence, evRecurrenceUntil || undefined),
        autoDeclineMeetings: entryType === 'focusTime' || entryType === 'outOfOffice' ? evAutoDecline : undefined,
        ...(evNotificationMins === undefined ? {} : { notificationMinutes: evNotificationMins }),
        visibility: evVisibility,
        busyStatus: evBusyStatus,
        sendUpdates: evGuests.length > 0 ? evSendUpdates : undefined,
      };
      const ok = original
        ? await actions.saveEdit(original, payload, evMirrorBusyHold)
        : await actions.create(payload, evMirrorBusyHold);
      if (ok) onClose();
    } catch (err) {
      showToast?.(errorText(err, 'Não foi possível salvar.'));
    } finally {
      setSaving(false);
    }
  };

  const modalDurationMins = useMemo(() => {
    if (evIsAllDay) return 60;
    const start = dateFromInput(evDate, evStartTime);
    const end = dateFromInput(evDate, evEndTime);
    const diff = start && end ? (end.getTime() - start.getTime()) / 60000 : 0;
    return diff >= 15 ? diff : 45;
  }, [evDate, evStartTime, evEndTime, evIsAllDay]);

  const freeSlotsAcrossAccounts = useMemo(() => {
    const day = dateFromInput(evDate);
    if (entryType === 'task' || evIsAllDay || !day) return [];
    return findNextFreeSlotsAcrossAccounts(events, {
      date: day,
      durationMinutes: modalDurationMins,
      maxSlots: 4,
      excludeEventId: editingId || undefined,
      minStartMs: Date.now(),
    });
  }, [entryType, evIsAllDay, evDate, events, modalDurationMins, editingId]);

  const modalConflicts = useMemo(() => {
    const times = range();
    if (entryType === 'task' || !times) return [];
    const others = original
      ? events.filter(
          (e) =>
            getBaseCalendarEventId(e.id) !== getBaseCalendarEventId(original.id) &&
            !(original.iCalUID && e.iCalUID === original.iCalUID && e.start === original.start),
        )
      : events;
    return deduplicateUnifiedCalendarEvents(findConflictingEvents(others, times.start, times.end));
  }, [entryType, evDate, evEndDate, evStartTime, evEndTime, evIsAllDay, events, original]);

  const findTimeEmails = Array.from(
    new Set([...accounts.map((a) => a.email), ...evGuests.map((g) => g.email)].map((e) => e.trim().toLowerCase())),
  ).filter((e) => e.includes('@'));

  return (
    <Dialog
      label={editingId ? 'Editar evento' : 'Novo evento'}
      testId="calendar-event-modal"
      onClose={onClose}
      className={`w-full max-w-xl rounded-3xl border ${cardSurface} shadow-2xl overflow-hidden flex flex-col max-h-full`}
    >
                {/* Modal Header */}
                <div className={`px-4 sm:px-6 py-3.5 border-b ${borderSubtle} flex items-center justify-between gap-2`}>
                  <div className="flex flex-wrap items-center gap-1 min-w-0">
                    {(Object.keys(ENTRY_TYPE_META) as CalendarEntryType[]).map((tKey) => (
                      <button
                        key={tKey}
                        type="button"
                        data-testid={`modal-type-${tKey}`}
                        onClick={() => {
                          setEntryType(tKey);
                          if (tKey === 'task') setModalTab('details');
                          else if (evCalendarId === 'tasks') {
                            setEvCalendarId(pickDefaultCalendar(calendars, selectedAccountId, null)?.id || 'primary');
                          }
                          setEvColor(ENTRY_TYPE_META[tKey].defaultColor);
                        }}
                        className={`px-2.5 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all ${
                          entryType === tKey
                            ? 'bg-[#1A73E8] text-white shadow-sm'
                            : `${textMuted} ${hoverItem}`
                        }`}
                      >
                        {ENTRY_TYPE_META[tKey].icon}
                        <span>{ENTRY_TYPE_META[tKey].label}</span>
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={() => onClose()}
                    className={`p-1.5 rounded-full shrink-0 ${hoverItem}`}
                    aria-label="Fechar modal"
                  >
                    <X size={18} />
                  </button>
                </div>

                {/* Modal Sub-tabs: Detalhes do evento | Encontrar um horário */}
                <div className={`px-6 border-b ${borderSubtle} flex items-center gap-6 text-xs font-semibold`}>
                  <button
                    type="button"
                    onClick={() => setModalTab('details')}
                    className={`py-2.5 border-b-2 transition-colors ${
                      modalTab === 'details'
                        ? `border-[#1A73E8] ${t.accent}`
                        : `border-transparent ${textMuted}`
                    }`}
                  >
                    Detalhes do registro
                  </button>
                  <button
                    type="button"
                    data-testid="modal-tab-find-time"
                    onClick={() => setModalTab('findTime')}
                    className={`py-2.5 border-b-2 flex items-center gap-1.5 transition-colors ${
                      modalTab === 'findTime'
                        ? `border-[#1A73E8] ${t.accent}`
                        : `border-transparent ${textMuted}`
                    }`}
                  >
                    <Clock size={13} />
                    Encontrar um horário
                  </button>
                </div>

                {/* Modal Content */}
                <div className="p-6 overflow-y-auto custom-scrollbar space-y-4 text-xs flex-1">
                  {modalTab === 'details' ? (
                    <>
                      <input
                        data-testid="event-title-input"
                        type="text"
                        value={evTitle}
                        onChange={(e) => setEvTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && evTitle.trim()) {
                            e.preventDefault();
                            handleSaveEvent();
                          }
                        }}
                        placeholder={`Adicionar título (${ENTRY_TYPE_META[entryType].label})`}
                        className={`w-full text-lg font-semibold pb-2 border-b ${borderSubtle} bg-transparent outline-none focus:border-[#1A73E8]`}
                        autoFocus
                      />

                      {entryType !== 'task' && (
                        <div className="space-y-1.5">
                          <span className={`block text-[11px] ${textMuted}`}>Conta e agenda</span>
                          <CalendarPicker
                            calendars={calendars}
                            accounts={accounts}
                            value={evCalendarId}
                            onChange={setEvCalendarId}
                            isDarkMode={isDarkMode}
                            t={t}
                          />
                          {original && evCalendarId !== original.calendarId && (
                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              <span className={textMuted}>
                                {recurringMoveNote(original, evCalendarId, calendars) || 'Salvar move o evento para esta agenda.'}
                              </span>
                              {!isLocalCalendarId(evCalendarId) && (
                                <button
                                  type="button"
                                  data-testid="form-copy-event-btn"
                                  onClick={async () => {
                                    await actions.copy(original, evCalendarId);
                                    onClose();
                                  }}
                                  className={`${t.accent} font-medium`}
                                >
                                  Só copiar o evento atual
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Date & Time Row (with Multi-day End Date) */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className={`block text-[11px] mb-1 ${textMuted}`}>Data de início</label>
                          <input
                              aria-label="Data de início"
                            data-testid="event-date-input"
                            type="date"
                            value={evDate}
                            onChange={(e) => {
                              const nextStart = e.target.value;
                              setEvDate(nextStart);
                              if (!evEndDate || evEndDate < nextStart) setEvEndDate(nextStart);
                            }}
                            className={`w-full px-3 py-2 rounded-xl border ${borderSubtle} bg-transparent outline-none`}
                          />
                        </div>
                        <div>
                          <label className={`block text-[11px] mb-1 ${textMuted}`}>Data de término</label>
                          <input
                              aria-label="Data de término"
                            data-testid="event-end-date-input"
                            type="date"
                            min={evDate || undefined}
                            value={evEndDate || evDate}
                            onChange={(e) => setEvEndDate(e.target.value)}
                            className={`w-full px-3 py-2 rounded-xl border ${borderSubtle} bg-transparent outline-none`}
                          />
                        </div>
                        {!evIsAllDay && (
                          <>
                            <div>
                              <label className={`block text-[11px] mb-1 ${textMuted}`}>Hora de início</label>
                              <input
                              aria-label="Hora de início"
                                data-testid="event-start-time-input"
                                type="time"
                                value={evStartTime}
                                onChange={(e) => setEvStartTime(e.target.value)}
                                className={`w-full px-3 py-2 rounded-xl border ${borderSubtle} bg-transparent outline-none`}
                              />
                            </div>
                            <div>
                              <label className={`block text-[11px] mb-1 ${textMuted}`}>Hora de término</label>
                              <input
                              aria-label="Hora de término"
                                data-testid="event-end-time-input"
                                type="time"
                                value={evEndTime}
                                onChange={(e) => setEvEndTime(e.target.value)}
                                className={`w-full px-3 py-2 rounded-xl border ${borderSubtle} bg-transparent outline-none`}
                              />
                            </div>
                          </>
                        )}
                      </div>

                      {freeSlotsAcrossAccounts.length > 0 && (
                        <div data-testid="calendar-free-slots-bar" className="flex flex-wrap items-center gap-1.5">
                          <span className={`text-[11px] font-medium ${textMuted}`}>
                            Livres em todas as contas:
                          </span>
                          {freeSlotsAcrossAccounts.map((slot) => (
                            <button
                              key={`${slot.dateStr}_${slot.startTime}`}
                              type="button"
                              onClick={() => {
                                setEvDate(slot.dateStr);
                                setEvEndDate(slot.dateStr);
                                setEvStartTime(slot.startTime);
                                setEvEndTime(slot.endTime);
                              }}
                              className={`px-2 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
                                isDarkMode
                                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                                  : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              }`}
                            >
                              {slot.label}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Real-time Conflict Warning */}
                      {modalConflicts.length > 0 && (
                        <div
                          data-testid="calendar-conflict-warning"
                          className={`p-3 rounded-2xl border flex flex-wrap items-center justify-between gap-2 ${
                            isDarkMode
                              ? 'border-amber-500/40 bg-amber-500/10'
                              : 'border-amber-400/80 bg-amber-50'
                          }`}
                        >
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            <AlertTriangle
                              size={15}
                              className={`shrink-0 mt-0.5 ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}
                            />
                            <div className="min-w-0">
                              <div className={`font-semibold ${isDarkMode ? 'text-amber-300' : 'text-amber-900'}`}>
                                Conflito com{' '}
                                {modalConflicts.length === 1
                                  ? '1 compromisso'
                                  : `${modalConflicts.length} compromissos`}
                              </div>
                              <div className={`text-[11px] truncate ${isDarkMode ? 'text-amber-100/80' : 'text-amber-800'}`}>
                                {modalConflicts
                                  .slice(0, 2)
                                  .map((c) => (c.accountEmail ? `${c.accountEmail}: ${c.title}` : c.title))
                                  .join(' · ')}
                                {modalConflicts.some((c) => c.autoDeclineMeetings)
                                  ? ' (Recusa automática ativa)'
                                  : ''}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            data-testid="conflict-find-time-btn"
                            onClick={() => setModalTab('findTime')}
                            className={`px-2.5 py-1 rounded-lg font-semibold text-[11px] shrink-0 transition-colors ${
                              isDarkMode
                                ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-200'
                                : 'bg-amber-200/90 hover:bg-amber-300 text-amber-950'
                            }`}
                          >
                            Ver horários livres
                          </button>
                        </div>
                      )}

                      {original?.recurringEventId && (
                        <p className={`text-[11px] ${textMuted}`}>
                          Evento de uma série. Uma nova repetição só vale se você escolher "Todos" ao salvar.
                        </p>
                      )}

                      {/* All-day & Recurrence */}
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            data-testid="event-allday-checkbox"
                            type="checkbox"
                            checked={evIsAllDay}
                            onChange={(e) => setEvIsAllDay(e.target.checked)}
                            className="rounded"
                          />
                          <span>Dia inteiro</span>
                        </label>

                        <div className="flex items-center gap-2">
                          <Repeat size={14} className={textMuted} />
                          <MinimalSelect
                            testId="event-recurrence-select"
                            ariaLabel="Repetição do evento"
                            value={evRecurrence}
                            onChange={(val) => setEvRecurrence(val as CalendarRecurrenceRule)}
                            isDarkMode={isDarkMode}
                            compact
                            className="min-w-[200px]"
                            options={[
                              { value: 'none', label: 'Não se repete' },
                              { value: 'daily', label: 'Todos os dias' },
                              { value: 'weekdays', label: 'Todos os dias úteis (Seg–Sex)' },
                              { value: 'weekly', label: 'Semanalmente' },
                              { value: 'biweekly', label: 'Quinzenalmente (2 semanas)' },
                              { value: 'monthly', label: 'Mensalmente' },
                              { value: 'yearly', label: 'Anualmente' },
                            ]}
                          />
                        </div>

                        {evRecurrence !== 'none' && (
                          <div className="flex items-center gap-1.5">
                            <span className={`text-[11px] ${textMuted}`}>Até</span>
                            <input
                              data-testid="event-recurrence-until-input"
                              type="date"
                              min={evDate || undefined}
                              value={evRecurrenceUntil}
                              onChange={(e) => setEvRecurrenceUntil(e.target.value)}
                              className={`px-2.5 py-1.5 rounded-xl border ${borderSubtle} bg-transparent outline-none text-xs`}
                            />
                          </div>
                        )}
                      </div>

                      {/* Focus Time / Out of Office Auto-Decline toggle */}
                      {(entryType === 'focusTime' || entryType === 'outOfOffice') && (
                        <label
                          className={`flex items-center gap-2.5 p-3 rounded-xl border ${borderSubtle} cursor-pointer`}
                        >
                          <input
                            type="checkbox"
                            checked={evAutoDecline}
                            onChange={(e) => setEvAutoDecline(e.target.checked)}
                          />
                          <span>Recusar automaticamente convites de reuniões conflitantes</span>
                        </label>
                      )}

                      {/* Google Meet Video Conferencing */}
                      {entryType === 'event' && (
                        <div className="flex items-center justify-between">
                          {evMeetLink ? (
                            <div className={`flex items-center gap-2 ${isDarkMode ? 'text-blue-400' : 'text-blue-700'} font-medium`}>
                              <Video size={15} />
                              <span>Videoconferência do Google Meet adicionada ({evMeetLink})</span>
                              <button
                                type="button"
                                onClick={() => setEvMeetLink('')}
                                className={`${isDarkMode ? 'text-red-400' : 'text-red-700'} hover:underline ml-2`}
                              >
                                Remover
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              data-testid="add-google-meet-btn"
                              disabled={creatingMeetSpace}
                              onClick={handleCreateMeetSpace}
                              className={`px-3.5 py-2 rounded-xl font-medium flex items-center gap-2 transition-colors disabled:opacity-60 ${
                                isDarkMode
                                  ? 'bg-blue-500/15 text-blue-300 hover:bg-blue-500/25'
                                  : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200'
                              }`}
                            >
                              <Video size={15} />
                              {creatingMeetSpace
                                ? 'Criando sala no Google Meet...'
                                : 'Adicionar videoconferência do Google Meet'}
                            </button>
                          )}
                        </div>
                      )}

                      {/* Guests Input */}
                      {entryType === 'event' && (
                        <div className="space-y-2">
                          <label className={`block text-[11px] ${textMuted}`}>Convidados</label>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              aria-label="Adicionar convidados"
                              value={guestSearch}
                              onChange={(e) => setGuestSearch(e.target.value)}
                              placeholder="Adicionar convidados por nome ou e-mail..."
                              className={`flex-1 px-3 py-2 rounded-xl border ${borderSubtle} bg-transparent outline-none`}
                            />
                            {guestSearch.includes('@') && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEvGuests((prev) => [
                                    ...prev,
                                    { email: guestSearch.trim(), name: guestSearch.trim().split('@')[0], responseStatus: 'needsAction' },
                                  ]);
                                  setGuestSearch('');
                                }}
                                className="px-3 py-2 rounded-xl bg-[#1A73E8] text-white font-medium"
                              >
                                Convidar
                              </button>
                            )}
                          </div>
                          {guestResults.length > 0 && (
                            <div className={`rounded-xl border ${cardSurface} p-1 flex flex-wrap gap-1`}>
                              {guestResults.map((c) => (
                                <button
                                  key={c.email}
                                  type="button"
                                  onClick={() => {
                                    if (!evGuests.some((g) => g.email === c.email)) {
                                      setEvGuests((prev) => [
                                        ...prev,
                                        { name: c.name, email: c.email, avatar: c.avatar, responseStatus: 'needsAction' },
                                      ]);
                                    }
                                    setGuestSearch('');
                                    setGuestResults([]);
                                  }}
                                  className={`px-2.5 py-1 rounded-lg bg-blue-500/15 ${isDarkMode ? 'text-blue-400' : 'text-blue-700'} text-xs font-medium`}
                                >
                                  + {c.name} ({c.email})
                                </button>
                              ))}
                            </div>
                          )}
                          {evGuests.length > 0 && (
                            <div className="space-y-2">
                              <div className="flex flex-wrap gap-1.5">
                                {evGuests.map((g) => (
                                  <span
                                    key={g.email}
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border ${borderSubtle}`}
                                  >
                                    <span>{g.name || g.email}</span>
                                    <button
                                      type="button"
                                      aria-label={`Remover ${g.email}`}
                                      onClick={() => setEvGuests((prev) => prev.filter((x) => x.email !== g.email))}
                                    >
                                      <X size={12} />
                                    </button>
                                  </span>
                                ))}
                              </div>
                              <div className={`flex flex-wrap gap-3 text-[11px] ${textMuted}`}>
                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(evGuestPermissions.canInviteOthers)}
                                    onChange={(e) =>
                                      setEvGuestPermissions((p) => ({ ...p, canInviteOthers: e.target.checked }))
                                    }
                                    className="rounded"
                                  />
                                  <span>Convidar outras pessoas</span>
                                </label>
                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(evGuestPermissions.canSeeOtherGuests)}
                                    onChange={(e) =>
                                      setEvGuestPermissions((p) => ({ ...p, canSeeOtherGuests: e.target.checked }))
                                    }
                                    className="rounded"
                                  />
                                  <span>Ver lista de convidados</span>
                                </label>
                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(evGuestPermissions.canModify)}
                                    onChange={(e) =>
                                      setEvGuestPermissions((p) => ({ ...p, canModify: e.target.checked }))
                                    }
                                    className="rounded"
                                  />
                                  <span>Editar evento</span>
                                </label>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <span className={`text-[11px] ${textMuted}`}>Notificar convidados:</span>
                                <MinimalSelect
                                  ariaLabel="Notificar convidados por e-mail"
                                  value={evSendUpdates}
                                  onChange={(val) =>
                                    setEvSendUpdates(val as 'all' | 'externalOnly' | 'none')
                                  }
                                  isDarkMode={isDarkMode}
                                  compact
                                  className="min-w-[155px]"
                                  options={[
                                    { value: 'all', label: 'Enviar para todos' },
                                    { value: 'externalOnly', label: 'Apenas externos' },
                                    { value: 'none', label: 'Não enviar e-mail' },
                                  ]}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {entryType !== 'task' && accounts.length >= 2 && (
                        <label className="flex items-center gap-2 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={evMirrorBusyHold}
                            onChange={(e) => setEvMirrorBusyHold(e.target.checked)}
                            className="rounded accent-amber-500"
                          />
                          <span>Bloquear nas outras contas (Ocupado, privado)</span>
                        </label>
                      )}

                      {/* Location & Description */}
                      <div className="grid grid-cols-1 gap-3">
                        <div>
                          <label className={`block text-[11px] mb-1 ${textMuted}`}>Local ou Sala</label>
                          <input
                              aria-label="Local ou Sala"
                            type="text"
                            value={evLocation}
                            onChange={(e) => setEvLocation(e.target.value)}
                            placeholder="Adicionar local ou sala..."
                            className={`w-full px-3 py-2 rounded-xl border ${borderSubtle} bg-transparent outline-none`}
                          />
                        </div>
                      </div>

                      <div>
                        <label className={`block text-[11px] mb-1 ${textMuted}`}>Descrição / Pauta</label>
                        <textarea
                              aria-label="Descrição / Pauta"
                          rows={2}
                          value={evDesc}
                          onChange={(e) => setEvDesc(e.target.value)}
                          placeholder="Adicionar descrição, links de documentos ou pauta..."
                          className={`w-full px-3 py-2 rounded-xl border ${borderSubtle} bg-transparent outline-none resize-none`}
                        />
                      </div>

                      {/* Drive Attachments Picker */}
                      {entryType !== 'task' && (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className={`text-[11px] ${textMuted}`}>Anexos do Drive</span>
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                data-testid="event-google-picker-btn"
                                disabled={openingGooglePicker}
                                onClick={handleAttachViaGooglePicker}
                                className={`inline-flex items-center gap-1 min-h-[28px] px-2 rounded-lg text-[11px] font-medium ${t.accent} hover:bg-[#1A73E8]/10 disabled:opacity-50`}
                              >
                                <HardDrive size={12} />
                                {openingGooglePicker ? 'Abrindo…' : 'Google Picker'}
                              </button>
                              <button
                                type="button"
                                data-testid="event-attach-drive-btn"
                                onClick={() => setShowDrivePicker((v) => !v)}
                                className={`inline-flex items-center gap-1 min-h-[28px] text-[11px] font-medium ${t.accent} hover:underline`}
                              >
                                <Paperclip size={12} />
                                {showDrivePicker ? 'Fechar lista' : 'Anexar do Drive'}
                              </button>
                            </div>
                          </div>
                          {evAttachments.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {evAttachments.map((att) => (
                                <span
                                  key={att.id}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border ${borderSubtle} text-[11px]`}
                                >
                                  <FileText size={12} className={`${t.accent} shrink-0`} />
                                  <span className="max-w-[200px] truncate">{att.name}</span>
                                  <button
                                    type="button"
                                    aria-label={`Remover anexo ${att.name}`}
                                    onClick={() =>
                                      setEvAttachments((prev) => prev.filter((a) => a.id !== att.id))
                                    }
                                  >
                                    <X size={12} />
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}
                          {showDrivePicker && (
                            <div className={`rounded-xl border ${borderSubtle} p-2 max-h-32 overflow-y-auto custom-scrollbar space-y-1`}>
                              {drivePickerFiles.length === 0 ? (
                                <p className={`text-[11px] text-center py-2 ${textMuted}`}>
                                  Nenhum arquivo disponível no Drive.
                                </p>
                              ) : (
                                drivePickerFiles.slice(0, 12).map((file) => {
                                  const alreadyAttached = evAttachments.some((a) => a.id === file.id);
                                  return (
                                    <button
                                      key={file.id}
                                      type="button"
                                      onClick={() => {
                                        if (!alreadyAttached) {
                                          setEvAttachments((prev) => [
                                            ...prev,
                                            { id: file.id, name: file.name, type: file.type },
                                          ]);
                                        }
                                        setShowDrivePicker(false);
                                      }}
                                      disabled={alreadyAttached}
                                      className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-xs ${hoverItem} disabled:opacity-50`}
                                    >
                                      <span className="truncate">{file.name}</span>
                                      <span className={`text-[10px] shrink-0 ${textMuted}`}>
                                        {alreadyAttached ? 'Anexado' : '+ Anexar'}
                                      </span>
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Notification, Busy/Free & Visibility Row */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className={`block text-[11px] mb-1 ${textMuted}`}>Notificação</label>
                          <div className="flex items-center gap-1.5">
                            <Bell size={13} className={textMuted} />
                            <MinimalSelect
                              ariaLabel="Notificação"
                              testId="event-notification-select"
                              value={String(evNotificationMins ?? 'default')}
                              onChange={(val) => setEvNotificationMins(val === 'default' ? undefined : Number(val))}
                              isDarkMode={isDarkMode}
                              compact
                              className="flex-1 min-w-0"
                              options={[
                                ...(original?.notificationMinutes === undefined
                                  ? [{ value: 'default', label: 'Padrão da agenda' }]
                                  : []),
                                ...Array.from(new Set([5, 10, 15, 30, 60, original?.notificationMinutes ?? 5]))
                                  .sort((x, y) => x - y)
                                  .map((m) => ({ value: String(m), label: m === 60 ? '1 hora antes' : `${m} minutos antes` })),
                              ]}
                            />
                          </div>
                        </div>

                        <div>
                          <label className={`block text-[11px] mb-1 ${textMuted}`}>Disponibilidade</label>
                          <MinimalSelect
                            ariaLabel="Disponibilidade"
                            value={evBusyStatus}
                            onChange={(val) => setEvBusyStatus(val as 'busy' | 'free')}
                            isDarkMode={isDarkMode}
                            compact
                            className="w-full"
                            options={[
                              { value: 'busy', label: 'Ocupado' },
                              { value: 'free', label: 'Disponível (Livre)' },
                            ]}
                          />
                        </div>

                        <div>
                          <label className={`block text-[11px] mb-1 ${textMuted}`}>Visibilidade</label>
                          <MinimalSelect
                            ariaLabel="Visibilidade"
                            value={evVisibility}
                            onChange={(val) => setEvVisibility(val as 'default' | 'public' | 'private')}
                            isDarkMode={isDarkMode}
                            compact
                            className="w-full"
                            options={[
                              { value: 'default', label: 'Visibilidade padrão' },
                              { value: 'public', label: 'Público' },
                              { value: 'private', label: 'Particular' },
                            ]}
                          />
                        </div>
                      </div>

                      {/* 11 Official Google Calendar Colors */}
                      <div>
                        <label className={`block text-[11px] mb-1.5 ${textMuted}`}>Cor do evento</label>
                        <div className="flex flex-wrap items-center gap-2">
                          {CALENDAR_EVENT_COLORS.map((col) => (
                            <button
                              key={col.id}
                              type="button"
                              title={col.name}
                              aria-label={col.name}
                              aria-pressed={evColor === col.hex}
                              onClick={() => setEvColor(col.hex)}
                              className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform ${
                                evColor === col.hex ? 'scale-115 ring-2 ring-white shadow' : 'opacity-80 hover:opacity-100'
                              }`}
                              style={{ backgroundColor: col.hex }}
                            >
                              {evColor === col.hex && <Check size={12} className="text-white stroke-[3]" />}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  ) : (
                    <FindTime
                      date={evDate}
                      emails={findTimeEmails}
                      duration={findTimeDurationMins ?? modalDurationMins}
                      onDuration={setFindTimeDurationMins}
                      t={t}
                      onPick={(date, start, end) => {
                        setEvDate(date);
                        setEvEndDate(date);
                        setEvStartTime(start);
                        setEvEndTime(end);
                        setEvIsAllDay(false);
                        setModalTab('details');
                      }}
                    />
                  )}
                </div>

                {/* Modal Footer */}
                <div className={`px-6 py-4 border-t ${borderSubtle} flex items-center justify-end gap-2`}>
                  <button
                    type="button"
                    onClick={() => onClose()}
                    className={`px-4 py-2 rounded-xl text-xs font-medium ${hoverItem}`}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    data-testid="save-calendar-event-btn"
                    disabled={saving}
                    onClick={handleSaveEvent}
                    className="px-5 py-2 rounded-xl bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold shadow-md transition-all"
                  >
                    {saving ? 'Salvando...' : 'Salvar na Agenda'}
                  </button>
                </div>
    </Dialog>
  );
}
