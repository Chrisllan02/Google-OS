import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { bridge, type CalendarListEntry } from '../../utils/GASBridge';
import { normalizeAccountId, type ConnectedAccountRecord } from '../../utils/accountsStore';
import { escapeHtml } from '../../utils/sanitize';
import { pickDefaultCalendar } from '../calendar/calendarUi';

export type QuickCreateMode = 'mail' | 'chat' | 'event' | 'task';

interface Props {
  mode: QuickCreateMode;
  accountId?: string;
  accounts: ConnectedAccountRecord[];
  calendars: CalendarListEntry[];
  initialEmail?: string;
  onClose: () => void;
  onDone: (message: string, openChatId?: string, accountId?: string) => void;
  showToast: (message: string) => void;
}

const TITLES: Record<QuickCreateMode, string> = {
  mail: 'Novo e-mail',
  chat: 'Nova conversa',
  event: 'Novo evento',
  task: 'Nova tarefa',
};

const pad = (n: number) => String(n).padStart(2, '0');

export default function QuickCreate({
  mode,
  accountId,
  accounts,
  calendars,
  initialEmail = '',
  onClose,
  onDone,
  showToast,
}: Props) {
  const nextHour = new Date(Date.now() + 3600_000);
  const fallback = bridge.getDefaultAccountId();
  const [account, setAccount] = useState(
    () =>
      accountId ||
      accounts.find((a) => a.id === fallback && a.status === 'connected')?.id ||
      accounts.find((a) => a.status === 'connected')?.id ||
      accounts[0]?.id ||
      '',
  );
  const [email, setEmail] = useState(initialEmail);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [date, setDate] = useState(
    () => `${nextHour.getFullYear()}-${pad(nextHour.getMonth() + 1)}-${pad(nextHour.getDate())}`,
  );
  const [time, setTime] = useState(() => `${pad(nextHour.getHours())}:00`);
  const [duration, setDuration] = useState(60);
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>('input, textarea')?.focus();
  }, []);

  const record = accounts.find((a) => a.id === account);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (record && record.status !== 'connected' && record.status !== 'paused') {
      showToast(`Reconecte a conta ${record.email} para concluir esta ação.`);
      return;
    }
    setBusy(true);
    try {
      if (mode === 'mail') {
        const res = await bridge.sendEmail(email.trim(), title.trim(), escapeHtml(body).replace(/\n/g, '<br/>'), [], {
          accountId: account,
        });
        if (res.success) onDone(res.queued ? 'E-mail na caixa de saída.' : 'E-mail enviado.');
      } else if (mode === 'chat') {
        const { space } = await bridge.createChatSpace({
          displayName: email.trim(),
          spaceType: 'DIRECT_MESSAGE',
          recipientEmail: email.trim(),
          accountId: account,
        });
        if (body.trim()) await bridge.sendChatMessage(space.id, body.trim());
        onDone('Conversa aberta.', space.id, account);
      } else if (mode === 'event') {
        const start = new Date(`${date}T${time}:00`);
        const calendar = pickDefaultCalendar(
          calendars.filter((c) => normalizeAccountId(c.accountId || c.accountEmail) === account),
          account || 'all',
          null,
        );
        const res = await bridge.createCalendarEvent({
          title: title.trim(),
          start: start.toISOString(),
          end: new Date(start.getTime() + duration * 60_000).toISOString(),
          accountId: account || undefined,
          accountEmail: record?.email,
          calendarId: calendar?.id,
          rawCalendarId: calendar?.rawCalendarId,
        });
        if (res.success) onDone('Evento criado.');
      } else {
        const lists = await bridge.getTaskLists();
        const list = lists.find((l) => normalizeAccountId(l.accountId) === account);
        if (record && !list) {
          showToast('Sincronize as tarefas desta conta antes de criar.');
          return;
        }
        const res = await bridge.createTask(title.trim(), body.trim(), list?.id, date || undefined, undefined, undefined, {
          skipConfirm: true,
        });
        if (res.success) onDone('Tarefa criada.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Não foi possível concluir.');
    } finally {
      setBusy(false);
    }
  };

  const field =
    'w-full min-h-[40px] rounded-xl border px-3 py-2 text-sm outline-none bg-white text-[#1f1f1f] border-black/15 focus:border-[#1a73e8] dark:bg-[#242a35] dark:text-white dark:border-white/15';
  const label = 'block text-xs font-medium text-[#5f6368] dark:text-[#9aa0a6] space-y-1';

  return (
    <div className="fixed inset-0 z-[120] flex items-start justify-center p-3 pt-[8vh] bg-black/45" onClick={onClose}>
      <form
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={TITLES[mode]}
        onSubmit={(e) => void submit(e)}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
        }}
        className="w-full max-w-md max-h-[84vh] overflow-y-auto rounded-2xl p-4 space-y-3 shadow-2xl bg-white text-[#1f1f1f] dark:bg-[#1b1f27] dark:text-white"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{TITLES[mode]}</h2>
          <button type="button" aria-label="Fechar" onClick={onClose} className="w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer hover:bg-black/5 dark:hover:bg-white/10">
            <X className="w-4 h-4" />
          </button>
        </div>
        {accounts.length > 0 && (
          <label className={label}>
            Conta
            <select className={field} value={account} onChange={(e) => setAccount(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.email}
                </option>
              ))}
            </select>
          </label>
        )}
        {(mode === 'mail' || mode === 'chat') && (
          <label className={label}>
            Para
            <input className={field} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
        )}
        {mode !== 'chat' && (
          <label className={label}>
            {mode === 'mail' ? 'Assunto' : 'Título'}
            <input className={field} required={mode !== 'mail'} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
        )}
        {mode !== 'event' && (
          <label className={label}>
            {mode === 'task' ? 'Detalhes' : mode === 'chat' ? 'Primeira mensagem (opcional)' : 'Mensagem'}
            <textarea className={`${field} resize-none`} rows={4} required={mode === 'mail'} value={body} onChange={(e) => setBody(e.target.value)} />
          </label>
        )}
        {(mode === 'event' || mode === 'task') && (
          <div className="grid grid-cols-2 gap-2">
            <label className={label}>
              Data
              <input className={field} type="date" required={mode === 'event'} value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            {mode === 'event' && (
              <>
                <label className={label}>
                  Início
                  <input className={field} type="time" required value={time} onChange={(e) => setTime(e.target.value)} />
                </label>
                <label className={label}>
                  Duração
                  <select className={field} value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                    {[15, 30, 45, 60, 90, 120].map((m) => (
                      <option key={m} value={m}>
                        {m} min
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
          </div>
        )}
        <button
          type="submit"
          disabled={busy}
          className="w-full min-h-[40px] rounded-xl bg-[#1a73e8] hover:bg-[#1765cc] text-white text-sm font-medium cursor-pointer disabled:opacity-50"
        >
          {busy ? 'Enviando...' : mode === 'mail' ? 'Enviar' : mode === 'chat' ? 'Abrir conversa' : 'Criar'}
        </button>
      </form>
    </div>
  );
}
