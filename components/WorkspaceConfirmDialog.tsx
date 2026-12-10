import React, { useEffect, useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import {
  registerWorkspaceConfirmHandler,
  type WorkspaceConfirmRequest,
} from '../utils/workspaceConfirm';

interface PendingConfirm {
  request: WorkspaceConfirmRequest;
  resolve: (accepted: boolean) => void;
}

export const WorkspaceConfirmDialog: React.FC<{ isDarkMode?: boolean }> = ({ isDarkMode = false }) => {
  const [pending, setPending] = useState<PendingConfirm | null>(null);

  useEffect(() => {
    registerWorkspaceConfirmHandler(
      (request) =>
        new Promise<boolean>((resolve) => {
          setPending({ request, resolve });
        }),
    );
    return () => registerWorkspaceConfirmHandler(null);
  }, []);

  useEffect(() => {
    if (!pending) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        pending.resolve(false);
        setPending(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pending]);

  if (!pending) return null;

  const { request, resolve } = pending;
  const finish = (accepted: boolean) => {
    resolve(accepted);
    setPending(null);
  };

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center bg-black/45 p-4 backdrop-blur-md animate-in fade-in duration-200"
      onClick={() => finish(false)}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ws-confirm-title"
        aria-describedby="ws-confirm-desc"
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[420px] glass-popover rounded-[24px] p-6 apple-modal-enter space-y-4 ${
          isDarkMode ? 'text-white' : 'text-[#1D1D1F]'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                request.danger
                  ? 'bg-[#FF3B30]/12 text-[#FF3B30]'
                  : isDarkMode
                  ? 'bg-[#0A84FF]/18 text-[#0A84FF]'
                  : 'bg-[#0071E3]/12 text-[#0071E3]'
              }`}
            >
              <ShieldAlert size={20} strokeWidth={2} />
            </div>
            <h3 id="ws-confirm-title" className="text-[16px] font-semibold tracking-[-0.015em] leading-snug">
              {request.title}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Cancelar operação"
            onClick={() => finish(false)}
            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors ${
              isDarkMode ? 'text-white/50 hover:bg-white/10 hover:text-white' : 'text-black/40 hover:bg-black/[0.06] hover:text-black'
            }`}
          >
            <X size={15} />
          </button>
        </div>

        <p
          id="ws-confirm-desc"
          className={`text-[13px] leading-relaxed ${isDarkMode ? 'text-white/70' : 'text-[#515154]'}`}
        >
          {request.description}
        </p>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => finish(false)}
            className={`min-h-[36px] px-4 py-2 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
              isDarkMode
                ? 'bg-white/[0.09] hover:bg-white/[0.15] text-white'
                : 'bg-black/[0.05] hover:bg-black/[0.09] text-[#1D1D1F]'
            }`}
          >
            {request.cancelLabel || 'Cancelar'}
          </button>
          <button
            type="button"
            onClick={() => finish(true)}
            className={`min-h-[36px] px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer transition-all active:scale-[0.98] shadow-sm ${
              request.danger
                ? 'bg-[#FF3B30] hover:bg-[#E0352B]'
                : isDarkMode
                ? 'bg-[#0A84FF] hover:bg-[#2392FF]'
                : 'bg-[#0071E3] hover:bg-[#0077ED]'
            }`}
          >
            {request.confirmLabel || 'Confirmar na conta Google'}
          </button>
        </div>
      </div>
    </div>
  );
};
