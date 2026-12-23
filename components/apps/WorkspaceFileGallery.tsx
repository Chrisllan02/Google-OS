import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  LayoutGrid,
  List,
  Plus,
  Presentation,
  RefreshCw,
  Search,
  Settings,
  Star,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { GoogleIcons } from '../GoogleIcons';
import {
  bridge,
  type ConnectedAccountRecord,
} from '../../utils/GASBridge';
import type { EnrichedDriveItem } from '../../utils/driveLogic';
import {
  formatShortAccountTag,
  normalizeAccountId,
  pickAccountColor,
} from '../../utils/accountsStore';

export type WorkspaceGalleryAppType = 'doc' | 'sheet' | 'slide';

export interface WorkspaceTemplateOption {
  id: string;
  title: string;
  subtitle: string;
  accentColor: string;
}

interface WorkspaceFileGalleryProps {
  appType: WorkspaceGalleryAppType;
  items: EnrichedDriveItem[];
  onOpenItem: (item: EnrichedDriveItem) => void;
  onCreateBlank: () => void | Promise<void>;
  onCreateFromTemplate: (template: WorkspaceTemplateOption) => void | Promise<void>;
  onDeleteItem?: (item: EnrichedDriveItem) => void | Promise<void>;
  onRefreshItems?: () => void | Promise<void>;
  onClose: () => void;
  isDarkMode?: boolean;
}

const APP_META: Record<
  WorkspaceGalleryAppType,
  {
    title: string;
    accent: string;
    softBgLight: string;
    softBgDark: string;
    emptyLabel: string;
    templates: WorkspaceTemplateOption[];
  }
> = {
  doc: {
    title: 'Google Docs',
    accent: '#1A73E8',
    softBgLight: 'bg-blue-50/70',
    softBgDark: 'bg-blue-500/10',
    emptyLabel: 'Nenhum documento encontrado. Crie um novo acima.',
    templates: [
      {
        id: 'meeting-notes',
        title: 'Ata de Reunião',
        subtitle: 'Pauta, participantes e próximos passos',
        accentColor: '#1A73E8',
      },
      {
        id: 'proposal',
        title: 'Proposta Comercial',
        subtitle: 'Escopo, cronograma e investimento',
        accentColor: '#0F9D58',
      },
      {
        id: 'project-report',
        title: 'Relatório de Projeto',
        subtitle: 'Resumo executivo, métricas e riscos',
        accentColor: '#7248B9',
      },
    ],
  },
  sheet: {
    title: 'Google Planilhas',
    accent: '#0F9D58',
    softBgLight: 'bg-emerald-50/70',
    softBgDark: 'bg-emerald-500/10',
    emptyLabel: 'Nenhuma planilha encontrada. Crie uma nova acima.',
    templates: [
      {
        id: 'monthly-budget',
        title: 'Orçamento Mensal',
        subtitle: 'Receitas, despesas e saldo previsto',
        accentColor: '#0F9D58',
      },
      {
        id: 'kpi-tracker',
        title: 'Controle de KPIs',
        subtitle: 'Metas, realizado e variação semanal',
        accentColor: '#1A73E8',
      },
      {
        id: 'project-timeline',
        title: 'Cronograma',
        subtitle: 'Entregas, responsáveis e status',
        accentColor: '#F59E0B',
      },
    ],
  },
  slide: {
    title: 'Google Apresentações',
    accent: '#F4B400',
    softBgLight: 'bg-amber-50/70',
    softBgDark: 'bg-amber-500/10',
    emptyLabel: 'Nenhuma apresentação encontrada. Crie uma nova acima.',
    templates: [
      {
        id: 'pitch-deck',
        title: 'Pitch Deck',
        subtitle: 'Problema, solução, tração e proposta',
        accentColor: '#1A73E8',
      },
      {
        id: 'results-review',
        title: 'Apresentação de Resultados',
        subtitle: 'Indicadores do trimestre e aprendizados',
        accentColor: '#0F9D58',
      },
      {
        id: 'product-roadmap',
        title: 'Roadmap',
        subtitle: 'Visão de curto, médio e longo prazo',
        accentColor: '#D97706',
      },
    ],
  },
};

function renderAppBrandIcon(appType: WorkspaceGalleryAppType, className = 'w-6 h-6') {
  if (appType === 'doc') return <GoogleIcons.Docs className={className} />;
  if (appType === 'sheet') return <GoogleIcons.Sheets className={className} />;
  return <GoogleIcons.Slides className={className} />;
}

