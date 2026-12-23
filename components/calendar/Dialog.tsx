import React, { useEffect, useRef } from 'react';

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const stack: symbol[] = [];

interface DialogProps {
  label: string;
  onClose: () => void;
  className?: string;
  overlayClassName?: string;
  testId?: string;
  children: React.ReactNode;
}

export default function Dialog({ label, onClose, className = '', overlayClassName = '', testId, children }: DialogProps) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const previousRef = useRef(document.activeElement as HTMLElement | null);

  useEffect(() => {
    const token = Symbol('dialog');
    stack.push(token);
    const previous = previousRef.current;
    const node = ref.current;
    if (node && !node.contains(document.activeElement)) node.focus();

    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== token || !node) return;
      const focused = document.activeElement;
      // another layer (the global confirm dialog) holds the focus
      if (focused && focused !== document.body && !node.contains(focused)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!node.contains(active) || active === node) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(token), 1);
      previous?.focus?.();
    };
  }, []);

  return (
    <div
      onClick={() => closeRef.current()}
      className={`absolute inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-3 sm:p-4 ${overlayClassName}`}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        data-testid={testId}
        onClick={(e) => e.stopPropagation()}
        className={`outline-none ${className}`}
      >
        {children}
      </div>
    </div>
  );
}
