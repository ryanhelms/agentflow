import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Kbd } from '@agentflow/design-components/atoms';
import { overlayRoot } from '../overlay';

interface Tip {
  el: HTMLElement;
  text: string;
  hotkey?: string;
}

/**
 * Tooltips for every control that carries `data-tip`. One layer serves the whole application, so
 * icon buttons stay small and still say what they do. It appears after a short rest, for a mouse only.
 */
export function TipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let shown: HTMLElement | null = null;
    let muted: HTMLElement | null = null;
    const hide = () => { clearTimeout(timer); shown = null; setTip(null); };
    const over = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const target = e.target as Element | null;
      const el = (target?.closest?.('[data-tip]') as HTMLElement | null) || null;
      if (el !== muted) muted = null;
      if (el && (el === shown || el === muted)) return;
      clearTimeout(timer);
      if (!el) { hide(); return; }
      if (shown) hide();
      timer = setTimeout(() => {
        if (!el.isConnected || !el.dataset.tip) return;
        shown = el;
        setTip({ el, text: el.dataset.tip, hotkey: el.dataset.key });
      }, 300);
    };
    const down = (e: PointerEvent) => { hide(); muted = ((e.target as Element | null)?.closest?.('[data-tip]') as HTMLElement | null) || null; };
    document.addEventListener('pointerover', over);
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', hide, true);
    return () => { clearTimeout(timer); document.removeEventListener('pointerover', over); document.removeEventListener('pointerdown', down, true); document.removeEventListener('keydown', hide, true); };
  }, []);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !tip) return;
    if (!tip.el.isConnected) { setTip(null); return; }
    const r = tip.el.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    let x = r.left + r.width / 2 - w / 2, y = r.bottom + 6;
    if (tip.el.closest('.af-rail') && window.innerWidth > 720) { x = r.right + 8; y = r.top + r.height / 2 - h / 2; }
    else if (y + h > window.innerHeight - 4) y = r.top - h - 6;
    el.style.left = Math.max(4, Math.min(window.innerWidth - w - 4, x)) + 'px';
    el.style.top = Math.max(4, y) + 'px';
  }, [tip]);

  if (!tip) return null;
  return createPortal(<div ref={box} className="tip" role="tooltip">{tip.text}{tip.hotkey ? <Kbd>{tip.hotkey}</Kbd> : null}</div>, overlayRoot());
}
