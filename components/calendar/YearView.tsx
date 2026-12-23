import React from 'react';
import { isSameDay } from '../../utils/calendarLogic';
import { MONTH_NAMES, type ThemeTokens } from './calendarUi';

export default function YearView({
  year: selectedYear,
  dayKeys,
  t,
  onOpenDay,
}: {
  year: number;
  dayKeys: Set<string>;
  t: ThemeTokens;
  onOpenDay: (day: Date) => void;
}) {
  const { cardSurface, hoverItem } = t;
  return (
            <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 max-w-6xl mx-auto">
                {MONTH_NAMES.map((mName, mIdx) => {
                  const year = selectedYear;
                  const firstDow = new Date(year, mIdx, 1).getDay();
                  const numDays = new Date(year, mIdx + 1, 0).getDate();
                  const blanks = Array.from({ length: firstDow }, (_, i) => i);
                  const days = Array.from({ length: numDays }, (_, i) => i + 1);

                  return (
                    <div key={mName} className={`p-4 rounded-2xl border ${cardSurface}`}>
                      <h3 className={`text-sm font-semibold mb-2 ${t.accent}`}>{mName}</h3>
                      <div className="grid grid-cols-7 text-center text-[10px] opacity-60 mb-1">
                        {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => (
                          <span key={i}>{d}</span>
                        ))}
                      </div>
                      <div className="grid grid-cols-7 gap-y-1 text-center">
                        {blanks.map((b) => (
                          <span key={`b_${b}`} />
                        ))}
                        {days.map((dNum) => {
                          const dObj = new Date(year, mIdx, dNum);
                          const isToday = isSameDay(dObj, new Date());
                          const hasEv = dayKeys.has(`${mIdx}-${dNum}`);

                          return (
                            <button
                              key={dNum}
                              aria-label={`${dNum} de ${mName}${hasEv ? ', com eventos' : ''}`}
                              onClick={() => onOpenDay(dObj)}
                              className={`h-7 w-7 mx-auto rounded-full text-[11px] relative flex items-center justify-center ${
                                isToday
                                  ? 'bg-[#1A73E8] text-white font-bold'
                                  : hoverItem
                              }`}
                            >
                              {dNum}
                              {hasEv && !isToday && (
                                <span className="w-1 h-1 rounded-full bg-[#1A73E8] absolute bottom-0.5" />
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
