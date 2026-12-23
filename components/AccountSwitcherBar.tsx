import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Layers,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  UserCircle2,
} from 'lucide-react';
import type { ConnectedAccountRecord } from '../utils/accountsStore';
import { useAccountBadges } from './hub/hubStore';

export interface AccountSwitcherBarProps {
  accounts: ConnectedAccountRecord[];
  selectedAccountId: 'all' | string;
  onSelectAccount: (accountId: 'all' | string) => void;
  onAddAccount: () => void | Promise<void>;
  onReconnectAccount?: (account: ConnectedAccountRecord) => void | Promise<void>;
  onRemoveAccount?: (accountId: string) => void | Promise<void>;
  defaultAccountId?: string | null;
  onSetDefaultAccount?: (accountId: string) => void;
  isDarkMode?: boolean;
  busy?: boolean;
  compact?: boolean;
  countsByAccount?: Record<string, number>;
  allLabel?: string;
  alignRight?: boolean;
}

function getAccountStatusLabel(account: ConnectedAccountRecord): string {
  if (account.provider === 'local') return 'Demo';
  if (account.status === 'connected') return 'Conectada';
  if (account.status === 'permission_needed') return 'Reconectar';
  if (account.status === 'paused') return 'Pausada';
  return 'Desconectada';
}