export default function WorkspaceFileGallery({
  appType,
  items,
  onOpenItem,
  onCreateBlank,
  onCreateFromTemplate,
  onDeleteItem,
  onRefreshItems,
  onClose,
  isDarkMode = false,
}: WorkspaceFileGalleryProps) {
  const meta = APP_META[appType];
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState<'all' | string>('all');
  const [viewLayout, setViewLayout] = useState<'grid' | 'list'>('grid');
  const [refreshing, setRefreshing] = useState(false);
  const [showSettingsPopover, setShowSettingsPopover] = useState(false);
  const settingsPopoverRef = useRef<HTMLDivElement | null>(null);
  const [accounts, setAccounts] = useState<ConnectedAccountRecord[]>(() =>
    bridge.getConnectedAccounts({ capability: 'drive' }),
  );

  useEffect(() => {
    const unsub = bridge.subscribeConnectedAccounts(
      (nextAccounts) => setAccounts(nextAccounts),
      { capability: 'drive' },
    );
    return unsub;
  }, []);

  useEffect(() => {
    if (!showSettingsPopover) return;
    const handleOutside = (e: MouseEvent) => {
      if (settingsPopoverRef.current && !settingsPopoverRef.current.contains(e.target as Node)) {
        setShowSettingsPopover(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showSettingsPopover]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (item.trashed) return false;
      if (selectedAccountId !== 'all') {
        const itemAcc = normalizeAccountId(item.accountId || item.accountEmail || '');
        if (itemAcc !== normalizeAccountId(selectedAccountId)) return false;
      }
      if (q) {
        const hay = `${item.name} ${item.accountEmail || ''} ${item.owner || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, searchQuery, selectedAccountId]);

  const activeAccount = useMemo(
    () =>
      selectedAccountId === 'all'
        ? null
        : accounts.find((a) => normalizeAccountId(a.id || a.email) === normalizeAccountId(selectedAccountId)) || null,
    [accounts, selectedAccountId],
  );

  const handleRefresh = async () => {
    if (!onRefreshItems || refreshing) return;
    setRefreshing(true);
    try {
      await onRefreshItems();
    } finally {
      setRefreshing(false);
    }
  };

  const bgMain = isDarkMode ? 'bg-[#0f131a] text-white' : 'bg-[#f8f9fb] text-[#202124]';
  const surfaceBg = isDarkMode ? 'bg-[#151a23] border-white/10' : 'bg-white border-black/[0.07]';
  const cardBg = isDarkMode
    ? 'bg-[#171d27] border-white/10 hover:border-white/25'
    : 'bg-white border-black/[0.07] hover:border-[#1A73E8]/40 shadow-xs';
  const mutedText = isDarkMode ? 'text-white/60' : 'text-[#5f6368]';

  return (
    <div
      data-testid={`gallery-${appType}`}
      className={`flex flex-col h-full font-sans overflow-hidden transition-colors ${bgMain}`}
    >
      {/* Header */}
      <header className={`h-16 px-4 sm:px-6 border-b flex items-center justify-between gap-3 shrink-0 ${surfaceBg}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          {renderAppBrandIcon(appType, 'w-7 h-7 shrink-0')}
          <h1 className="text-base sm:text-lg font-semibold tracking-tight truncate">{meta.title}</h1>
        </div>

        {/* Search Input */}
        <div
          className={`flex items-center gap-2 px-3.5 h-9 rounded-full border flex-1 max-w-md min-w-0 ${
            isDarkMode ? 'bg-white/[0.06] border-white/10' : 'bg-[#f1f3f4] border-transparent focus-within:bg-white focus-within:border-[#1a73e8]'
          }`}
        >
          <Search size={14} className={`${mutedText} shrink-0`} />
          <input
            type="search"
            aria-label={`Buscar em ${meta.title}`}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar"
            className="bg-transparent outline-none text-xs w-full min-w-0"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Limpar busca"
              onClick={() => setSearchQuery('')}
              className="opacity-60 hover:opacity-100"
            >
              <X size={13} />
            </button>
          )}
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {onRefreshItems && (
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              aria-label={`Atualizar ${meta.title}`}
              title="Sincronizar com Google Drive"
              className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
                isDarkMode
                  ? 'border-white/15 bg-white/[0.05] hover:bg-white/10 text-white'
                  : 'border-black/10 bg-gray-100 hover:bg-gray-200 text-[#1f1f1f]'
              }`}
            >
              <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} />
            </button>
          )}

          {/* Settings / Accounts Popover */}
          <div ref={settingsPopoverRef} className="relative">
            <button
              type="button"
              onClick={() => setShowSettingsPopover((v) => !v)}
              aria-label={`Contas e configurações de ${meta.title}`}
              title="Contas conectadas"
              className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
                showSettingsPopover
                  ? 'bg-[#1A73E8]/15 border-[#1A73E8]/40 text-[#1A73E8]'
                  : isDarkMode
                  ? 'border-white/15 bg-white/[0.05] hover:bg-white/10 text-white'
                  : 'border-black/10 bg-gray-100 hover:bg-gray-200 text-[#1f1f1f]'
              }`}
            >
              <Settings size={15} />
            </button>

            {showSettingsPopover && (
              <div
                className={`absolute right-0 top-full mt-2 w-72 rounded-2xl border shadow-2xl z-50 p-3.5 space-y-3 ${
                  isDarkMode ? 'bg-[#1b202b] border-white/15 text-white' : 'bg-white border-black/10 text-[#1f1f1f]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-xs font-semibold ${mutedText}`}>Contas conectadas</span>
                  <button
                    type="button"
                    onClick={async () => {
                      setShowSettingsPopover(false);
                      await bridge.addGoogleAccount();
                      await handleRefresh();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#1A73E8] hover:bg-[#1557B0] text-white"
                  >
                    <UserPlus size={11} />
                    <span>Conta</span>
                  </button>
                </div>

                {accounts.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAccountId('all');
                        setShowSettingsPopover(false);
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                        selectedAccountId === 'all'
                          ? isDarkMode
                            ? 'bg-blue-500/20 border-blue-400/50 text-blue-300'
                            : 'bg-[#E8F0FE] border-[#1A73E8]/35 text-[#174EA6]'
                          : isDarkMode
                          ? 'border-white/10 text-white/75 hover:bg-white/10'
                          : 'border-gray-200 text-gray-700 hover:bg-gray-100'
                      }`}
                    >
                      <Users size={11} />
                      <span>Todas as contas</span>
                    </button>

                    {accounts.map((acc) => {
                      const normId = normalizeAccountId(acc.id || acc.email);
                      const isActive = normalizeAccountId(selectedAccountId) === normId;
                      return (
                        <button
                          key={normId}
                          type="button"
                          onClick={() => {
                            setSelectedAccountId(isActive ? 'all' : normId);
                            setShowSettingsPopover(false);
                          }}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                            isActive
                              ? isDarkMode
                                ? 'bg-white/15 border-white/35 text-white'
                                : 'bg-gray-900 border-gray-900 text-white'
                              : isDarkMode
                              ? 'border-white/10 text-white/80 hover:bg-white/10'
                              : 'border-gray-200 text-gray-700 hover:bg-gray-100'
                          }`}
                        >
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: acc.color }} />
                          <span className="truncate max-w-[140px]">{formatShortAccountTag(acc.email)}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className={`text-[11px] ${mutedText}`}>Nenhuma conta Google conectada.</p>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={`Fechar ${meta.title}`}
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
              isDarkMode ? 'hover:bg-white/10 text-white/80' : 'hover:bg-black/5 text-[#5f6368]'
            }`}
          >
            <X size={18} />
          </button>
        </div>
      </header>

      {/* Main Gallery Body */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 sm:py-8">
        <div className="max-w-6xl mx-auto space-y-8">
          {/* Active account dismissible filter chip */}
          {activeAccount && (
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => setSelectedAccountId('all')}
                title={`Filtrando: ${activeAccount.email} (clique para ver todas)`}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                  isDarkMode
                    ? 'bg-white/10 hover:bg-white/15 border-white/20 text-white'
                    : 'bg-white hover:bg-gray-100 border-gray-200 text-gray-800'
                }`}
              >
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: activeAccount.color }} />
                <span>{formatShortAccountTag(activeAccount.email)}</span>
                <X size={11} className="opacity-70" />
              </button>
            </div>
          )}

          {/* Section 1: Start New / Templates */}
          <section className="space-y-3.5">
            <h2 className="text-sm font-semibold">Iniciar novo</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {/* Blank Card */}
              <button
                type="button"
                data-testid={`gallery-create-blank-${appType}`}
                onClick={() => void onCreateBlank()}
                className={`group rounded-[20px] border p-4 text-left flex flex-col gap-3 transition-all cursor-pointer ${cardBg}`}
              >
                <div
                  className={`h-28 rounded-xl border border-dashed flex items-center justify-center transition-colors ${
                    isDarkMode
                      ? 'border-white/20 bg-white/[0.03] group-hover:bg-white/[0.06]'
                      : 'border-gray-300 bg-[#f8f9fb] group-hover:bg-blue-50/40'
                  }`}
                >
                  <div
                    className="w-11 h-11 rounded-full flex items-center justify-center text-white shadow-sm group-hover:scale-105 transition-transform"
                    style={{ backgroundColor: meta.accent }}
                  >
                    <Plus size={22} />
                  </div>
                </div>
                <div>
                  <div className="text-sm font-semibold truncate">Em branco</div>
                  <div className={`text-[11px] truncate ${mutedText}`}>Começar do zero</div>
                </div>
              </button>

              {/* Templates */}
              {meta.templates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  data-testid={`gallery-template-${tpl.id}`}
                  onClick={() => void onCreateFromTemplate(tpl)}
                  className={`group rounded-[20px] border p-4 text-left flex flex-col gap-3 transition-all cursor-pointer ${cardBg}`}
                >
                  <div
                    className={`h-28 rounded-xl p-3 flex flex-col justify-between overflow-hidden relative ${
                      isDarkMode ? 'bg-white/[0.04]' : 'bg-[#f8f9fb]'
                    }`}
                  >
                    <div
                      className="w-8 h-1.5 rounded-full"
                      style={{ backgroundColor: tpl.accentColor }}
                    />
                    <div className="space-y-1.5 opacity-60">
                      <div className={`h-2 rounded-full w-4/5 ${isDarkMode ? 'bg-white/25' : 'bg-gray-300'}`} />
                      <div className={`h-1.5 rounded-full w-3/5 ${isDarkMode ? 'bg-white/15' : 'bg-gray-200'}`} />
                      <div className={`h-1.5 rounded-full w-2/3 ${isDarkMode ? 'bg-white/15' : 'bg-gray-200'}`} />
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{tpl.title}</div>
                    <div className={`text-[11px] truncate ${mutedText}`}>{tpl.subtitle}</div>
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* Section 2: Recent Files Unified Across Accounts */}
          <section className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Recentes</h2>
              <div
                className={`flex items-center p-0.5 rounded-full border ${
                  isDarkMode ? 'bg-white/5 border-white/10' : 'bg-white border-black/10'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setViewLayout('grid')}
                  aria-label="Grade de arquivos"
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                    viewLayout === 'grid' ? 'bg-[#1A73E8] text-white' : mutedText
                  }`}
                >
                  <LayoutGrid size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => setViewLayout('list')}
                  aria-label="Lista de arquivos"
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                    viewLayout === 'list' ? 'bg-[#1A73E8] text-white' : mutedText
                  }`}
                >
                  <List size={13} />
                </button>
              </div>
            </div>

            {filteredItems.length === 0 ? (
              <div className={`rounded-[24px] border p-10 text-center space-y-3 ${surfaceBg}`}>
                <div className="flex justify-center opacity-70">
                  {appType === 'doc' && <FileText size={32} className="text-[#1A73E8]" />}
                  {appType === 'sheet' && <FileSpreadsheet size={32} className="text-[#0F9D58]" />}
                  {appType === 'slide' && <Presentation size={32} className="text-[#F4B400]" />}
                </div>
                <p className={`text-sm ${mutedText}`}>{meta.emptyLabel}</p>
                <button
                  type="button"
                  onClick={() => void onCreateBlank()}
                  className="px-4 py-2 rounded-full bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold"
                >
                  Criar em branco
                </button>
              </div>
            ) : viewLayout === 'grid' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {filteredItems.map((item) => {
                  const ownerEmail = item.accountEmail || item.accountId || '';
                  const accColor =
                    accounts.find((a) => normalizeAccountId(a.id || a.email) === normalizeAccountId(ownerEmail))
                      ?.color || pickAccountColor(ownerEmail, accounts);
                  return (
                    <div
                      key={item.id}
                      data-testid={`gallery-file-card-${item.id}`}
                      onClick={() => onOpenItem(item)}
                      className={`group rounded-[20px] border overflow-hidden cursor-pointer transition-all flex flex-col ${cardBg}`}
                    >
                      <div
                        className={`h-28 relative flex items-center justify-center ${
                          isDarkMode ? meta.softBgDark : meta.softBgLight
                        }`}
                      >
                        {renderAppBrandIcon(appType, 'w-11 h-11 opacity-90 group-hover:scale-105 transition-transform')}
                        {onDeleteItem && (
                          <button
                            type="button"
                            aria-label={`Mover ${item.name} para a lixeira`}
                            title="Remover arquivo"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onDeleteItem(item);
                            }}
                            className="absolute top-2.5 right-2.5 w-7 h-7 flex items-center justify-center rounded-full bg-black/50 text-white hover:bg-rose-600 opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>

                      <div className={`p-3.5 border-t space-y-2 ${isDarkMode ? 'border-white/10' : 'border-black/[0.05]'}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold truncate">{item.name}</span>
                          {item.isStarred && <Star size={13} className="text-amber-400 fill-amber-400 shrink-0" />}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          {ownerEmail ? (
                            <span
                              title={ownerEmail}
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-medium truncate ${
                                isDarkMode ? 'bg-white/5 border-white/10 text-white/80' : 'bg-gray-100 border-gray-200 text-gray-700'
                              }`}
                            >
                              <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: accColor }} />
                              <span className="truncate max-w-[115px]">{formatShortAccountTag(ownerEmail)}</span>
                            </span>
                          ) : (
                            <span />
                          )}
                          <span className={`text-[11px] shrink-0 ${mutedText}`}>{item.date || 'Recente'}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className={`rounded-[20px] border divide-y overflow-hidden ${surfaceBg}`}>
                {filteredItems.map((item) => {
                  const ownerEmail = item.accountEmail || item.accountId || '';
                  const accColor =
                    accounts.find((a) => normalizeAccountId(a.id || a.email) === normalizeAccountId(ownerEmail))
                      ?.color || pickAccountColor(ownerEmail, accounts);
                  return (
                    <div
                      key={item.id}
                      onClick={() => onOpenItem(item)}
                      className={`px-4 py-3 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                        isDarkMode ? 'hover:bg-white/[0.04]' : 'hover:bg-gray-50'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {renderAppBrandIcon(appType, 'w-5 h-5 shrink-0')}
                        <span className="text-sm font-medium truncate">{item.name}</span>
                        {item.isStarred && <Star size={13} className="text-amber-400 fill-amber-400 shrink-0" />}
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        {ownerEmail && (
                          <span
                            title={ownerEmail}
                            className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-medium ${
                              isDarkMode ? 'bg-white/5 border-white/10 text-white/80' : 'bg-gray-100 border-gray-200 text-gray-700'
                            }`}
                          >
                            <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: accColor }} />
                            <span className="truncate max-w-[125px]">{formatShortAccountTag(ownerEmail)}</span>
                          </span>
                        )}
                        <span className={`text-xs ${mutedText}`}>{item.date || 'Recente'}</span>
                        {onDeleteItem && (
                          <button
                            type="button"
                            aria-label={`Remover ${item.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              void onDeleteItem(item);
                            }}
                            className="p-1.5 rounded-full opacity-55 hover:opacity-100 hover:text-rose-500"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

export interface SyncNoticeState {
  id: string;
  offline?: boolean;
  truncated?: boolean;
  unsaved?: boolean;
  conflict?: string;
}

export const isStaleSyncError = (err: unknown) => err instanceof Error && /antes de salvar/i.test(err.message);

export function SyncNotice({
  notice,
  onDiscard,
  onSaveAsNew,
}: {
  notice: SyncNoticeState;
  onDiscard: () => void;
  onSaveAsNew: () => void;
}) {
  const lines = [
    notice.conflict,
    notice.offline && 'Cópia offline. Recarregue antes de salvar no Google.',
    notice.truncated &&
      'Planilha grande: só as primeiras 2000 linhas x 52 colunas (até 12 abas) foram carregadas. O resto fica intacto no Google.',
    notice.unsaved && !notice.conflict && 'Há edições só neste dispositivo. Salvar substitui a versão do Google.',
  ].filter(Boolean);
  if (lines.length === 0) return null;
  return (
    <div
      role="status"
      className="shrink-0 px-3 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs bg-amber-500/15 border-b border-amber-500/30"
    >
      <span>{lines.join(' ')}</span>
      {notice.conflict && (
        <button type="button" onClick={onSaveAsNew} className="underline font-semibold">
          Salvar como novo arquivo
        </button>
      )}
      {(notice.conflict || notice.unsaved) && (
        <button type="button" onClick={onDiscard} className="underline font-semibold">
          Descartar edições e recarregar
        </button>
      )}
    </div>
  );
}
