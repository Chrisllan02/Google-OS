import React from 'react';
import { AlertTriangle, Video } from 'lucide-react';
import type { ConnectedAccountRecord } from '../../utils/accountsStore';
import { EnrichedCalendarEvent, getCalendarEventKey, isSameDay } from '../../utils/calendarLogic';
import AccountDots from './AccountDots';
import {
  MONTH_NAMES,
  WEEKDAY_SHORT,
  eventAccountVisual,
  meetingAccounts,
  timeRangeLabel,
  type ThemeTokens,
} from './calendarUi';

interface Props {
  days: Array<{ date: Date; items: EnrichedCalendarEvent[] }>;
  accounts: ConnectedAccountRecord[];
  conflictsByKey: Map<string, EnrichedCalendarEvent[]>;
  emptyText: string;
  t: ThemeTokens;
  onSelect: (ev: EnrichedCalendarEvent) => void;
}

export default function AgendaView({ days, accounts, conflictsByKey, emptyText, t, onSelect }: Props) {
  const { borderSubtle, textMuted, hoverItem, cardSurface } = t;
  return (
    <div className="flex-1 overflow-y-auto custom-scrollbar p-3 sm:p-6">
      <div className="max-w-4xl mx-auto space-y-3 sm:space-y-4">
        {days.length === 0 && <p className={`text-sm text-center py-10 ${textMuted}`}>{emptyText}</p>}
        {days.map(({ date, items }) => (
          <div key={date.toISOString()} className={`rounded-2xl border ${cardSurface} p-3 sm:p-4 flex flex-col sm:flex-row gap-3 sm:gap-4`}>
            <div className="sm:w-36 shrink-0 flex items-center sm:items-start gap-3">
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold shrink-0 ${
                  isSameDay(date, new Date()) ? 'bg-[#1A73E8] text-white' : `bg-blue-500/15 ${t.accent}`
                }`}
              >
                {date.getDate()}
              </div>
              <div>
                <div className="text-xs font-semibold">{WEEKDAY_SHORT[date.getDay()]}</div>
                <div className={`text-xs ${textMuted}`}>
                  {MONTH_NAMES[date.getMonth()].slice(0, 3)}, {date.getFullYear()}
                </div>
              </div>
            </div>
            <div className="flex-1 space-y-2 min-w-0">
              {items.length === 0 ? (
                <div className={`text-xs italic ${textMuted} py-2`}>Nenhum compromisso agendado para hoje.</div>
              ) : (
                items.map((ev) => {
                  const key = getCalendarEventKey(ev);
                  const visual = eventAccountVisual(ev, accounts);
                  const badges = meetingAccounts(ev);
                  const conflict = conflictsByKey.has(key);
                  return (
                    <button
                      type="button"
                      key={key}
                      onClick={() => onSelect(ev)}
                      className={`w-full text-left flex flex-wrap items-center gap-x-2.5 gap-y-1 p-2.5 rounded-xl border ${
                        conflict ? 'border-amber-400/70 bg-amber-500/5' : borderSubtle
                      } ${hoverItem}`}
                    >
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: ev.color || visual?.color || '#039BE5' }} />
                      <span className={`text-xs font-mono shrink-0 ${textMuted}`}>{timeRangeLabel(ev)}</span>
                      <span className="text-sm font-medium truncate min-w-0 flex-1 basis-32">{ev.title}</span>
                      {badges.length > 1 ? (
                        <AccountDots ids={badges} accounts={accounts} />
                      ) : (
                        visual && (
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border min-w-0 max-w-full ${borderSubtle}`}>
                            <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: visual.color }} />
                            <span className="truncate">{visual.email}</span>
                          </span>
                        )
                      )}
                      {conflict && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-600 text-[10px] font-semibold shrink-0">
                          <AlertTriangle size={10} /> Conflito entre contas
                        </span>
                      )}
                      {ev.meetLink && <Video size={13} className={`${t.accent} shrink-0`} aria-label="Google Meet" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
