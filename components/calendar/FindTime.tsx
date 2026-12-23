import React, { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { bridge } from '../../utils/GASBridge';
import { dateFromInput, errorText, inputDate, inputTime, pad, readStored, writeStored, type ThemeTokens } from './calendarUi';

const PERIODS = [
  { days: 1, label: 'No dia' },
  { days: 3, label: '3 dias' },
  { days: 7, label: '7 dias' },
  { days: 14, label: '14 dias' },
];

interface Props {
  date: string;
  emails: string[];
  duration: number;
  onDuration: (mins: number) => void;
  onPick: (date: string, start: string, end: string) => void;
  t: ThemeTokens;
}

const HOURS_KEY = 'workspace_calendar_find_time_hours_v1';

function savedHours(): { start: number; end: number; weekends: boolean } {
  try {
    const saved = JSON.parse(readStored(HOURS_KEY) || '');
    if (saved.end > saved.start) return saved;
  } catch {
    /* first use */
  }
  return { start: 8, end: 18, weekends: false };
}

export default function FindTime({ date, emails, duration, onDuration, onPick, t }: Props) {
  const [days, setDays] = useState(1);
  const [slots, setSlots] = useState<Array<{ start: string; end: string }>>([]);
  const [unknown, setUnknown] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [hours, setHours] = useState(savedHours);
  const updateHours = (patch: Partial<ReturnType<typeof savedHours>>) => {
    const next = { ...hours, ...patch };
    if (next.end <= next.start) {
      if (patch.start !== undefined) next.end = Math.min(24, next.start + 1);
      else next.start = Math.max(0, next.end - 1);
    }
    setHours(next);
    writeStored(HOURS_KEY, JSON.stringify(next));
  };
  const emailKey = emails.join(',');

  useEffect(() => {
    const from = dateFromInput(date);
    if (!from) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    const to = new Date(from);
    to.setDate(from.getDate() + days);
    bridge
      .suggestMeetingTimes({
        emails: emailKey ? emailKey.split(',') : [],
        durationMin: duration,
        fromIso: new Date(Math.max(from.getTime(), Date.now())).toISOString(),
        toIso: to.toISOString(),
        workHours: { start: hours.start, end: hours.end },
        includeWeekends: hours.weekends,
      })
      .then((res) => {
        if (cancelled) return;
        setSlots(res.slots.slice(0, 12));
        setUnknown(res.unknown);
      })
      .catch((err) => {
        if (cancelled) return;
        setSlots([]);
        setUnknown([]);
        setError(errorText(err, 'Não foi possível consultar as agendas.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [date, days, duration, emailKey, retry, hours.start, hours.end, hours.weekends]);

  const chip = (active: boolean) =>
    `px-2 py-1 rounded-lg text-[11px] font-medium ${active ? 'bg-[#1A73E8] text-white' : `border ${t.borderSubtle} ${t.hoverItem}`}`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1" role="group" aria-label="Duração">
          {[30, 45, 60, 90].map((mins) => (
            <button
              key={mins}
              type="button"
              data-testid={`find-time-duration-${mins}`}
              aria-pressed={duration === mins}
              onClick={() => onDuration(mins)}
              className={chip(duration === mins)}
            >
              {mins}m
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1" role="group" aria-label="Período">
          {PERIODS.map((p) => (
            <button
              key={p.days}
              type="button"
              aria-pressed={days === p.days}
              onClick={() => setDays(p.days)}
              className={chip(days === p.days)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className={t.textMuted}>Das</span>
        {(['start', 'end'] as const).map((edge) => (
          <React.Fragment key={edge}>
            {edge === 'end' && <span className={t.textMuted}>às</span>}
            <select
              data-testid={`find-time-${edge}-hour`}
              aria-label={edge === 'start' ? 'Início do expediente' : 'Fim do expediente'}
              value={hours[edge]}
              onChange={(e) => updateHours({ [edge]: Number(e.target.value) })}
              className={`px-2 py-1 rounded-lg border ${t.borderSubtle} bg-transparent`}
            >
              {Array.from({ length: 24 }, (_, i) => (edge === 'start' ? i : i + 1)).map((h) => (
                <option key={h} value={h} className="text-black">
                  {pad(h)}h
                </option>
              ))}
            </select>
          </React.Fragment>
        ))}
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            data-testid="find-time-weekends"
            checked={hours.weekends}
            onChange={(e) => updateHours({ weekends: e.target.checked })}
          />
          Incluir fim de semana
        </label>
      </div>
      <p className={`text-[11px] ${t.textMuted} break-words`}>
        {emails.length > 0 ? `Consultando: ${emails.join(', ')}` : 'Nenhuma conta ou convidado para consultar.'}
      </p>
      {unknown.length > 0 && (
        <p data-testid="find-time-unknown" className="p-2 rounded-xl border border-amber-500/40 bg-amber-500/10 text-[11px] break-words">
          Agenda não visível (os horários abaixo não consideram): {unknown.join(', ')}
        </p>
      )}
      <div className="space-y-2" aria-live="polite">
        {loading ? (
          <div className={`p-4 text-center ${t.textMuted}`}>Consultando agendas...</div>
        ) : error ? (
          <div className="p-4 rounded-2xl border border-red-500/40 text-center space-y-2">
            <p>{error}</p>
            <button type="button" onClick={() => setRetry((n) => n + 1)} className={`font-medium ${t.accent}`}>
              Tentar de novo
            </button>
          </div>
        ) : slots.length === 0 ? (
          <div className={`p-4 rounded-2xl border ${t.borderSubtle} text-center ${t.textMuted}`}>
            Nenhum horário livre com esse expediente neste período.
          </div>
        ) : (
          slots.map((slot, idx) => {
            const start = new Date(slot.start);
            const end = new Date(start.getTime() + duration * 60_000);
            const day = start.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
            return (
              <button
                key={`${slot.start}_${idx}`}
                type="button"
                data-testid={`suggested-slot-${idx}`}
                onClick={() => onPick(inputDate(start), inputTime(start), inputTime(end))}
                className={`w-full p-3 rounded-2xl border ${t.borderSubtle} ${t.hoverItem} flex items-center justify-between text-left gap-2`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Clock size={15} className="text-emerald-500 shrink-0" />
                  <span className="font-semibold truncate">
                    {day} · {inputTime(start)} – {inputTime(end)}
                  </span>
                </span>
                <span className={`font-medium shrink-0 ${t.accent}`}>Usar</span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
