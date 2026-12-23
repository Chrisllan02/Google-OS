import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export function chatTheme(isDark: boolean) {
  return {
    surface: isDark ? 'bg-[#12161e] text-[#e8eaed]' : 'bg-[#f8fafd] text-[#1f1f1f]',
    panel: isDark ? 'bg-[#161b24]' : 'bg-white',
    pop: isDark ? 'bg-[#191f2a] border-white/15 text-white' : 'bg-white border-black/10 text-[#1f1f1f]',
    muted: isDark ? 'text-[#9aa0a6]' : 'text-[#5f6368]',
    border: isDark ? 'border-white/10' : 'border-black/10',
    hover: isDark ? 'hover:bg-white/10' : 'hover:bg-black/5',
    link: isDark ? 'text-[#8ab4f8]' : 'text-[#1967d2]',
    field: isDark
      ? 'bg-white/[0.06] border-white/15 text-white placeholder:text-[#9aa0a6] focus:border-[#8ab4f8]'
      : 'bg-[#f1f3f4] border-black/10 text-[#1f1f1f] placeholder:text-[#5f6368] focus:bg-white focus:border-[#1a73e8]',
  };
}

export const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1a73e8]';

export const primaryButton = `inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[36px] rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white text-xs font-semibold cursor-pointer disabled:opacity-50 ${focusRing}`;

export function IconButton({
  label,
  active,
  className = '',
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      {...props}
      className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-40 ${focusRing} ${
        active ? 'bg-[#1a73e8]/15 text-[#1a73e8]' : 'hover:bg-black/10'
      } ${className}`}
    >
      {children}
    </button>
  );
}

export function Modal({
  title,
  isDarkMode,
  onClose,
  children,
}: {
  title: string;
  isDarkMode: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const root = ref.current;
    if (root && !root.contains(document.activeElement)) root.focus();
    // No document: um botão que fica desabilitado perde o foco e o Esc precisa continuar valendo.
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      closeRef.current();
    };
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('keydown', onEscape);
      previous?.focus?.();
    };
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !ref.current) return;
    const items = Array.from(
      ref.current.querySelectorAll<HTMLElement>('button, input, textarea, select, a[href]'),
    ).filter((el) => !el.hasAttribute('disabled'));
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={onKeyDown}
        className={`w-full max-w-md max-h-full flex flex-col rounded-3xl border shadow-2xl p-4 sm:p-5 gap-3 outline-none ${chatTheme(isDarkMode).pop}`}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-semibold truncate">{title}</h3>
          <IconButton label="Fechar" onClick={onClose}>
            <X className="w-4 h-4" />
          </IconButton>
        </div>
        <div className="min-h-0 overflow-y-auto space-y-3">{children}</div>
      </div>
    </div>
  );
}

export interface AccountOption {
  id: string;
  email: string;
  color: string;
}

export function AccountChips({
  label,
  accounts,
  value,
  onChange,
}: {
  label: string;
  accounts: AccountOption[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="space-y-1.5" role="group" aria-label={label}>
      <span className="text-xs font-medium opacity-80">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {accounts.map((acc) => (
          <button
            key={acc.id}
            type="button"
            aria-pressed={value === acc.id}
            onClick={() => onChange(acc.id)}
            style={value === acc.id ? { borderColor: acc.color, backgroundColor: `${acc.color}26` } : undefined}
            className={`inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 min-h-[30px] rounded-full border border-current/20 text-xs font-medium cursor-pointer ${focusRing}`}
          >
            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: acc.color }} />
            <span className="truncate">{acc.email}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
