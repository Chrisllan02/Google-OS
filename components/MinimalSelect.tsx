/**
 * Minimalist pill-popover dropdown replacing jagged native browser `<select>` controls.
 * Portals menu into document.body with fixed viewport coordinates so toolbars with
 * overflow-x-auto or overflow-hidden never clip options.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface MinimalSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface MinimalSelectProps {
  value: string;
  options: readonly MinimalSelectOption[];
  onChange: (value: string) => void;
  isDarkMode?: boolean;
  ariaLabel?: string;
  title?: string;
  placeholder?: string;
  className?: string;
  menuClassName?: string;
  compact?: boolean;
  alignRight?: boolean;
  preserveSelection?: boolean;
  disabled?: boolean;
  testId?: string;
}

export default function MinimalSelect({
  value,
  options,
  onChange,
  isDarkMode = false,
  ariaLabel,
  title,
  placeholder = 'Selecionar...',
  className = '',
  menuClassName = '',
  compact = false,
  alignRight = false,
  preserveSelection = false,
  disabled = false,
  testId,
}: MinimalSelectProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; minWidth: number }>({
    top: 0,
    left: 0,
    minWidth: 160,
  });

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const estimatedMenuWidth = Math.max(rect.width, 180);
      const rawLeft = alignRight ? rect.right - estimatedMenuWidth : rect.left;
      const left = Math.max(8, Math.min(rawLeft, vw - estimatedMenuWidth - 8));
      const openAbove = rect.bottom + 240 > vh && rect.top > 240;
      const top = openAbove ? Math.max(8, rect.top - 220) : Math.min(vh - 48, rect.bottom + 6);
      setMenuPos({ top, left, minWidth: Math.max(140, rect.width) });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, alignRight]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open]);

  const selected = options.find((o) => o.value === value);

  const menuNode =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel || title || 'Opções'}
            style={{
              position: 'fixed',
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              minWidth: `${menuPos.minWidth}px`,
            }}
            className={`max-w-[280px] max-h-60 overflow-y-auto custom-scrollbar rounded-2xl border p-1.5 shadow-2xl z-[9999] ${
              isDarkMode
                ? 'bg-[#1e232e] border-white/15 text-white'
                : 'bg-white border-black/10 text-[#1f1f1f]'
            } ${menuClassName}`}
          >
            {options.map((opt) => {
              const isActive = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  disabled={opt.disabled}
                  onMouseDown={preserveSelection ? (e) => e.preventDefault() : undefined}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (opt.disabled) return;
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 min-h-[30px] rounded-xl text-left text-xs transition-colors cursor-pointer disabled:opacity-40 ${
                    isActive
                      ? isDarkMode
                        ? 'bg-[#8ab4f8]/20 text-[#8ab4f8] font-semibold'
                        : 'bg-[#e8f0fe] text-[#174ea6] font-semibold'
                      : isDarkMode
                      ? 'hover:bg-white/[0.08] text-white/90'
                      : 'hover:bg-black/[0.04] text-[#1f1f1f]'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isActive && <Check size={12} className="shrink-0" aria-hidden="true" />}
                </button>
              );
            })}
          </div>,
          document.body,
        )
      : null;

  return (
    <div className={`relative inline-block ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        data-testid={testId}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel || title}
        title={title}
        onMouseDown={preserveSelection ? (e) => e.preventDefault() : undefined}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) setOpen((prev) => !prev);
        }}
        className={`w-full inline-flex items-center justify-between gap-1.5 rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
          compact ? 'px-2.5 py-1 min-h-[28px] text-xs' : 'px-3.5 py-1.5 min-h-[34px] text-xs sm:text-sm'
        } ${
          isDarkMode
            ? 'bg-white/[0.06] hover:bg-white/[0.1] border-white/15 text-white'
            : 'bg-white hover:bg-gray-50 border-black/10 text-[#1f1f1f]'
        }`}
      >
        <span className="truncate font-medium">
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          size={13}
          aria-hidden="true"
          className={`shrink-0 opacity-65 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {menuNode}
    </div>
  );
}
