import React, { useEffect, useRef } from 'react';
import { AlertTriangle, Headphones, MapPin, Plane } from 'lucide-react';
import type { ConnectedAccountRecord } from '../../utils/accountsStore';
import {
  EnrichedCalendarEvent,
  arrangeEventsForDay,
  formatHourInTimeZone,
  formatLocalGmtOffset,
  formatTimezoneShortGmt,
  getCalendarEventKey,
  isSameDay,
} from '../../utils/calendarLogic';
import AccountDots from './AccountDots';
import { elementAt, usePointerDrag } from './usePointerDrag';
import { WEEKDAY_SHORT, eventAccountVisual, inputDate, meetingAccounts, sameEventKey, type ThemeTokens } from './calendarUi';

interface Props {
  columns: Date[];
  getEvents: (day: Date) => EnrichedCalendarEvent[];
  conflictsByKey: Map<string, EnrichedCalendarEvent[]>;
  accounts: ConnectedAccountRecord[];
  nowTick: Date;
  secondaryTimeZone: string | null;
  workingLocations: Record<string, string>;
  isDarkMode: boolean;
  t: ThemeTokens;
  canMove: (ev: EnrichedCalendarEvent) => boolean;
  onSelect: (ev: EnrichedCalendarEvent) => void;
  onOpenDay: (day: Date) => void;
  onSlot: (day: Date, hour: number) => void;
  onMove: (ev: EnrichedCalendarEvent, day: Date, hour: number, minutes: number) => void;
  onResize: (ev: EnrichedCalendarEvent, deltaMs: number) => void;
  onCycleLocation: (day: Date) => void;
}

interface GridDrag {
  kind: 'move' | 'resize';
  ev: EnrichedCalendarEvent;
  day: number;
  grabMins: number;
  startMins: number;
  durationMins: number;
}

