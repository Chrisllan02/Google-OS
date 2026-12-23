import React, { useState } from 'react';
import {
  AlignLeft, Bell, CheckCircle2, Clock, Copy, Edit2, ExternalLink, FileText,
  Lock, Mail, MapPin, Paperclip, Repeat, Trash2, Video, X,
} from 'lucide-react';
import type { AppOpenPayload, CalendarListEntry } from '../../utils/GASBridge';
import type { ConnectedAccountRecord } from '../../utils/accountsStore';
import { EnrichedCalendarEvent, isLocalCalendarId } from '../../utils/calendarLogic';
import { buildOfficialMeetUrl } from '../../utils/meetLogic';
import CalendarPicker from './CalendarPicker';
import Dialog from './Dialog';
import { ENTRY_TYPE_META } from './entryTypes';
import { RSVP_OPTIONS } from './InvitesDialog';
import {
  RECURRENCE_LABELS,
  accountIdOf,
  accountVisual,
  findMeetingCopies,
  foreignTimeZoneLabel,
  invitedOwnAccounts,
  isEventWritable,
  meetingAccounts,
  recurringMoveNote,
  selfGuest,
  writableCalendars,
  type ThemeTokens,
} from './calendarUi';
import type { EventActions } from './useEventActions';

interface Props {
  event: EnrichedCalendarEvent;
  events: EnrichedCalendarEvent[];
  calendars: CalendarListEntry[];
  accounts: ConnectedAccountRecord[];
  actions: EventActions;
  isDarkMode: boolean;
  t: ThemeTokens;
  onClose: () => void;
  onSwitch: (ev: EnrichedCalendarEvent) => void;
  onEdit: (ev: EnrichedCalendarEvent) => void;
  onNotes: (ev: EnrichedCalendarEvent) => void;
  onOpenApp?: (type: string, fileData?: AppOpenPayload) => void;
}

