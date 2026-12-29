import React, { useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { bridge } from '../../utils/GASBridge';
import { getAccountSessionPersistence } from '../../utils/firebase';
import { isServerOAuthAvailable } from '../../utils/serverOAuth';
import { normalizeAccountId, type ConnectedAccountRecord } from '../../utils/accountsStore';
import type { SyncChannel } from '../../utils/activityFeed';
import { useSyncStatus } from './hubStore';

interface Props {
  accounts: ConnectedAccountRecord[];
  onReconnect: (email: string) => Promise<void> | void;
}

const CHANNEL_LABELS: Record<SyncChannel, string> = { mail: 'E-mail', chat: 'Chat', calendar: 'Agenda', tasks: 'Tarefas' };

export const accountNeedsReconnect = (a: ConnectedAccountRecord) =>
  a.provider === 'google' && (a.status === 'disconnected' || a.status === 'permission_needed');

const relative = (ms?: number | null) => {
  if (!ms) return 'nunca';
  const minutes = Math.floor((Date.now() - ms) / 60_000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  if (minutes < 24 * 60) return `há ${Math.floor(minutes / 60)} h`;
  return new Date(ms).toLocaleDateString('pt-BR');
};

const primary =
  'inline-flex items-center justify-center gap-1.5 px-3 min-h-[38px] rounded-xl bg-[#1a73e8] hover:bg-[#1765cc] text-white text-xs font-medium cursor-pointer disabled:opacity-50';

export default function AccountHealth({ accounts, onReconnect }: Props) {
  const sync = useSyncStatus();
  const [busy, setBusy] = useState<string | null>(null);
  const [queue, setQueue] = useState<string[]>([]);
  const chat = bridge.getChatSyncMeta().accountDiagnostics;
  const broken = accounts.filter(accountNeedsReconnect);
  const next = queue.find((email) => broken.some((a) => a.email === email));
  const serverVaultActive = isServerOAuthAvailable();

  // Called straight from the click so the browser does not block the Google popup.
  const reconnect = async (email: string) => {
    setBusy(email);
    try {
      await onReconnect(email);
    } finally {
      setBusy(null);
      setQueue((q) => q.filter((e) => e !== email));
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-3">
      <div className="max-w-3xl mx-auto space-y-2">
        {broken.length > 1 && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm">{broken.length} contas precisam reconectar.</p>
            {next ? (
              <div className="flex gap-2">
                <button type="button" className={primary} disabled={Boolean(busy)} onClick={() => void reconnect(next)}>
                  Reconectar {next}
                </button>
                <button type="button" className="text-xs underline cursor-pointer" onClick={() => setQueue([])}>
                  Parar
                </button>
              </div>
            ) : (
              <button
                type="button"
                className={primary}
                disabled={Boolean(busy)}
                onClick={() => {
                  setQueue(broken.map((a) => a.email));
                  void reconnect(broken[0].email);
                }}
              >
                Reconectar todas
              </button>
            )}
          </div>
        )}

        {accounts.length === 0 && (
          <p className="py-10 text-center text-sm text-[#5f6368] dark:text-[#9aa0a6]">Nenhuma conta Google conectada.</p>
        )}

        {accounts.map((a) => {
          const id = normalizeAccountId(a.id || a.email);
          const needs = accountNeedsReconnect(a);
          const chatIssue = chat.find((d) => d.accountId === id && d.status !== 'connected');
          const persistence = getAccountSessionPersistence(id);
          const canUpgradeToPersistent = !needs && persistence === 'temporary' && serverVaultActive;
          return (
            <article
              key={id}
              className="rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-white/[0.04] p-3 flex flex-wrap items-center gap-3 border-l-4"
              style={{ borderLeftColor: a.color }}
            >
              <div className="flex-1 min-w-[180px]">
                <p className="text-sm font-semibold break-all">{a.email}</p>
                <p className={`text-xs ${needs ? 'text-amber-700 dark:text-amber-300 font-medium' : 'text-[#5f6368] dark:text-[#9aa0a6]'}`}>
                  {needs ? 'Precisa reconectar' : a.status === 'paused' ? 'Pausada pelo limite do Google' : 'Conectada'} · E-mail sincronizado {relative(a.lastSyncAt)}
                  {!needs && persistence === 'persistent' && ' · Renovação automática ativa'}
                  {!needs && persistence === 'temporary' && ' · Sessão temporária (~1h)'}
                </p>
                {!needs && chatIssue?.message && (
                  <p className="text-xs mt-1 text-amber-700 dark:text-amber-300">{chatIssue.message}</p>
                )}
              </div>
              <button
                type="button"
                className={
                  needs || canUpgradeToPersistent
                    ? primary
                    : 'inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl border border-black/10 dark:border-white/15 text-xs cursor-pointer disabled:opacity-50'
                }
                disabled={Boolean(busy)}
                onClick={() => void reconnect(a.email)}
              >
                {canUpgradeToPersistent ? (
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <RefreshCw className={`w-3.5 h-3.5 ${busy === a.email ? 'animate-spin' : ''}`} aria-hidden="true" />
                )}
                {canUpgradeToPersistent ? 'Ativar renovação' : 'Reconectar'}
              </button>
            </article>
          );
        })}

        {Object.keys(sync).length > 0 && (
          <div className="pt-2 text-xs text-[#5f6368] dark:text-[#9aa0a6] space-y-1">
            <p className="font-semibold">Sincronização automática</p>
            {(Object.keys(sync) as SyncChannel[]).map((channel) => (
              <p key={channel}>
                {CHANNEL_LABELS[channel]}: {relative(sync[channel]?.lastOkAt)}
                {sync[channel]?.error ? ` · ${sync[channel]!.error}` : ''}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
