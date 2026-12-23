import { useEffect, useRef, useState } from 'react';

const LONG_PRESS_MS = 350;
const TOUCH_SLOP = 8;
const MOUSE_SLOP = 5;
const EDGE = 40;

export interface DragState<T> {
  payload: T;
  x: number;
  y: number;
}

/** Mouse drags after a small movement; touch and pen only after a long press, so scrolling keeps working. */
export function usePointerDrag<T>(
  onDrop: (payload: T, x: number, y: number) => void,
  scrollRef?: React.RefObject<HTMLElement | null>,
) {
  const [drag, setDrag] = useState<DragState<T> | null>(null);
  const activeRef = useRef(false);
  const endedAtRef = useRef(0);
  const cancelRef = useRef<() => void>(() => {});
  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;

  useEffect(() => {
    // must exist before the touch starts, or iOS scrolls anyway
    const block = (e: TouchEvent) => {
      if (activeRef.current) e.preventDefault();
    };
    window.addEventListener('touchmove', block, { passive: false });
    return () => {
      window.removeEventListener('touchmove', block);
      cancelRef.current();
    };
  }, []);

  const start = (e: React.PointerEvent, payload: T) => {
    if (!e.isPrimary || e.button !== 0) return;
    cancelRef.current();
    const pointerId = e.pointerId;
    const touch = e.pointerType !== 'mouse';
    const origin = { x: e.clientX, y: e.clientY };
    let last = origin;
    let timer = 0;
    let frame = 0;

    const autoScroll = () => {
      const node = scrollRef?.current;
      if (node) {
        const box = node.getBoundingClientRect();
        const step = last.y < box.top + EDGE ? -8 : last.y > box.bottom - EDGE ? 8 : 0;
        const before = node.scrollTop;
        if (step) node.scrollTop += step;
        if (node.scrollTop !== before) setDrag({ payload, ...last });
      }
      frame = requestAnimationFrame(autoScroll);
    };
    const activate = () => {
      activeRef.current = true;
      setDrag({ payload, ...last });
      if (touch) navigator.vibrate?.(15);
      frame = requestAnimationFrame(autoScroll);
    };
    const finish = (commit: boolean) => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onCancel);
      window.removeEventListener('contextmenu', onMenu, true);
      cancelRef.current = () => {};
      if (!activeRef.current) return;
      activeRef.current = false;
      endedAtRef.current = Date.now();
      setDrag(null);
      if (commit) dropRef.current(payload, last.x, last.y);
    };
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      last = { x: ev.clientX, y: ev.clientY };
      if (activeRef.current) {
        setDrag({ payload, ...last });
        return;
      }
      const distance = Math.hypot(last.x - origin.x, last.y - origin.y);
      if (touch && distance > TOUCH_SLOP) finish(false);
      else if (!touch && distance > MOUSE_SLOP) activate();
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      last = { x: ev.clientX, y: ev.clientY };
      finish(true);
    };
    const onCancel = () => finish(false);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || !activeRef.current) return;
      ev.preventDefault();
      ev.stopPropagation();
      // the release after Esc must not count as a click
      window.addEventListener('pointerup', () => (endedAtRef.current = Date.now()), { once: true, capture: true });
      finish(false);
    };
    const onMenu = (ev: Event) => {
      if (touch) ev.preventDefault();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onCancel);
    window.addEventListener('contextmenu', onMenu, true);
    cancelRef.current = () => finish(false);
    if (touch) timer = window.setTimeout(activate, LONG_PRESS_MS);
  };

  return { drag, start, justDragged: () => Date.now() - endedAtRef.current < 300 };
}

export function elementAt(root: HTMLElement | null, selector: string, x: number, y: number): HTMLElement | null {
  for (const node of Array.from(root?.querySelectorAll<HTMLElement>(selector) || [])) {
    const box = node.getBoundingClientRect();
    if (x >= box.left && x < box.right && y >= box.top && y < box.bottom) return node;
  }
  return null;
}