export default function EventCard({
  event: selectedEvent,
  events,
  calendars,
  accounts,
  actions,
  isDarkMode,
  t,
  onClose,
  onSwitch,
  onEdit,
  onNotes,
  onOpenApp,
}: Props) {
  const { borderSubtle, textMuted, hoverItem, cardSurface } = t;
  const [everywhere, setEverywhere] = useState(false);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState(
    () =>
      writableCalendars(calendars).find((c) => !isLocalCalendarId(c.id) && accountIdOf(c) !== accountIdOf(selectedEvent))?.id ||
      selectedEvent.calendarId,
  );
  const writable = isEventWritable(selectedEvent, calendars);
  const copies = findMeetingCopies(events, selectedEvent);
  const badges = Array.from(new Set([...meetingAccounts(selectedEvent), ...copies.map((x) => accountIdOf(x))])).filter(Boolean);
  const invited = invitedOwnAccounts(events, selectedEvent, accounts);
  // answer through a copy whose account is really invited, never by adding this one as a guest
  const rsvpCopy = selfGuest(selectedEvent) ? selectedEvent : copies.find((x) => selfGuest(x));
  const selfRsvp = rsvpCopy && selfGuest(rsvpCopy)?.responseStatus;
  const canRsvp = selectedEvent.entryType !== 'task' && Boolean(rsvpCopy);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    await fn();
    setBusy(false);
  };

  return (
    <Dialog
      label={`Detalhes de ${selectedEvent.title}`}
      testId="calendar-event-detail-popover"
      onClose={onClose}
      className={`w-full max-w-md rounded-3xl border ${cardSurface} shadow-2xl overflow-hidden max-h-full flex flex-col`}
    >
                {/* Top Color Header */}
                <div
                  className="px-5 py-4 text-white flex items-start justify-between gap-3 shrink-0"
                  style={{
                    backgroundColor: selectedEvent.color || '#039BE5',
                    backgroundImage: 'linear-gradient(rgba(0,0,0,.25), rgba(0,0,0,.25))',
                  }}
                >
                  <div className="min-w-0">
                    <span className="inline-block px-2 py-0.5 rounded-full bg-black/20 text-[11px] font-semibold mb-1">
                      {ENTRY_TYPE_META[selectedEvent.entryType || 'event'].badge}
                    </span>
                    <h3 className="text-lg font-bold leading-snug break-words">{selectedEvent.title}</h3>
                    <p className="text-xs opacity-90 mt-0.5">
                      {new Date(selectedEvent.start).toLocaleDateString('pt-BR', {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'long',
                      })}{' '}
                      ·{' '}
                      {selectedEvent.isAllDay
                        ? 'Dia inteiro'
                        : `${new Date(selectedEvent.start).toLocaleTimeString('pt-BR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })} – ${new Date(selectedEvent.end).toLocaleTimeString('pt-BR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}`}
                    </p>
                    {foreignTimeZoneLabel(selectedEvent) && (
                      <p className="text-[11px] mt-1">{foreignTimeZoneLabel(selectedEvent)}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {selectedEvent.entryType !== 'task' && writable && (
                      <>
                        <button
                          data-testid="event-detail-edit-btn"
                          onClick={() => onEdit(selectedEvent)}
                          aria-label="Editar evento"
                          className="p-1.5 rounded-full hover:bg-white/20 transition-colors"
                          title="Editar evento"
                        >
                          <Edit2 size={15} />
                        </button>
                        <button
                          onClick={() => actions.duplicate(selectedEvent)}
                          aria-label="Duplicar evento"
                          className="p-1.5 rounded-full hover:bg-white/20 transition-colors"
                          title="Duplicar evento"
                        >
                          <Copy size={15} />
                        </button>
                      </>
                    )}
                    {writable && (
                      <button
                        data-testid="event-detail-delete-btn"
                        onClick={() => actions.remove(selectedEvent)}
                        className="p-1.5 rounded-full hover:bg-white/20 transition-colors"
                        title="Excluir"
                        aria-label="Excluir evento"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                    <button
                      onClick={onClose}
                      aria-label="Fechar"
                      className="p-1.5 rounded-full hover:bg-white/20 transition-colors"
                      title="Fechar"
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>

                {/* Details Body */}
                <div className="p-5 space-y-4 text-xs overflow-y-auto custom-scrollbar">
                  {badges.length > 0 && (
                    <div className="space-y-1">
                      <span className={`font-semibold text-[11px] ${textMuted}`}>
                        {badges.length > 1 ? 'Nas suas contas' : 'Conta'}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {badges.map((id) => {
                          const visual = accountVisual(id, accounts);
                          if (!visual) return null;
                          const copy = copies.find((x) => accountIdOf(x) === id);
                          const active = accountIdOf(selectedEvent) === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              disabled={!copy}
                              aria-pressed={active}
                              onClick={() => copy && onSwitch(copy)}
                              title={badges.length > 1 ? 'Ver e editar a cópia desta conta' : visual.email}
                              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full border text-[11px] max-w-full ${
                                active ? 'border-[#1A73E8] font-semibold' : borderSubtle
                              }`}
                            >
                              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: visual.color }} />
                              <span className="truncate">{visual.email}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {!writable && <p className={textMuted}>Agenda somente leitura.</p>}

                  {/* Metadata Badges (Recurrence, Notification, Busy/Free) */}
                  {(selectedEvent.recurrenceRule && selectedEvent.recurrenceRule !== 'none') ||
                  typeof selectedEvent.notificationMinutes === 'number' ||
                  selectedEvent.busyStatus ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {selectedEvent.recurrenceRule && selectedEvent.recurrenceRule !== 'none' && (
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border ${borderSubtle} text-[11px]`}>
                          <Repeat size={11} className="text-blue-400" />
                          {RECURRENCE_LABELS[selectedEvent.recurrenceRule]}
                          {selectedEvent.recurrenceUntil ? ` · até ${selectedEvent.recurrenceUntil}` : ''}
                        </span>
                      )}
                      {typeof selectedEvent.notificationMinutes === 'number' && (
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border ${borderSubtle} text-[11px]`}>
                          <Bell size={11} className="text-amber-400" />
                          {selectedEvent.notificationMinutes} min antes
                        </span>
                      )}
                      {selectedEvent.busyStatus && (
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border ${borderSubtle} text-[11px]`}>
                          <Clock size={11} className={selectedEvent.busyStatus === 'free' ? 'text-emerald-400' : 'text-purple-400'} />
                          {selectedEvent.busyStatus === 'free' ? 'Disponível' : 'Ocupado'}
                        </span>
                      )}
                    </div>
                  ) : null}

                  {/* Primary RSVP Bar placed above fold */}
                  {canRsvp && (
                    <div className={`pb-3 border-b ${borderSubtle} space-y-2`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={textMuted}>Você vai participar?</span>
                        <div className="flex items-center gap-1.5">
                          {RSVP_OPTIONS.map((o) => (
                            <button
                              key={o.status}
                              data-testid={o.testId}
                              aria-pressed={selfRsvp === o.status}
                              onClick={() => rsvpCopy && actions.rsvp(rsvpCopy, o.status, invited.length > 1 && everywhere)}
                              className={`px-3.5 min-h-[28px] rounded-full border font-semibold ${
                                selfRsvp === o.status ? o.active : `${borderSubtle} ${hoverItem}`
                              }`}
                            >
                              {o.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      {invited.length > 1 && (
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            data-testid="rsvp-all-accounts"
                            checked={everywhere}
                            onChange={(e) => setEverywhere(e.target.checked)}
                          />
                          <span>Responder em todas ({invited.join(', ')})</span>
                        </label>
                      )}
                    </div>
                  )}

                  {selectedEvent.description && (
                    <div className="flex items-start gap-3">
                      <AlignLeft size={15} className={`mt-0.5 shrink-0 ${textMuted}`} />
                      <p className="leading-relaxed whitespace-pre-wrap break-words min-w-0">{selectedEvent.description}</p>
                    </div>
                  )}

                  {selectedEvent.location && (
                    <div className="flex items-center gap-3">
                      <MapPin size={15} className={`shrink-0 ${textMuted}`} />
                      <span>{selectedEvent.location}</span>
                    </div>
                  )}

                  {/* Drive Attachments */}
                  {selectedEvent.attachments && selectedEvent.attachments.length > 0 && (
                    <div className="space-y-1.5" data-testid="event-detail-attachments">
                      <div className="flex items-center gap-1.5">
                        <Paperclip size={13} className={textMuted} />
                        <span className={`font-semibold text-[11px] ${textMuted}`}>
                          Anexos ({selectedEvent.attachments.length})
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedEvent.attachments.map((att) => (
                          <button
                            key={att.id}
                            type="button"
                            onClick={() => {
                              const lowerType = (att.type || '').toLowerCase();
                              const targetApp =
                                lowerType.includes('sheet') || lowerType.includes('spreadsheet')
                                  ? 'sheets'
                                  : lowerType.includes('slide') || lowerType.includes('presentation')
                                  ? 'slides'
                                  : lowerType.includes('doc') || lowerType.includes('document')
                                  ? 'docs'
                                  : 'drive';
                              onClose();
                              onOpenApp?.(targetApp, { id: att.id, name: att.name });
                            }}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border ${borderSubtle} ${hoverItem} text-[11px] font-medium max-w-full`}
                          >
                            <FileText size={12} className={`${t.accent} shrink-0`} />
                            <span className="truncate">{att.name}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Google Meet CTA */}
                  {selectedEvent.meetLink && (
                    <div className={`p-3 rounded-2xl border ${borderSubtle} flex flex-col sm:flex-row sm:items-center justify-between gap-2.5`}>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-blue-500/15 text-blue-400 flex items-center justify-center shrink-0">
                          <Video size={16} />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold">Entrar com o Google Meet</div>
                          <div className={`text-[11px] truncate ${textMuted}`}>{selectedEvent.meetLink}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenApp?.('meet', { roomCode: selectedEvent.meetLink });
                          }}
                          className={`px-3 py-1.5 rounded-xl border ${borderSubtle} font-medium text-xs hover:bg-black/5 dark:hover:bg-white/10 shrink-0`}
                        >
                          Sala interna
                        </button>
                        {buildOfficialMeetUrl(selectedEvent.meetLink) && (
                          <a
                            href={buildOfficialMeetUrl(selectedEvent.meetLink) || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1.5 rounded-xl bg-[#1A73E8] text-white font-semibold text-xs hover:bg-[#1557B0] inline-flex items-center gap-1.5 shrink-0"
                          >
                            Google Meet <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Guests list */}
                  {selectedEvent.guests && selectedEvent.guests.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`font-semibold text-[11px] ${textMuted}`}>
                          {selectedEvent.guests.length}{' '}
                          {selectedEvent.guests.length === 1 ? 'convidado' : 'convidados'}
                        </span>
                        <button
                          onClick={() => {
                            const emails = selectedEvent.guests?.map((g) => g.email).join(', ');
                            onClose();
                            onOpenApp?.('mail', {
                              composeTo: emails,
                              composeSubject: `Pauta: ${selectedEvent.title}`,
                            });
                          }}
                          className={`flex items-center gap-1 ${t.accent} hover:underline text-[11px] font-medium`}
                        >
                          <Mail size={12} /> Enviar e-mail aos convidados
                        </button>
                      </div>
                      <div className="space-y-1.5 max-h-32 overflow-y-auto custom-scrollbar">
                        {selectedEvent.guests.map((g, idx) => (
                          <div key={idx} className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="w-6 h-6 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                                {(g.name || g.email)[0].toUpperCase()}
                              </div>
                              <span className="truncate">{g.name || g.email}</span>
                            </div>
                            <span
                              className={`text-[10px] px-2 py-0.5 rounded-full shrink-0 ${
                                g.responseStatus === 'accepted'
                                  ? `bg-emerald-500/20 ${isDarkMode ? 'text-emerald-400' : 'text-emerald-800'}`
                                  : g.responseStatus === 'declined'
                                  ? `bg-red-500/20 ${isDarkMode ? 'text-red-400' : 'text-red-800'}`
                                  : `bg-amber-500/20 ${isDarkMode ? 'text-amber-400' : 'text-amber-800'}`
                              }`}
                            >
                              {g.responseStatus === 'accepted'
                                ? 'Confirmado'
                                : g.responseStatus === 'declined'
                                ? 'Recusou'
                                : 'Pendente'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Quick Actions: Meeting Notes in Google Docs & Quick Reschedule */}
                  {selectedEvent.entryType === 'task' ? (
                    <button
                      onClick={() => actions.toggleTask(selectedEvent)}
                      className="w-full py-2.5 rounded-xl bg-[#1A73E8] text-white font-semibold flex items-center justify-center gap-2"
                    >
                      <CheckCircle2 size={15} />
                      Alternar conclusão no Google Tarefas
                    </button>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          data-testid="create-meeting-notes-btn"
                          onClick={() => onNotes(selectedEvent)}
                          className={`flex-1 py-2 px-3 rounded-xl border ${borderSubtle} ${hoverItem} flex items-center justify-center gap-1.5 font-medium min-w-[160px]`}
                        >
                          <FileText size={14} className="text-blue-400" />
                          Criar ata no Google Docs
                        </button>
                        {writable && (
                        <>
                        <button
                          onClick={() => actions.shift(selectedEvent, 30 * 60_000)}
                          className={`py-2 px-2.5 rounded-xl border ${borderSubtle} ${hoverItem} font-medium`}
                        >
                          +30 min
                        </button>
                        <button
                          onClick={() => actions.shift(selectedEvent, 86_400_000)}
                          className={`py-2 px-2.5 rounded-xl border ${borderSubtle} ${hoverItem} font-medium`}
                        >
                          Amanhã
                        </button>
                        </>
                        )}
                      </div>

                      {/* Move, copy and busy hold */}
                      <div className={`p-2.5 rounded-xl border ${borderSubtle} space-y-2`}>
                        <span className={`block font-semibold text-[11px] ${textMuted}`}>Mover ou copiar para</span>
                        <CalendarPicker
                          calendars={calendars}
                          accounts={accounts}
                          value={target}
                          onChange={setTarget}
                          isDarkMode={isDarkMode}
                          t={t}
                          includeLocal={false}
                        />
                        {recurringMoveNote(selectedEvent, target, calendars) && (
                          <p data-testid="calendar-recurring-move-note" className="p-2 rounded-lg border border-amber-500/40 bg-amber-500/10">
                            {recurringMoveNote(selectedEvent, target, calendars)}
                            {selectedEvent.recurringEventId ? ' Copiar leva só esta ocorrência.' : ''}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            data-testid="calendar-move-btn"
                            disabled={!target || target === selectedEvent.calendarId || !writable || busy}
                            onClick={() => run(() => actions.move(selectedEvent, target))}
                            className={`px-3 py-1.5 rounded-lg border ${borderSubtle} ${hoverItem} font-medium disabled:opacity-40`}
                          >
                            Mover
                          </button>
                          <button
                            type="button"
                            data-testid="calendar-copy-btn"
                            disabled={!target || target === selectedEvent.calendarId || busy}
                            onClick={() => run(() => actions.copy(selectedEvent, target))}
                            className={`px-3 py-1.5 rounded-lg border ${borderSubtle} ${hoverItem} font-medium inline-flex items-center gap-1 disabled:opacity-40`}
                          >
                            <Copy size={12} /> Copiar
                          </button>
                          {accounts.length >= 2 && (
                            <button
                              type="button"
                              data-testid="calendar-mirror-busy-btn"
                              disabled={busy}
                              onClick={() => run(() => actions.mirror(selectedEvent))}
                              className={`px-3 py-1.5 rounded-lg border ${borderSubtle} ${hoverItem} font-medium inline-flex items-center gap-1.5`}
                            >
                              <Lock size={13} className="text-amber-500" />
                              Bloquear nas outras contas
                            </button>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
    </Dialog>
  );
}
