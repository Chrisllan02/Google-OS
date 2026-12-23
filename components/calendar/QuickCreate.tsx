import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { CalendarListEntry } from '../../utils/GASBridge';
import type { ConnectedAccountRecord } from '../../utils/accountsStore';
import Dialog from './Dialog';
import CalendarPicker from './CalendarPicker';
import { dateFromInput, inputDate, inputTime, type ThemeTokens } from './calendarUi';

export interface QuickDraft {
  title: string;
  start: Date;
  end: Date;
  calendarId: string;
}

interface Props {
  start: Date;
  defaultCalendarId: string;
  calendars: CalendarListEntry[];
  accounts: ConnectedAccountRecord[];
  isDarkMode: boolean;
  t: ThemeTokens;
  onClose: () => void;
  onSave: (draft: QuickDraft) => Promise<void>;
  onMoreOptions: (draft: QuickDraft) => void;
}

export default function QuickCreate(props: Props) {
  const { calendars, accounts, isDarkMode, t, onClose } = props;
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(inputDate(props.start));
  const [from, setFrom] = useState(inputTime(props.start));
  const [to, setTo] = useState(inputTime(new Date(props.start.getTime() + 60 * 60_000)));
  const [calendarId, setCalendarId] = useState(props.defaultCalendarId);
  const [saving, setSaving] = useState(false);

  const draft = (): QuickDraft => {
    const start = dateFromInput(date, from) || props.start;
    let end = dateFromInput(date, to) || start;
    if (end <= start) end = new Date(start.getTime() + 60 * 60_000);
    return { title: title.trim(), start, end, calendarId };
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    await props.onSave(draft());
    setSaving(false);
  };

  const field = `px-2.5 py-1.5 rounded-xl border ${t.borderSubtle} bg-transparent outline-none focus:border-[#1A73E8] min-w-0`;

  return (
    <Dialog
      label="Criação rápida de evento"
      testId="calendar-quick-create"
      onClose={onClose}
      className={`w-full max-w-sm rounded-3xl border ${t.cardSurface} shadow-2xl p-4 space-y-3 text-xs`}
    >
      <div className="flex items-center gap-2">
        <input
          autoFocus
          data-testid="quick-title-input"
          aria-label="Título do evento"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void save();
          }}
          placeholder="Adicionar título"
          className={`flex-1 min-w-0 text-base font-semibold pb-1.5 border-b ${t.borderSubtle} bg-transparent outline-none focus:border-[#1A73E8]`}
        />
        <button type="button" onClick={onClose} aria-label="Fechar" className={`p-1.5 rounded-full ${t.hoverItem}`}>
          <X size={16} />
        </button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-[1fr_auto_auto] gap-1.5">
        <input type="date" aria-label="Data" value={date} onChange={(e) => setDate(e.target.value)} className={`${field} col-span-2 sm:col-span-1`} />
        <input type="time" aria-label="Início" value={from} onChange={(e) => setFrom(e.target.value)} className={field} />
        <input type="time" aria-label="Término" value={to} onChange={(e) => setTo(e.target.value)} className={field} />
      </div>
      <CalendarPicker
        calendars={calendars}
        accounts={accounts}
        value={calendarId}
        onChange={setCalendarId}
        isDarkMode={isDarkMode}
        t={t}
      />
      <div className="flex items-center justify-between gap-2">
        <button type="button" data-testid="quick-more-options" onClick={() => props.onMoreOptions(draft())} className={`${t.accent} font-medium`}>
          Mais opções
        </button>
        <button
          type="button"
          data-testid="quick-save-btn"
          disabled={saving}
          onClick={() => void save()}
          className="px-4 py-2 rounded-xl bg-[#1A73E8] hover:bg-[#1557B0] text-white font-semibold disabled:opacity-60"
        >
          {saving ? 'Salvando...' : 'Salvar'}
        </button>
      </div>
    </Dialog>
  );
}
