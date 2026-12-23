import React from 'react';
import MinimalSelect from '../MinimalSelect';
import type { CalendarListEntry } from '../../utils/GASBridge';
import type { ConnectedAccountRecord } from '../../utils/accountsStore';
import { isLocalCalendarId } from '../../utils/calendarLogic';
import { accountIdOf, accountVisual, calendarOf, writableCalendars, type ThemeTokens } from './calendarUi';

interface Props {
  calendars: CalendarListEntry[];
  accounts: ConnectedAccountRecord[];
  value: string;
  onChange: (calendarId: string) => void;
  isDarkMode: boolean;
  t: ThemeTokens;
  includeLocal?: boolean;
}

export default function CalendarPicker({
  calendars,
  accounts,
  value,
  onChange,
  isDarkMode,
  t,
  includeLocal = true,
}: Props) {
  const writable = writableCalendars(calendars).filter((c) => includeLocal || !isLocalCalendarId(c.id));
  const chosen = calendarOf(calendars, value);
  const accountIds = Array.from(new Set(writable.map((c) => accountIdOf(c))));
  const accountId = chosen ? accountIdOf(chosen) : accountIds[0] || '';
  const inAccount = writable.filter((c) => accountIdOf(c) === accountId);
  const visual = accountVisual(accountId, accounts);
  const nameOf = (c: CalendarListEntry) => (isLocalCalendarId(c.id) ? `${c.name} (só neste dispositivo)` : c.name);
  const options = inAccount.map((c) => ({ value: c.id, label: nameOf(c) }));
  if (chosen && !options.some((o) => o.value === chosen.id)) {
    options.unshift({ value: chosen.id, label: nameOf(chosen) });
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
      {accountIds.length > 1 && (
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: visual?.color || '#9AA0A6' }}
            aria-hidden="true"
          />
          <MinimalSelect
            testId="event-account-select"
            ariaLabel="Conta do compromisso"
            value={accountId}
            onChange={(next) => {
              const pool = writable.filter((c) => accountIdOf(c) === next);
              const primary = pool.find((c) => c.id.endsWith('::primary')) || pool[0];
              if (primary) onChange(primary.id);
            }}
            isDarkMode={isDarkMode}
            compact
            className="flex-1 min-w-0"
            options={accountIds.map((id) => ({
              value: id,
              label: accountVisual(id, accounts)?.email || 'Agendas locais',
            }))}
          />
        </div>
      )}
      {options.length > 0 ? (
        <MinimalSelect
          testId="event-calendar-select"
          ariaLabel="Agenda do compromisso"
          value={chosen?.id || options[0].value}
          onChange={onChange}
          isDarkMode={isDarkMode}
          compact
          className="flex-1 min-w-0"
          options={options}
        />
      ) : (
        <span className={`text-[11px] ${t.textMuted}`}>Nenhuma agenda com permissão de edição</span>
      )}
    </div>
  );
}
