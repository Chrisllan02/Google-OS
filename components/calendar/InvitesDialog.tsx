import React from 'react';
import { X } from 'lucide-react';
import type { ConnectedAccountRecord } from '../../utils/accountsStore';
import type { EnrichedCalendarEvent } from '../../utils/calendarLogic';
import Dialog from './Dialog';
import {
  eventAccountVisual,
  invitedOwnAccounts,
  isRecurringEvent,
  sameEventKey,
  timeRangeLabel,
  type ThemeTokens,
} from './calendarUi';

export type RsvpStatus = 'accepted' | 'declined' | 'tentative';

export const RSVP_OPTIONS: Array<{ status: RsvpStatus; label: string; testId: string; active: string }> = [
  { status: 'accepted', label: 'Sim', testId: 'rsvp-yes-btn', active: 'bg-[#0B8043] border-[#0B8043] text-white' },
  { status: 'declined', label: 'Não', testId: 'rsvp-no-btn', active: 'bg-[#C5221F] border-[#C5221F] text-white' },
  { status: 'tentative', label: 'Talvez', testId: 'rsvp-maybe-btn', active: 'bg-[#B06000] border-[#B06000] text-white' },
];

interface Props {
  invites: EnrichedCalendarEvent[];
  events: EnrichedCalendarEvent[];
  accounts: ConnectedAccountRecord[];
  loading: boolean;
  t: ThemeTokens;
  onClose: () => void;
  onOpen: (ev: EnrichedCalendarEvent) => void;
  onRsvp: (ev: EnrichedCalendarEvent, status: RsvpStatus, allAccounts: boolean) => void;
}

export default function InvitesDialog({ invites, events, accounts, loading, t, onClose, onOpen, onRsvp }: Props) {
  return (
    <Dialog
      label="Convites pendentes"
      testId="calendar-invites-dialog"
      onClose={onClose}
      className={`w-full max-w-lg max-h-full flex flex-col rounded-3xl border ${t.cardSurface} shadow-2xl`}
    >
      <div className={`flex items-center justify-between px-5 py-3 border-b ${t.borderSubtle}`}>
        <h3 className="text-sm font-semibold">Convites pendentes</h3>
        <button type="button" onClick={onClose} aria-label="Fechar" className={`p-1.5 rounded-full ${t.hoverItem}`}>
          <X size={16} />
        </button>
      </div>
      <div className="p-4 space-y-2 overflow-y-auto text-xs">
        {loading && <p className={`text-center ${t.textMuted}`}>Carregando próximos convites...</p>}
        {!loading && invites.length === 0 && (
          <p className={`py-6 text-center ${t.textMuted}`}>Nenhum convite esperando resposta nos próximos 60 dias.</p>
        )}
        {invites.map((ev) => {
          const visual = eventAccountVisual(ev, accounts);
          const multi = invitedOwnAccounts(events, ev, accounts).length > 1;
          return (
            <div key={sameEventKey(ev)} className={`rounded-2xl border ${t.borderSubtle} p-3 space-y-2`}>
              <button type="button" onClick={() => onOpen(ev)} className="block w-full text-left">
                <span className="block font-semibold truncate">{ev.title}</span>
                <span className={`block ${t.textMuted}`}>
                  {new Date(ev.start).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })} ·{' '}
                  {timeRangeLabel(ev)}
                  {isRecurringEvent(ev) ? ' · recorrente, a resposta vale para a série' : ''}
                </span>
                {visual && (
                  <span className="flex items-center gap-1.5 mt-0.5">
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: visual.color }} />
                    <span className="truncate">{visual.email}</span>
                  </span>
                )}
              </button>
              <div className="flex flex-wrap items-center gap-1.5">
                {RSVP_OPTIONS.map((o) => (
                  <button
                    key={o.status}
                    type="button"
                    onClick={() => onRsvp(ev, o.status, false)}
                    className={`px-3 min-h-[28px] rounded-full border ${t.borderSubtle} ${t.hoverItem} font-semibold`}
                  >
                    {o.label}
                  </button>
                ))}
                {multi && (
                  <button
                    type="button"
                    onClick={() => onRsvp(ev, 'accepted', true)}
                    className="px-3 min-h-[28px] rounded-full bg-[#1A73E8] text-white font-semibold"
                  >
                    Sim em todas as contas
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Dialog>
  );
}
