import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  User,
  Moon,
  Bell,
  Shield,
  HardDrive,
  LogOut,
  X,
  ChevronRight,
  ToggleLeft,
  ToggleRight,
  Monitor,
  Mail,
  Calendar,
  Palette,
  CheckSquare,
  Video,
  Volume2,
  BellOff,
  Lock,
  Trash2,
  KeyRound,
  Check,
  ExternalLink,
  EyeOff,
  FileText,
  Download,
  RotateCcw,
  Globe,
  Cpu,
  RefreshCw,
  Wifi,
  WifiOff,
  Cloud,
  Server,
  CheckCircle2,
  AlertCircle,
  Copy,
  Upload,
  Eye,
  Plus,
} from 'lucide-react';
import MinimalSelect from '../MinimalSelect';
import {
  AppOpenPayload,
  AuroraSettings,
  bridge,
  CloudUserProfile,
  DashboardData,
  DriveItem,
} from '../../utils/GASBridge';
import {
  WORKSPACE_SETTINGS_KEY,
  parseUserSettings,
  computeWorkspaceStorageStats,
  clearTransientWorkspaceCache,
  exportSettingsJson,
  resetUserSettings,
  type WorkspaceUserSettings,
  type WorkspaceNotificationSettings,
  type WorkspacePrivacySettings,
  type WorkspaceLanguage,
  type WorkspaceTimezone,
  type WorkspaceDensity,
} from '../../utils/settingsLogic';
import {
  loadAIConfig,
  saveAIConfig,
  validateLocalEndpoint,
  LOCAL_AI_PRESETS,
  BYOK_GEMINI_MODELS,
  DEFAULT_BYOK_GEMINI_MODEL,
  type LocalAIConfig,
  type LocalAIEngine,
} from '../../utils/aiConfig';
import { testByokGeminiKey, testLocalAIConnection } from '../../utils/gemini';
import {
  clearByokGeminiKey,
  clearByokGoogleOAuthConfig,
  loadByokGeminiKey,
  loadByokGoogleOAuthConfig,
  maskApiKey,
  parseGoogleOAuthCredentialsJson,
  saveByokGeminiKey,
  saveByokGoogleOAuthConfig,
  validateGeminiApiKey,
  type ByokGoogleOAuthConfig,
} from '../../utils/byokConfig';
import { PWAInstallButton } from '../PWAStatusBar';
import { useOnlineStatus } from '../../hooks/usePWAInstall';
import { isPhotoUrl, makeInitialsAvatar, resolvePreferredAvatar } from '../../utils/avatars';
import type { ConnectedAccountRecord } from '../../utils/accountsStore';

interface SettingsAppProps {
  onClose: () => void;
  data: DashboardData;
  toggleTheme?: () => void;
  isDarkMode?: boolean;
  showToast?: (msg: string) => void;
  onUpdateTheme?: (settings: Partial<AuroraSettings>) => void;
  onUpdateNickname?: (nickname: string) => void;
  onOpenApp?: (type: string, fileData?: AppOpenPayload) => void;
  showAurora?: boolean;
  onToggleAurora?: () => void;
  cloudUser?: CloudUserProfile | null;
  hasWorkspaceToken?: boolean;
  authBusy?: boolean;
  onSignInGoogle?: () => void;
  onSignOutGoogle?: () => void;
  onSyncGoogleWorkspace?: () => void;
  connectedAccounts?: ConnectedAccountRecord[];
  onAddGoogleAccount?: (loginHint?: string) => void | Promise<void>;
  onRemoveGoogleAccount?: (accountId: string) => void | Promise<void>;
}

