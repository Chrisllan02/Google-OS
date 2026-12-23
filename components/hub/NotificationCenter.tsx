import React, { useState } from 'react';
import { Info, Settings2, X } from 'lucide-react';
import { FEED_KIND_LABELS, type FeedKind, type NotificationEntry } from '../../utils/activityFeed';
import type { ConnectedAccountRecord } from '../../utils/accountsStore';
import { normalizeAccountId } from '../../utils/accountsStore';
import type { NotificationsApi } from './useNotifications';

interface Props {
  api: NotificationsApi;
  system: Array<{ id: number; text: string; time: string }>;
  accounts: ConnectedAccountRecord[];
  onOpen: (entry: NotificationEntry) => void;
  onDismissSystem: (id: number) => void;
  onClearSystem: () => void;
  onMarkAllRead: () => void;
}

const when = (ms: number) =>
  new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export default function NotificationCenter({
  api,
  system,
  accounts,
  onOpen,
  onDismissSystem,
  onClearSystem,
  onMarkAllRead,
}: Props) {
  const [showSettings, setShowSettings] = useState(false);
  const [permission, setPermission] = useState(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );
  const { prefs, items, updatePrefs, patchItems } = api;
  const enabled = prefs.browser && permission === 'granted';
  const groups = Array.from(new Set(items.map((n) => n.accountId)));

  const enable = async () => {
    const result = await Notification.requestPermission();
    setPermission(result);
    updatePrefs({ browser: result === 'granted' });
  };

  const check = 'w-4 h-4 accent-[#1a73e8] shrink-0';
  const field = 'rounded-lg border border-black/15 dark:border-white/15 bg-transparent px-2 py-1 text-xs';
  const link = 'min-h-[28px] px-2 rounded-lg text-xs font-medium text-[#1a73e8] dark:text-[#8ab4f8] hover:underline cursor-pointer';
  const muted = 'text-[#5f6368] dark:text-[#9aa0a6]';

  return (
    <div
      role="dialog"
      aria-label="Central de notificações"
      className="fixed left-3 right-3 top-36 sm:absolute sm:left-auto sm:right-0 sm:top-14 sm:w-[360px] glass-popover !bg-white dark:!bg-[#1b1f27] rounded-3xl z-50 overflow-hidden flex flex-col text-[#202124] dark:text-[#E3E3E3]"
    >
      <div className="p-3 pl-4 border-b border-black/10 dark:border-white/10 flex flex-wrap justify-between items-center gap-1">
        <span className="text-sm font-medium">Notificações</span>
        <div className="flex items-center">
          <button type="button" className={link} onClick={onMarkAllRead}>
            Marcar como lidas
          </button>
          <button
            type="button"
            className={link}
            onClick={() => {
              patchItems(() => []);
              onClearSystem();
            }}
          >
            Limpar
          </button>
          <button
            type="button"
            aria-label="Ajustar notificações"
            aria-expanded={showSettings}
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            onClick={() => setShowSettings((v) => !v)}
          >
            <Settings2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="max-h-[min(420px,60vh)] overflow-y-auto custom-scrollbar p-2 space-y-2">
        {showSettings && (
          <div className="glass-item rounded-xl p-3 space-y-3 text-xs">
            {permission === 'unsupported' ? (
              <p>Este navegador não mostra notificações.</p>
            ) : permission === 'denied' ? (
              <p>O navegador bloqueou as notificações. Libere nas permissões do site.</p>
            ) : enabled ? (
              <button type="button" className={link} onClick={() => updatePrefs({ browser: false })}>
                Desativar avisos do navegador
              </button>
            ) : (
              <button
                type="button"
                className="w-full min-h-[36px] rounded-xl bg-[#1a73e8] text-white font-medium cursor-pointer"
                onClick={() => void enable()}
              >
                Ativar avisos do navegador
              </button>
            )}
            <fieldset className="space-y-1">
              <legend className={`font-semibold mb-1 ${muted}`}>Avisar sobre</legend>
              <div className="grid grid-cols-2 gap-1">
                {(Object.keys(FEED_KIND_LABELS) as FeedKind[]).map((kind) => (
                  <label key={kind} className="flex items-center gap-2 min-h-[28px]">
                    <input
                      type="checkbox"
                      className={check}
                      checked={prefs.kinds[kind]}
                      onChange={(e) => updatePrefs({ kinds: { ...prefs.kinds, [kind]: e.target.checked } })}
                    />
                    {FEED_KIND_LABELS[kind]}
                  </label>
                ))}
              </div>
            </fieldset>
            {accounts.length > 0 && (
              <fieldset>
                <legend className={`font-semibold mb-1 ${muted}`}>Contas</legend>
                {accounts.map((a) => {
                  const id = normalizeAccountId(a.id || a.email);
                  return (
                    <label key={id} className="flex items-center gap-2 min-h-[28px]">
                      <input
                        type="checkbox"
                        className={check}
                        checked={!prefs.mutedAccounts.includes(id)}
                        onChange={(e) =>
                          updatePrefs({
                            mutedAccounts: e.target.checked
                              ? prefs.mutedAccounts.filter((m) => m !== id)
                              : [...prefs.mutedAccounts, id],
                          })
                        }
                      />
                      <span className="truncate">{a.email}</span>
                    </label>
                  );
                })}
              </fieldset>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <span>Silêncio de</span>
              <input
                type="time"
                aria-label="Início do horário silencioso"
                className={field}
                value={prefs.silentFrom}
                onChange={(e) => updatePrefs({ silentFrom: e.target.value })}
              />
              <span>até</span>
              <input
                type="time"
                aria-label="Fim do horário silencioso"
                className={field}
                value={prefs.silentTo}
                onChange={(e) => updatePrefs({ silentTo: e.target.value })}
              />
            </div>
            <label className="flex items-center gap-2 min-h-[28px]">
              <input
                type="checkbox"
                className={check}
                checked={prefs.hideContent}
                onChange={(e) => updatePrefs({ hideContent: e.target.checked })}
              />
              Ocultar conteúdo nos avisos
            </label>
          </div>
        )}

        {items.length === 0 && system.length === 0 && (
          <div className={`p-6 text-center text-xs ${muted}`}>Nenhuma notificação nova</div>
        )}

        {groups.map((accountId) => {
          const color = accounts.find((a) => normalizeAccountId(a.id || a.email) === accountId)?.color || '#5F6368';
          return (
            <section key={accountId || 'local'} aria-label={accountId || 'Neste dispositivo'}>
              <h4 className={`flex items-center gap-1.5 px-2 py-1 text-[11px] font-semibold ${muted}`}>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
                <span className="truncate">{accountId || 'Neste dispositivo'}</span>
              </h4>
              <div className="space-y-1">
                {items
                  .filter((n) => n.accountId === accountId)
                  .map((n) => (
                    <button
                      key={n.key}
                      type="button"
                      onClick={() => {
                        patchItems((list) => list.map((i) => (i.key === n.key ? { ...i, read: true } : i)));
                        onOpen(n);
                      }}
                      className="w-full text-left p-2.5 rounded-xl glass-item cursor-pointer"
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className={`text-[11px] ${muted}`}>
                          {FEED_KIND_LABELS[n.kind]}
                          {n.from ? ` · ${n.from}` : ''}
                        </span>
                        <span className={`text-[10px] shrink-0 ${muted}`}>{when(n.timeMs)}</span>
                      </span>
                      <span className={`flex items-center gap-2 text-sm ${n.read ? '' : 'font-semibold'}`}>
                        {!n.read && <span className="w-2 h-2 rounded-full bg-[#EA4335] shrink-0" aria-label="Não lida" />}
                        <span className="truncate">{n.title}</span>
                      </span>
                    </button>
                  ))}
              </div>
            </section>
          );
        })}

        {system.length > 0 && (
          <section aria-label="Sistema">
            <h4 className={`px-2 py-1 text-[11px] font-semibold ${muted}`}>Sistema</h4>
            <div className="space-y-1">
              {system.map((n) => (
                <div key={n.id} className="p-2.5 rounded-xl glass-item flex items-start gap-2">
                  <Info className="w-4 h-4 mt-0.5 shrink-0 text-[#4E79F3]" aria-hidden="true" />
                  <p className="flex-1 min-w-0 text-xs leading-relaxed">{n.text}</p>
                  <button
                    type="button"
                    aria-label="Dispensar notificação"
                    className="w-6 h-6 flex items-center justify-center shrink-0 cursor-pointer"
                    onClick={() => onDismissSystem(n.id)}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
