import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  Moon,
  Sun,
  Upload,
} from 'lucide-react';
import { GoogleIcons } from './GoogleIcons';
import firebaseConfig from '../firebase-applet-config.json';
import {
  clearByokGoogleOAuthConfig,
  loadByokGoogleOAuthConfig,
  parseGoogleOAuthCredentialsJson,
  saveByokGoogleOAuthConfig,
} from '../utils/byokConfig';
import { preloadGoogleIdentityScript } from '../utils/googleGisOAuth';

interface LoginScreenProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  authBusy: boolean;
  authError: string;
  onClearError: () => void;
  onSignInGoogle: () => Promise<void> | void;
  onContinueWithoutAccount: () => void;
}

const FIREBASE_PROJECT_ID = firebaseConfig.projectId || '';
const FIREBASE_AUTH_DOMAINS_URL = FIREBASE_PROJECT_ID
  ? `https://console.firebase.google.com/project/${encodeURIComponent(FIREBASE_PROJECT_ID)}/authentication/settings`
  : 'https://console.firebase.google.com/';

function GoogleColorMark() {
  return (
    <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.34 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.14-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.98 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.34 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
      />
    </svg>
  );
}

export default function LoginScreen({
  darkMode,
  onToggleTheme,
  authBusy,
  authError,
  onClearError,
  onSignInGoogle,
  onContinueWithoutAccount,
}: LoginScreenProps) {
  const initialByok = loadByokGoogleOAuthConfig();
  const [byokOpen, setByokOpen] = useState(initialByok.enabled);
  const [byokActive, setByokActive] = useState(initialByok.enabled && Boolean(initialByok.clientId));
  const [clientIdInput, setClientIdInput] = useState(initialByok.clientId || '');
  const [byokFeedback, setByokFeedback] = useState<string>('');
  const [copiedDomain, setCopiedDomain] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const syncByokFromStorage = () => {
      const cfg = loadByokGoogleOAuthConfig();
      const active = Boolean(cfg.enabled && cfg.clientId);
      setByokActive(active);
      setClientIdInput(cfg.clientId || '');
      if (active) setByokOpen(true);
    };
    window.addEventListener('focus', syncByokFromStorage);
    window.addEventListener('storage', syncByokFromStorage);
    return () => {
      window.removeEventListener('focus', syncByokFromStorage);
      window.removeEventListener('storage', syncByokFromStorage);
    };
  }, []);

  useEffect(() => {
    if (byokOpen || byokActive) {
      preloadGoogleIdentityScript();
    }
  }, [byokOpen, byokActive]);

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
  const normalizedAuthError = authError.toLowerCase();
  const isUnauthorizedDomainError =
    normalizedAuthError.includes('não está autorizado') ||
    normalizedAuthError.includes('unauthorized-domain') ||
    normalizedAuthError.includes('domain is unauthorized') ||
    normalizedAuthError.includes('requested action is invalid');

  const textColor = darkMode ? 'text-[#E3E3E3]' : 'text-[#202124]';
  const subTextColor = darkMode ? 'text-white/65' : 'text-[#5f6368]';
  const borderSubtle = darkMode ? 'border-white/12' : 'border-black/10';
  const inputSurface = darkMode
    ? 'bg-black/30 border-white/15 text-white placeholder:text-white/40 focus:border-[#64B5FF]'
    : 'bg-white/80 border-black/15 text-[#202124] placeholder:text-[#5f6368] focus:border-[#1A73E8]';

  const handleCopyDomain = async () => {
    if (!currentHost) return;
    try {
      await navigator.clipboard.writeText(currentHost);
      setCopiedDomain(true);
      window.setTimeout(() => setCopiedDomain(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleByokSaveAndSignIn = async () => {
    setByokFeedback('');
    onClearError();
    const parsed = parseGoogleOAuthCredentialsJson(clientIdInput, currentOrigin);
    if (!parsed.valid || !parsed.clientId) {
      setByokFeedback(parsed.error || 'Client ID inválido.');
      return;
    }
    preloadGoogleIdentityScript();
    saveByokGoogleOAuthConfig({
      enabled: true,
      clientId: parsed.clientId,
      projectId: parsed.projectId,
      credentialType: parsed.credentialType || 'manual',
      javascriptOrigins: parsed.javascriptOrigins,
    });
    setClientIdInput(parsed.clientId);
    setByokActive(true);
    if (parsed.warnings.length > 0) {
      setByokFeedback(parsed.warnings[0]);
    }
    await onSignInGoogle();
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      const parsed = parseGoogleOAuthCredentialsJson(content, currentOrigin);
      if (!parsed.valid || !parsed.clientId) {
        setByokFeedback(parsed.error || 'Arquivo JSON sem Client ID OAuth válido.');
        return;
      }
      preloadGoogleIdentityScript();
      saveByokGoogleOAuthConfig({
        enabled: true,
        clientId: parsed.clientId,
        projectId: parsed.projectId,
        credentialType: parsed.credentialType || 'web',
        javascriptOrigins: parsed.javascriptOrigins,
      });
      setClientIdInput(parsed.clientId);
      setByokActive(true);
      setByokFeedback(parsed.warnings[0] || 'Client ID importado e ativado.');
    } catch {
      setByokFeedback('Não foi possível ler o arquivo selecionado.');
    } finally {
      e.target.value = '';
    }
  };

  const handleClearByok = () => {
    clearByokGoogleOAuthConfig();
    setClientIdInput('');
    setByokActive(false);
    setByokFeedback('Client ID próprio removido. Login voltará a usar o fluxo padrão.');
  };

  return (
    <div className="relative z-10 min-h-screen w-full flex flex-col items-center justify-center p-4 sm:p-6">
      {/* Top-right theme switcher */}
      <button
        type="button"
        onClick={onToggleTheme}
        aria-label={darkMode ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
        title={darkMode ? 'Tema claro' : 'Tema escuro'}
        className={`fixed top-4 right-4 sm:top-6 sm:right-6 w-10 h-10 rounded-full glass-control flex items-center justify-center transition-colors ${textColor}`}
      >
        {darkMode ? <Sun size={18} /> : <Moon size={18} />}
      </button>

      <div
        data-testid="login-screen-card"
        className={`w-full max-w-[440px] glass-surface rounded-[28px] p-6 sm:p-8 border ${borderSubtle} shadow-2xl space-y-6`}
      >
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center space-y-3">
          <div
            className={`w-14 h-14 rounded-2xl flex items-center justify-center glass-item border ${borderSubtle}`}
          >
            <GoogleIcons.UnifiedHub className="w-8 h-8" />
          </div>
          <div className="space-y-1.5">
            <h1 className={`text-2xl font-bold tracking-tight ${textColor}`}>Google OS</h1>
            <p className={`text-sm leading-relaxed max-w-[340px] ${subTextColor}`}>
              E-mail, agenda, chat e arquivos das suas contas Google em um só lugar.
            </p>
          </div>
        </div>

        {/* Active BYOK Notice */}
        {byokActive && (
          <div
            className={`px-3.5 py-2.5 rounded-2xl border text-xs flex items-center justify-between gap-2 ${
              darkMode
                ? 'bg-emerald-500/12 border-emerald-400/30 text-emerald-200'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            <span className="truncate font-medium">Client ID próprio (BYOK) ativo</span>
            <button
              type="button"
              onClick={handleClearByok}
              className="px-2 py-1 rounded-full text-[11px] font-semibold hover:underline shrink-0"
            >
              Usar padrão
            </button>
          </div>
        )}

        {/* Primary Login Button */}
        <button
          type="button"
          data-testid="login-google-btn"
          disabled={authBusy}
          onClick={() => {
            onClearError();
            void onSignInGoogle();
          }}
          className={`w-full h-12 px-5 rounded-full font-semibold text-sm flex items-center justify-center gap-3 transition-all shadow-sm border cursor-pointer disabled:opacity-60 ${
            darkMode
              ? 'bg-white text-[#1f1f1f] hover:bg-gray-100 border-white/20'
              : 'bg-white text-[#1f1f1f] hover:bg-gray-50 border-black/15'
          }`}
        >
          {authBusy ? <Loader2 size={18} className="animate-spin text-[#1A73E8]" /> : <GoogleColorMark />}
          <span>{authBusy ? 'Conectando conta Google...' : 'Entrar com Google'}</span>
        </button>

        {/* Inline Error Box + Actionable Fix for Unauthorized Domain */}
        {authError && (
          <div
            role="alert"
            data-testid="login-error-box"
            className={`p-3.5 rounded-2xl border text-xs space-y-2.5 ${
              darkMode
                ? 'bg-rose-500/12 border-rose-400/35 text-rose-100'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="flex items-start gap-2">
              <AlertTriangle size={16} className="text-rose-500 shrink-0 mt-0.5" />
              <p className="leading-relaxed font-medium">{authError}</p>
            </div>

            {isUnauthorizedDomainError && currentHost && (
              <div
                className={`pt-2 border-t space-y-2 ${
                  darkMode ? 'border-rose-400/20' : 'border-rose-200/80'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <code
                    className={`px-2 py-1 rounded-lg text-[11px] font-mono truncate ${
                      darkMode ? 'bg-black/40 text-white' : 'bg-white text-gray-800 border border-rose-200'
                    }`}
                  >
                    {currentHost}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyDomain()}
                    className={`min-h-[28px] px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 shrink-0 ${
                      darkMode ? 'bg-white/15 hover:bg-white/20 text-white' : 'bg-white hover:bg-gray-100 text-gray-800 border border-rose-200'
                    }`}
                  >
                    {copiedDomain ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                    <span>{copiedDomain ? 'Copiado' : 'Copiar domínio'}</span>
                  </button>
                </div>

                <a
                  href={FIREBASE_AUTH_DOMAINS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center gap-1.5 text-[11px] font-semibold hover:underline ${
                    darkMode ? 'text-[#8AB4F8]' : 'text-[#1A73E8]'
                  }`}
                >
                  <span>Liberar em Authentication → Settings no Firebase</span>
                  <ExternalLink size={12} />
                </a>
              </div>
            )}
          </div>
        )}

        {/* Collapsible BYOK Client ID Section */}
        <div className={`border-t pt-4 ${borderSubtle}`}>
          <button
            type="button"
            onClick={() => setByokOpen((v) => !v)}
            className={`w-full min-h-[32px] flex items-center justify-between gap-2 text-xs font-medium ${subTextColor} hover:opacity-100 transition-opacity`}
          >
            <span className="flex items-center gap-2">
              <KeyRound size={14} />
              <span>Usar meu próprio Client ID do Google Cloud</span>
            </span>
            {byokOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>

          {byokOpen && (
            <div className="mt-3 space-y-2.5">
              <input
                type="text"
                aria-label="Client ID OAuth do Google Cloud"
                placeholder="123456789-abc.apps.googleusercontent.com"
                value={clientIdInput}
                onChange={(e) => setClientIdInput(e.target.value)}
                className={`w-full h-10 px-3.5 rounded-2xl border text-xs outline-none transition-colors ${inputSurface}`}
              />

              {byokFeedback && (
                <p className={`text-[11px] leading-relaxed ${subTextColor}`}>{byokFeedback}</p>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void handleByokSaveAndSignIn()}
                  className="flex-1 min-h-[36px] px-4 rounded-full bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-semibold transition-colors disabled:opacity-60"
                >
                  Salvar e entrar com Google
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Importar JSON OAuth do Google Cloud"
                  className={`min-h-[36px] px-3 rounded-full border text-xs font-medium flex items-center gap-1.5 ${borderSubtle} ${textColor} hover:bg-black/5 dark:hover:bg-white/10`}
                >
                  <Upload size={13} />
                  <span>JSON</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportJson}
                  className="hidden"
                />
              </div>
            </div>
          )}
        </div>

        {/* Clean Empty Local Bypass */}
        <div className="text-center pt-1">
          <button
            type="button"
            data-testid="login-guest-bypass-btn"
            onClick={onContinueWithoutAccount}
            className={`min-h-[32px] px-3 rounded-full text-xs font-medium ${subTextColor} hover:underline transition-colors`}
          >
            Continuar sem conta (ambiente vazio)
          </button>
        </div>
      </div>
    </div>
  );
}