export default function SettingsApp({
  onClose,
  data,
  toggleTheme,
  isDarkMode = false,
  showToast,
  onUpdateTheme,
  onUpdateNickname,
  onOpenApp,
  showAurora = true,
  onToggleAurora,
  cloudUser = null,
  hasWorkspaceToken = false,
  authBusy = false,
  onSignInGoogle,
  onSignOutGoogle,
  onSyncGoogleWorkspace,
  connectedAccounts = [],
  onAddGoogleAccount,
  onRemoveGoogleAccount,
}: SettingsAppProps) {
  const [activeTab, setActiveTab] = useState<'profile' | 'appearance' | 'notifications' | 'storage' | 'privacy' | 'ai-offline'>('profile');
  const isOnline = useOnlineStatus();
  const [aiConfig, setAiConfig] = useState<LocalAIConfig>(() => loadAIConfig());
  const [aiEndpointError, setAiEndpointError] = useState<string>('');
  const [aiTestBusy, setAiTestBusy] = useState<boolean>(false);
  const [aiTestResult, setAiTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  // BYOK (Chave Própria do Cliente: Google OAuth + Gemini AI Studio)
  const [byokOAuth, setByokOAuth] = useState<ByokGoogleOAuthConfig>(() => loadByokGoogleOAuthConfig());
  const [byokOAuthInput, setByokOAuthInput] = useState<string>(() => loadByokGoogleOAuthConfig().clientId || '');
  const [byokOAuthError, setByokOAuthError] = useState<string>('');
  const [byokOAuthWarnings, setByokOAuthWarnings] = useState<string[]>([]);
  const [byokOAuthDragOver, setByokOAuthDragOver] = useState<boolean>(false);
  const [showByokGuide, setShowByokGuide] = useState<boolean>(() => !loadByokGoogleOAuthConfig().enabled);
  const oauthFileInputRef = useRef<HTMLInputElement | null>(null);

  const initialByokGemini = useMemo(() => loadByokGeminiKey(), []);
  const [byokGeminiKeyInput, setByokGeminiKeyInput] = useState<string>('');
  const [savedByokGeminiMask, setSavedByokGeminiMask] = useState<string>(() =>
    initialByokGemini.key ? maskApiKey(initialByokGemini.key) : '',
  );
  const [showByokGeminiKey, setShowByokGeminiKey] = useState<boolean>(false);
  const [byokGeminiKeyError, setByokGeminiKeyError] = useState<string>('');
  const [byokTestBusy, setByokTestBusy] = useState<boolean>(false);
  const [byokTestResult, setByokTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';

  const [settings, setSettings] = useState<WorkspaceUserSettings>(() => {
    const base = parseUserSettings(localStorage.getItem(WORKSPACE_SETTINGS_KEY));
    if (data?.user?.name && (base.displayName === 'Usuário' || !base.displayName)) {
      base.displayName = data.user.name;
    }
    return base;
  });

  const [nicknameInput, setNicknameInput] = useState<string>(
    () => localStorage.getItem('workspace_nickname') || ''
  );
  const [editingDisplayName, setEditingDisplayName] = useState(false);
  const [displayNameDraft, setDisplayNameDraft] = useState(settings.displayName);

  // Interactive Modals
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [showClearCacheConfirm, setShowClearCacheConfirm] = useState(false);
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [mfaEnabled, setMfaEnabled] = useState<boolean>(false);
  const [liveDriveFiles, setLiveDriveFiles] = useState<DriveItem[]>(data?.files || []);
  const [driveQuota, setDriveQuota] = useState<{
    limitBytes: number;
    usageBytes: number;
    usageInDriveBytes: number;
    usageInDriveTrashBytes: number;
  } | null>(null);
  const [browserNotifPermission, setBrowserNotifPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );

  const toast = (msg: string) => {
    if (showToast) showToast(msg);
  };

  const handleCopyOrigin = async () => {
    try {
      await navigator.clipboard.writeText(currentOrigin);
      toast(`Origem copiada: ${currentOrigin}`);
    } catch {
      toast(`Copie manualmente: ${currentOrigin}`);
    }
  };

  const applyParsedOAuthCredential = (rawText: string, autoSave = false) => {
    const parsed = parseGoogleOAuthCredentialsJson(rawText, currentOrigin);
    if (!parsed.valid || !parsed.clientId) {
      setByokOAuthError(parsed.error || 'Credencial OAuth do Google inválida.');
      setByokOAuthWarnings([]);
      return;
    }
    setByokOAuthError('');
    setByokOAuthWarnings(parsed.warnings);
    setByokOAuthInput(parsed.clientId);
    if (autoSave) {
      const saved = saveByokGoogleOAuthConfig({
        enabled: true,
        clientId: parsed.clientId,
        projectId: parsed.projectId,
        credentialType: parsed.credentialType || 'manual',
        javascriptOrigins: parsed.javascriptOrigins,
      });
      setByokOAuth(saved);
      setShowByokGuide(false);
      toast('Sua chave própria do Google foi ativada neste navegador.');
    }
  };

  const handleImportOAuthJsonFile = async (file: File | null | undefined) => {
    if (!file) return;
    if (file.size > 64 * 1024) {
      setByokOAuthError('O arquivo JSON é muito grande (limite de 64 KB). Selecione o client_secret_*.json do Google Cloud.');
      return;
    }
    try {
      const text = await file.text();
      applyParsedOAuthCredential(text, true);
    } catch {
      setByokOAuthError('Não foi possível ler o arquivo selecionado.');
    } finally {
      if (oauthFileInputRef.current) oauthFileInputRef.current.value = '';
    }
  };

  const handleSaveByokOAuth = (e?: React.FormEvent) => {
    e?.preventDefault();
    applyParsedOAuthCredential(byokOAuthInput, true);
  };

  const handleClearByokOAuth = () => {
    clearByokGoogleOAuthConfig();
    setByokOAuth({ enabled: false, clientId: '', credentialType: 'manual' });
    setByokOAuthInput('');
    setByokOAuthError('');
    setByokOAuthWarnings([]);
    setShowByokGuide(true);
    toast('Chave própria do Google removida. Login voltou ao modo padrão.');
  };

  const handleSaveAIConfig = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (aiConfig.mode === 'byok') {
      const persistOnDevice = aiConfig.byokPersistKey !== false;
      const typedKey = byokGeminiKeyInput.trim();
      const existingKey = loadByokGeminiKey().key;
      const keyToStore = typedKey || existingKey;
      if (!keyToStore) {
        setByokGeminiKeyError('Cole sua chave do Google AI Studio (começa com AIza) para ativar este modo.');
        setByokTestResult(null);
        return;
      }
      const check = validateGeminiApiKey(keyToStore);
      if (!check.valid) {
        setByokGeminiKeyError(check.error || 'Chave Gemini inválida.');
        setByokTestResult(null);
        return;
      }
      saveByokGeminiKey(check.normalized, persistOnDevice);
      setSavedByokGeminiMask(maskApiKey(check.normalized));
      setByokGeminiKeyInput('');
      setByokGeminiKeyError('');
      setAiEndpointError('');
      const saved = saveAIConfig({
        ...aiConfig,
        mode: 'byok',
        byokModel: aiConfig.byokModel || DEFAULT_BYOK_GEMINI_MODEL,
        byokPersistKey: persistOnDevice,
      });
      setAiConfig(saved);
      toast(
        persistOnDevice
          ? `Sua chave Gemini foi salva neste dispositivo (${saved.byokModel}).`
          : `Sua chave Gemini foi ativada apenas para esta aba (${saved.byokModel}).`,
      );
      return;
    }
    if (aiConfig.mode === 'local') {
      const check = validateLocalEndpoint(aiConfig.endpoint);
      if (!check.valid) {
        setAiEndpointError(check.error || 'Endereço de IA local inválido.');
        setAiTestResult(null);
        return;
      }
      if (!aiConfig.model.trim()) {
        setAiEndpointError('Informe o nome do modelo local (ex: llama3.2).');
        return;
      }
      setAiEndpointError('');
      const saved = saveAIConfig({ ...aiConfig, endpoint: check.normalized, model: aiConfig.model.trim() });
      setAiConfig(saved);
      toast(`IA local configurada (${saved.model} em ${saved.endpoint})`);
      return;
    }
    setAiEndpointError('');
    setAiTestResult(null);
    const saved = saveAIConfig({ ...aiConfig, mode: 'cloud' });
    setAiConfig(saved);
    toast('Modo de IA ajustado para Nuvem (Servidor)');
  };

  const handleTestByokGemini = async () => {
    const candidateKey = byokGeminiKeyInput.trim() || loadByokGeminiKey().key;
    const check = validateGeminiApiKey(candidateKey);
    if (!check.valid) {
      setByokGeminiKeyError(check.error || 'Cole sua chave Gemini antes de testar.');
      setByokTestResult(null);
      return;
    }
    setByokGeminiKeyError('');
    setByokTestBusy(true);
    setByokTestResult(null);
    try {
      const result = await testByokGeminiKey(check.normalized, aiConfig.byokModel || DEFAULT_BYOK_GEMINI_MODEL);
      setByokTestResult(result);
    } finally {
      setByokTestBusy(false);
    }
  };

  const handleClearByokGeminiKey = () => {
    clearByokGeminiKey();
    setByokGeminiKeyInput('');
    setSavedByokGeminiMask('');
    setByokGeminiKeyError('');
    setByokTestResult(null);
    toast('Sua chave Gemini foi removida deste navegador.');
  };

  const handleTestLocalAI = async () => {
    const check = validateLocalEndpoint(aiConfig.endpoint);
    if (!check.valid) {
      setAiEndpointError(check.error || 'Endereço de IA local inválido.');
      setAiTestResult(null);
      return;
    }
    setAiEndpointError('');
    setAiTestBusy(true);
    setAiTestResult(null);
    try {
      const result = await testLocalAIConnection({ ...aiConfig, endpoint: check.normalized });
      setAiTestResult(result);
    } finally {
      setAiTestBusy(false);
    }
  };

  const didMountSettingsRef = useRef(false);

  useEffect(() => {
    if (!didMountSettingsRef.current) {
      didMountSettingsRef.current = true;
      return;
    }
    localStorage.setItem(WORKSPACE_SETTINGS_KEY, JSON.stringify(settings));
    bridge.persistCloudPreference(WORKSPACE_SETTINGS_KEY, settings);
  }, [settings]);

  useEffect(() => {
    bridge.getSecurityState().then((sec) => {
      setMfaEnabled(Boolean(sec?.mfaEnabled));
    }).catch(() => {});
    bridge.getAllDriveItems().then((items) => {
      if (Array.isArray(items)) setLiveDriveFiles(items);
    }).catch(() => {});
    bridge.getDriveStorageQuota().then((quota) => {
      if (quota && quota.limitBytes > 0) {
        setDriveQuota(quota);
      }
    }).catch(() => {});
  }, [hasWorkspaceToken]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showPasswordModal) {
        setShowPasswordModal(false);
        return;
      }
      if (showAccountModal) {
        setShowAccountModal(false);
        return;
      }
      if (showPlanModal) {
        setShowPlanModal(false);
        return;
      }
      if (showClearCacheConfirm) {
        setShowClearCacheConfirm(false);
        return;
      }
      if (showSignOutConfirm) {
        setShowSignOutConfirm(false);
        return;
      }
      if (editingDisplayName) {
        setDisplayNameDraft(settings.displayName);
        setEditingDisplayName(false);
        return;
      }
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    showPasswordModal,
    showAccountModal,
    showPlanModal,
    showClearCacheConfirm,
    showSignOutConfirm,
    editingDisplayName,
    settings.displayName,
    onClose,
  ]);

  const storageStats = useMemo(() => {
    if (driveQuota && driveQuota.limitBytes > 0) {
      const toGb = (bytes: number) => Number((bytes / (1024 * 1024 * 1024)).toFixed(2));
      const planGb = Math.max(1, Math.round(driveQuota.limitBytes / (1024 * 1024 * 1024)));
      const totalUsedGb = toGb(driveQuota.usageBytes);
      const driveGb = toGb(driveQuota.usageInDriveBytes);
      const trashGb = toGb(driveQuota.usageInDriveTrashBytes);
      const otherGb = Math.max(0, Number((totalUsedGb - driveGb - trashGb).toFixed(2)));
      const percentUsed = Math.min(100, Math.round((driveQuota.usageBytes / driveQuota.limitBytes) * 100));
      return {
        planGb,
        totalUsedGb,
        percentUsed,
        isLiveQuota: true,
        categories: [
          { id: 'drive' as const, label: 'Google Drive (arquivos ativos)', usedGb: driveGb, color: '#1A73E8' },
          { id: 'gmail' as const, label: 'Gmail, Fotos e outros serviços', usedGb: otherGb, color: '#EA4335' },
          { id: 'media' as const, label: 'Lixeira do Drive', usedGb: trashGb, color: '#FBBC04' },
        ],
      };
    }
    const local = computeWorkspaceStorageStats(
      liveDriveFiles,
      (data?.emails || []).length,
      settings.storagePlanGb
    );
    return { ...local, isLiveQuota: false };
  }, [driveQuota, liveDriveFiles, data?.emails, settings.storagePlanGb]);

  const handleToggleTheme = () => {
    if (toggleTheme) {
      toggleTheme();
      const newMode = !isDarkMode;
      toast(newMode ? 'Modo escuro ativado' : 'Modo claro ativado');
    }
  };

  const requestBrowserNotifications = async (sendTest = false) => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setBrowserNotifPermission('unsupported');
      toast('Este navegador não suporta notificações nativas.');
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      setBrowserNotifPermission(permission);
      if (permission === 'granted') {
        if (sendTest) {
          new Notification('Workspace OS', {
            body: 'Notificações do navegador ativadas com sucesso.',
          });
        }
        toast('Notificações do navegador autorizadas.');
      } else if (permission === 'denied') {
        toast('Permissão de notificação bloqueada no navegador.');
      }
    } catch {
      toast('Não foi possível solicitar permissão de notificação.');
    }
  };

  const toggleNotificationKey = async (key: keyof WorkspaceNotificationSettings, label: string) => {
    const nextVal = !settings.notifications[key];
    setSettings((prev) => ({
      ...prev,
      notifications: { ...prev.notifications, [key]: nextVal },
    }));
    if (
      nextVal &&
      key !== 'doNotDisturb' &&
      key !== 'soundEffects' &&
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'default'
    ) {
      await requestBrowserNotifications(false);
    }
    toast(`${label} ${nextVal ? 'ativado' : 'desativado'}`);
  };

  const togglePrivacyKey = (key: keyof WorkspacePrivacySettings, label: string) => {
    const nextVal = !settings.privacy[key];
    setSettings((prev) => ({
      ...prev,
      privacy: { ...prev.privacy, [key]: nextVal },
    }));
    toast(`${label} ${nextVal ? 'ativado' : 'desativado'}`);
  };

  const handleSaveNickname = () => {
    const trimmed = nicknameInput.trim();
    localStorage.setItem('workspace_nickname', trimmed);
    bridge.persistCloudPreference('workspace_nickname', trimmed);
    onUpdateNickname?.(trimmed);
    toast(trimmed ? `Apelido "${trimmed}" salvo` : 'Apelido removido');
  };

  const handleSaveDisplayName = () => {
    const trimmed = displayNameDraft.trim();
    if (!trimmed) return;
    setSettings((prev) => ({ ...prev, displayName: trimmed }));
    setEditingDisplayName(false);
    toast(`Nome de exibição atualizado para "${trimmed}"`);
  };

  const handleClearCache = () => {
    const removed = clearTransientWorkspaceCache(localStorage);
    setShowClearCacheConfirm(false);
    toast(`${removed} itens de cache local removidos`);
  };

  const handleExportSettings = () => {
    const json = exportSettingsJson(settings);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `workspace-configuracoes-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast('Configurações exportadas em JSON.');
  };

  const handleResetDefaults = () => {
    const fresh = resetUserSettings(data?.user?.name || settings.displayName);
    setSettings(fresh);
    toast('Preferências restauradas para o padrão.');
  };

  const changeAurora = (colors: string[], name: string) => {
    if (onUpdateTheme) {
      onUpdateTheme({ colorStops: colors, speed: 0.5 });
      toast(`Tema ${name} aplicado`);
    }
  };

  const cardSurface = isDarkMode
    ? 'bg-[#1B1C22] border-white/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.28)]'
    : 'bg-white border-black/[0.06] shadow-[0_1px_3px_rgba(15,23,42,0.04)]';
  const rowDivider = isDarkMode ? 'border-white/[0.08]' : 'border-black/[0.06]';
  const mutedText = isDarkMode ? 'text-white/55' : 'text-[#6E6E73]';

  const tabs: Array<{ id: typeof activeTab; label: string; icon: React.ComponentType<{ size?: number; className?: string }> }> = [
    { id: 'profile', label: 'Perfil', icon: User },
    { id: 'appearance', label: 'Aparência', icon: Moon },
    { id: 'notifications', label: 'Notificações', icon: Bell },
    { id: 'storage', label: 'Armazenamento', icon: HardDrive },
    { id: 'privacy', label: 'Privacidade', icon: Shield },
    { id: 'ai-offline', label: 'Chaves, IA e Offline', icon: Cpu },
  ];

  const notificationRows: Array<{
    key: keyof WorkspaceNotificationSettings;
    label: string;
    desc: string;
    icon: React.ComponentType<{ size?: number; className?: string }>;
  }> = [
    { key: 'emailPriority', label: 'E-mails prioritários', desc: 'Alertar na chegada de mensagens importantes no Gmail', icon: Mail },
    { key: 'calendarInvites', label: 'Convites e lembretes da Agenda', desc: 'Notificar 10 minutos antes de reuniões', icon: Calendar },
    { key: 'tasksReminders', label: 'Prazos do Google Tarefas', desc: 'Avisos de tarefas vencendo hoje', icon: CheckSquare },
    { key: 'meetCalls', label: 'Chamadas recebidas do Meet', desc: 'Toque visual ao receber convite para sala', icon: Video },
    { key: 'soundEffects', label: 'Feedback sonoro da interface', desc: 'Sons sutis para envio, conclusão e alertas', icon: Volume2 },
    { key: 'doNotDisturb', label: 'Modo Não Perturbe', desc: 'Silenciar pop-ups temporariamente durante foco', icon: BellOff },
  ];

  return (
    <div
      className={`relative flex flex-col md:flex-row h-full overflow-hidden transition-colors duration-300 font-sans ${
        isDarkMode ? 'bg-[#121318] text-[#F5F5F7]' : 'bg-[#F5F5F7] text-[#1D1D1F]'
      }`}
    >
      {/* Desktop/Tablet Sidebar */}
      <aside
        className={`hidden md:flex w-56 lg:w-64 border-r shrink-0 flex-col ${
          isDarkMode ? 'border-white/[0.08] bg-[#17181E]' : 'border-black/[0.07] bg-[#ECEEF2]/75'
        }`}
      >
        <div className={`h-16 flex items-center px-6 border-b ${isDarkMode ? 'border-white/[0.08]' : 'border-black/[0.06]'} shrink-0`}>
          <span className="text-lg font-semibold tracking-[-0.02em]">Configurações</span>
        </div>

        <nav className="p-3 space-y-1">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-[13px] font-medium transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? isDarkMode
                    ? 'bg-[#0A84FF]/20 text-[#64B5FF]'
                    : 'bg-[#0071E3]/10 text-[#0071E3]'
                  : isDarkMode
                  ? 'text-white/70 hover:bg-white/[0.06] hover:text-white'
                  : 'text-[#515154] hover:bg-black/[0.045] hover:text-[#1D1D1F]'
              }`}
            >
              <tab.icon size={17} />
              <span>{tab.label}</span>
            </button>
          ))}
        </nav>

        <div className={`mt-auto p-3 border-t ${isDarkMode ? 'border-white/[0.08]' : 'border-black/[0.06]'}`}>
          <button
            type="button"
            onClick={() => setShowSignOutConfirm(true)}
            className="w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-[13px] font-medium text-[#FF3B30] hover:bg-[#FF3B30]/10 transition-colors"
          >
            <LogOut size={17} />
            <span>Sair da conta</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden">
        <header
          className={`min-h-[56px] md:h-16 flex items-center justify-between gap-2 px-4 sm:px-6 md:px-8 border-b shrink-0 ${
            isDarkMode ? 'border-white/[0.08] bg-[#121318]/90' : 'border-black/[0.06] bg-[#F5F5F7]/90'
          }`}
        >
          <div className="min-w-0">
            <span className="md:hidden text-[11px] font-medium opacity-60 block leading-tight">Configurações</span>
            <h2 className="text-base sm:text-lg font-semibold tracking-[-0.02em] truncate">
              {tabs.find((t) => t.id === activeTab)?.label}
            </h2>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowSignOutConfirm(true)}
              aria-label="Sair da conta"
              className="md:hidden px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-500 hover:bg-red-500/10 flex items-center gap-1"
            >
              <LogOut size={14} />
              <span>Sair</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar Configurações"
              className={`p-2 rounded-full transition-colors ${
                isDarkMode ? 'hover:bg-white/10 text-white/70' : 'hover:bg-gray-100 text-gray-500'
              }`}
            >
              <X size={20} />
            </button>
          </div>
        </header>

        {/* Mobile Horizontal Tabs */}
        <nav
          aria-label="Categorias de configurações"
          className={`md:hidden flex items-center gap-1.5 px-3 py-2 border-b overflow-x-auto shrink-0 ${
            isDarkMode ? 'border-white/10 bg-white/[0.02]' : 'border-gray-100 bg-gray-50/60'
          }`}
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-current={activeTab === tab.id ? 'page' : undefined}
              onClick={(e) => {
                setActiveTab(tab.id);
                e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                activeTab === tab.id
                  ? isDarkMode
                    ? 'bg-[#8AB4F8]/20 text-[#8AB4F8]'
                    : 'bg-[#E8F0FE] text-[#174EA6]'
                  : isDarkMode
                  ? 'text-white/75 hover:bg-white/5'
                  : 'text-gray-600 hover:bg-gray-200/60'
              }`}
            >
              <tab.icon size={14} />
              <span>{tab.label}</span>
            </button>
          ))}
        </nav>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8">
          <div className="max-w-2xl mx-auto space-y-5 sm:space-y-6">
            {/* TAB 1: PERFIL */}
            {activeTab === 'profile' && (
              <>
                <div className={`flex flex-col sm:flex-row items-start sm:items-center gap-6 p-6 rounded-2xl border ${cardSurface}`}>
                  <img
                    src={resolvePreferredAvatar(
                      [cloudUser?.avatar, data?.user?.avatar],
                      settings.displayName || data?.user?.name || 'Usuário',
                    )}
                    alt={settings.displayName}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = makeInitialsAvatar(
                        settings.displayName || data?.user?.name || 'Usuário',
                      );
                    }}
                    className={`w-20 h-20 rounded-full object-cover border-2 shrink-0 ${
                      isDarkMode ? 'border-white/15' : 'border-gray-200'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-xl font-medium truncate">{settings.displayName}</h3>
                    <p className={`${mutedText} text-sm mb-4 truncate`}>{data?.user?.email}</p>
                    <button
                      type="button"
                      onClick={() => setShowAccountModal(true)}
                      className="px-4 py-2 bg-[#1A73E8] hover:bg-[#1557B0] text-white rounded-lg text-xs font-semibold transition-colors"
                    >
                      Gerenciar sua Conta Google
                    </button>
                  </div>
                </div>

                <div className={`rounded-2xl border p-5 space-y-3 ${cardSurface}`}>
                  <div>
                    <h4 className="text-sm font-semibold">Apelido na tela inicial</h4>
                    <p className={`text-xs ${mutedText} mt-0.5`}>
                      Exibido no cumprimento da Home. Deixe em branco para usar seu primeiro nome.
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-3">
                    <input
                      type="text"
                      aria-label="Apelido"
                      value={nicknameInput}
                      onChange={(e) => setNicknameInput(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleSaveNickname()}
                      placeholder={settings.displayName.split(' ')[0] || 'Seu apelido'}
                      maxLength={30}
                      className={`flex-1 min-w-0 px-4 py-2 rounded-lg border text-sm outline-none transition-colors ${
                        isDarkMode
                          ? 'bg-white/5 border-white/15 text-white placeholder:text-white/35 focus:border-[#8AB4F8]'
                          : 'bg-gray-50 border-gray-200 text-[#202124] placeholder:text-gray-400 focus:border-[#1A73E8]'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={handleSaveNickname}
                      className="px-5 py-2 bg-[#1A73E8] hover:bg-[#1557B0] text-white rounded-lg text-sm font-medium transition-colors shrink-0"
                    >
                      Salvar
                    </button>
                  </div>
                </div>

                <div className={`rounded-2xl border overflow-hidden ${cardSurface}`}>
                  <div className={`px-5 py-3 border-b ${rowDivider} text-xs font-semibold ${mutedText}`}>
                    Informações pessoais e credenciais
                  </div>

                  {editingDisplayName ? (
                    <div className={`p-4 border-b ${rowDivider} flex flex-wrap sm:flex-nowrap items-center gap-2`}>
                      <input
                        type="text"
                        aria-label="Novo nome de exibição"
                        value={displayNameDraft}
                        onChange={(e) => setDisplayNameDraft(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleSaveDisplayName()}
                        className="flex-1 min-w-[160px] px-3 py-1.5 rounded-lg border border-current/20 bg-transparent text-sm outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleSaveDisplayName}
                        className="px-3 py-1.5 rounded-lg bg-[#1A73E8] text-white text-xs font-semibold shrink-0"
                      >
                        Aplicar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDisplayNameDraft(settings.displayName);
                          setEditingDisplayName(false);
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs hover:bg-black/10 shrink-0"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setDisplayNameDraft(settings.displayName);
                        setEditingDisplayName(true);
                      }}
                      className={`w-full text-left p-4 flex items-center justify-between gap-2 border-b ${rowDivider} ${
                        isDarkMode ? 'hover:bg-white/5' : 'hover:bg-gray-50'
                      } transition-colors`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium">Nome de exibição</div>
                        <div className={`text-xs truncate ${mutedText}`}>{settings.displayName}</div>
                      </div>
                      <ChevronRight size={18} className={`${mutedText} shrink-0`} />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowPasswordModal(true)}
                    className={`w-full text-left p-4 flex items-center justify-between gap-2 ${
                      isDarkMode ? 'hover:bg-white/5' : 'hover:bg-gray-50'
                    } transition-colors`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium">Senha e login da Conta Google</div>
                      <div className={`text-xs ${mutedText}`}>
                        Gerenciada diretamente em myaccount.google.com/security
                      </div>
                    </div>
                    <ChevronRight size={18} className={`${mutedText} shrink-0`} />
                  </button>
                </div>

                {/* Idioma e Fuso Horário */}
                <div className={`rounded-2xl border overflow-hidden ${cardSurface}`}>
                  <div className={`px-5 py-3 border-b ${rowDivider} text-xs font-semibold ${mutedText} flex items-center gap-1.5`}>
                    <Globe size={13} /> Idioma e região
                  </div>
                  <div className={`p-4 flex flex-wrap items-center justify-between gap-3 border-b ${rowDivider}`}>
                    <div>
                      <div className="text-sm font-medium">Idioma do Workspace</div>
                      <div className={`text-xs ${mutedText}`}>Define menus, datas e formatação</div>
                    </div>
                    <MinimalSelect
                      ariaLabel="Idioma do Workspace"
                      value={settings.language}
                      onChange={(val) => {
                        const language = val as WorkspaceLanguage;
                        setSettings((prev) => ({ ...prev, language }));
                        toast(`Idioma atualizado para ${language}`);
                      }}
                      isDarkMode={isDarkMode}
                      compact
                      alignRight
                      className="min-w-[175px]"
                      options={[
                        { value: 'pt-BR', label: 'Português (Brasil)' },
                        { value: 'en-US', label: 'English (US)' },
                        { value: 'es-ES', label: 'Español' },
                      ]}
                    />
                  </div>
                  <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium">Fuso horário principal</div>
                      <div className={`text-xs ${mutedText}`}>Sincronizado com Agenda e Tarefas</div>
                    </div>
                    <MinimalSelect
                      ariaLabel="Fuso horário principal"
                      value={settings.timezone}
                      onChange={(val) => {
                        const timezone = val as WorkspaceTimezone;
                        setSettings((prev) => ({ ...prev, timezone }));
                        toast(`Fuso horário ajustado para ${timezone}`);
                      }}
                      isDarkMode={isDarkMode}
                      compact
                      alignRight
                      className="min-w-[175px]"
                      options={[
                        { value: 'America/Sao_Paulo', label: 'Brasília (GMT-3)' },
                        { value: 'America/New_York', label: 'Nova York (GMT-5)' },
                        { value: 'Europe/Lisbon', label: 'Lisboa (GMT+0)' },
                        { value: 'UTC', label: 'UTC (GMT+0)' },
                      ]}
                    />
                  </div>
                </div>
              </>
            )}

            {/* TAB 2: APARÊNCIA */}
            {activeTab === 'appearance' && (
              <div className="space-y-5">
                <div className={`rounded-2xl border p-5 flex items-center justify-between ${cardSurface}`}>
                  <div className="flex items-center gap-4">
                    <div className={`p-3 rounded-xl ${isDarkMode ? 'bg-white/10' : 'bg-blue-50'}`}>
                      {isDarkMode ? <Moon size={22} /> : <Monitor size={22} className="text-[#1A73E8]" />}
                    </div>
                    <div>
                      <div className="text-sm font-semibold">Modo Escuro</div>
                      <div className={`text-xs ${mutedText}`}>
                        Ajustar aparência para ambientes com pouca luz
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleTheme}
                    aria-label="Alternar modo escuro"
                    className="text-[#1A73E8] transition-transform active:scale-95"
                  >
                    {isDarkMode ? (
                      <ToggleRight size={38} className="fill-blue-500/20" />
                    ) : (
                      <ToggleLeft size={38} className="text-gray-300" />
                    )}
                  </button>
                </div>

                <div className={`rounded-2xl border p-5 flex items-center justify-between ${cardSurface}`}>
                  <div className="flex items-center gap-4">
                    <div className={`p-3 rounded-xl ${isDarkMode ? 'bg-white/10' : 'bg-blue-50'}`}>
                      <Palette size={22} className={isDarkMode ? 'text-white' : 'text-[#1A73E8]'} />
                    </div>
                    <div>
                      <div className="text-sm font-semibold">Gradiente Animado de Fundo (Aurora)</div>
                      <div className={`text-xs ${mutedText}`}>
                        {showAurora ? 'Ativado (ondas de cores animadas)' : 'Desativado (fundo minimalista limpo)'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Alternar gradiente Aurora"
                    onClick={() => {
                      if (onToggleAurora) {
                        onToggleAurora();
                        toast(!showAurora ? 'Gradiente ativado' : 'Fundo limpo sem gradiente ativado');
                      }
                    }}
                    className="text-[#1A73E8] transition-transform active:scale-95"
                  >
                    {showAurora ? (
                      <ToggleRight size={38} className="fill-blue-500/20" />
                    ) : (
                      <ToggleLeft size={38} className="text-gray-300" />
                    )}
                  </button>
                </div>

                <div className={`rounded-2xl border p-5 flex flex-wrap items-center justify-between gap-3 ${cardSurface}`}>
                  <div>
                    <div className="text-sm font-semibold">Densidade da interface</div>
                    <div className={`text-xs ${mutedText}`}>
                      Ajuste o espaçamento de listas e painéis no Workspace
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        { id: 'comfortable', label: 'Confortável' },
                        { id: 'compact', label: 'Compacta' },
                      ] as Array<{ id: WorkspaceDensity; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSettings((prev) => ({ ...prev, density: opt.id }));
                          toast(`Densidade ${opt.label.toLowerCase()} selecionada`);
                        }}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                          settings.density === opt.id
                            ? 'border-[#1A73E8] bg-[#1A73E8]/10 text-[#1A73E8]'
                            : isDarkMode
                            ? 'border-white/15 text-white/70 hover:bg-white/5'
                            : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {showAurora && (
                  <div className="space-y-3 pt-1">
                    <h4 className={`text-xs font-semibold ${mutedText} px-1 flex items-center gap-2`}>
                      <Palette size={14} /> Paleta de cores do gradiente
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      {[
                        { name: 'Google Padrão', colors: ['#4285F4', '#34A853', '#EA4335'], cls: 'from-[#4285F4] via-[#34A853] to-[#EA4335]' },
                        { name: 'Nebulosa', colors: ['#8E24AA', '#D81B60', '#F4511E'], cls: 'from-[#8E24AA] via-[#D81B60] to-[#F4511E]' },
                        { name: 'Oceano', colors: ['#006064', '#00838F', '#0097A7'], cls: 'from-[#006064] via-[#00838F] to-[#0097A7]' },
                      ].map((preset) => (
                        <button
                          key={preset.name}
                          type="button"
                          onClick={() => changeAurora(preset.colors, preset.name)}
                          className="aspect-video rounded-xl border border-current/15 hover:border-[#1A73E8] overflow-hidden relative group text-left"
                        >
                          <div className={`absolute inset-0 bg-gradient-to-br ${preset.cls} opacity-75 group-hover:opacity-100 transition-opacity`} />
                          <span className="absolute bottom-2.5 left-3 text-xs font-semibold text-white drop-shadow">
                            {preset.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: NOTIFICAÇÕES (100% persistente + Web Notifications API) */}
            {activeTab === 'notifications' && (
              <div className="space-y-4">
                <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${cardSurface}`}>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">Notificações nativas do navegador</div>
                    <div className={`text-xs ${mutedText}`}>
                      {browserNotifPermission === 'granted'
                        ? 'Permissão concedida pelo navegador para alertas na área de trabalho.'
                        : browserNotifPermission === 'denied'
                        ? 'Bloqueado nas configurações do navegador. Libere o cadeado na barra de endereços.'
                        : browserNotifPermission === 'unsupported'
                        ? 'Este navegador não disponibiliza a API de notificações.'
                        : 'Autorize o navegador para receber alertas reais de e-mail, agenda e tarefas.'}
                    </div>
                  </div>
                  {browserNotifPermission !== 'unsupported' && (
                    <button
                      type="button"
                      onClick={() => requestBrowserNotifications(true)}
                      className="px-3.5 py-2 rounded-lg bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold shrink-0"
                    >
                      {browserNotifPermission === 'granted' ? 'Testar notificação' : 'Permitir notificações'}
                    </button>
                  )}
                </div>

                <div className={`rounded-2xl border overflow-hidden ${cardSurface}`}>
                  {notificationRows.map((row, idx) => {
                    const active = settings.notifications[row.key];
                    return (
                      <div
                        key={row.key}
                        className={`p-4 flex items-center justify-between gap-4 ${
                          idx < notificationRows.length - 1 ? `border-b ${rowDivider}` : ''
                        }`}
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <row.icon size={19} className={mutedText} />
                          <div className="min-w-0">
                            <div className="text-sm font-medium">{row.label}</div>
                            <div className={`text-xs ${mutedText} truncate`}>{row.desc}</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`Alternar ${row.label}`}
                          onClick={() => toggleNotificationKey(row.key, row.label)}
                          className="text-[#1A73E8] shrink-0"
                        >
                          {active ? (
                            <ToggleRight size={34} className="fill-blue-500/20" />
                          ) : (
                            <ToggleLeft size={34} className="text-gray-400" />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 4: ARMAZENAMENTO */}
            {activeTab === 'storage' && (
              <div className="space-y-5">
                <div className={`p-7 rounded-2xl border text-center ${cardSurface}`}>
                  <div className="w-40 h-40 mx-auto relative flex items-center justify-center mb-5">
                    <svg className="w-full h-full -rotate-90" viewBox="0 0 36 36">
                      <path
                        className={isDarkMode ? 'text-white/10' : 'text-gray-200'}
                        d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3.5"
                      />
                      <path
                        className="text-[#1A73E8]"
                        strokeDasharray={`${storageStats.percentUsed}, 100`}
                        d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3.5"
                        strokeLinecap="round"
                      />
                    </svg>
                    <div className="absolute flex flex-col items-center">
                      <span className="text-2xl font-bold tabular-nums">{storageStats.percentUsed}%</span>
                      <span className={`text-xs ${mutedText}`}>usado</span>
                    </div>
                  </div>
                  <h3 className="text-base font-semibold">Armazenamento do Google Workspace</h3>
                  <p className={`${mutedText} text-sm mt-1 tabular-nums`}>
                    {storageStats.totalUsedGb} GB de {storageStats.planGb} GB em uso
                  </p>
                  <p className={`${mutedText} text-[11px] mt-1 mb-5`}>
                    {storageStats.isLiveQuota
                      ? 'Cota oficial lida em tempo real da sua conta Google Drive.'
                      : 'Conecte sua Conta Google para consultar sua cota oficial em tempo real.'}
                  </p>

                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => setShowPlanModal(true)}
                      className="bg-[#1A73E8] hover:bg-[#1557B0] text-white px-5 py-2.5 rounded-lg text-xs font-semibold transition-colors"
                    >
                      Gerenciar armazenamento no Google One
                    </button>
                    {onOpenApp && (
                      <button
                        type="button"
                        onClick={() => onOpenApp('drive')}
                        className="px-4 py-2.5 rounded-lg border border-current/15 text-xs font-medium hover:bg-black/5 inline-flex items-center gap-1.5"
                      >
                        <ExternalLink size={14} /> Limpar no Google Drive
                      </button>
                    )}
                  </div>
                </div>

                <div className={`rounded-2xl border p-5 space-y-3 ${cardSurface}`}>
                  <h4 className="text-sm font-semibold">Distribuição por serviço</h4>
                  <div className="space-y-3">
                    {storageStats.categories.map((cat) => {
                      const pct = Math.min(100, Math.round((cat.usedGb / storageStats.planGb) * 100));
                      const barWidth = cat.usedGb <= 0 ? 0 : Math.max(4, pct);
                      return (
                        <div key={cat.id} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium">{cat.label}</span>
                            <span className={`${mutedText} font-mono tabular-nums`}>{cat.usedGb} GB</span>
                          </div>
                          <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-white/10' : 'bg-gray-100'}`}>
                            <div className="h-full rounded-full transition-all duration-300" style={{ width: `${barWidth}%`, backgroundColor: cat.color }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 5: PRIVACIDADE (100% implementada) */}
            {activeTab === 'privacy' && (
              <div className="space-y-5">
                <div className={`rounded-2xl border overflow-hidden ${cardSurface}`}>
                  <div className={`px-5 py-3 border-b ${rowDivider} text-xs font-semibold ${mutedText}`}>
                    Controles de dados e privacidade do Workspace
                  </div>

                  <div className={`p-4 flex items-center justify-between border-b ${rowDivider}`}>
                    <div className="flex items-center gap-3.5">
                      <Lock size={19} className={mutedText} />
                      <div>
                        <div className="text-sm font-medium">Bloqueio automático por inatividade</div>
                        <div className={`text-xs ${mutedText}`}>Exige validação ao retornar após períodos ociosos</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Alternar bloqueio automático"
                      onClick={() => togglePrivacyKey('sessionLockOnIdle', 'Bloqueio por inatividade')}
                      className="text-[#1A73E8]"
                    >
                      {settings.privacy.sessionLockOnIdle ? (
                        <ToggleRight size={34} className="fill-blue-500/20" />
                      ) : (
                        <ToggleLeft size={34} className="text-gray-400" />
                      )}
                    </button>
                  </div>

                  <div className={`p-4 flex items-center justify-between border-b ${rowDivider}`}>
                    <div className="flex items-center gap-3.5">
                      <FileText size={19} className={mutedText} />
                      <div>
                        <div className="text-sm font-medium">Registrar histórico de auditoria</div>
                        <div className={`text-xs ${mutedText}`}>Mantém logs de acessos e alterações para segurança Zero-Trust</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Alternar logs de auditoria"
                      onClick={() => togglePrivacyKey('activityAuditLog', 'Histórico de auditoria')}
                      className="text-[#1A73E8]"
                    >
                      {settings.privacy.activityAuditLog ? (
                        <ToggleRight size={34} className="fill-blue-500/20" />
                      ) : (
                        <ToggleLeft size={34} className="text-gray-400" />
                      )}
                    </button>
                  </div>

                  <div className={`p-4 flex items-center justify-between border-b ${rowDivider}`}>
                    <div className="flex items-center gap-3.5">
                      <EyeOff size={19} className={mutedText} />
                      <div>
                        <div className="text-sm font-medium">Ocultar prévia de mensagens sensíveis</div>
                        <div className={`text-xs ${mutedText}`}>Exibe apenas o remetente nas notificações da Home</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Ocultar prévia de mensagens"
                      onClick={() => togglePrivacyKey('maskSensitivePreviews', 'Ocultação de prévias')}
                      className="text-[#1A73E8]"
                    >
                      {settings.privacy.maskSensitivePreviews ? (
                        <ToggleRight size={34} className="fill-blue-500/20" />
                      ) : (
                        <ToggleLeft size={34} className="text-gray-400" />
                      )}
                    </button>
                  </div>

                  <div className="p-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium">Retenção do histórico de atividades</div>
                      <div className={`text-xs ${mutedText}`}>Exclusão automática após o período selecionado</div>
                    </div>
                    <MinimalSelect
                      ariaLabel="Período de retenção"
                      value={String(settings.privacy.historyRetentionDays)}
                      onChange={(val) => {
                        const days = Number(val) as 30 | 90 | 365;
                        setSettings((prev) => ({
                          ...prev,
                          privacy: { ...prev.privacy, historyRetentionDays: days },
                        }));
                        toast(`Retenção ajustada para ${days} dias`);
                      }}
                      isDarkMode={isDarkMode}
                      compact
                      alignRight
                      className="min-w-[120px]"
                      options={[
                        { value: '30', label: '30 dias' },
                        { value: '90', label: '90 dias' },
                        { value: '365', label: '365 dias' },
                      ]}
                    />
                  </div>
                </div>

                {/* Links rápidos Segurança & Permissões + Backup & Limpeza */}
                <div className={`rounded-2xl border p-5 space-y-4 ${cardSurface}`}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">Segurança, MFA e Permissões</div>
                      <div className={`text-xs ${mutedText} mt-0.5`}>
                        Autenticação em 2 fatores: {mfaEnabled ? 'Ativada' : 'Disponível na Central de Segurança'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {onOpenApp && (
                        <>
                          <button
                            type="button"
                            onClick={() => onOpenApp('security')}
                            className="px-3 py-1.5 rounded-lg border border-current/15 text-xs font-medium hover:bg-black/5"
                          >
                            Segurança
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenApp('permissions')}
                            className="px-3 py-1.5 rounded-lg border border-current/15 text-xs font-medium hover:bg-black/5"
                          >
                            Permissões
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className={`pt-4 border-t ${rowDivider} flex flex-wrap items-center justify-between gap-3`}>
                    <div className="min-w-0">
                      <div className="text-sm font-medium">Backup e restauração de preferências</div>
                      <div className={`text-xs ${mutedText}`}>
                        Exporte suas configurações em JSON ou restaure os padrões do Workspace
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleExportSettings}
                        className="px-3 py-1.5 rounded-lg border border-current/15 text-xs font-medium hover:bg-black/5 inline-flex items-center gap-1.5"
                      >
                        <Download size={13} /> Exportar JSON
                      </button>
                      <button
                        type="button"
                        onClick={handleResetDefaults}
                        className="px-3 py-1.5 rounded-lg border border-current/15 text-xs font-medium hover:bg-black/5 inline-flex items-center gap-1.5"
                      >
                        <RotateCcw size={13} /> Restaurar padrões
                      </button>
                    </div>
                  </div>

                  <div className={`pt-4 border-t ${rowDivider} flex flex-wrap items-center justify-between gap-3`}>
                    <div className="min-w-0">
                      <div className="text-sm font-medium">Limpar cache de dados locais</div>
                      <div className={`text-xs ${mutedText}`}>
                        Remove rascunhos temporários mantendo suas preferências de conta
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowClearCacheConfirm(true)}
                      className="px-3.5 py-2 rounded-lg border border-red-500/30 text-red-500 hover:bg-red-500/10 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                    >
                      <Trash2 size={14} /> Limpar cache
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 6: IA, CONTA GOOGLE DIRETA E MODO OFFLINE */}
            {activeTab === 'ai-offline' && (
              <div className="space-y-5">
                {/* 1. Conexão Direta Google Workspace Multi-Contas */}
                {(() => {
                  const activeCount = connectedAccounts.filter((acc) => acc.status === 'connected').length;
                  const statusBadgeLabel =
                    activeCount > 1
                      ? `${activeCount} conectadas`
                      : activeCount === 1
                        ? '1 conectada'
                        : cloudUser && hasWorkspaceToken
                          ? '1 conectada'
                          : 'Nenhuma conectada';
                  const hasAnyActive = activeCount > 0 || Boolean(cloudUser && hasWorkspaceToken);

                  return (
                    <div className={`rounded-2xl border p-5 space-y-4 ${cardSurface}`}>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <h3 className="text-sm font-semibold">Contas Google Workspace</h3>
                          <p className={`text-xs ${mutedText} mt-1 leading-relaxed`}>
                            {connectedAccounts.length > 0
                              ? 'Gerencie todas as suas contas pessoais e corporativas conectadas em um único lugar. Os tokens ficam só na memória do navegador.'
                              : 'Conecte suas contas Google (pessoal e corporativas) para sincronizar seus apps em um só lugar.'}
                          </p>
                        </div>
                        <span
                          data-testid="settings-google-accounts-badge"
                          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold shrink-0 ${
                            hasAnyActive
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : isDarkMode
                                ? 'bg-white/10 text-white/75'
                                : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {hasAnyActive && <CheckCircle2 size={13} />}
                          <span>{statusBadgeLabel}</span>
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {['Gmail', 'Drive', 'Agenda', 'Chat', 'Tarefas', 'Docs', 'Planilhas', 'Slides', 'Meet'].map((svc) => (
                          <span
                            key={svc}
                            className={`px-2.5 py-0.5 rounded-full border ${
                              isDarkMode
                                ? 'border-white/10 bg-white/5 text-white/75'
                                : 'border-gray-200 bg-gray-50 text-gray-700'
                            }`}
                          >
                            {svc}
                          </span>
                        ))}
                      </div>

                      {connectedAccounts.length > 0 && (
                        <div className="space-y-2" data-testid="settings-connected-accounts-list">
                          {connectedAccounts.map((acc) => {
                            const isAccConnected = acc.status === 'connected';
                            return (
                              <div
                                key={acc.id}
                                className={`flex flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border ${
                                  isDarkMode
                                    ? 'border-white/10 bg-white/[0.04]'
                                    : 'border-black/10 bg-black/[0.025]'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  {isPhotoUrl(acc.avatar) ? (
                                    <img
                                      src={acc.avatar}
                                      alt={acc.name || acc.email}
                                      referrerPolicy="no-referrer"
                                      onError={(e) => {
                                        e.currentTarget.onerror = null;
                                        e.currentTarget.src = makeInitialsAvatar(acc.name || acc.email || 'G', acc.color || '#1A73E8');
                                      }}
                                      className="w-8 h-8 rounded-full object-cover shrink-0 ring-1 ring-black/10 dark:ring-white/15"
                                    />
                                  ) : (
                                    <span
                                      className="w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-xs font-semibold text-white"
                                      style={{ backgroundColor: acc.color || '#1A73E8' }}
                                      aria-hidden="true"
                                    >
                                      {(acc.name || acc.email || 'G').charAt(0).toUpperCase()}
                                    </span>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <div className="text-xs font-semibold truncate">{acc.name || acc.email}</div>
                                    <div className={`text-[11px] truncate ${mutedText}`}>{acc.email}</div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                                      isAccConnected
                                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                    }`}
                                  >
                                    <span
                                      className={`w-1.5 h-1.5 rounded-full ${isAccConnected ? 'bg-emerald-500' : 'bg-amber-500'}`}
                                      aria-hidden="true"
                                    />
                                    {isAccConnected ? 'Conectada' : 'Reconectar'}
                                  </span>

                                  {!isAccConnected && onAddGoogleAccount && (
                                    <button
                                      type="button"
                                      onClick={() => onAddGoogleAccount(acc.email)}
                                      disabled={authBusy}
                                      className="min-h-[30px] px-3 py-1 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                    >
                                      <RefreshCw size={12} className={authBusy ? 'animate-spin' : ''} />
                                      <span>Reconectar</span>
                                    </button>
                                  )}

                                  {onRemoveGoogleAccount && (
                                    <button
                                      type="button"
                                      onClick={() => onRemoveGoogleAccount(acc.id)}
                                      disabled={authBusy}
                                      aria-label={`Remover ${acc.email}`}
                                      title={`Remover ${acc.email}`}
                                      className={`min-w-[30px] min-h-[30px] p-1.5 rounded-full inline-flex items-center justify-center cursor-pointer transition-colors disabled:opacity-50 ${
                                        isDarkMode
                                          ? 'text-white/55 hover:text-red-400 hover:bg-red-500/10'
                                          : 'text-black/45 hover:text-red-600 hover:bg-red-500/10'
                                      }`}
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

                      <div className={`pt-3 border-t ${rowDivider} flex flex-wrap items-center justify-between gap-2.5`}>
                        {onAddGoogleAccount || onSignInGoogle ? (
                          <button
                            type="button"
                            data-testid="settings-add-google-account"
                            onClick={() => {
                              if (cloudUser && onAddGoogleAccount) {
                                void onAddGoogleAccount();
                              } else if (onSignInGoogle) {
                                onSignInGoogle();
                              } else if (onAddGoogleAccount) {
                                void onAddGoogleAccount();
                              }
                            }}
                            disabled={authBusy}
                            className="min-h-[34px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full border border-[#1A73E8]/35 text-[#1A73E8] dark:text-[#8AB4F8] dark:border-[#8AB4F8]/35 hover:bg-[#1A73E8]/10 text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer"
                          >
                            <Plus size={14} />
                            <span>Adicionar conta Google</span>
                          </button>
                        ) : (
                          <div />
                        )}

                        <div className="flex flex-wrap items-center gap-2">
                          {cloudUser && onSignOutGoogle && (
                            <button
                              type="button"
                              onClick={onSignOutGoogle}
                              disabled={authBusy}
                              className="min-h-[34px] px-3.5 py-1.5 rounded-full border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                            >
                              Sair de todas
                            </button>
                          )}
                          {cloudUser && hasWorkspaceToken && onSyncGoogleWorkspace && (
                            <button
                              type="button"
                              onClick={onSyncGoogleWorkspace}
                              disabled={authBusy}
                              className="min-h-[34px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer"
                            >
                              <RefreshCw size={13} className={authBusy ? 'animate-spin' : ''} />
                              <span>Sincronizar agora</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* 1B. Assistente de Chave Própria do Google (OAuth BYOK, custo zero) */}
                <form
                  onSubmit={handleSaveByokOAuth}
                  noValidate
                  className={`rounded-2xl border p-5 space-y-4 ${cardSurface}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <KeyRound size={16} className="text-[#1A73E8] shrink-0" />
                        <h3 className="text-sm font-semibold">Chave Própria do Google (OAuth BYOK)</h3>
                      </div>
                      <p className={`text-xs ${mutedText} mt-1 leading-relaxed`}>
                        Conecte suas contas Gmail, Agenda, Drive, Chat e Tarefas usando a sua própria credencial do Google Cloud. Seus dados vão direto do navegador para o Google, sem intermediários e sem custo de servidor.
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold shrink-0 ${
                        byokOAuth.enabled && byokOAuth.clientId
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : isDarkMode
                            ? 'bg-white/10 text-white/75'
                            : 'bg-gray-100 text-gray-700'
                      }`}
                    >
                      {byokOAuth.enabled && byokOAuth.clientId ? (
                        <>
                          <CheckCircle2 size={13} /> Chave própria ativa
                        </>
                      ) : (
                        <>Padrão do aplicativo</>
                      )}
                    </span>
                  </div>

                  {/* Passo a passo guiado de 3 minutos */}
                  <div
                    className={`rounded-xl border p-3.5 space-y-2.5 ${
                      isDarkMode ? 'border-white/10 bg-white/[0.02]' : 'border-gray-200 bg-gray-50/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">Passo a passo rápido (faz 1 única vez, ~3 min)</span>
                      <button
                        type="button"
                        onClick={() => setShowByokGuide((v) => !v)}
                        className="text-[11px] font-medium text-[#1A73E8] hover:underline cursor-pointer"
                      >
                        {showByokGuide ? 'Ocultar guia' : 'Ver guia'}
                      </button>
                    </div>

                    {showByokGuide && (
                      <ol className={`space-y-2 text-xs ${mutedText} list-decimal list-inside`}>
                        <li>
                          Abra o{' '}
                          <a
                            href="https://console.cloud.google.com/apis/credentials"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#1A73E8] font-medium hover:underline inline-flex items-center gap-0.5"
                          >
                            Google Cloud Console <ExternalLink size={11} />
                          </a>
                          , crie um projeto gratuito e ative as APIs do Workspace (Gmail, Drive, Calendar, Tasks, Docs, Sheets e Slides).
                        </li>
                        <li className="space-y-1.5">
                          <span>
                            Em Credenciais, clique em Criar credenciais &gt; ID do cliente OAuth &gt; Aplicativo da Web e adicione esta origem em Origens JavaScript autorizadas:
                          </span>
                          <div className="flex flex-wrap items-center gap-2 pl-4 pt-1">
                            <code
                              className={`px-2.5 py-1 rounded-md text-[11px] font-mono border ${
                                isDarkMode
                                  ? 'border-white/15 bg-black/30 text-white/90'
                                  : 'border-gray-300 bg-white text-gray-800'
                              }`}
                            >
                              {currentOrigin}
                            </code>
                            <button
                              type="button"
                              onClick={() => {
                                void handleCopyOrigin();
                              }}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
                                isDarkMode
                                  ? 'border-white/15 hover:bg-white/10 text-white'
                                  : 'border-gray-300 hover:bg-gray-100 text-gray-800'
                              }`}
                            >
                              <Copy size={11} /> Copiar origem
                            </button>
                          </div>
                        </li>
                        <li>
                          Baixe o arquivo JSON (<code className="font-mono text-[11px]">client_secret_*.json</code>) e arraste abaixo, ou cole o Client ID direto no campo.
                        </li>
                      </ol>
                    )}
                  </div>

                  {/* Dropzone para client_secret_*.json */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setByokOAuthDragOver(true);
                    }}
                    onDragLeave={() => setByokOAuthDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setByokOAuthDragOver(false);
                      const file = e.dataTransfer.files?.[0];
                      void handleImportOAuthJsonFile(file);
                    }}
                    className={`rounded-xl border-2 border-dashed p-4 text-center transition-colors ${
                      byokOAuthDragOver
                        ? 'border-[#1A73E8] bg-[#1A73E8]/10'
                        : isDarkMode
                          ? 'border-white/15 hover:border-white/30 bg-white/[0.02]'
                          : 'border-gray-300 hover:border-[#1A73E8]/50 bg-gray-50/50'
                    }`}
                  >
                    <input
                      ref={oauthFileInputRef}
                      type="file"
                      accept=".json,application/json"
                      aria-label="Importar arquivo JSON de credencial Google OAuth"
                      className="hidden"
                      onChange={(e) => {
                        void handleImportOAuthJsonFile(e.target.files?.[0]);
                      }}
                    />
                    <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 text-xs">
                      <Upload size={16} className="text-[#1A73E8] shrink-0" />
                      <span className={mutedText}>
                        Arraste o arquivo <code className="font-mono">client_secret_*.json</code> aqui ou
                      </span>
                      <button
                        type="button"
                        onClick={() => oauthFileInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-lg bg-[#1A73E8]/10 text-[#1A73E8] hover:bg-[#1A73E8]/20 font-semibold transition-colors cursor-pointer"
                      >
                        Selecionar JSON
                      </button>
                    </div>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium block">
                      Google OAuth Client ID (ou cole o conteúdo completo do JSON)
                    </span>
                    <input
                      type="text"
                      aria-label="Google OAuth Client ID"
                      value={byokOAuthInput}
                      onChange={(e) => {
                        setByokOAuthInput(e.target.value);
                        if (byokOAuthError) setByokOAuthError('');
                      }}
                      placeholder="123456789012-abc123def456.apps.googleusercontent.com"
                      className={`w-full px-3 py-2 rounded-lg border text-xs font-mono outline-none ${
                        isDarkMode
                          ? 'bg-white/5 border-white/15 text-white placeholder:text-white/35 focus:border-[#8AB4F8]'
                          : 'bg-gray-50 border-gray-300 text-[#202124] placeholder:text-gray-400 focus:border-[#1A73E8]'
                      }`}
                    />
                  </label>

                  {byokOAuth.enabled && byokOAuth.projectId && (
                    <p className={`text-[11px] ${mutedText}`}>
                      Projeto detectado: <span className="font-mono font-medium">{byokOAuth.projectId}</span>
                    </p>
                  )}

                  {byokOAuthError && (
                    <p role="alert" className="flex items-start gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                      <AlertCircle size={14} className="shrink-0 mt-0.5" />
                      <span>{byokOAuthError}</span>
                    </p>
                  )}

                  {byokOAuthWarnings.length > 0 && (
                    <div
                      role="status"
                      className={`rounded-xl border p-3 space-y-1.5 text-xs ${
                        isDarkMode
                          ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                          : 'border-amber-200 bg-amber-50 text-amber-800'
                      }`}
                    >
                      {byokOAuthWarnings.map((warn, idx) => (
                        <p key={idx} className="flex items-start gap-1.5">
                          <AlertCircle size={13} className="shrink-0 mt-0.5" />
                          <span>{warn}</span>
                        </p>
                      ))}
                    </div>
                  )}

                  <div className={`pt-3 border-t ${rowDivider} flex flex-wrap items-center justify-between gap-2.5`}>
                    <span className={`text-[11px] ${mutedText}`}>
                      Fica salvo só neste navegador. O segredo do JSON nunca é gravado.
                    </span>
                    <div className="flex items-center gap-2">
                      {byokOAuth.enabled && (
                        <button
                          type="button"
                          onClick={handleClearByokOAuth}
                          className="px-3.5 py-2 rounded-lg border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-xs font-semibold transition-colors cursor-pointer"
                        >
                          Voltar ao padrão
                        </button>
                      )}
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-lg bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        Salvar credencial Google
                      </button>
                    </div>
                  </div>
                </form>

                {/* 2. Instalação Local e Modo Offline (PWA) */}
                <div className={`rounded-2xl border p-5 ${cardSurface}`}>
                  <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 flex-1 min-w-[200px]">
                      <div
                        className={`p-2.5 rounded-xl shrink-0 ${
                          isOnline
                            ? isDarkMode
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-500/15 text-amber-600'
                        }`}
                      >
                        {isOnline ? <Wifi size={18} /> : <WifiOff size={18} />}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">Execução Local e Offline (PWA)</div>
                        <div className={`text-xs ${mutedText}`}>
                          {isOnline
                            ? 'Online: aplicativo pronto para instalação isolada e uso sem internet'
                            : 'Offline: operando com seus dados locais preservados nesta máquina'}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 ml-auto">
                      <PWAInstallButton isDarkMode={isDarkMode} />
                    </div>
                  </div>
                </div>

                {/* 3. Motor de IA (Sua Chave Gemini BYOK vs IA Local vs Nuvem) */}
                <form
                  onSubmit={handleSaveAIConfig}
                  noValidate
                  className={`rounded-2xl border p-5 space-y-4 ${cardSurface}`}
                >
                  <div>
                    <h3 className="text-sm font-semibold">Motor de Inteligência Artificial</h3>
                    <p className={`text-xs ${mutedText} mt-0.5`}>
                      Use sua própria chave gratuita do Google AI Studio, uma IA rodando na sua máquina ou o servidor configurado no ambiente.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" role="radiogroup" aria-label="Modo de Inteligência Artificial">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={aiConfig.mode === 'byok'}
                      onClick={() => {
                        setAiConfig((prev) => ({
                          ...prev,
                          mode: 'byok',
                          byokModel: prev.byokModel || DEFAULT_BYOK_GEMINI_MODEL,
                        }));
                        setAiEndpointError('');
                        setAiTestResult(null);
                      }}
                      className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        aiConfig.mode === 'byok'
                          ? 'border-[#1A73E8] bg-[#1A73E8]/10'
                          : isDarkMode
                            ? 'border-white/15 hover:bg-white/5'
                            : 'border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <KeyRound size={15} className="text-[#1A73E8]" />
                        <span>Sua Chave Gemini</span>
                      </div>
                      <p className={`text-[11px] ${mutedText} mt-1`}>
                        Chave própria do AI Studio (cota gratuita do usuário, custo zero de servidor).
                      </p>
                    </button>

                    <button
                      type="button"
                      role="radio"
                      aria-checked={aiConfig.mode === 'local'}
                      onClick={() => {
                        setAiConfig((prev) => ({ ...prev, mode: 'local' }));
                        setByokGeminiKeyError('');
                        setByokTestResult(null);
                      }}
                      className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        aiConfig.mode === 'local'
                          ? 'border-[#1A73E8] bg-[#1A73E8]/10'
                          : isDarkMode
                            ? 'border-white/15 hover:bg-white/5'
                            : 'border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <Server size={15} className="text-[#1A73E8]" />
                        <span>IA Local</span>
                      </div>
                      <p className={`text-[11px] ${mutedText} mt-1`}>
                        Conecta direto ao Ollama ou LM Studio em localhost, 100% privado.
                      </p>
                    </button>

                    <button
                      type="button"
                      role="radio"
                      aria-checked={aiConfig.mode === 'cloud'}
                      onClick={() => {
                        setAiConfig((prev) => ({ ...prev, mode: 'cloud' }));
                        setAiEndpointError('');
                        setAiTestResult(null);
                        setByokGeminiKeyError('');
                        setByokTestResult(null);
                      }}
                      className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        aiConfig.mode === 'cloud'
                          ? 'border-[#1A73E8] bg-[#1A73E8]/10'
                          : isDarkMode
                            ? 'border-white/15 hover:bg-white/5'
                            : 'border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <Cloud size={15} className="text-[#1A73E8]" />
                        <span>Nuvem (Servidor)</span>
                      </div>
                      <p className={`text-[11px] ${mutedText} mt-1`}>
                        Usa o Gemini via rota protegida do servidor (variável de ambiente).
                      </p>
                    </button>
                  </div>

                  {aiConfig.mode === 'byok' ? (
                    <div className="space-y-3.5 pt-1">
                      <div
                        className={`rounded-xl border p-3.5 text-xs leading-relaxed flex flex-wrap items-center justify-between gap-2 ${
                          isDarkMode
                            ? 'border-white/10 bg-white/[0.03] text-white/80'
                            : 'border-blue-100 bg-blue-50/60 text-[#174EA6]'
                        }`}
                      >
                        <span>
                          Gere sua chave grátis em 10 segundos no Google AI Studio e cole abaixo. Ela vai direto do seu navegador ao Google e nunca passa por servidores externos.
                        </span>
                        <a
                          href="https://aistudio.google.com/apikey"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1A73E8] hover:bg-[#1557B0] text-white text-[11px] font-semibold shrink-0 transition-colors"
                        >
                          Gerar chave no AI Studio <ExternalLink size={11} />
                        </a>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block space-y-1">
                          <span className="text-xs font-medium block">
                            Chave da API Gemini {savedByokGeminiMask ? `(salva: ${savedByokGeminiMask})` : ''}
                          </span>
                          <div className="relative">
                            <input
                              type={showByokGeminiKey ? 'text' : 'password'}
                              aria-label="Chave da API Gemini"
                              autoComplete="off"
                              value={byokGeminiKeyInput}
                              onChange={(e) => {
                                setByokGeminiKeyInput(e.target.value);
                                if (byokGeminiKeyError) setByokGeminiKeyError('');
                                if (byokTestResult) setByokTestResult(null);
                              }}
                              placeholder={savedByokGeminiMask ? 'Digite nova chave para substituir' : 'AIzaSy...'}
                              className={`w-full pl-3 pr-9 py-2 rounded-lg border text-xs font-mono outline-none ${
                                isDarkMode
                                  ? 'bg-white/5 border-white/15 text-white placeholder:text-white/35 focus:border-[#8AB4F8]'
                                  : 'bg-gray-50 border-gray-300 text-[#202124] placeholder:text-gray-400 focus:border-[#1A73E8]'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => setShowByokGeminiKey((v) => !v)}
                              aria-label={showByokGeminiKey ? 'Ocultar chave Gemini' : 'Mostrar chave Gemini'}
                              className={`absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-full ${mutedText} hover:opacity-100 cursor-pointer`}
                            >
                              {showByokGeminiKey ? <EyeOff size={14} /> : <Eye size={14} />}
                            </button>
                          </div>
                        </label>

                        <label className="block space-y-1">
                          <span className="text-xs font-medium block">Modelo Gemini</span>
                          <MinimalSelect
                            ariaLabel="Modelo Gemini BYOK"
                            value={aiConfig.byokModel || DEFAULT_BYOK_GEMINI_MODEL}
                            onChange={(val) => {
                              setAiConfig((prev) => ({ ...prev, byokModel: val }));
                              if (byokTestResult) setByokTestResult(null);
                            }}
                            isDarkMode={isDarkMode}
                            compact
                            options={BYOK_GEMINI_MODELS.map((m) => ({
                              value: m.id,
                              label: `${m.label} (${m.hint})`,
                            }))}
                          />
                        </label>
                      </div>

                      <label className="inline-flex items-center gap-2 text-xs cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={aiConfig.byokPersistKey !== false}
                          onChange={(e) =>
                            setAiConfig((prev) => ({ ...prev, byokPersistKey: e.target.checked }))
                          }
                          className="rounded border-gray-300 text-[#1A73E8] focus:ring-[#1A73E8]"
                        />
                        <span className={mutedText}>
                          Lembrar chave neste dispositivo (se desmarcar, apaga automaticamente ao fechar a aba)
                        </span>
                      </label>

                      {byokGeminiKeyError && (
                        <p role="alert" className="flex items-start gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                          <AlertCircle size={14} className="shrink-0 mt-0.5" />
                          <span>{byokGeminiKeyError}</span>
                        </p>
                      )}

                      {byokTestResult && (
                        <p
                          role="status"
                          className={`flex items-start gap-1.5 text-xs font-medium ${
                            byokTestResult.ok
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {byokTestResult.ok ? (
                            <CheckCircle2 size={14} className="shrink-0 mt-0.5" />
                          ) : (
                            <AlertCircle size={14} className="shrink-0 mt-0.5" />
                          )}
                          <span>{byokTestResult.message}</span>
                        </p>
                      )}
                    </div>
                  ) : aiConfig.mode === 'cloud' ? (
                    <div
                      className={`rounded-xl border p-3.5 text-xs leading-relaxed ${
                        isDarkMode
                          ? 'border-white/10 bg-white/[0.03] text-white/80'
                          : 'border-blue-100 bg-blue-50/60 text-[#174EA6]'
                      }`}
                    >
                      No modo Nuvem, nenhuma chave fica exposta no navegador. Ao rodar o Google OS localmente na sua máquina, basta definir sua própria chave do Google AI Studio na variável de ambiente <code className="font-mono font-semibold">GEMINI_API_KEY</code> do arquivo <code className="font-mono font-semibold">.env</code>.
                    </div>
                  ) : (
                    <div className="space-y-3.5 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`text-xs font-medium ${mutedText}`}>Atalhos rápidos:</span>
                        {LOCAL_AI_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => {
                              setAiConfig((prev) => ({
                                ...prev,
                                mode: 'local',
                                engine: preset.engine,
                                endpoint: preset.endpoint,
                                model: preset.model,
                              }));
                              setAiEndpointError('');
                              setAiTestResult(null);
                            }}
                            className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                              isDarkMode
                                ? 'border-white/15 hover:bg-white/10 text-white'
                                : 'border-gray-300 hover:bg-gray-100 text-gray-800'
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block space-y-1">
                          <span className="text-xs font-medium block">Compatibilidade do servidor local</span>
                          <MinimalSelect
                            ariaLabel="Compatibilidade do servidor local"
                            value={aiConfig.engine}
                            onChange={(val) => {
                              const nextEngine = val as LocalAIEngine;
                              setAiConfig((prev) => {
                                const prevPreset = LOCAL_AI_PRESETS.find((p) => p.engine === prev.engine);
                                const nextPreset = LOCAL_AI_PRESETS.find((p) => p.engine === nextEngine);
                                const normalizedPrevEndpoint = prev.endpoint.trim().replace(/\/+$/, '');
                                const shouldResetEndpoint =
                                  !normalizedPrevEndpoint ||
                                  (prevPreset ? normalizedPrevEndpoint === prevPreset.endpoint : false);
                                const trimmedPrevModel = prev.model.trim();
                                const shouldResetModel =
                                  !trimmedPrevModel ||
                                  (prevPreset ? trimmedPrevModel === prevPreset.model : false);
                                return {
                                  ...prev,
                                  engine: nextEngine,
                                  endpoint:
                                    shouldResetEndpoint && nextPreset ? nextPreset.endpoint : prev.endpoint,
                                  model: shouldResetModel && nextPreset ? nextPreset.model : prev.model,
                                };
                              });
                              setAiEndpointError('');
                              setAiTestResult(null);
                            }}
                            isDarkMode={isDarkMode}
                            compact
                            options={[
                              { value: 'ollama', label: 'Ollama (/api/chat)' },
                              { value: 'openai-compatible', label: 'LM Studio / OpenAI-compatível (/v1/chat/completions)' },
                            ]}
                          />
                        </label>

                        <label className="block space-y-1">
                          <span className="text-xs font-medium block">Nome do modelo local</span>
                          <input
                            type="text"
                            aria-label="Nome do modelo local"
                            value={aiConfig.model}
                            onChange={(e) => {
                              setAiConfig((prev) => ({ ...prev, model: e.target.value }));
                              if (aiEndpointError) setAiEndpointError('');
                            }}
                            placeholder="llama3.2"
                            maxLength={80}
                            className={`w-full px-3 py-2 rounded-lg border text-xs outline-none ${
                              isDarkMode
                                ? 'bg-white/5 border-white/15 text-white placeholder:text-white/35 focus:border-[#8AB4F8]'
                                : 'bg-gray-50 border-gray-300 text-[#202124] placeholder:text-gray-400 focus:border-[#1A73E8]'
                            }`}
                          />
                        </label>
                      </div>

                      <label className="block space-y-1">
                        <span className="text-xs font-medium block">Endereço local (somente localhost / 127.0.0.1)</span>
                        <input
                          type="url"
                          aria-label="Endereço da IA local"
                          value={aiConfig.endpoint}
                          onChange={(e) => {
                            setAiConfig((prev) => ({ ...prev, endpoint: e.target.value }));
                            if (aiEndpointError) setAiEndpointError('');
                            if (aiTestResult) setAiTestResult(null);
                          }}
                          placeholder="http://localhost:11434"
                          className={`w-full px-3 py-2 rounded-lg border text-xs font-mono outline-none ${
                            isDarkMode
                              ? 'bg-white/5 border-white/15 text-white placeholder:text-white/35 focus:border-[#8AB4F8]'
                              : 'bg-gray-50 border-gray-300 text-[#202124] placeholder:text-gray-400 focus:border-[#1A73E8]'
                          }`}
                        />
                      </label>

                      {aiEndpointError && (
                        <p role="alert" className="flex items-start gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                          <AlertCircle size={14} className="shrink-0 mt-0.5" />
                          <span>{aiEndpointError}</span>
                        </p>
                      )}

                      {aiTestResult && (
                        <p
                          role="status"
                          className={`flex items-start gap-1.5 text-xs font-medium ${
                            aiTestResult.ok
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {aiTestResult.ok ? (
                            <CheckCircle2 size={14} className="shrink-0 mt-0.5" />
                          ) : (
                            <AlertCircle size={14} className="shrink-0 mt-0.5" />
                          )}
                          <span>{aiTestResult.message}</span>
                        </p>
                      )}
                    </div>
                  )}

                  <div className={`pt-3 border-t ${rowDivider} flex flex-wrap items-center justify-end gap-2.5`}>
                    {aiConfig.mode === 'byok' && savedByokGeminiMask && (
                      <button
                        type="button"
                        onClick={handleClearByokGeminiKey}
                        className="px-3.5 py-2 rounded-lg border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-xs font-medium transition-colors cursor-pointer mr-auto"
                      >
                        Remover chave
                      </button>
                    )}
                    {aiConfig.mode === 'byok' && (
                      <button
                        type="button"
                        onClick={() => { void handleTestByokGemini(); }}
                        disabled={byokTestBusy}
                        className={`px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer ${
                          isDarkMode
                            ? 'border-white/15 hover:bg-white/10 text-white'
                            : 'border-gray-300 hover:bg-gray-100 text-gray-800'
                        }`}
                      >
                        {byokTestBusy ? 'Testando...' : 'Testar chave'}
                      </button>
                    )}
                    {aiConfig.mode === 'local' && (
                      <button
                        type="button"
                        onClick={() => { void handleTestLocalAI(); }}
                        disabled={aiTestBusy}
                        className={`px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer ${
                          isDarkMode
                            ? 'border-white/15 hover:bg-white/10 text-white'
                            : 'border-gray-300 hover:bg-gray-100 text-gray-800'
                        }`}
                      >
                        {aiTestBusy ? 'Testando...' : 'Testar conexão local'}
                      </button>
                    )}
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-lg bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Salvar IA
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modal: Gerenciar Conta Google */}
      {showAccountModal && (
        <div
          onClick={() => setShowAccountModal(false)}
          className="absolute inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl space-y-4 ${isDarkMode ? 'bg-[#242529] border-white/10 text-white' : 'bg-white border-gray-200 text-[#202124]'}`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Conta Google Workspace</h3>
              <button type="button" onClick={() => setShowAccountModal(false)} aria-label="Fechar detalhes da conta" className="p-1 rounded-full hover:bg-black/10">
                <X size={18} />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between gap-2 py-2 border-b border-current/10">
                <span className={mutedText}>Titular</span>
                <span className="font-medium truncate">{settings.displayName}</span>
              </div>
              <div className="flex justify-between gap-2 py-2 border-b border-current/10">
                <span className={mutedText}>E-mail principal</span>
                <span className="font-medium truncate">{data?.user?.email}</span>
              </div>
              <div className="flex justify-between gap-2 py-2 border-b border-current/10">
                <span className={mutedText}>Plano ativo</span>
                <span className="font-medium tabular-nums">Workspace {storageStats.planGb} GB</span>
              </div>
              <div className="flex justify-between gap-2 py-2">
                <span className={mutedText}>Proteção Zero-Trust</span>
                <span className="font-medium text-emerald-600">{mfaEnabled ? 'MFA Ativo' : 'Padrão'}</span>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              {onOpenApp && (
                <button
                  type="button"
                  onClick={() => {
                    setShowAccountModal(false);
                    onOpenApp('security');
                  }}
                  className="px-4 py-2 rounded-lg border border-current/15 text-xs font-medium"
                >
                  Abrir Segurança
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowAccountModal(false)}
                className="px-4 py-2 rounded-lg bg-[#1A73E8] text-white text-xs font-semibold"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Segurança da Conta Google */}
      {showPasswordModal && (
        <div
          onClick={() => setShowPasswordModal(false)}
          className="absolute inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-2xl border p-6 shadow-2xl space-y-4 ${isDarkMode ? 'bg-[#242529] border-white/10 text-white' : 'bg-white border-gray-200 text-[#202124]'}`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold flex items-center gap-2">
                <KeyRound size={17} className="text-[#1A73E8]" /> Senha da Conta Google
              </h3>
              <button
                type="button"
                onClick={() => setShowPasswordModal(false)}
                aria-label="Fechar segurança da conta"
                className="p-1 rounded-full hover:bg-black/10"
              >
                <X size={18} />
              </button>
            </div>
            <p className={`text-xs leading-relaxed ${mutedText}`}>
              Por segurança, sua senha é protegida diretamente pelo Google Sign-In e nunca trafega por aplicativos de terceiros. Para alterar senha, chaves de acesso ou recuperação, abra o painel oficial da sua Conta Google.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPasswordModal(false)}
                className="px-3.5 py-2 rounded-lg text-xs hover:bg-black/10"
              >
                Fechar
              </button>
              <a
                href="https://myaccount.google.com/security"
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-lg bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                Abrir Conta Google <ExternalLink size={13} />
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Armazenamento Google One */}
      {showPlanModal && (
        <div
          onClick={() => setShowPlanModal(false)}
          className="absolute inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl space-y-4 ${isDarkMode ? 'bg-[#242529] border-white/10 text-white' : 'bg-white border-gray-200 text-[#202124]'}`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Armazenamento Google One</h3>
              <button type="button" onClick={() => setShowPlanModal(false)} aria-label="Fechar planos" className="p-1 rounded-full hover:bg-black/10">
                <X size={18} />
              </button>
            </div>
            <div className={`p-4 rounded-xl border text-xs space-y-1.5 ${isDarkMode ? 'border-white/10 bg-white/5' : 'border-gray-200 bg-gray-50'}`}>
              <div className="flex items-center justify-between">
                <span className={mutedText}>Capacidade atual da conta</span>
                <span className="font-semibold tabular-nums">{storageStats.planGb} GB</span>
              </div>
              <div className="flex items-center justify-between">
                <span className={mutedText}>Espaço em uso</span>
                <span className="font-semibold tabular-nums">{storageStats.totalUsedGb} GB ({storageStats.percentUsed}%)</span>
              </div>
              <div className="flex items-center justify-between">
                <span className={mutedText}>Origem dos dados</span>
                <span className="font-semibold">{storageStats.isLiveQuota ? 'API Google Drive' : 'Estimativa local'}</span>
              </div>
            </div>
            <p className={`text-xs leading-relaxed ${mutedText}`}>
              Alterações de plano e faturamento são realizadas diretamente na página oficial do Google One vinculada à sua conta.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPlanModal(false)}
                className="px-3.5 py-2 rounded-lg text-xs hover:bg-black/10"
              >
                Fechar
              </button>
              <a
                href="https://one.google.com/storage"
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-lg bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                Gerenciar no Google One <ExternalLink size={13} />
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Confirmar Limpeza de Cache */}
      {showClearCacheConfirm && (
        <div
          onClick={() => setShowClearCacheConfirm(false)}
          className="absolute inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-2xl border p-6 shadow-2xl space-y-4 ${isDarkMode ? 'bg-[#242529] border-white/10 text-white' : 'bg-white border-gray-200 text-[#202124]'}`}
          >
            <h3 className="text-base font-semibold">Limpar cache local?</h3>
            <p className={`text-xs ${mutedText}`}>
              Isso apagará estados temporários salvos no navegador e restaurará os arquivos padrão na próxima recarga, preservando seu tema e configurações.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowClearCacheConfirm(false)} className="px-3.5 py-2 rounded-lg text-xs hover:bg-black/10">
                Cancelar
              </button>
              <button type="button" onClick={handleClearCache} className="px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold">
                Confirmar limpeza
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Sair da Conta */}
      {showSignOutConfirm && (
        <div
          onClick={() => setShowSignOutConfirm(false)}
          className="absolute inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-2xl border p-6 shadow-2xl space-y-4 ${isDarkMode ? 'bg-[#242529] border-white/10 text-white' : 'bg-white border-gray-200 text-[#202124]'}`}
          >
            <h3 className="text-base font-semibold">Encerrar sessão ativa?</h3>
            <p className={`text-xs ${mutedText}`}>
              Você desconectará a conta <strong>{data?.user?.email}</strong> deste Workspace e retornará para a tela inicial.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowSignOutConfirm(false)} className="px-3.5 py-2 rounded-lg text-xs hover:bg-black/10">
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSignOutConfirm(false);
                  if (onSignOutGoogle) {
                    onSignOutGoogle();
                  } else {
                    toast('Sessão encerrada com segurança');
                  }
                  onClose();
                }}
                className="px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold"
              >
                Sair agora
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
