import React, { useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { ConnectedAccountRecord } from '../../utils/accountsStore';
import { EnrichedCalendarEvent, getCalendarEventKey, isSameDay } from '../../utils/calendarLogic';
import AccountDots from './AccountDots';
import { elementAt, usePointerDrag } from './usePointerDrag';
import { WEEKDAY_SHORT, eventAccountVisual, isNarrowScreen, meetingAccounts, type ThemeTokens } from './calendarUi';

interface Props {
  days: Array<{ date: Date; inMonth: boolean }>;
  getEvents: (day: Date) => EnrichedCalendarEvent[];
  conflictsByKey: Map<string, EnrichedCalendarEvent[]>;
  accounts: ConnectedAccountRecord[];
  t: ThemeTokens;
  canMove: (ev: EnrichedCalendarEvent) => boolean;
  onSelect: (ev: EnrichedCalendarEvent) => void;
  onOpenDay: (day: Date) => void;
  onSlot: (day: Date, hour: number) => void;
  onMove: (ev: EnrichedCalendarEvent, day: Date) => void;
}

export default function MonthView({
  days,
  getEvents,
  conflictsByKey,
  accounts,
  t,
  canMove,
  onSelect,
  onOpenDay,
  onSlot,
  onMove,
}: Props) {
  const { borderSubtle, textMuted, hoverItem } = t;
  const rootRef = useRef<HTMLDivElement>(null);
  const cellAt = (x: number, y: number) => elementAt(rootRef.current, '[data-day-cell]', x, y)?.dataset.dayCell;
  const { drag, start, justDragged } = usePointerDrag<{ ev: EnrichedCalendarEvent; day: number }>((p, x, y) => {
    const day = Number(cellAt(x, y));
    if (day && day !== p.day) onMove(p.ev, new Date(day));
  });
  const over = drag ? Number(cellAt(drag.x, drag.y)) : 0;
  return (
            <div ref={rootRef} className="flex-1 flex flex-col overflow-hidden">
              <div className={`grid grid-cols-7 border-b ${borderSubtle} py-2 text-center text-xs font-semibold ${textMuted}`}>
                {WEEKDAY_SHORT.map((d) => (
                  <div key={d}>{d}</div>
                ))}
              </div>
              <div className="flex-1 grid grid-cols-7 grid-rows-6 overflow-hidden">
                {days.map((cell, idx) => {
                  const isToday = isSameDay(cell.date, new Date());
                  const dayEvents = getEvents(cell.date);

                  return (
                    <div
                      key={idx}
                      data-day-cell={cell.date.getTime()}
                      onClick={() => !justDragged() && (isNarrowScreen() ? onOpenDay(cell.date) : onSlot(cell.date, 9))}
                      className={`border-r border-b ${borderSubtle} p-1 sm:p-1.5 flex flex-col overflow-hidden cursor-pointer ${
                        !cell.inMonth ? 'opacity-40' : ''
                      } ${hoverItem} ${over === cell.date.getTime() ? 'ring-2 ring-inset ring-[#1A73E8]' : ''}`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span
                          className={`w-6 h-6 rounded-full text-xs font-semibold flex items-center justify-center ${
                            isToday ? 'bg-[#1A73E8] text-white' : ''
                          }`}
                        >
                          {cell.date.getDate()}
                        </span>
                        {dayEvents.length > (isNarrowScreen() ? 2 : 3) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenDay(cell.date);
                            }}
                            className="text-[10px] font-semibold text-[#1A73E8] hover:underline px-1"
                            title="Ver todos os eventos deste dia"
                          >
                            +{dayEvents.length - (isNarrowScreen() ? 2 : 3)}
                          </button>
                        )}
                      </div>
                      <div className="space-y-1 overflow-hidden">
                        {dayEvents.slice(0, isNarrowScreen() ? 2 : 3).map((ev) => {
                          const evKey = getCalendarEventKey(ev);
                          const accVisual = eventAccountVisual(ev, accounts);
                          const badges = meetingAccounts(ev);
                          const conflicts = conflictsByKey.get(evKey) || [];
                          return (
                            <button
                              key={evKey}
                              onPointerDown={(e) => {
                                if (ev.entryType !== 'task' && canMove(ev)) start(e, { ev, day: cell.date.getTime() });
                              }}
                              title={
                                conflicts.length > 0
                                  ? `Conflito com ${conflicts.map((c) => c.accountEmail || c.title).join(', ')}`
                                  : accVisual?.email
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!justDragged()) onSelect(ev);
                              }}
                              className={`w-full text-left px-1.5 py-0.5 rounded text-[11px] font-medium text-white truncate flex items-center gap-1 ${
                                conflicts.length > 0 ? 'ring-1 ring-amber-300' : ''
                              }`}
                              style={{
                                WebkitTouchCallout: 'none',
                                backgroundColor: ev.color || accVisual?.color || '#039BE5',
                                borderLeftWidth: accVisual ? '3px' : undefined,
                                borderLeftColor: accVisual?.color,
                              }}
                            >
                              {conflicts.length > 0 && <AlertTriangle size={10} className="shrink-0 text-amber-200 hidden sm:block" />}
                              <span className="truncate">{ev.title}</span>
                              {badges.length > 1 ? (
                                <span className="ml-auto hidden sm:inline">
                                  <AccountDots ids={badges} accounts={accounts} />
                                </span>
                              ) : (
                                accVisual && (
                                  <span className="ml-auto text-[9px] opacity-85 shrink-0 hidden lg:inline">
                                    {accVisual.shortLabel}
                                  </span>
                                )
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
  );
}
