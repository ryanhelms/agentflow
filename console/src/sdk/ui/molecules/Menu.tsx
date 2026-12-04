import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@agentflow/design-components/atoms';
import { cx } from '../cx';
import { overlayRoot } from '../overlay';
import { Glyph, type GlyphName } from '../atoms/Glyph';

export interface MenuItem {
  key?: string;
  label?: string;
  /** A second line under the label. */
  note?: string;
  /** A short detail at the right edge, in mono. */
  detail?: string;
  icon?: GlyphName;
  current?: boolean;
  disabled?: boolean;
  /** Keep the menu open after this item runs. */
  keep?: boolean;
  /** A heading row instead of an item. */
  group?: string;
  /** A plain line instead of an item, for an empty list. */
  none?: string;
  run?: () => void;
}

/** A floating list, placed under its anchor and kept on the screen. Arrow keys, Enter and Escape work without leaving the field that opened it. */
export function Menu({ anchor, items, onClose, match, right, label }: {
  anchor: HTMLElement | null;
  items: MenuItem[];
  onClose: () => void;
  /** Make the menu at least as wide as the anchor. */
  match?: boolean;
  /** Align the right edges. */
  right?: boolean;
  label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [cur, setCur] = useState(-1);
  const live = useRef({ cur, items, onClose });
  live.current = { cur, items, onClose };
  const rows = items.filter((it) => !it.group && !it.none);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchor) return;
    const r = anchor.getBoundingClientRect();
    if (match) el.style.minWidth = Math.max(190, r.width) + 'px';
    const w = el.offsetWidth, h = el.offsetHeight;
    const x = right ? r.right - w : r.left;
    let y = r.bottom + 4;
    if (y + h > window.innerHeight - 8) y = Math.max(8, r.top - h - 4);
    el.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, x)) + 'px';
    el.style.top = y + 'px';
  });

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !anchor?.contains(t)) live.current.onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      const list = live.current.items.filter((it) => !it.group && !it.none);
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); live.current.onClose(); }
      else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && list.length) {
        e.preventDefault();
        setCur((c) => (c + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length);
      } else if (e.key === 'Enter' && live.current.cur >= 0) {
        const it = list[live.current.cur];
        if (!it || it.disabled) return;
        e.preventDefault(); e.stopPropagation();
        if (!it.keep) live.current.onClose();
        it.run?.();
      } else if (e.key === 'Tab') live.current.onClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey, true); };
  }, [anchor]);

  useEffect(() => { ref.current?.querySelector('.cur')?.scrollIntoView({ block: 'nearest' }); }, [cur]);

  let n = -1;
  return createPortal(
    <div ref={ref} className="pop" role="listbox" aria-label={label} onMouseDown={(e) => e.preventDefault()}>
      {items.map((it, i) => {
        if (it.group) return <div key={'g' + i} className="gh">{it.group}</div>;
        if (it.none) return <div key={'n' + i} className="none">{it.none}</div>;
        n++;
        const at = n;
        return (
          <button key={it.key || it.label || i} type="button" role="option" aria-selected={!!it.current} className={cx((it.current || at === cur) && 'cur')} disabled={it.disabled}
            onClick={(e) => { e.stopPropagation(); if (!it.keep) onClose(); it.run?.(); }}>
            {it.icon ? <Glyph name={it.icon} size={14} /> : null}
            <span>{it.label}{it.note ? <span className="x">{it.note}</span> : null}</span>
            {it.detail ? <span className="d">{it.detail}</span> : null}
          </button>
        );
      })}
      {rows.length === 0 && !items.some((it) => it.none) ? <div className="none">Nothing to choose.</div> : null}
    </div>,
    overlayRoot(),
  );
}

/** A button that opens a menu. */
export function MenuButton({ items, children, glyph, label, tip, right, small, primary, id, disabled, className }: {
  items: MenuItem[] | (() => MenuItem[]);
  children?: ReactNode;
  glyph?: GlyphName;
  /** Accessible name, needed when the button shows only an icon. */
  label?: string;
  tip?: string;
  right?: boolean;
  small?: boolean;
  primary?: boolean;
  id?: string;
  disabled?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <span ref={ref} className="af-anchor">
      <Button id={id} variant={primary ? 'primary' : children ? 'secondary' : 'ghost'} size={small || !children ? 'sm' : 'md'} disabled={disabled}
        className={cx(!children && 'btn-icon ib', className)} aria-label={label} aria-haspopup="listbox" aria-expanded={open} data-tip={tip || (children ? undefined : label)} onClick={() => setOpen((o) => !o)}>
        {glyph ? <Glyph name={glyph} size={children ? 13 : 16} /> : null}
        {children}
      </Button>
      {open ? <Menu anchor={ref.current} items={typeof items === 'function' ? items() : items} onClose={() => setOpen(false)} right={right} label={label} /> : null}
    </span>
  );
}
