import React from 'react';
import { AlertTriangle, ExternalLink, WifiOff } from 'lucide-react';
import type { ChatSyncMeta } from '../../utils/GASBridge';
import { normalizeAccountId, type ConnectedAccountRecord } from '../../utils/accountsStore';
import { GOOGLE_CHAT_CONSOLE_CONFIG_URL } from '../../utils/googleWorkspaceApi';
import { chatTheme, focusRing } from './shared';

export type AccountAction = 'reconnect' | 'authorize' | 'configure' | 'retry';

export interface AccountProblem {
  accountId: string;
  email: string;
  reason: string;
  action: AccountAction;
  setupUrl?: string;
}

const FEATURE: Record<string, string> = {
  names: 'nomes das pessoas',
  members: 'participantes',
  readState: 'status de leitura',
};

export function listAccountProblems(accounts: ConnectedAccountRecord[], meta: ChatSyncMeta): AccountProblem[] {
  const problems: AccountProblem[] = [];
  for (const acc of accounts) {
    if (acc.provider !== 'google') continue;
    const diag = meta.accountDiagnostics.find((d) => normalizeAccountId(d.accountId) === normalizeAccountId(acc.id));
    const base = { accountId: acc.id, email: acc.email };
    if (!acc.capabilities.includes('chat')) {
      problems.push({ ...base, reason: 'O Chat não foi autorizado.', action: 'authorize' });
    } else if (acc.status !== 'connected') {
      problems.push({
        ...base,
        reason: diag?.message || 'Sessão expirada.',
        action: acc.status === 'permission_needed' ? 'authorize' : 'reconnect',
      });
    } else if (diag && diag.status !== 'connected') {
      const action: AccountAction =
        diag.status === 'needs_chat_config'
          ? 'configure'
          : diag.status === 'needs_chat_permission' || diag.status === 'needs_readstate_permission'
            ? 'authorize'
            : diag.status === 'disconnected'
              ? 'reconnect'
              : 'retry';
      problems.push({ ...base, reason: diag.message || 'O Google Chat não respondeu para esta conta.', action, setupUrl: diag.setupUrl });
    } else if (diag?.missingFeatures?.length) {
      const what = diag.missingFeatures.map((f) => FEATURE[f] || f).join(', ');
      problems.push({ ...base, reason: `Falta autorizar: ${what}.`, action: 'authorize' });
    }
  }
  return problems;
}

const LABEL: Record<AccountAction, string> = {
  reconnect: 'Reconectar',
  authorize: 'Autorizar novamente',
  configure: 'Abrir configuração',
  retry: 'Tentar de novo',
};

export default function AccountAlerts({
  problems,
  offline,
  busy,
  isDarkMode,
  onAction,
}: {
  problems: AccountProblem[];
  offline: boolean;
  busy: boolean;
  isDarkMode: boolean;
  onAction: (problem: AccountProblem) => void;
}) {
  if (!offline && problems.length === 0) return null;
  const t = chatTheme(isDarkMode);
  const button = `shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-current/30 font-semibold cursor-pointer disabled:opacity-50 ${t.link} ${focusRing}`;
  return (
    <ul className={`px-3 py-1 border-b shrink-0 text-xs max-h-28 overflow-y-auto ${t.border} ${isDarkMode ? 'bg-amber-500/10' : 'bg-amber-50'}`}>
      {offline && (
        <li className="flex items-center gap-2 py-1" role="status">
          <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Sem conexão. Mostrando o que já foi carregado.
        </li>
      )}
      {problems.map((p) => (
        <li key={p.accountId} className="flex items-center gap-2 py-1 min-w-0">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" aria-hidden="true" />
          <span className="min-w-0 flex-1 line-clamp-2" title={`${p.email}: ${p.reason}`}>
            <strong>{p.email}:</strong> {p.reason}
          </span>
          {p.action === 'configure' ? (
            <a href={p.setupUrl || GOOGLE_CHAT_CONSOLE_CONFIG_URL} target="_blank" rel="noopener noreferrer" className={button}>
              {LABEL.configure} <ExternalLink className="w-3 h-3" />
            </a>
          ) : (
            <button type="button" disabled={busy} onClick={() => onAction(p)} className={button}>
              {LABEL[p.action]}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