export default function TimeGrid({
  columns: activeColumns,
  getEvents,
  conflictsByKey,
  accounts,
  nowTick,
  secondaryTimeZone,
  workingLocations,
  isDarkMode,
  t,
  canMove,
  onSelect,
  onOpenDay,
  onSlot,
  onMove,
  onResize,
  onCycleLocation,
}: Props) {
  const { borderSubtle, textMuted, hoverItem } = t;
  const gridScrollRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const localGmtLabel = formatLocalGmtOffset();
  const secondaryTzLabel = secondaryTimeZone ? formatTimezoneShortGmt(secondaryTimeZone, nowTick) : '';
  const currentDate = activeColumns[0];

  useEffect(() => {
    if (gridScrollRef.current) gridScrollRef.current.scrollTop = 7.5 * 56;
  }, []);

  const minutesIn = (column: Element, y: number) => (y - column.getBoundingClientRect().top) * (60 / 56);
  const snap = (mins: number) => Math.round(mins / 15) * 15;

  /** Where the pointer would leave the event; null outside the calendar, which cancels. */
  const locate = (p: GridDrag, x: number, y: number) => {
    const head = elementAt(rootRef.current, '[data-day-head]', x, y);
    const scroller = gridScrollRef.current?.getBoundingClientRect();
    const inGrid = scroller && y >= scroller.top && y < scroller.bottom;
    const column = inGrid ? elementAt(rootRef.current, '[data-day-col]', x, y) : null;
    if (p.kind === 'resize') {
      const own = rootRef.current?.querySelector(`[data-day-col="${p.day}"]`);
      if (!own || !column) return null;
      const delta = snap(minutesIn(own, y) - p.grabMins);
      return { day: p.day, mins: p.startMins, delta: Math.max(15 - p.durationMins, delta) };
    }
    if (p.ev.isAllDay) {
      const target = head || column;
      return target ? { day: Number(target.dataset.dayHead || target.dataset.dayCol), mins: 0, delta: 0 } : null;
    }
    if (!column) return null;
    const delta = snap(minutesIn(column, y) - p.grabMins);
    const mins = Math.min(24 * 60 - 15, Math.max(0, p.startMins + delta));
    return { day: Number(column.dataset.dayCol), mins, delta };
  };

  const { drag, start, justDragged } = usePointerDrag<GridDrag>((p, x, y) => {
    const target = locate(p, x, y);
    if (!target) return;
    if (p.kind === 'resize') {
      if (target.delta !== 0) onResize(p.ev, target.delta * 60_000);
    } else if (target.day !== p.day || target.mins !== p.startMins) {
      onMove(p.ev, new Date(target.day), Math.floor(target.mins / 60), target.mins % 60);
    }
  }, gridScrollRef);
  const preview = drag ? locate(drag.payload, drag.x, drag.y) : null;

  return (
            <div ref={rootRef} className="flex-1 flex flex-col overflow-x-auto overflow-y-hidden custom-scrollbar">
              <div
                className={`flex-1 flex flex-col overflow-hidden ${
                  activeColumns.length === 7
                    ? 'min-w-[560px] sm:min-w-[640px]'
                    : activeColumns.length === 4
                    ? 'min-w-[420px]'
                    : 'min-w-0'
                }`}
              >
              {/* Column Headers + All-Day Row */}
              <div className={`border-b ${borderSubtle} shrink-0`}>
                <div className="flex">
                  {secondaryTimeZone && (
                    <div
                      data-testid="calendar-secondary-tz-header"
                      className={`w-12 sm:w-14 shrink-0 border-r ${borderSubtle} flex items-end justify-center pb-2 text-[9px] font-medium ${textMuted}`}
                      title={`Fuso secundário: ${secondaryTimeZone}`}
                    >
                      {secondaryTzLabel}
                    </div>
                  )}
                  <div className={`w-14 sm:w-16 shrink-0 border-r ${borderSubtle} flex items-end justify-center pb-2 text-[10px] ${textMuted}`}>
                    {localGmtLabel}
                  </div>
                  <div
                    className="flex-1 grid"
                    style={{ gridTemplateColumns: `repeat(${activeColumns.length}, minmax(0, 1fr))` }}
                  >
                    {activeColumns.map((colDate, i) => {
                      const isToday = isSameDay(colDate, new Date());
                      const dayEvents = getEvents(colDate);
                      const allDayEvents = dayEvents.filter((e) => e.isAllDay);

                      return (
                        <div
                          key={colDate.toISOString()}
                          data-day-head={colDate.getTime()}
                          className={`border-r last:border-r-0 ${borderSubtle} px-1.5 sm:px-2 pt-2 pb-1.5 flex flex-col items-center ${drag?.payload.ev.isAllDay && preview?.day === colDate.getTime() ? 'bg-blue-500/20' : ''}`}
                        >
                          <span
                            className={`text-[11px] font-semibold tracking-wider ${
                              isToday ? t.accent : textMuted
                            }`}
                          >
                            {WEEKDAY_SHORT[colDate.getDay()]}
                          </span>
                          <button
                            onClick={() => onOpenDay(colDate)}
                            aria-label={`Ver o dia ${colDate.toLocaleDateString('pt-BR')}`}
                            className={`mt-0.5 w-8 h-8 rounded-full text-sm font-semibold flex items-center justify-center transition-colors ${
                              isToday
                                ? 'bg-[#1A73E8] text-white shadow'
                                : hoverItem
                            }`}
                          >
                            {colDate.getDate()}
                          </button>

                          {/* Working Location subtle unboxed trigger */}
                          <button
                            type="button"
                            onClick={() => onCycleLocation(colDate)}
                            title="Alternar local de trabalho (Escritório / Casa / Remoto)"
                            className={`mt-1 px-2 min-h-[26px] rounded-full text-[10px] font-medium flex items-center gap-1 opacity-70 hover:opacity-100 transition-opacity ${hoverItem}`}
                          >
                            <MapPin size={9} className="text-[#0071E3] dark:text-[#0A84FF] shrink-0" />
                            <span className="truncate">{workingLocations[inputDate(colDate)] || 'Escritório'}</span>
                          </button>

                          {/* All-day chips */}
                          {allDayEvents.length > 0 && (
                            <div className="w-full mt-1.5 space-y-1">
                              {allDayEvents.slice(0, 3).map((ade) => (
                                <button
                                  key={getCalendarEventKey(ade)}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (justDragged()) return;
                                    onSelect(ade);
                                  }}
                                  onPointerDown={(e) => {
                                    if (ade.entryType === 'task' || !canMove(ade)) return;
                                    start(e, { kind: 'move', ev: ade, day: colDate.getTime(), grabMins: 0, startMins: 0, durationMins: 0 });
                                  }}
                                  className="w-full text-left px-2 min-h-[24px] py-0.5 rounded-lg text-[11px] font-medium text-white truncate shadow-sm"
                                  style={{ backgroundColor: ade.color || '#039BE5' }}
                                >
                                  {ade.entryType === 'outOfOffice' && '✈ '}
                                  {ade.title}
                                </button>
                              ))}
                            </div>
                          )}
                          {allDayEvents.length > 3 && (
                            <button type="button" onClick={() => onOpenDay(colDate)} className={`text-[10px] font-semibold ${t.accent}`}>
                              +{allDayEvents.length - 3}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Scrollable 24-Hour Grid */}
              <div ref={gridScrollRef} className="flex-1 overflow-y-auto custom-scrollbar flex relative">
                {/* Secondary Timezone Column (Optional) */}
                {secondaryTimeZone && (
                  <div
                    data-testid="calendar-secondary-tz-column"
                    className={`w-12 sm:w-14 h-max shrink-0 border-r ${borderSubtle} select-none opacity-80`}
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <div key={h} className="h-[56px] relative">
                        <span className={`absolute -top-2 right-1.5 text-[9px] font-mono ${textMuted}`}>
                          {h === 0 ? '' : formatHourInTimeZone(h, activeColumns[0] || currentDate, secondaryTimeZone)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Hour Labels */}
                <div className={`w-14 sm:w-16 h-max shrink-0 border-r ${borderSubtle} select-none`}>
                  {Array.from({ length: 24 }, (_, h) => (
                    <div key={h} className="h-[56px] relative">
                      <span className={`absolute -top-2 right-2 text-[10px] font-mono ${textMuted}`}>
                        {h === 0 ? '' : `${String(h).padStart(2, '0')}:00`}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Day Columns */}
                <div
                  className="flex-1 grid relative"
                  style={{ gridTemplateColumns: `repeat(${activeColumns.length}, minmax(0, 1fr))` }}
                >
                  {activeColumns.map((colDate) => {
                    const dayRaw = getEvents(colDate);
                    const positioned = arrangeEventsForDay(dayRaw);
                    const isToday = isSameDay(colDate, nowTick);
                    const nowTopPx = (nowTick.getHours() * 60 + nowTick.getMinutes()) * (56 / 60);

                    return (
                      <div key={colDate.toISOString()} data-day-col={colDate.getTime()} className={`relative border-r last:border-r-0 ${borderSubtle}`}>
                        {/* Hour click & drop slots */}
                        {Array.from({ length: 24 }, (_, h) => (
                          <div
                            key={h}
                            onClick={() => onSlot(colDate, h)}
                            className={`h-[56px] border-b ${borderSubtle} ${
                              isDarkMode ? 'hover:bg-white/[0.02]' : 'hover:bg-blue-50/40'
                            } transition-colors cursor-pointer`}
                          />
                        ))}

                        {/* Red Now Indicator Line */}
                        {isToday && (
                          <div
                            className="absolute left-0 right-0 z-20 pointer-events-none flex items-center"
                            style={{ top: `${nowTopPx}px` }}
                          >
                            <div className="w-2.5 h-2.5 rounded-full bg-[#EA4335] -ml-1.5 shadow" />
                            <div className="flex-1 h-[2px] bg-[#EA4335]" />
                          </div>
                        )}

                        {drag?.payload.kind === 'move' && !drag.payload.ev.isAllDay && preview?.day === colDate.getTime() && (
                          <div
                            data-testid="calendar-drag-preview"
                            className="absolute left-0.5 right-0.5 z-30 pointer-events-none rounded-lg border-2 border-dashed border-[#1A73E8] bg-blue-500/25 px-1 text-[10px] font-semibold"
                            style={{
                              top: `${preview.mins * (56 / 60)}px`,
                              height: `${Math.max(24, drag.payload.durationMins * (56 / 60))}px`,
                            }}
                          >
                            {String(Math.floor(preview.mins / 60)).padStart(2, '0')}:{String(preview.mins % 60).padStart(2, '0')}
                          </div>
                        )}

                        {/* Positioned Timed Events */}
                        {positioned.map((ev) => {
                          const baseKey = sameEventKey(ev);
                          const movable = ev.entryType !== 'task' && canMove(ev);
                          const dragged =
                            drag && sameEventKey(drag.payload.ev) === baseKey && drag.payload.day === colDate.getTime()
                              ? drag.payload.kind
                              : null;
                          const isBeingResized = dragged === 'resize';
                          const effectiveEndDate =
                            isBeingResized && preview ? new Date(ev.endDate.getTime() + preview.delta * 60_000) : ev.endDate;
                          const startMins = ev.startDate.getHours() * 60 + ev.startDate.getMinutes();
                          const durationMins = Math.max(
                            15,
                            (effectiveEndDate.getTime() - ev.startDate.getTime()) / 60000
                          );
                          const topPx = startMins * (56 / 60);
                          const heightPx = Math.max(24, durationMins * (56 / 60) - 2);
                          const widthPct = 100 / ev.totalCols;
                          const leftPct = ev.colIndex * widthPct;
                          const timeStr = `${String(ev.startDate.getHours()).padStart(2, '0')}:${String(
                            ev.startDate.getMinutes()
                          ).padStart(2, '0')}`;
                          const endTimeStr = `${String(effectiveEndDate.getHours()).padStart(2, '0')}:${String(
                            effectiveEndDate.getMinutes()
                          ).padStart(2, '0')}`;
                          const evKey = getCalendarEventKey(ev);
                          const accVisual = eventAccountVisual(ev, accounts);
                          const badges = meetingAccounts(ev);
                          const conflicts = conflictsByKey.get(evKey) || [];
                          const hasCrossConflict = conflicts.length > 0;
                          const conflictTooltip = hasCrossConflict
                            ? `Conflito de horário com outra conta: ${conflicts.map((c) => `${c.title} (${c.accountEmail || 'outra conta'})`).join(', ')}`
                            : accVisual
                              ? `Conta: ${accVisual.email}`
                              : undefined;

                          return (
                            <div
                              key={evKey}
                              onPointerDown={(e) => {
                                if (!movable) return;
                                const column = e.currentTarget.parentElement!;
                                start(e, {
                                  kind: 'move',
                                  ev,
                                  day: colDate.getTime(),
                                  grabMins: minutesIn(column, e.clientY),
                                  startMins,
                                  durationMins,
                                });
                              }}
                              tabIndex={0}
                              role="button"
                              aria-label={`${ev.title}, ${timeStr}${accVisual ? `, ${accVisual.email}` : ''}`}
                              onKeyDown={(e) => {
                                if (e.key !== 'Enter' && e.key !== ' ') return;
                                e.preventDefault();
                                onSelect(ev);
                              }}
                              data-testid={`calendar-event-chip-${ev.id}`}
                              title={conflictTooltip}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (justDragged()) return;
                                onSelect(ev);
                              }}
                              className={`group/card absolute z-10 rounded-lg px-2 py-1 text-white shadow-md cursor-pointer overflow-hidden hover:brightness-110 transition-all border ${
                                hasCrossConflict ? 'border-amber-300 ring-2 ring-amber-400/80' : 'border-white/20'
                              } ${isBeingResized ? 'ring-2 ring-white z-30' : ''} ${dragged === 'move' ? 'opacity-40' : ''}`}
                              style={{
                                WebkitTouchCallout: 'none',
                                top: `${topPx}px`,
                                height: `${heightPx}px`,
                                left: `calc(${leftPct}% + 2px)`,
                                width: `calc(${widthPct}% - 4px)`,
                                backgroundColor: ev.color || accVisual?.color || '#039BE5',
                                borderLeftWidth: accVisual ? '4px' : undefined,
                                borderLeftColor: accVisual ? accVisual.color : undefined,
                              }}
                            >
                              <div className="flex items-center gap-1 text-[11px] font-semibold leading-tight truncate">
                                {hasCrossConflict && (
                                  <AlertTriangle size={11} className="shrink-0 text-amber-200" />
                                )}
                                {ev.entryType === 'focusTime' && <Headphones size={11} className="shrink-0" />}
                                {ev.entryType === 'outOfOffice' && <Plane size={11} className="shrink-0" />}
                                <span className="truncate">{ev.title}</span>
                              </div>
                              {heightPx >= 36 && (
                                <div className="flex items-center gap-1.5 text-[10px] opacity-95 truncate mt-0.5">
                                  <span className="tabular-nums shrink-0">
                                    {isBeingResized ? `${timeStr} - ${endTimeStr}` : timeStr}
                                  </span>
                                  {badges.length > 1 ? (
                                    <AccountDots ids={badges} accounts={accounts} />
                                  ) : (
                                    accVisual && (
                                      <span className="px-1 py-0 rounded bg-black/25 text-white/95 font-medium truncate">
                                        {accVisual.shortLabel}
                                      </span>
                                    )
                                  )}
                                  {!accVisual && (ev.meetLink ? 'Google Meet' : ev.location || '')}
                                </div>
                              )}
                              {movable && (
                                <div
                                  title="Arraste para ajustar duração"
                                  data-testid={`calendar-resize-handle-${ev.id}`}
                                  onPointerDown={(e) => {
                                    e.stopPropagation();
                                    const column = e.currentTarget.parentElement!.parentElement!;
                                    start(e, {
                                      kind: 'resize',
                                      ev,
                                      day: colDate.getTime(),
                                      grabMins: minutesIn(column, e.clientY),
                                      startMins,
                                      durationMins,
                                    });
                                  }}
                                  onClick={(e) => e.stopPropagation()}
                                  className={`absolute bottom-0 left-0 right-0 h-2 cursor-ns-resize opacity-0 group-hover/card:opacity-100 flex items-center justify-center bg-black/20 ${
                                    heightPx >= 40 ? '[@media(pointer:coarse)]:opacity-100 [@media(pointer:coarse)]:h-4' : '[@media(pointer:coarse)]:hidden'
                                  }`}
                                >
                                  <span className="w-5 h-0.5 rounded-full bg-white/80" />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
              </div>
            </div>
  );
}
