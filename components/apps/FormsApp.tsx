import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  ListChecks,
  Menu,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Settings,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { GoogleIcons } from '../GoogleIcons';
import MinimalSelect from '../MinimalSelect';
import { bridge, type ConnectedAccountRecord } from '../../utils/GASBridge';
import { useSameSession } from '../../utils/useSameSession';
import { formatShortAccountTag, normalizeAccountId, pickAccountColor } from '../../utils/accountsStore';
import {
  QUESTION_TYPE_LABELS,
  addQuestionToForm,
  computeFormAnalytics,
  duplicateQuestionInForm,
  exportFormResponsesToCsv,
  filterForms,
  questionHasOptions,
  removeQuestionFromForm,
  reorderQuestionsInForm,
  updateQuestionInForm,
  validateFormSubmission,
  type FormQuestion,
  type FormQuestionType,
  type WorkspaceFormItem,
} from '../../utils/formsLogic';

interface FormsAppProps {
  onClose: () => void;
  showToast?: (msg: string) => void;
  isDarkMode?: boolean;
  hasWorkspaceToken?: boolean;
  onSignInGoogle?: () => void;
}

type FormsViewTab = 'questions' | 'responses' | 'preview';

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function FormsApp({
  onClose,
  showToast,
  isDarkMode = false,
  hasWorkspaceToken = false,
  onSignInGoogle,
}: FormsAppProps) {
  const [forms, setForms] = useState<WorkspaceFormItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedFormId, setSelectedFormId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<FormsViewTab>('questions');
  const [responseSubTab, setResponseSubTab] = useState<'summary' | 'individual'>('summary');
  const [individualIdx, setIndividualIdx] = useState(0);

  const [searchQuery, setSearchQuery] = useState('');
  const [formAccounts, setFormAccounts] = useState<ConnectedAccountRecord[]>(() =>
    bridge.getConnectedAccounts({ capability: 'drive' }),
  );
  const [selectedAccountId, setSelectedAccountId] = useState<'all' | string>('all');
  const [showSettingsPopover, setShowSettingsPopover] = useState(false);
  const [isAddingAccount, setIsAddingAccount] = useState(false);
  const settingsPopoverRef = useRef<HTMLDivElement | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [dirtyFormIds, setDirtyFormIds] = useState<Record<string, boolean>>({});
  const dirtyFormIdsRef = useRef(dirtyFormIds);
  dirtyFormIdsRef.current = dirtyFormIds;

  // Live preview / test submission state
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, string | string[]>>({});
  const [previewEmail, setPreviewEmail] = useState('');
  const [previewMissingIds, setPreviewMissingIds] = useState<string[]>([]);
  const [previewSubmitted, setPreviewSubmitted] = useState(false);

  const toast = (msg: string) => {
    if (showToast) showToast(msg);
  };

  useEffect(() => {
    let mounted = true;
    const unsub = bridge.subscribeConnectedAccounts(
      (nextAccounts) => setFormAccounts(nextAccounts),
      { capability: 'drive' },
    );
    bridge
      .getForms(false)
      .then((loaded) => {
        if (!mounted) return;
        setForms(loaded);
        if (loaded.length > 0) {
          setSelectedFormId((prev) => prev || loaded[0].id);
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  const formsRef = useRef(forms);
  formsRef.current = forms;

  // Closing the app must not drop edits that were never saved, but signing out must not write them back.
  const sameSession = useSameSession();
  useEffect(
    () => () => {
      if (!sameSession()) return;
      for (const form of formsRef.current) {
        if (dirtyFormIdsRef.current[form.id]) void bridge.saveForm(form, { syncRemote: false }).catch(() => undefined);
      }
    },
    [],
  );

  const applyFreshForms = (fresh: WorkspaceFormItem[]) =>
    setForms((prev) =>
      fresh.map((f) => (dirtyFormIdsRef.current[f.id] ? prev.find((p) => p.id === f.id) ?? f : f)),
    );

  const filteredForms = useMemo(() => {
    const queryFiltered = filterForms(forms, searchQuery);
    if (selectedAccountId === 'all') return queryFiltered;
    const normSel = normalizeAccountId(selectedAccountId);
    return queryFiltered.filter(
      (f) => normalizeAccountId(f.accountId || f.accountEmail || '') === normSel,
    );
  }, [forms, searchQuery, selectedAccountId]);

  const activeForm = useMemo(
    () => forms.find((f) => f.id === selectedFormId) ?? forms[0] ?? null,
    [forms, selectedFormId],
  );

  const analytics = useMemo(
    () => (activeForm ? computeFormAnalytics(activeForm) : []),
    [activeForm],
  );

  useEffect(() => {
    setPreviewAnswers({});
    setPreviewMissingIds([]);
    setPreviewSubmitted(false);
    setIndividualIdx(0);
  }, [activeForm?.id]);

  useEffect(() => {
    if (activeTab !== 'responses' || !activeForm || activeForm.source !== 'google') return;
    let cancelled = false;
    bridge
      .refreshFormResponses(activeForm.id)
      .then((updated) => {
        if (cancelled || !updated) return;
        setForms((prev) =>
          prev.map((f) =>
            f.id === updated.id
              ? dirtyFormIdsRef.current[updated.id]
                ? { ...f, responses: updated.responses, updatedAt: updated.updatedAt }
                : updated
              : f,
          ),
        );
      })
      .catch(() => {
        // Keep cached responses when offline
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, activeForm?.id, activeForm?.source]);

  const updateActiveFormLocal = (updater: (form: WorkspaceFormItem) => WorkspaceFormItem) => {
    if (!activeForm) return;
    const updated = updater(activeForm);
    setForms((prev) => prev.map((f) => (f.id === activeForm.id ? updated : f)));
    setDirtyFormIds((prev) => ({ ...prev, [activeForm.id]: true }));
  };

  useEffect(() => {
    if (!showSettingsPopover) return;
    const handleClickOutside = (ev: MouseEvent) => {
      if (settingsPopoverRef.current && !settingsPopoverRef.current.contains(ev.target as Node)) {
        setShowSettingsPopover(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showSettingsPopover]);

  const handleAddAccount = async () => {
    if (isAddingAccount) return;
    setIsAddingAccount(true);
    try {
      const res = await bridge.addGoogleAccount();
      const fresh = await bridge.getForms(true);
      applyFreshForms(fresh);
      toast(res.account?.email ? `Conta ${res.account.email} conectada.` : 'Conta Google conectada.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg && !msg.toLowerCase().includes('popup-closed')) {
        toast(msg);
      }
    } finally {
      setIsAddingAccount(false);
    }
  };

  const handleSyncRemote = async () => {
    setIsSyncing(true);
    try {
      const fresh = await bridge.getForms(true);
      applyFreshForms(fresh);
      if (fresh.length > 0 && !fresh.some((f) => f.id === selectedFormId)) {
        setSelectedFormId(fresh[0].id);
      }
      toast(
        hasWorkspaceToken
          ? 'Formulários sincronizados com sua conta Google.'
          : 'Lista de formulários atualizada.',
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Falha ao sincronizar formulários.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleCreateForm = async () => {
    if (isCreating) return;
    setIsCreating(true);
    try {
      const created = await bridge.createForm(
        'Novo formulário',
        '',
        selectedAccountId !== 'all' ? selectedAccountId : undefined,
      );
      setForms((prev) => [created, ...prev.filter((f) => f.id !== created.id)]);
      setSelectedFormId(created.id);
      setActiveTab('questions');
      setMobileSidebarOpen(false);
      toast(
        created.source === 'google'
          ? 'Formulário criado no Google Forms.'
          : 'Formulário criado localmente.',
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Não foi possível criar o formulário.');
    } finally {
      setIsCreating(false);
    }
  };

  const handleSaveForm = async (syncRemote = false) => {
    if (!activeForm || isSaving) return;
    setIsSaving(true);
    try {
      const res = await bridge.saveForm(activeForm, { syncRemote });
      if (res.cancelled) return;
      setForms((prev) => prev.map((f) => (f.id === res.saved.id ? res.saved : f)));
      setDirtyFormIds((prev) => ({ ...prev, [res.saved.id]: false }));
      toast(
        res.syncedRemote
          ? 'Alterações enviadas para o Google Forms.'
          : res.saved.localPending
            ? 'Salvo neste aparelho. Falta enviar ao Google Forms.'
            : 'Formulário salvo com sucesso.',
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Erro ao salvar o formulário.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDiscardEdits = async (formId: string) => {
    setIsSaving(true);
    try {
      const restored = await bridge.discardFormEdits(formId);
      if (!restored) return;
      setDirtyFormIds((prev) => ({ ...prev, [formId]: false }));
      setForms((prev) => prev.map((f) => (f.id === formId ? restored : f)));
      toast('Edições descartadas. O formulário está como no Google Forms.');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Não foi possível descartar as edições.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteForm = async (formId: string) => {
    const res = await bridge.deleteForm(formId).catch((err) => {
      toast(err instanceof Error ? err.message : 'Não foi possível excluir o formulário.');
      return { deleted: false, cancelled: true };
    });
    if (res.cancelled || !res.deleted) return;
    setForms((prev) => {
      const next = prev.filter((f) => f.id !== formId);
      if (selectedFormId === formId) {
        setSelectedFormId(next[0]?.id ?? null);
      }
      return next;
    });
    toast('Formulário excluído.');
  };

  const handleCopyLink = async () => {
    if (!activeForm) return;
    const link = activeForm.responderUri || `${window.location.origin}/?form=${encodeURIComponent(activeForm.id)}`;
    try {
      await navigator.clipboard.writeText(link);
      toast('Link do formulário copiado.');
    } catch {
      toast('Link pronto para compartilhamento.');
    }
  };

  const handleExportCsv = () => {
    if (!activeForm) return;
    const csv = exportFormResponsesToCsv(activeForm);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    const slug = activeForm.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    anchor.download = `${slug || 'formulario'}-respostas.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    toast('Arquivo CSV de respostas exportado.');
  };

  const handleTabSwitch = async (nextTab: 'questions' | 'responses' | 'preview') => {
    if (nextTab !== 'questions' && activeForm && dirtyFormIds[activeForm.id]) {
      try {
        const res = await bridge.saveForm(activeForm, { syncRemote: false });
        if (!res.cancelled) {
          setForms((prev) => prev.map((f) => (f.id === res.saved.id ? res.saved : f)));
          setDirtyFormIds((prev) => ({ ...prev, [res.saved.id]: false }));
        }
      } catch {
        // Keep local draft in state if storage fails
      }
    }
    setActiveTab(nextTab);
  };

  const handlePreviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeForm) return;
    if (dirtyFormIds[activeForm.id]) {
      await bridge.saveForm(activeForm, { syncRemote: false }).catch(() => null);
      setDirtyFormIds((prev) => ({ ...prev, [activeForm.id]: false }));
    }
    const missing = validateFormSubmission(activeForm, previewAnswers);
    if (missing.length > 0) {
      setPreviewMissingIds(missing);
      toast('Preencha todas as perguntas obrigatórias.');
      return;
    }
    setPreviewMissingIds([]);
    // A preview answer is not a Google response and must not be mixed with the real ones.
    if (activeForm.source === 'google') {
      toast('Pré-visualização: a resposta não é enviada ao Google Forms.');
      return;
    }
    const res = await bridge.submitFormResponse(activeForm.id, previewAnswers, previewEmail);
    if (!res) return;
    setForms((prev) => prev.map((f) => (f.id === res.form.id ? res.form : f)));
    setPreviewSubmitted(true);
    toast('Resposta registrada no formulário.');
  };

  const toggleCheckboxAnswer = (questionId: string, option: string) => {
    setPreviewAnswers((prev) => {
      const current = Array.isArray(prev[questionId]) ? (prev[questionId] as string[]) : [];
      const exists = current.includes(option);
      const next = exists ? current.filter((item) => item !== option) : [...current, option];
      return { ...prev, [questionId]: next };
    });
  };

  const surfaceBg = isDarkMode ? 'bg-[#11151e] text-[#e8eaed]' : 'bg-[#f4f1fa] text-[#1f1f1f]';
  const cardBg = isDarkMode ? 'bg-[#1a1f2b] border-white/10' : 'bg-white border-black/10';
  const borderClass = isDarkMode ? 'border-white/10' : 'border-black/10';
  const mutedText = isDarkMode ? 'text-[#9aa0a6]' : 'text-[#5f6368]';
  const inputBg = isDarkMode
    ? 'bg-white/[0.06] border-white/15 text-white placeholder:text-[#9aa0a6] focus:border-[#c084fc]'
    : 'bg-[#f8f7fc] border-black/15 text-[#1f1f1f] placeholder:text-[#5f6368] focus:bg-white focus:border-[#7248b9]';

  const isDirty = activeForm ? Boolean(dirtyFormIds[activeForm.id]) : false;

  const renderSidebar = (isDrawer: boolean) => (
    <div className="flex flex-col h-full">
      <div className={`px-3 py-3 border-b ${borderClass} space-y-2.5`}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-semibold opacity-75">
              Meus formulários
            </h2>
            <p className={`text-xs tabular-nums ${mutedText}`}>
              {filteredForms.length} {filteredForms.length === 1 ? 'formulário' : 'formulários'}
            </p>
          </div>
          {isDrawer && (
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(false)}
              aria-label="Fechar lista de formulários"
              className="p-1.5 min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="relative">
          <Search
            className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${mutedText}`}
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar formulários..."
            aria-label="Buscar formulários"
            data-testid="forms-search-input"
            className={`w-full pl-9 pr-3 py-2 h-9 text-xs rounded-full border outline-none transition-colors ${inputBg}`}
          />
        </div>

        {selectedAccountId !== 'all' && (() => {
          const activeAcc = formAccounts.find((a) => normalizeAccountId(a.id || a.email) === selectedAccountId);
          if (!activeAcc) return null;
          return (
            <div className="flex items-center pt-0.5">
              <button
                type="button"
                onClick={() => setSelectedAccountId('all')}
                title={`Filtrando por ${activeAcc.email} (clique para ver todas)`}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                  isDarkMode
                    ? 'bg-white/10 hover:bg-white/15 border-white/20 text-white'
                    : 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-800'
                }`}
              >
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: activeAcc.color }} />
                <span className="truncate max-w-[140px]">{formatShortAccountTag(activeAcc.email)}</span>
                <X className="w-3 h-3 opacity-70 shrink-0" />
              </button>
            </div>
          );
        })()}
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
        {filteredForms.map((item) => {
          const selected = activeForm?.id === item.id;
          return (
            <div
              key={item.id}
              className={`rounded-xl border transition-colors ${
                selected
                  ? isDarkMode
                    ? 'bg-[#7248b9]/20 border-[#c084fc]/45'
                    : 'bg-[#f3ebff] border-[#7248b9]/35'
                  : `${cardBg} hover:border-[#7248b9]/40`
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setSelectedFormId(item.id);
                  setMobileSidebarOpen(false);
                }}
                data-testid={`forms-item-${item.id}`}
                className="w-full text-left p-2.5 cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-medium leading-snug line-clamp-2">
                    {item.title || 'Formulário sem título'}
                  </span>
                  {item.source === 'google' && (
                    <Cloud className="w-3.5 h-3.5 text-[#7248b9] dark:text-[#c084fc] shrink-0 mt-0.5" aria-label="Google Forms" />
                  )}
                </div>
                <div className={`flex items-center justify-between gap-2 mt-1.5 text-[11px] tabular-nums ${mutedText}`}>
                  <span>{item.questions.length} {item.questions.length === 1 ? 'pergunta' : 'perguntas'}</span>
                  <span>{item.responses.length} {item.responses.length === 1 ? 'resposta' : 'respostas'}</span>
                </div>
                {item.accountEmail && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.2 mt-1.5 rounded-full border text-[10px] font-medium ${borderClass} ${mutedText}`}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: pickAccountColor(item.accountEmail, formAccounts) }}
                    />
                    <span className="truncate max-w-[170px]">{formatShortAccountTag(item.accountEmail)}</span>
                  </span>
                )}
              </button>
              <div className={`px-2.5 py-1 border-t flex items-center justify-between gap-2 text-[10px] ${borderClass}`}>
                <span className={mutedText}>{formatShortDate(item.updatedAt)}</span>
                <button
                  type="button"
                  onClick={() => handleDeleteForm(item.id)}
                  aria-label={`Excluir ${item.title}`}
                  className={`p-1 min-w-[28px] min-h-[28px] rounded-md flex items-center justify-center cursor-pointer ${
                    isDarkMode
                      ? 'text-[#9aa0a6] hover:text-red-400 hover:bg-red-500/10'
                      : 'text-[#5f6368] hover:text-red-600 hover:bg-red-500/10'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}

        {!loading && filteredForms.length === 0 && (
          <div className={`py-8 px-3 text-center text-xs ${mutedText}`}>
            Nenhum formulário encontrado.
          </div>
        )}
      </div>

      <div className={`p-3 border-t ${borderClass} space-y-2`}>
        {!hasWorkspaceToken && onSignInGoogle && (
          <button
            type="button"
            onClick={onSignInGoogle}
            className={`w-full px-3 py-2 min-h-[38px] rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
              isDarkMode
                ? 'border-white/15 bg-white/[0.05] hover:bg-white/[0.1] text-white'
                : 'border-black/15 bg-white hover:bg-black/[0.04] text-[#1f1f1f]'
            }`}
          >
            Conectar Google para sincronizar
          </button>
        )}
        <button
          type="button"
          onClick={handleCreateForm}
          disabled={isCreating}
          data-testid="forms-create-btn"
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 min-h-[42px] rounded-xl text-sm font-medium bg-[#7248b9] hover:bg-[#5e37a3] text-white transition-colors cursor-pointer disabled:opacity-50"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Novo formulário
        </button>
      </div>
    </div>
  );

  const renderQuestionEditorCard = (q: FormQuestion, idx: number, total: number) => (
    <div
      key={q.id}
      data-testid={`forms-question-card-${idx}`}
      className={`rounded-2xl border p-4 sm:p-5 space-y-3.5 shadow-xs ${cardBg}`}
    >
      <div className="flex flex-col sm:flex-row gap-2.5">
        <input
          type="text"
          value={q.title}
          onChange={(e) =>
            updateActiveFormLocal((form) =>
              updateQuestionInForm(form, q.id, { title: e.target.value }),
            )
          }
          placeholder="Digite a pergunta..."
          aria-label={`Pergunta ${idx + 1}`}
          className={`flex-1 px-3 py-2 min-h-[42px] text-sm font-medium rounded-xl border outline-none ${inputBg}`}
        />
        <MinimalSelect
          ariaLabel="Tipo da pergunta"
          value={q.type}
          onChange={(val) =>
            updateActiveFormLocal((form) =>
              updateQuestionInForm(form, q.id, { type: val as FormQuestionType }),
            )
          }
          isDarkMode={isDarkMode}
          className="sm:w-52 shrink-0"
          options={(Object.keys(QUESTION_TYPE_LABELS) as FormQuestionType[]).map((typeKey) => ({
            value: typeKey,
            label: QUESTION_TYPE_LABELS[typeKey],
          }))}
        />
      </div>

      {/* Options editor for multiple_choice / checkboxes / dropdown */}
      {questionHasOptions(q.type) && (
        <div className="space-y-2 pt-1">
          {(q.options || []).map((opt, optIdx) => (
            <div key={optIdx} className="flex items-center gap-2">
              <span
                className={`w-4 h-4 shrink-0 border ${
                  q.type === 'multiple_choice'
                    ? 'rounded-full'
                    : q.type === 'checkboxes'
                    ? 'rounded-xs'
                    : 'rounded-sm text-[10px] flex items-center justify-center font-semibold'
                } ${isDarkMode ? 'border-white/30' : 'border-black/25'}`}
                aria-hidden="true"
              >
                {q.type === 'dropdown' ? optIdx + 1 : null}
              </span>
              <input
                type="text"
                value={opt}
                onChange={(e) => {
                  const nextOpts = [...(q.options || [])];
                  nextOpts[optIdx] = e.target.value;
                  updateActiveFormLocal((form) =>
                    updateQuestionInForm(form, q.id, { options: nextOpts }),
                  );
                }}
                aria-label={`Opção ${optIdx + 1}`}
                className={`flex-1 px-3 py-1.5 min-h-[36px] text-xs sm:text-sm rounded-lg border outline-none ${inputBg}`}
              />
              {(q.options || []).length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const nextOpts = (q.options || []).filter((_, i) => i !== optIdx);
                    updateActiveFormLocal((form) =>
                      updateQuestionInForm(form, q.id, { options: nextOpts }),
                    );
                  }}
                  aria-label={`Remover opção ${optIdx + 1}`}
                  className={`p-1.5 min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center cursor-pointer ${mutedText} hover:text-red-500`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            onClick={() => {
              const nextOpts = [...(q.options || []), `Opção ${(q.options || []).length + 1}`];
              updateActiveFormLocal((form) =>
                updateQuestionInForm(form, q.id, { options: nextOpts }),
              );
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-medium text-[#7248b9] dark:text-[#c084fc] hover:underline cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Adicionar opção
          </button>
        </div>
      )}

      {q.type === 'scale' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <input
            type="text"
            value={q.scaleMinLabel || ''}
            onChange={(e) =>
              updateActiveFormLocal((form) =>
                updateQuestionInForm(form, q.id, { scaleMinLabel: e.target.value }),
              )
            }
            placeholder="Rótulo nota 1 (ex: Insatisfeito)"
            className={`px-3 py-1.5 min-h-[36px] text-xs rounded-lg border outline-none ${inputBg}`}
          />
          <input
            type="text"
            value={q.scaleMaxLabel || ''}
            onChange={(e) =>
              updateActiveFormLocal((form) =>
                updateQuestionInForm(form, q.id, { scaleMaxLabel: e.target.value }),
              )
            }
            placeholder="Rótulo nota 5 (ex: Muito satisfeito)"
            className={`px-3 py-1.5 min-h-[36px] text-xs rounded-lg border outline-none ${inputBg}`}
          />
        </div>
      )}

      {(q.type === 'short_text' || q.type === 'paragraph' || q.type === 'date') && (
        <div
          className={`px-3 py-2 rounded-lg border border-dashed text-xs ${borderClass} ${mutedText}`}
        >
          {q.type === 'short_text' && 'Campo de texto curto para quem responder'}
          {q.type === 'paragraph' && 'Campo de texto longo (parágrafo) para quem responder'}
          {q.type === 'date' && 'Seletor de data (DD/MM/AAAA)'}
        </div>
      )}

      {/* Card footer controls */}
      <div className={`pt-2.5 border-t ${borderClass} flex flex-wrap items-center justify-between gap-2`}>
        <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer min-h-[32px]">
          <input
            type="checkbox"
            checked={q.required}
            onChange={(e) =>
              updateActiveFormLocal((form) =>
                updateQuestionInForm(form, q.id, { required: e.target.checked }),
              )
            }
            className="w-4 h-4 accent-[#7248b9] cursor-pointer"
          />
          <span>Obrigatória</span>
        </label>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={idx === 0}
            onClick={() =>
              updateActiveFormLocal((form) => reorderQuestionsInForm(form, q.id, 'up'))
            }
            aria-label="Mover pergunta para cima"
            className="p-1.5 min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={idx === total - 1}
            onClick={() =>
              updateActiveFormLocal((form) => reorderQuestionsInForm(form, q.id, 'down'))
            }
            aria-label="Mover pergunta para baixo"
            className="p-1.5 min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer"
          >
            <ArrowDown className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              updateActiveFormLocal((form) => duplicateQuestionInForm(form, q.id))
            }
            aria-label="Duplicar pergunta"
            title="Duplicar"
            className="p-1.5 min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Copy className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              updateActiveFormLocal((form) => removeQuestionFromForm(form, q.id))
            }
            aria-label="Remover pergunta"
            title="Remover"
            className="p-1.5 min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className={`flex flex-col h-full w-full overflow-hidden ${surfaceBg}`}>
      {/* Top Header */}
      <header
        className={`flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 px-3 sm:px-5 py-2.5 border-b shrink-0 ${borderClass} ${
          isDarkMode ? 'bg-[#161b26]' : 'bg-white'
        }`}
      >
        <div className="flex items-center gap-2 flex-1 lg:flex-initial min-w-0">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="Abrir lista de formulários"
            data-testid="forms-mobile-sidebar-btn"
            className="lg:hidden p-2 min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
          <GoogleIcons.Forms className="w-7 h-7 shrink-0" />
          <div className="min-w-0 flex-1">
            <h1 className="text-sm sm:text-base font-semibold leading-tight truncate">
              {activeForm?.title || 'Google Forms'}
            </h1>
            <p className={`text-[11px] truncate ${mutedText}`}>
              {activeForm?.source === 'google'
                ? 'Conectado ao Google Forms'
                : 'Construtor de formulários e respostas'}
            </p>
          </div>
        </div>

        {/* Center Mode Tabs */}
        <nav
          aria-label="Modos do formulário"
          className="order-3 lg:order-2 w-full lg:w-auto flex items-center justify-center gap-1 pt-1 lg:pt-0 shrink-0"
        >
          {(
            [
              { id: 'questions', label: 'Perguntas', icon: ListChecks },
              {
                id: 'responses',
                label: `Respostas (${activeForm?.responses.length ?? 0})`,
                icon: BarChart3,
              },
              { id: 'preview', label: 'Responder', icon: Eye },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => void handleTabSwitch(tab.id)}
                data-testid={`forms-tab-${tab.id}`}
                className={`flex-1 lg:flex-none inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 py-1.5 min-h-[36px] rounded-xl text-xs sm:text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? isDarkMode
                      ? 'bg-[#7248b9]/25 text-[#d8b4fe]'
                      : 'bg-[#f3ebff] text-[#5e37a3]'
                    : `${mutedText} hover:bg-black/5 dark:hover:bg-white/5`
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right Action Buttons */}
        <div className="order-2 lg:order-3 flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleSyncRemote}
            disabled={isSyncing}
            aria-label="Sincronizar formulários"
            title="Sincronizar"
            className={`p-2 sm:px-3 min-w-[38px] min-h-[38px] rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
              isDarkMode
                ? 'border-white/15 bg-white/[0.05] hover:bg-white/[0.1] text-white'
                : 'border-black/10 bg-white hover:bg-black/[0.04] text-[#1f1f1f]'
            }`}
          >
            <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span className="hidden xl:inline">Sincronizar</span>
          </button>

          {activeForm && (
            <button
              type="button"
              onClick={handleCopyLink}
              aria-label="Copiar link do formulário"
              title="Copiar link"
              className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border text-xs font-medium cursor-pointer ${
                isDarkMode
                  ? 'border-white/15 bg-white/[0.05] hover:bg-white/[0.1] text-white'
                  : 'border-black/10 bg-white hover:bg-black/[0.04] text-[#1f1f1f]'
              }`}
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden lg:inline">Link</span>
            </button>
          )}

          {activeForm?.localPending && hasWorkspaceToken && activeTab === 'questions' && (
            <button
              type="button"
              onClick={() => void handleDiscardEdits(activeForm.id)}
              disabled={isSaving}
              aria-label="Descartar edições não enviadas"
              title="Descartar edições não enviadas"
              className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border text-xs font-medium cursor-pointer disabled:opacity-50 ${
                isDarkMode
                  ? 'border-white/15 bg-white/[0.05] hover:bg-white/[0.1] text-white'
                  : 'border-black/10 bg-white hover:bg-black/[0.04] text-[#1f1f1f]'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden lg:inline">Descartar</span>
            </button>
          )}

          {activeForm && activeTab === 'questions' && (
            <button
              type="button"
              onClick={() => handleSaveForm(activeForm.source === 'google' && hasWorkspaceToken)}
              disabled={isSaving}
              data-testid="forms-save-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl text-xs sm:text-sm font-medium bg-[#7248b9] hover:bg-[#5e37a3] text-white transition-colors cursor-pointer disabled:opacity-50"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>
                {isDirty
                  ? 'Salvar'
                  : !activeForm.localPending
                    ? 'Salvo'
                    : hasWorkspaceToken
                      ? 'Enviar ao Google'
                      : 'Não enviado'}
              </span>
            </button>
          )}

          <div ref={settingsPopoverRef} className="relative">
            <button
              type="button"
              onClick={() => setShowSettingsPopover((v) => !v)}
              aria-label="Configurações e contas do Forms"
              title="Contas e configurações"
              className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                showSettingsPopover
                  ? isDarkMode
                    ? 'bg-[#7248b9]/30 border-[#c084fc]/50 text-[#d8b4fe]'
                    : 'bg-[#f3ebff] border-[#7248b9]/40 text-[#5e37a3]'
                  : isDarkMode
                  ? 'border-white/15 bg-white/[0.05] hover:bg-white/[0.1] text-white'
                  : 'border-black/10 bg-white hover:bg-black/[0.04] text-[#1f1f1f]'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>

            {showSettingsPopover && (
              <div
                data-testid="forms-account-pills"
                className={`absolute right-0 top-full mt-2 w-72 rounded-2xl border shadow-2xl z-50 p-3 space-y-2.5 ${
                  isDarkMode ? 'bg-[#191f2a] border-white/15 text-white' : 'bg-white border-black/10 text-[#1f1f1f]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-xs font-semibold ${mutedText}`}>Contas conectadas</span>
                  <button
                    type="button"
                    disabled={isAddingAccount}
                    onClick={() => void handleAddAccount()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#7248b9] hover:bg-[#5e37a3] text-white text-[11px] font-semibold transition-colors disabled:opacity-50"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{isAddingAccount ? 'Conectando...' : 'Conta'}</span>
                  </button>
                </div>

                {formAccounts.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAccountId('all');
                        setShowSettingsPopover(false);
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                        selectedAccountId === 'all'
                          ? 'bg-[#7248b9] border-[#7248b9] text-white'
                          : `${borderClass} ${mutedText}`
                      }`}
                    >
                      <Users className="w-3 h-3" />
                      <span>Todas as contas</span>
                    </button>
                    {formAccounts.map((acc) => {
                      const normId = normalizeAccountId(acc.id || acc.email);
                      const active = selectedAccountId === normId;
                      return (
                        <button
                          key={`frm_acc_${normId}`}
                          type="button"
                          onClick={() => {
                            setSelectedAccountId(active ? 'all' : normId);
                            setShowSettingsPopover(false);
                          }}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                            active
                              ? isDarkMode
                                ? 'bg-white/15 border-white/35 text-white'
                                : 'bg-gray-900 border-gray-900 text-white'
                              : `${borderClass} ${mutedText}`
                          }`}
                        >
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: acc.color }} />
                          <span className="truncate max-w-[150px]">{acc.email}</span>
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
            aria-label="Fechar Google Forms"
            className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer ${
              isDarkMode ? 'hover:bg-white/10 text-white/80' : 'hover:bg-black/5 text-[#5f6368]'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Layout */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* Desktop Sidebar */}
        <aside
          className={`hidden lg:flex w-64 xl:w-72 shrink-0 flex-col border-r ${borderClass} ${
            isDarkMode ? 'bg-[#141923]' : 'bg-white'
          }`}
        >
          {renderSidebar(false)}
        </aside>

        {/* Mobile Drawer */}
        {mobileSidebarOpen && (
          <div className="lg:hidden absolute inset-0 z-50 flex">
            <div
              className="absolute inset-0 bg-black/50"
              onClick={() => setMobileSidebarOpen(false)}
              aria-hidden="true"
            />
            <div
              className={`relative w-[290px] max-w-[85vw] h-full border-r shadow-2xl z-10 ${borderClass} ${
                isDarkMode ? 'bg-[#141923]' : 'bg-white'
              }`}
            >
              {renderSidebar(true)}
            </div>
          </div>
        )}

        {/* Active Form Workspace */}
        <main className="flex-1 min-w-0 overflow-y-auto p-3.5 sm:p-6">
          {!activeForm ? (
            <div className="max-w-lg mx-auto py-16 text-center space-y-4">
              <GoogleIcons.Forms className="w-14 h-14 mx-auto" />
              <h2 className="text-lg font-semibold">Nenhum formulário aberto</h2>
              <p className={`text-sm ${mutedText}`}>
                Crie um novo formulário para coletar respostas, pesquisas ou pedidos da sua equipe.
              </p>
              <button
                type="button"
                onClick={handleCreateForm}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-sm font-medium bg-[#7248b9] hover:bg-[#5e37a3] text-white cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Criar primeiro formulário
              </button>
            </div>
          ) : activeTab === 'questions' ? (
            <div className="max-w-3xl mx-auto space-y-4 pb-10">
              {/* Purple Header Card */}
              <div className={`rounded-2xl border overflow-hidden shadow-xs ${cardBg}`}>
                <div className="h-2.5 bg-gradient-to-r from-[#7248b9] via-[#9333ea] to-[#6d28d9]" />
                <div className="p-5 space-y-3">
                  <input
                    type="text"
                    value={activeForm.title}
                    onChange={(e) =>
                      updateActiveFormLocal((form) => ({ ...form, title: e.target.value }))
                    }
                    placeholder="Título do formulário"
                    aria-label="Título do formulário"
                    data-testid="forms-title-input"
                    className={`w-full text-xl sm:text-2xl font-semibold bg-transparent border-b pb-1.5 outline-none transition-colors ${
                      isDarkMode
                        ? 'border-white/15 focus:border-[#c084fc]'
                        : 'border-black/15 focus:border-[#7248b9]'
                    }`}
                  />
                  <textarea
                    rows={2}
                    value={activeForm.description}
                    onChange={(e) =>
                      updateActiveFormLocal((form) => ({ ...form, description: e.target.value }))
                    }
                    placeholder="Descrição do formulário (opcional)"
                    aria-label="Descrição do formulário"
                    className={`w-full text-sm bg-transparent outline-none resize-none ${mutedText}`}
                  />
                  {activeForm.responderUri && (
                    <a
                      href={activeForm.responderUri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#7248b9] dark:text-[#c084fc] hover:underline"
                    >
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      Abrir no Google Forms
                    </a>
                  )}
                </div>
              </div>

              {/* Questions List */}
              {activeForm.questions.map((q, idx) =>
                renderQuestionEditorCard(q, idx, activeForm.questions.length),
              )}

              {/* Add Question Bar */}
              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    updateActiveFormLocal((form) => addQuestionToForm(form, 'multiple_choice'))
                  }
                  data-testid="forms-add-question-btn"
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-sm font-medium bg-[#7248b9] hover:bg-[#5e37a3] text-white shadow-xs transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Adicionar pergunta
                </button>
              </div>
            </div>
          ) : activeTab === 'responses' ? (
            <div className="max-w-3xl mx-auto space-y-4 pb-10">
              {/* Summary Header */}
              <div className={`rounded-2xl border p-5 space-y-4 ${cardBg}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-semibold tabular-nums">
                      {activeForm.responses.length}{' '}
                      {activeForm.responses.length === 1 ? 'resposta' : 'respostas'}
                    </h2>
                    <p className={`text-xs mt-0.5 ${mutedText}`}>
                      {activeForm.responses[0]
                        ? `Última resposta em ${formatShortDate(activeForm.responses[0].submittedAt)}`
                        : 'Nenhuma resposta enviada ainda.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      disabled={activeForm.responses.length === 0}
                      data-testid="forms-export-csv-btn"
                      className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border text-xs font-medium cursor-pointer disabled:opacity-45 ${
                        isDarkMode
                          ? 'border-white/15 bg-white/[0.05] hover:bg-white/[0.1]'
                          : 'border-black/15 bg-white hover:bg-black/[0.04]'
                      }`}
                    >
                      <FileSpreadsheet className="w-4 h-4 text-[#0F9D58]" aria-hidden="true" />
                      <span>Exportar CSV</span>
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className={`flex items-center gap-1 pt-2 border-t ${borderClass}`}>
                  <button
                    type="button"
                    onClick={() => setResponseSubTab('summary')}
                    className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-medium cursor-pointer ${
                      responseSubTab === 'summary'
                        ? isDarkMode
                          ? 'bg-[#7248b9]/25 text-[#d8b4fe]'
                          : 'bg-[#f3ebff] text-[#5e37a3]'
                        : mutedText
                    }`}
                  >
                    Resumo
                  </button>
                  <button
                    type="button"
                    onClick={() => setResponseSubTab('individual')}
                    className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-medium cursor-pointer ${
                      responseSubTab === 'individual'
                        ? isDarkMode
                          ? 'bg-[#7248b9]/25 text-[#d8b4fe]'
                          : 'bg-[#f3ebff] text-[#5e37a3]'
                        : mutedText
                    }`}
                  >
                    Individual
                  </button>
                </div>
              </div>

              {activeForm.responses.length === 0 ? (
                <div className={`rounded-2xl border p-10 text-center space-y-2 ${cardBg}`}>
                  <p className="text-sm font-medium">Aguardando respostas</p>
                  <p className={`text-xs ${mutedText}`}>
                    Use a aba &ldquo;Responder&rdquo; para testar o formulário ou compartilhe o link.
                  </p>
                </div>
              ) : responseSubTab === 'summary' ? (
                analytics.map((metric) => (
                  <div key={metric.questionId} className={`rounded-2xl border p-5 space-y-3 ${cardBg}`}>
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-sm font-semibold">{metric.title}</h3>
                      <span className={`text-xs tabular-nums shrink-0 ${mutedText}`}>
                        {metric.totalAnswers}{' '}
                        {metric.totalAnswers === 1 ? 'resposta' : 'respostas'}
                      </span>
                    </div>

                    {typeof metric.averageScale === 'number' && (
                      <div className="text-xs font-medium text-[#7248b9] dark:text-[#c084fc] tabular-nums">
                        Média: {metric.averageScale.toLocaleString('pt-BR')} / 5
                      </div>
                    )}

                    {metric.optionCounts && (
                      <div className="space-y-2">
                        {metric.optionCounts.map((opt) => (
                          <div key={opt.label} className="space-y-1">
                            <div className="flex items-center justify-between text-xs gap-2">
                              <span className="truncate">{opt.label}</span>
                              <span className={`tabular-nums shrink-0 ${mutedText}`}>
                                {opt.count} ({opt.percentage}%)
                              </span>
                            </div>
                            <div
                              className={`h-2.5 rounded-full overflow-hidden ${
                                isDarkMode ? 'bg-white/10' : 'bg-[#ede9f6]'
                              }`}
                            >
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-[#7248b9] to-[#a855f7] transition-all duration-300"
                                style={{ width: `${opt.percentage}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {metric.textSamples && (
                      <div className="space-y-1.5">
                        {metric.textSamples.map((sample, sIdx) => (
                          <div
                            key={sIdx}
                            className={`px-3 py-2 rounded-xl text-xs ${
                              isDarkMode ? 'bg-white/[0.04]' : 'bg-[#f8f7fc]'
                            }`}
                          >
                            <p className="leading-relaxed">{sample.value}</p>
                            {sample.respondentEmail && (
                              <span className={`text-[10px] mt-0.5 block ${mutedText}`}>
                                {sample.respondentEmail}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              ) : (
                (() => {
                  const safeIndex = Math.min(individualIdx, activeForm.responses.length - 1);
                  const currentResp = activeForm.responses[safeIndex];
                  return (
                    <div className={`rounded-2xl border p-5 space-y-4 ${cardBg}`}>
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold tabular-nums">
                            Resposta {safeIndex + 1} de {activeForm.responses.length}
                          </div>
                          <div className={`text-xs ${mutedText}`}>
                            {currentResp.respondentEmail || 'Anônimo'} ·{' '}
                            {formatShortDate(currentResp.submittedAt)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={safeIndex === 0}
                            onClick={() => setIndividualIdx((i) => Math.max(0, i - 1))}
                            aria-label="Resposta anterior"
                            className="p-2 min-w-[36px] min-h-[36px] rounded-lg border border-inherit disabled:opacity-35 cursor-pointer"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={safeIndex >= activeForm.responses.length - 1}
                            onClick={() =>
                              setIndividualIdx((i) =>
                                Math.min(activeForm.responses.length - 1, i + 1),
                              )
                            }
                            aria-label="Próxima resposta"
                            className="p-2 min-w-[36px] min-h-[36px] rounded-lg border border-inherit disabled:opacity-35 cursor-pointer"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className={`space-y-3 pt-2 border-t ${borderClass}`}>
                        {activeForm.questions.map((q) => {
                          const raw = currentResp.answers[q.id];
                          const display = Array.isArray(raw) ? raw.join(', ') : raw || '—';
                          return (
                            <div key={q.id} className="space-y-0.5">
                              <div className={`text-xs font-medium ${mutedText}`}>{q.title}</div>
                              <div className="text-sm">{display}</div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()
              )}
            </div>
          ) : (
            /* Live Preview & Submission Form */
            <form onSubmit={handlePreviewSubmit} className="max-w-2xl mx-auto space-y-4 pb-10">
              <div className={`rounded-2xl border overflow-hidden shadow-xs ${cardBg}`}>
                <div className="h-2.5 bg-gradient-to-r from-[#7248b9] via-[#9333ea] to-[#6d28d9]" />
                <div className="p-5 space-y-2">
                  <h2 className="text-xl font-semibold">{activeForm.title}</h2>
                  {activeForm.description && (
                    <p className={`text-sm ${mutedText}`}>{activeForm.description}</p>
                  )}
                </div>
              </div>

              {previewSubmitted ? (
                <div
                  data-testid="forms-submitted-card"
                  className={`rounded-2xl border p-6 text-center space-y-3 ${cardBg}`}
                >
                  <CheckCircle2 className="w-10 h-10 text-[#0F9D58] mx-auto" aria-hidden="true" />
                  <h3 className="text-base font-semibold">Resposta enviada com sucesso</h3>
                  <p className={`text-xs ${mutedText}`}>
                    Sua resposta já foi contabilizada na aba &ldquo;Respostas&rdquo;.
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewAnswers({});
                        setPreviewSubmitted(false);
                      }}
                      className={`px-3.5 py-2 min-h-[38px] rounded-xl border text-xs font-medium cursor-pointer ${
                        isDarkMode ? 'border-white/15' : 'border-black/15'
                      }`}
                    >
                      Enviar outra resposta
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('responses')}
                      className="px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-medium bg-[#7248b9] text-white cursor-pointer"
                    >
                      Ver respostas
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className={`rounded-2xl border p-4 space-y-1.5 ${cardBg}`}>
                    <label className="text-xs font-medium block">Seu e-mail (opcional)</label>
                    <input
                      type="email"
                      value={previewEmail}
                      onChange={(e) => setPreviewEmail(e.target.value)}
                      placeholder="nome@empresa.com"
                      className={`w-full px-3 py-2 min-h-[40px] text-sm rounded-xl border outline-none ${inputBg}`}
                    />
                  </div>

                  {activeForm.questions.map((q) => {
                    const isMissing = previewMissingIds.includes(q.id);
                    const val = previewAnswers[q.id];
                    return (
                      <div
                        key={q.id}
                        className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${cardBg} ${
                          isMissing ? 'border-red-500 ring-1 ring-red-500/40' : ''
                        }`}
                      >
                        <div className="text-sm font-medium">
                          {q.title}
                          {q.required && <span className="text-red-500 ml-1">*</span>}
                        </div>

                        {q.type === 'short_text' && (
                          <input
                            type="text"
                            value={typeof val === 'string' ? val : ''}
                            onChange={(e) =>
                              setPreviewAnswers((p) => ({ ...p, [q.id]: e.target.value }))
                            }
                            placeholder="Sua resposta"
                            className={`w-full px-3 py-2 min-h-[40px] text-sm rounded-xl border outline-none ${inputBg}`}
                          />
                        )}

                        {q.type === 'paragraph' && (
                          <textarea
                            rows={3}
                            value={typeof val === 'string' ? val : ''}
                            onChange={(e) =>
                              setPreviewAnswers((p) => ({ ...p, [q.id]: e.target.value }))
                            }
                            placeholder="Escreva sua resposta..."
                            className={`w-full px-3 py-2 text-sm rounded-xl border outline-none resize-y ${inputBg}`}
                          />
                        )}

                        {q.type === 'date' && (
                          <input
                            type="date"
                            value={typeof val === 'string' ? val : ''}
                            onChange={(e) =>
                              setPreviewAnswers((p) => ({ ...p, [q.id]: e.target.value }))
                            }
                            className={`px-3 py-2 min-h-[40px] text-sm rounded-xl border outline-none ${inputBg}`}
                          />
                        )}

                        {q.type === 'multiple_choice' && (
                          <div className="space-y-2">
                            {(q.options || []).map((opt, optIdx) => (
                              <label
                                key={`${q.id}_opt_${optIdx}`}
                                className="flex items-center gap-2.5 text-sm cursor-pointer min-h-[32px]"
                              >
                                <input
                                  type="radio"
                                  name={q.id}
                                  checked={val === opt}
                                  onChange={() =>
                                    setPreviewAnswers((p) => ({ ...p, [q.id]: opt }))
                                  }
                                  className="w-4 h-4 accent-[#7248b9] cursor-pointer"
                                />
                                <span>{opt}</span>
                              </label>
                            ))}
                          </div>
                        )}

                        {q.type === 'checkboxes' && (
                          <div className="space-y-2">
                            {(q.options || []).map((opt, optIdx) => {
                              const checked = Array.isArray(val) && val.includes(opt);
                              return (
                                <label
                                  key={`${q.id}_opt_${optIdx}`}
                                  className="flex items-center gap-2.5 text-sm cursor-pointer min-h-[32px]"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleCheckboxAnswer(q.id, opt)}
                                    className="w-4 h-4 accent-[#7248b9] cursor-pointer"
                                  />
                                  <span>{opt}</span>
                                </label>
                              );
                            })}
                          </div>
                        )}

                        {q.type === 'dropdown' && (
                          <MinimalSelect
                            ariaLabel={q.title || 'Escolher opção'}
                            value={typeof val === 'string' ? val : ''}
                            onChange={(nextVal) =>
                              setPreviewAnswers((p) => ({ ...p, [q.id]: nextVal }))
                            }
                            isDarkMode={isDarkMode}
                            placeholder="Escolher..."
                            className="w-full sm:w-64"
                            options={[
                              { value: '', label: 'Escolher...' },
                              ...(q.options || []).map((opt) => ({ value: opt, label: opt })),
                            ]}
                          />
                        )}

                        {q.type === 'scale' && (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-1.5">
                              {Array.from(
                                { length: (q.scaleMax ?? 5) - (q.scaleMin ?? 1) + 1 },
                                (_, i) => String((q.scaleMin ?? 1) + i),
                              ).map((numStr) => {
                                const picked = val === numStr;
                                return (
                                  <button
                                    key={numStr}
                                    type="button"
                                    data-testid={`forms-scale-${q.id}-${numStr}`}
                                    onClick={() =>
                                      setPreviewAnswers((p) => ({ ...p, [q.id]: numStr }))
                                    }
                                    className={`flex-1 min-h-[42px] rounded-xl border text-sm font-semibold tabular-nums transition-colors cursor-pointer ${
                                      picked
                                        ? 'bg-[#7248b9] border-[#7248b9] text-white'
                                        : `${inputBg} hover:border-[#7248b9]`
                                    }`}
                                  >
                                    {picked ? <Check className="w-4 h-4 mx-auto" /> : numStr}
                                  </button>
                                );
                              })}
                            </div>
                            {(q.scaleMinLabel || q.scaleMaxLabel) && (
                              <div className={`flex justify-between text-[11px] ${mutedText}`}>
                                <span>{q.scaleMinLabel}</span>
                                <span>{q.scaleMaxLabel}</span>
                              </div>
                            )}
                          </div>
                        )}

                        {isMissing && (
                          <p className="text-xs text-red-500">Esta pergunta é obrigatória.</p>
                        )}
                      </div>
                    );
                  })}

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      data-testid="forms-submit-response-btn"
                      className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] rounded-xl text-sm font-medium bg-[#7248b9] hover:bg-[#5e37a3] text-white shadow-xs transition-colors cursor-pointer"
                    >
                      <Send className="w-4 h-4" aria-hidden="true" />
                      Enviar resposta
                    </button>
                  </div>
                </>
              )}
            </form>
          )}
        </main>
      </div>
    </div>
  );
}
