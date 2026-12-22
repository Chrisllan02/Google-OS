import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Clock, X } from 'lucide-react';

const MONTHS_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const WEEKDAYS_PT = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

function formatYmd(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function parseYmd(value?: string): Date | null {
  if (!value) return null;
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const yyyy = Number(match[1]);
  const mm = Number(match[2]);
  const dd = Number(match[3]);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const d = new Date(yyyy, mm - 1, dd);
  if (d.getFullYear() !== yyyy || d.getMonth() !== mm - 1 || d.getDate() !== dd) return null;
  return d;
}

function formatPtBrDisplay(value?: string): string {
  const d = parseYmd(value);
  if (!d) return '';
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function isValidTimeHm(value: string): boolean {
  const match = value.trim().match(/^(\d{2}):(\d{2})$/);
  if (!match) return false;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  return hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59;
}

export interface CustomDatePickerFieldProps {
  value: string;
  onChange: (nextYmd: string) => void;
  min?: string;
  placeholder?: string;
  ariaLabel: string;
  testId?: string;
  isDarkMode?: boolean;
  compact?: boolean;
  clearable?: boolean;
  alignRight?: boolean;
}

export function CustomDatePickerField({
  value,
  onChange,
  min,
  placeholder = 'Selecionar data',
  ariaLabel,
  testId,
  isDarkMode = false,
  compact = false,
  clearable = false,
  alignRight = false,
}: CustomDatePickerFieldProps) {
  const [open, setOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState<Date>(() => parseYmd(value) || new Date());
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setViewMonth(parseYmd(value) || parseYmd(min) || new Date());
    }
  }, [open, value, min]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (ev: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const calendarCells = useMemo(() => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const firstDow = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const prevMonthDays = new Date(year, month, 0).getDate();
    const cells: Array<{ date: Date; inMonth: boolean }> = [];
    for (let i = firstDow - 1; i >= 0; i -= 1) {
      cells.push({ date: new Date(year, month - 1, prevMonthDays - i), inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push({ date: new Date(year, month, d), inMonth: true });
    }
    while (cells.length < 42) {
      const nextDay = cells.length - firstDow - daysInMonth + 1;
      cells.push({ date: new Date(year, month + 1, nextDay), inMonth: false });
    }
    return cells;
  }, [viewMonth]);

  const todayYmd = formatYmd(new Date());
  const tomorrowDate = new Date();
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrowYmd = formatYmd(tomorrowDate);
  const minYmd = min && parseYmd(min) ? min : '';

  const isDisabled = (ymd: string) => Boolean(minYmd && ymd < minYmd);

  const surfaceCls = isDarkMode
    ? 'bg-[#20232B] border-white/15 text-[#E8EAED]'
    : 'bg-white border-black/10 text-[#202124]';
  const triggerCls = isDarkMode
    ? 'border-white/15 bg-white/[0.04] hover:bg-white/[0.08] text-[#E8EAED]'
    : 'border-black/15 bg-white hover:bg-black/[0.02] text-[#202124]';
  const mutedCls = isDarkMode ? 'text-[#9AA0A6]' : 'text-[#5F6368]';

  const displayText = formatPtBrDisplay(value);

  return (
    <div ref={rootRef} className="relative">
      <div className="flex items-center gap-1">
        <button
          type="button"
          data-testid={testId}
          aria-label={ariaLabel}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className={`w-full flex items-center justify-between gap-2 rounded-full border transition-colors cursor-pointer ${
            compact ? 'px-3 py-1.5 text-xs min-h-[32px]' : 'px-3.5 py-2 text-xs min-h-[38px]'
          } ${triggerCls} ${open ? 'ring-2 ring-[#1A73E8]/35 border-[#1A73E8]' : ''}`}
        >
          <span className={`flex items-center gap-2 truncate ${displayText ? '' : mutedCls}`}>
            <CalendarIcon size={13} className={`shrink-0 ${mutedCls}`} />
            <span className="truncate tabular-nums">{displayText || placeholder}</span>
          </span>
        </button>
        {clearable && value && (
          <button
            type="button"
            aria-label="Limpar data"
            onClick={() => onChange('')}
            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
              isDarkMode ? 'hover:bg-white/10 text-[#9AA0A6]' : 'hover:bg-black/10 text-[#5F6368]'
            }`}
          >
            <X size={12} />
          </button>
        )}
      </div>

      {open && (
        <div
          role="dialog"
          aria-label={ariaLabel}
          className={`absolute ${alignRight ? 'right-0' : 'left-0'} top-full mt-1.5 w-64 rounded-2xl border shadow-2xl z-[70] p-3 space-y-2.5 ${surfaceCls}`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">
              {MONTHS_PT[viewMonth.getMonth()]} {viewMonth.getFullYear()}
            </span>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                aria-label="Mês anterior"
                onClick={() =>
                  setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1))
                }
                className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <ChevronLeft size={14} />
              </button>
              <button
                type="button"
                aria-label="Próximo mês"
                onClick={() =>
                  setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1))
                }
                className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 text-center text-[10px] font-medium opacity-60">
            {WEEKDAYS_PT.map((w, idx) => (
              <span key={idx}>{w}</span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-0.5">
            {calendarCells.map(({ date, inMonth }, idx) => {
              const ymd = formatYmd(date);
              const selected = ymd === value;
              const isToday = ymd === todayYmd;
              const disabled = isDisabled(ymd);
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    onChange(ymd);
                    setOpen(false);
                  }}
                  className={`h-7 w-7 mx-auto rounded-full text-[11px] flex items-center justify-center transition-colors ${
                    disabled
                      ? 'opacity-25 cursor-not-allowed'
                      : selected
                        ? 'bg-[#1A73E8] text-white font-semibold cursor-pointer'
                        : isToday
                          ? 'bg-[#1A73E8]/15 text-[#1A73E8] dark:text-[#8AB4F8] font-semibold cursor-pointer'
                          : inMonth
                            ? 'hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer'
                            : 'opacity-40 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer'
                  }`}
                >
                  {date.getDate()}
                </button>
              );
            })}
          </div>

          <div className={`pt-2 border-t ${isDarkMode ? 'border-white/10' : 'border-black/10'} flex items-center justify-between gap-2`}>
            <button
              type="button"
              disabled={isDisabled(todayYmd)}
              onClick={() => {
                onChange(todayYmd);
                setOpen(false);
              }}
              className="flex-1 py-1.5 rounded-full text-[11px] font-medium border border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40 cursor-pointer"
            >
              Hoje
            </button>
            <button
              type="button"
              disabled={isDisabled(tomorrowYmd)}
              onClick={() => {
                onChange(tomorrowYmd);
                setOpen(false);
              }}
              className="flex-1 py-1.5 rounded-full text-[11px] font-medium border border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40 cursor-pointer"
            >
              Amanhã
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const TIME_OPTIONS_15M: string[] = (() => {
  const list: string[] = [];
  for (let h = 0; h < 24; h += 1) {
    for (let m = 0; m < 60; m += 15) {
      list.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
    }
  }
  return list;
})();

export interface CustomTimePickerFieldProps {
  value: string;
  onChange: (nextHm: string) => void;
  ariaLabel: string;
  testId?: string;
  isDarkMode?: boolean;
}

export function CustomTimePickerField({
  value,
  onChange,
  ariaLabel,
  testId,
  isDarkMode = false,
}: CustomTimePickerFieldProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (ev: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    const activeEl = listRef.current?.querySelector<HTMLButtonElement>('[data-active="true"]');
    activeEl?.scrollIntoView({ block: 'center' });
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const commitDraft = (raw: string) => {
    const clean = raw.trim();
    if (isValidTimeHm(clean)) {
      onChange(clean);
      return;
    }
    const hourOnly = clean.match(/^(\d{1,2})$/);
    if (hourOnly) {
      const hh = Math.min(23, Math.max(0, Number(hourOnly[1])));
      const normalized = `${String(hh).padStart(2, '0')}:00`;
      setDraft(normalized);
      onChange(normalized);
      return;
    }
    const m = clean.match(/^(\d{1,2}):?(\d{2})$/);
    if (m) {
      const hh = Math.min(23, Math.max(0, Number(m[1])));
      const mm = Math.min(59, Math.max(0, Number(m[2])));
      const normalized = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      setDraft(normalized);
      onChange(normalized);
    } else {
      setDraft(value);
    }
  };

  const surfaceCls = isDarkMode
    ? 'bg-[#20232B] border-white/15 text-[#E8EAED]'
    : 'bg-white border-black/10 text-[#202124]';
  const triggerCls = isDarkMode
    ? 'border-white/15 bg-white/[0.04] focus-within:bg-white/[0.08] text-[#E8EAED]'
    : 'border-black/15 bg-white text-[#202124]';
  const mutedCls = isDarkMode ? 'text-[#9AA0A6]' : 'text-[#5F6368]';

  return (
    <div ref={rootRef} className="relative">
      <div
        className={`flex items-center gap-2 px-3.5 py-2 min-h-[38px] rounded-full border transition-colors ${triggerCls} ${
          open ? 'ring-2 ring-[#1A73E8]/35 border-[#1A73E8]' : ''
        }`}
      >
        <Clock size={13} className={`shrink-0 ${mutedCls}`} />
        <input
          type="text"
          inputMode="numeric"
          data-testid={testId}
          aria-label={ariaLabel}
          value={draft}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            const val = e.target.value;
            setDraft(val);
            if (isValidTimeHm(val)) {
              onChange(val);
            }
          }}
          onBlur={() => commitDraft(draft)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitDraft(draft);
              setOpen(false);
            }
          }}
          placeholder="09:00"
          className="w-full bg-transparent text-xs outline-none tabular-nums"
        />
      </div>

      {open && (
        <div
          ref={listRef}
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute left-0 right-0 top-full mt-1.5 max-h-48 overflow-y-auto custom-scrollbar rounded-2xl border shadow-2xl z-[70] p-1 space-y-0.5 ${surfaceCls}`}
        >
          {TIME_OPTIONS_15M.map((opt) => {
            const active = opt === value;
            return (
              <button
                key={opt}
                type="button"
                role="option"
                aria-selected={active}
                data-active={active ? 'true' : 'false'}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setDraft(opt);
                  onChange(opt);
                  setOpen(false);
                }}
                className={`w-full text-left px-3 py-1.5 rounded-full text-xs tabular-nums transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1A73E8] text-white font-semibold'
                    : 'hover:bg-black/5 dark:hover:bg-white/10'
                }`}
              >
                {opt}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
