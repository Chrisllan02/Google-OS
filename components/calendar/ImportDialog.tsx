import React, { useRef, useState } from 'react';
import { bridge, type CalendarListEntry } from '../../utils/GASBridge';
import type { ConnectedAccountRecord } from '../../utils/accountsStore';
import { EnrichedCalendarEvent, isLocalCalendarId } from '../../utils/calendarLogic';
import Dialog from './Dialog';
import CalendarPicker from './CalendarPicker';
import { accountIdOf, calendarOf, errorText, type ThemeTokens } from './calendarUi';

interface Props {
  items: EnrichedCalendarEvent[];
  defaultCalendarId: string;
  calendars: CalendarListEntry[];
  accounts: ConnectedAccountRecord[];
  isDarkMode: boolean;
  t: ThemeTokens;
  onClose: () => void;
  onImported: () => Promise<void>;
}

export default function ImportDialog(props: Props) {
  const { items, calendars, accounts, t } = props;
  const [calendarId, setCalendarId] = useState(props.defaultCalendarId);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [result, setResult] = useState<{ ok: number; failures: string[] } | null>(null);
  const stopRef = useRef(false);

  const run = async () => {
    const calendar = calendarOf(calendars, calendarId);
    const local = isLocalCalendarId(calendarId);
    setRunning(true);
    setDone(0);
    stopRef.current = false;
    const target = {
      calendarId,
      rawCalendarId: calendar?.rawCalendarId,
      accountId: calendar ? accountIdOf(calendar) || undefined : undefined,
      accountEmail: calendar?.accountEmail,
      accountColor: calendar?.accountColor,
    };
    let ok = 0;
    const failures: string[] = [];
    try {
      if (local) {
        const stored = await bridge.getAllEvents();
        await bridge.saveAllEvents([...items.map((ev) => ({ ...ev, ...target })), ...stored]);
        ok = items.length;
      } else {
        for (const ev of items) {
          if (stopRef.current) break;
          try {
            const res = await bridge.createCalendarEvent({ ...ev, ...target, id: undefined });
            if (res.success) ok += 1;
            else failures.push(`${ev.title}: cancelado`);
          } catch (err) {
            failures.push(`${ev.title}: ${errorText(err, 'falha ao criar')}`);
          }
          setDone((n) => n + 1);
        }
      }
    } catch (err) {
      failures.push(errorText(err, 'Não foi possível importar.'));
    }
    if (stopRef.current) failures.push(`Interrompido: ${items.length - ok - failures.length} não importados.`);
    await props.onImported();
    setRunning(false);
    setResult({ ok, failures });
  };

  const close = () => {
    stopRef.current = true;
    if (!running) props.onClose();
  };

  return (
    <Dialog
      label="Importar arquivo .ics"
      testId="calendar-import-dialog"
      onClose={close}
      className={`w-full max-w-md max-h-full overflow-y-auto rounded-3xl border ${t.cardSurface} shadow-2xl p-5 space-y-3 text-xs`}
    >
      <h3 className="text-sm font-semibold">
        Importar {items.length} {items.length === 1 ? 'evento' : 'eventos'}
      </h3>
      {result ? (
        <div className="space-y-2" aria-live="polite">
          <p>
            {result.ok} de {items.length} importados
            {isLocalCalendarId(calendarId) ? ' somente neste dispositivo.' : '.'}
          </p>
          {result.failures.length > 0 && (
            <ul className="max-h-40 overflow-y-auto rounded-xl border border-red-500/40 p-2 space-y-1">
              {result.failures.map((f, i) => (
                <li key={i} className="break-words">{f}</li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <CalendarPicker
          calendars={calendars}
          accounts={accounts}
          value={calendarId}
          onChange={setCalendarId}
          isDarkMode={props.isDarkMode}
          t={t}
        />
      )}
      {running && (
        <div aria-live="polite" className="space-y-1">
          <progress className="w-full" max={items.length} value={done} />
          <p className={t.textMuted}>{done} de {items.length}</p>
        </div>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={running ? () => (stopRef.current = true) : props.onClose} className={`px-4 py-2 rounded-xl ${t.hoverItem}`}>
          {result ? 'Fechar' : running ? 'Interromper' : 'Cancelar'}
        </button>
        {!result && (
          <button
            type="button"
            data-testid="calendar-import-confirm"
            disabled={running}
            onClick={() => void run()}
            className="px-4 py-2 rounded-xl bg-[#1A73E8] text-white font-semibold disabled:opacity-60"
          >
            {running ? 'Importando...' : 'Importar'}
          </button>
        )}
      </div>
    </Dialog>
  );
}
