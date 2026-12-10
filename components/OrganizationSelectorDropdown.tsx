import React, { useEffect, useRef, useState } from 'react';
import { Building2, Check, ChevronDown, Globe, Plus, User } from 'lucide-react';
import type { OrganizationOption } from '../utils/multiAccountLogic';

export interface OrganizationSelectorDropdownProps {
  organizations: OrganizationOption[];
  selectedOrgId: 'all' | string;
  onSelectOrg: (orgId: 'all' | string) => void;
  onAddAccount?: () => void | Promise<void>;
  isDarkMode?: boolean;
  compact?: boolean;
  alignRight?: boolean;
  context?: 'widgets' | 'launcher';
  busy?: boolean;
  fullWidth?: boolean;
}

export default function OrganizationSelectorDropdown({
  organizations,
  selectedOrgId,
  onSelectOrg,
  onAddAccount,
  isDarkMode = false,
  compact = false,
  alignRight = false,
  context = 'widgets',
  busy = false,
  fullWidth = false,
}: OrganizationSelectorDropdownProps) {
  const [open, setOpen] = useState(false);
  const [switchDir, setSwitchDir] = useState<'next' | 'prev'>('next');
  const [hasSwitched, setHasSwitched] = useState(false);
  const prevOrgRef = useRef<string>(selectedOrgId);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (prevOrgRef.current === selectedOrgId) return;
    const order = ['all', ...organizations.map((org) => org.id)];
    const prevIdx = order.indexOf(prevOrgRef.current);
    const nextIdx = order.indexOf(selectedOrgId);
    setSwitchDir(prevIdx !== -1 && nextIdx !== -1 && nextIdx < prevIdx ? 'prev' : 'next');
    setHasSwitched(true);
    prevOrgRef.current = selectedOrgId;
  }, [selectedOrgId, organizations]);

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

  const selectedOrg =
    selectedOrgId === 'all'
      ? null
      : organizations.find((org) => org.id === selectedOrgId) ?? null;

  const totalAccounts = organizations.reduce((sum, org) => sum + org.accounts.length, 0);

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

  const testIdPrefix = context === 'launcher' ? 'launcher-org-selector' : 'org-selector';

  return (
    <div
      ref={containerRef}
      className={`relative ${fullWidth ? 'flex w-full' : 'inline-flex'} items-center max-w-full`}
    >
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label="Filtrar por organização"
        data-testid={`${testIdPrefix}-trigger`}
        className={`inline-flex items-center ${fullWidth ? 'w-full justify-between' : ''} gap-2 border rounded-xl transition-colors duration-200 cursor-pointer overflow-hidden ${
          compact ? 'px-2.5 py-1.5 min-h-[36px] text-xs' : 'px-3 py-2 min-h-[40px] text-sm'
        } ${triggerClass}`}
      >
        <span
          key={selectedOrg ? selectedOrg.id : `all-${organizations.length}`}
          data-testid={`${testIdPrefix}-active-label`}
          className={`inline-flex items-center gap-1.5 min-w-0 ${switchAnimClass}`}
        >
          {selectedOrg ? (
            selectedOrg.kind === 'personal' ? (
              <User
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: selectedOrg.color }}
                aria-hidden="true"
              />
            ) : (
              <Building2
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: selectedOrg.color }}
                aria-hidden="true"
              />
            )
          ) : (
            <Globe className="w-3.5 h-3.5 shrink-0 text-[#1a73e8] dark:text-[#8ab4f8]" aria-hidden="true" />
          )}

          <span className="font-medium truncate max-w-[130px] sm:max-w-[180px]">
            {selectedOrg ? selectedOrg.label : 'Todas as organizações'}
          </span>

          {selectedOrg && (
            <span className={`hidden sm:inline text-[11px] truncate max-w-[110px] ${mutedText}`}>
              · {selectedOrg.domain}
            </span>
          )}
        </span>

        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${mutedText} ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Selecionar organização"
          data-testid={`${testIdPrefix}-menu`}
          className={`absolute ${alignRight ? 'right-0 animate-dropdown-reveal-right' : 'left-0 animate-dropdown-reveal'} top-full mt-2 ${fullWidth ? 'w-full' : 'w-[280px] sm:w-[304px]'} max-w-[calc(100vw-2rem)] rounded-2xl border p-2 z-[60] ${panelClass}`}
        >
          <div className="px-2.5 py-1.5 flex items-center justify-between gap-2">
            <span className={`text-[11px] font-semibold uppercase tracking-wide ${mutedText}`}>
              Filtrar por organização
            </span>
            <span className={`text-[11px] tabular-nums ${mutedText}`}>
              {organizations.length} {organizations.length === 1 ? 'org' : 'orgs'}
            </span>
          </div>

          <button
            type="button"
            role="option"
            aria-selected={selectedOrgId === 'all'}
            data-testid={`${testIdPrefix}-option-all`}
            onClick={() => {
              onSelectOrg('all');
              setOpen(false);
            }}
            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 min-h-[40px] rounded-xl text-left transition-all duration-150 cursor-pointer animate-dropdown-item ${
              selectedOrgId === 'all'
                ? isDarkMode
                  ? 'bg-[#8ab4f8]/15 text-[#8ab4f8]'
                  : 'bg-[#e8f0fe] text-[#1967d2]'
                : isDarkMode
                  ? 'hover:bg-white/[0.06]'
                  : 'hover:bg-black/[0.04]'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Globe className="w-4 h-4 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">Todas as organizações</div>
                <div className={`text-xs truncate ${mutedText}`}>
                  Launcher completo e todos os widgets
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {totalAccounts > 0 && (
                <span className={`text-xs tabular-nums ${mutedText}`}>{totalAccounts}</span>
              )}
              {selectedOrgId === 'all' && <Check className="w-4 h-4" aria-hidden="true" />}
            </div>
          </button>

          {organizations.length > 0 && (
            <>
              <div
                className={`my-1.5 border-t ${isDarkMode ? 'border-white/10' : 'border-black/10'}`}
                role="separator"
              />

              <div className="max-h-[220px] overflow-y-auto space-y-1">
                {organizations.map((org, idx) => {
                  const isSelected = selectedOrgId === org.id;
                  const count = org.accounts.length;
                  const scopeHint =
                    org.kind === 'personal'
                      ? `${org.domain} · Sem Chat corporativo`
                      : `${org.domain} · Google Workspace`;

                  return (
                    <button
                      key={org.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-testid={`${testIdPrefix}-option-${org.id}`}
                      style={{ animationDelay: `${Math.min(idx + 1, 6) * 22}ms` }}
                      onClick={() => {
                        onSelectOrg(org.id);
                        setOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 min-h-[42px] rounded-xl text-left transition-all duration-150 cursor-pointer animate-dropdown-item ${
                        isSelected
                          ? isDarkMode
                            ? 'bg-[#8ab4f8]/15 text-[#8ab4f8]'
                            : 'bg-[#e8f0fe] text-[#1967d2]'
                          : isDarkMode
                            ? 'hover:bg-white/[0.06]'
                            : 'hover:bg-black/[0.04]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: `${org.color}1F`,
                            color: org.color,
                          }}
                          aria-hidden="true"
                        >
                          {org.kind === 'personal' ? (
                            <User className="w-4 h-4" />
                          ) : (
                            <Building2 className="w-4 h-4" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-medium truncate">{org.label}</div>
                          <div className={`text-xs truncate ${mutedText}`}>{scopeHint}</div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`text-xs tabular-nums ${mutedText}`}>
                          {count} {count === 1 ? 'conta' : 'contas'}
                        </span>
                        {isSelected && <Check className="w-4 h-4" aria-hidden="true" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {organizations.length === 0 && (
            <div className={`px-3 py-3 text-center text-xs ${mutedText}`}>
              Conecte contas pessoais ou corporativas para filtrar por organização.
            </div>
          )}

          {onAddAccount && (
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
                className={`w-full flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                  isDarkMode
                    ? 'bg-white/[0.08] hover:bg-white/[0.14] text-white'
                    : 'bg-black/[0.05] hover:bg-black/[0.09] text-[#1F1F1F]'
                }`}
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Conectar organização Google Workspace
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
