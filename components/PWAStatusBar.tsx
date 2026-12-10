import React, { useState } from 'react';
import { Download, WifiOff, CheckCircle2, Smartphone } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  isDarkMode?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false, isDarkMode = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    if (compact) return null;
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
        <CheckCircle2 size={14} /> Instalado na máquina
      </span>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => { void install(); }}
        aria-label="Instalar Google OS na máquina"
        className={
          compact
            ? `h-10 px-3.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 glass-control transition-all cursor-pointer ${
                isDarkMode ? 'text-white/90 hover:text-white' : 'text-[#0071E3] hover:text-[#005BB5]'
              }`
            : 'inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0071E3] hover:bg-[#0077ED] text-white text-xs font-semibold transition-colors cursor-pointer'
        }
      >
        <Download size={14} />
        <span>Instalar na máquina</span>
      </button>
    );
  }

  if (isIOS || !compact) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className={
            compact
              ? `h-10 px-3.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 glass-control transition-all cursor-pointer ${
                  isDarkMode ? 'text-white/85 hover:text-white' : 'text-[#1D1D1F] hover:text-black'
                }`
              : `inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                  isDarkMode
                    ? 'bg-white/[0.08] hover:bg-white/[0.13] text-white border border-white/10'
                    : 'bg-black/[0.04] hover:bg-black/[0.08] text-[#1D1D1F] border border-black/[0.08]'
                }`
          }
        >
          <Smartphone size={14} />
          <span>{isIOS ? 'Instalar no iOS' : 'Como instalar localmente'}</span>
        </button>

        {showGuide && (
          <div
            className="fixed inset-0 z-[130] flex items-center justify-center bg-black/45 p-4 backdrop-blur-md animate-in fade-in duration-200"
            onClick={() => setShowGuide(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Instalar Google OS na máquina"
              onClick={(e) => e.stopPropagation()}
              className={`w-full max-w-sm glass-popover rounded-[24px] p-6 apple-modal-enter ${
                isDarkMode ? 'text-white' : 'text-[#1D1D1F]'
              }`}
            >
              <h3 className="text-[16px] font-semibold tracking-[-0.015em]">Instalar Google OS na sua máquina</h3>
              {isIOS ? (
                <p className={`mt-2.5 text-[13px] leading-relaxed ${isDarkMode ? 'text-white/70' : 'text-[#515154]'}`}>
                  1. Toque no botão <strong className="font-semibold">Compartilhar</strong> na barra do Safari.<br />
                  2. Role para baixo e toque em <strong className="font-semibold">Adicionar à Tela de Início</strong>.
                </p>
              ) : (
                <p className={`mt-2.5 text-[13px] leading-relaxed ${isDarkMode ? 'text-white/70' : 'text-[#515154]'}`}>
                  No Chrome ou Edge, clique no ícone de <strong className="font-semibold">Instalar aplicativo</strong> na barra de endereço (ou em <em>Salvar e compartilhar → Instalar página como app</em>) para abrir em janela isolada e usar offline.
                </p>
              )}
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-5 w-full min-h-[38px] rounded-xl bg-[#0071E3] hover:bg-[#0077ED] text-white py-2 text-xs font-semibold transition-colors cursor-pointer"
              >
                Entendi
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-24 left-4 z-[120] flex items-center gap-2 rounded-full bg-amber-500/95 backdrop-blur-xl border border-amber-300/40 px-4 py-2 text-xs font-semibold text-white shadow-[0_12px_28px_-6px_rgba(217,119,6,0.45)]"
    >
      <WifiOff size={14} />
      <span>Modo Offline — usando dados locais da sua máquina</span>
    </div>
  );
};