export default function AccountSwitcherBar({
  accounts,
  selectedAccountId,
  onSelectAccount,
  onAddAccount,
  onReconnectAccount,
  onRemoveAccount,
  defaultAccountId,
  onSetDefaultAccount,
  isDarkMode = false,
  busy = false,
  compact = false,
  countsByAccount: countsProp,
  allLabel = 'Todas as contas',
  alignRight = false,
}: AccountSwitcherBarProps) {
  const badges = useAccountBadges();
  const countsByAccount = countsProp ?? badges;
  const [open, setOpen] = useState(false);
  const [switchDir, setSwitchDir] = useState<'next' | 'prev'>('next');
  const [hasSwitched, setHasSwitched] = useState(false);
  const prevAccountIdRef = useRef<string>(selectedAccountId);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (prevAccountIdRef.current === selectedAccountId) return;
    const order = ['all', ...accounts.map((acc) => acc.id)];
    const prevIdx = order.indexOf(prevAccountIdRef.current);
    const nextIdx = order.indexOf(selectedAccountId);
    setSwitchDir(prevIdx !== -1 && nextIdx !== -1 && nextIdx < prevIdx ? 'prev' : 'next');
    setHasSwitched(true);
    prevAccountIdRef.current = selectedAccountId;
  }, [selectedAccountId, accounts]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const selectedAccount =
    selectedAccountId === 'all'
      ? null
      : accounts.find((acc) => acc.id === selectedAccountId) ?? null;

  const totalCount = accounts.reduce((sum, acc) => sum + (countsByAccount[acc.id] || 0), 0);

  const triggerClass = isDarkMode
    ? 'bg-white/[0.08] hover:bg-white/[0.13] border-white/15 text-white'
    : 'bg-white/85 hover:bg-white border-black/10 text-[#1F1F1F]';

  const panelClass = isDarkMode
    ? 'bg-[#1b1f27] border-white/15 text-white shadow-2xl'
    : 'bg-white border-black/10 text-[#1F1F1F] shadow-xl';

  const mutedText = isDarkMode ? 'text-[#9aa0a6]' : 'text-[#5f6368]';

  const switchAnimClass = hasSwitched
    ? switchDir === 'prev'
      ? 'animate-account-switch-prev'
      : 'animate-account-switch-next'
    : '';

  return (
    <div ref={containerRef} className="relative inline-flex items-center gap-2 max-w-full">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="listbox"
        data-testid="account-switcher-trigger"
        className={`inline-flex items-center gap-2 border rounded-xl transition-colors duration-200 cursor-pointer overflow-hidden ${
          compact ? 'px-2.5 py-1.5 min-h-[36px] text-xs' : 'px-3 py-2 min-h-[40px] text-sm'
        } ${triggerClass}`}
      >
        <span
          key={selectedAccount ? selectedAccount.id : `all-${accounts.length}`}
          data-testid="account-switcher-active-label"
          className={`inline-flex items-center gap-2 min-w-0 ${switchAnimClass}`}
        >
          {selectedAccount ? (
            selectedAccount.avatar ? (
              <img
                src={selectedAccount.avatar}
                alt=""
                className="w-4 h-4 rounded-full object-cover shrink-0 ring-1 ring-black/10"
                referrerPolicy="no-referrer"
              />
            ) : (
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0 transition-transform duration-200"
                style={{ backgroundColor: selectedAccount.color || '#1a73e8' }}
                aria-hidden="true"
              />
            )
          ) : accounts.length > 1 ? (
            <span className="inline-flex items-center -space-x-1 shrink-0" aria-hidden="true">
              {accounts.slice(0, 4).map((acc) => (
                <span
                  key={acc.id}
                  className="w-2.5 h-2.5 rounded-full ring-1 ring-white dark:ring-[#1b1f27]"
                  style={{ backgroundColor: acc.color || '#1a73e8' }}
                />
              ))}
            </span>
          ) : (
            <Layers className="w-4 h-4 shrink-0 text-[#1a73e8] dark:text-[#8ab4f8]" aria-hidden="true" />
          )}

          <span className="font-medium truncate max-w-[140px] sm:max-w-[200px]">
            {selectedAccount
              ? selectedAccount.email
              : accounts.length > 0
                ? `${allLabel} (${accounts.length})`
                : allLabel}
          </span>

          {!selectedAccount && totalCount > 0 && (
            <span className={`whitespace-nowrap text-xs font-semibold tabular-nums ${mutedText}`}>
              · {totalCount}
            </span>
          )}
        </span>

        <ChevronDown
          className={`w-4 h-4 shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${mutedText} ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Selecionar conta Google"
          data-testid="account-switcher-menu"
          className={`absolute ${alignRight ? 'right-0 animate-dropdown-reveal-right' : 'left-0 animate-dropdown-reveal'} top-full mt-2 w-[296px] sm:w-[328px] max-w-[calc(100vw-2rem)] rounded-2xl border p-2 z-50 ${panelClass}`}
        >
          <div className="px-2.5 py-1.5 flex items-center justify-between">
            <span className={`text-xs font-semibold ${mutedText}`}>
              Contas conectadas
            </span>
            <span className={`text-xs tabular-nums ${mutedText}`}>
              {accounts.length} {accounts.length === 1 ? 'conta' : 'contas'}
            </span>
          </div>

          <button
            type="button"
            role="option"
            aria-selected={selectedAccountId === 'all'}
            onClick={() => {
              onSelectAccount('all');
              setOpen(false);
            }}
            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 min-h-[40px] rounded-xl text-left transition-all duration-150 cursor-pointer animate-dropdown-item ${
              selectedAccountId === 'all'
                ? isDarkMode
                  ? 'bg-[#8ab4f8]/15 text-[#8ab4f8]'
                  : 'bg-[#e8f0fe] text-[#1967d2]'
                : isDarkMode
                  ? 'hover:bg-white/[0.06]'
                  : 'hover:bg-black/[0.04]'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Layers className="w-4 h-4 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">{allLabel}</div>
                <div className={`text-xs truncate ${mutedText}`}>
                  Visão unificada em um só lugar
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {totalCount > 0 && (
                <span className="text-xs font-medium tabular-nums">{totalCount}</span>
              )}
              {selectedAccountId === 'all' && <Check className="w-4 h-4" aria-hidden="true" />}
            </div>
          </button>

          <div
            className={`my-1.5 border-t ${isDarkMode ? 'border-white/10' : 'border-black/10'}`}
            role="separator"
          />

          <div className="max-h-[240px] overflow-y-auto space-y-1">
            {accounts.map((account, idx) => {
              const isSelected = selectedAccountId === account.id;
              const statusText = getAccountStatusLabel(account);
              const needsReconnect =
                account.provider === 'google' &&
                (account.status === 'disconnected' || account.status === 'permission_needed');
              const count = countsByAccount[account.id];

              return (
                <div
                  key={account.id}
                  style={{ animationDelay: `${Math.min(idx + 1, 6) * 22}ms` }}
                  className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl transition-all duration-150 animate-dropdown-item ${
                    isSelected
                      ? isDarkMode
                        ? 'bg-[#8ab4f8]/15'
                        : 'bg-[#e8f0fe]'
                      : isDarkMode
                        ? 'hover:bg-white/[0.06]'
                        : 'hover:bg-black/[0.04]'
                  }`}
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onSelectAccount(account.id);
                      setOpen(false);
                    }}
                    className="flex-1 flex items-center gap-2.5 min-w-0 min-h-[36px] text-left cursor-pointer"
                  >
                    {account.avatar ? (
                      <img
                        src={account.avatar}
                        alt=""
                        className="w-7 h-7 rounded-full object-cover shrink-0 border border-black/10"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <span
                        className="w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-semibold shrink-0"
                        style={{ backgroundColor: account.color || '#1a73e8' }}
                        aria-hidden="true"
                      >
                        {(account.name || account.email).charAt(0).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">
                        {account.name || account.email}
                      </div>
                      <div className={`text-xs truncate flex items-center gap-1.5 ${mutedText}`}>
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: account.color || '#1a73e8' }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{account.email}</span>
                        <span>·</span>
                        <span
                          className={
                            needsReconnect
                              ? 'text-amber-600 dark:text-amber-400 font-medium'
                              : ''
                          }
                        >
                          {statusText}
                        </span>
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {typeof count === 'number' && count > 0 && (
                      <span className={`text-xs font-medium tabular-nums px-1 ${mutedText}`}>
                        {count}
                      </span>
                    )}

                    {account.provider !== 'local' && onSetDefaultAccount && accounts.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onSetDefaultAccount(account.id)}
                        title={
                          defaultAccountId === account.id
                            ? 'Conta padrão ao criar novos itens'
                            : `Definir ${account.email} como conta padrão para novos itens`
                        }
                        aria-label={`Definir ${account.email} como padrão`}
                        className={`p-1.5 min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                          defaultAccountId === account.id
                            ? 'text-amber-500 bg-amber-500/10'
                            : isDarkMode
                              ? 'text-[#9aa0a6] hover:text-amber-400 hover:bg-white/10'
                              : 'text-[#5f6368] hover:text-amber-600 hover:bg-black/5'
                        }`}
                      >
                        <Star
                          className="w-3.5 h-3.5"
                          fill={defaultAccountId === account.id ? 'currentColor' : 'none'}
                        />
                      </button>
                    )}

                    {needsReconnect && onReconnectAccount && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          onReconnectAccount(account);
                        }}
                        title={`Reconectar ${account.email}`}
                        aria-label={`Reconectar ${account.email}`}
                        className="p-1.5 min-w-[32px] min-h-[32px] rounded-lg text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 flex items-center justify-center cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {account.provider !== 'local' && onRemoveAccount && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          onRemoveAccount(account.id);
                        }}
                        title={`Remover ${account.email}`}
                        aria-label={`Remover ${account.email}`}
                        className={`p-1.5 min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center cursor-pointer ${
                          isDarkMode
                            ? 'text-[#9aa0a6] hover:text-red-400 hover:bg-red-500/10'
                            : 'text-[#5f6368] hover:text-red-600 hover:bg-red-500/10'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {isSelected && (
                      <Check
                        className="w-4 h-4 text-[#1a73e8] dark:text-[#8ab4f8]"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                </div>
              );
            })}

            {accounts.length === 0 && (
              <div className={`px-3 py-4 text-center text-xs ${mutedText}`}>
                <UserCircle2 className="w-6 h-6 mx-auto mb-1 opacity-70" />
                Nenhuma conta Google conectada ainda.
              </div>
            )}
          </div>

          <div
            className={`mt-1.5 pt-1.5 border-t ${isDarkMode ? 'border-white/10' : 'border-black/10'}`}
          >
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                onAddAccount();
              }}
              data-testid="account-switcher-add-google"
              className={`w-full flex items-center justify-center gap-2 px-3 py-2 min-h-[40px] rounded-xl text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                isDarkMode
                  ? 'bg-[#8ab4f8] text-[#0b1220] hover:bg-[#a8c7fa]'
                  : 'bg-[#1a73e8] text-white hover:bg-[#1765cc]'
              }`}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Adicionar conta Google
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
