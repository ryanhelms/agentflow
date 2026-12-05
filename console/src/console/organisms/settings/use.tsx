import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { SettingsController } from '../../screens/settings/controller';
import { SEVERITY_NAMES, type Severity } from '../../screens/settings/model';

/**
 * Draw again whenever the controller changes. A change the reader made is drawn at once, so the
 * page is current when the handler returns; a change React itself started is drawn with its
 * next pass.
 */
export function useController(c: SettingsController): number {
  const [version, setVersion] = useState(c.version);
  useLayoutEffect(() => {
    setVersion(c.version);
    return c.subscribe((deferred) => {
      if (deferred) setVersion(c.version);
      else flushSync(() => setVersion(c.version));
    });
  }, [c]);
  return version;
}

/**
 * Keep keyboard focus when a part of the page goes away or moves: an element that left the page
 * hands focus to the element `fallback` names, one that only moved takes it back.
 */
export function useKeptFocus(area: RefObject<HTMLElement>, fallback: string): void {
  const active = typeof document === 'undefined' ? null : document.activeElement;
  const focused = useRef<Element | null>(null);
  focused.current = area.current && active && area.current.contains(active) ? active : null;
  useLayoutEffect(() => {
    const was = focused.current;
    if (!was || was === document.activeElement || !(was instanceof HTMLElement)) return;
    if (was.isConnected) was.focus({ preventScroll: true });
    else document.getElementById(fallback)?.focus({ preventScroll: true });
  });
}

/** A list of checks: each with the mark of its severity and the severity in words for a screen reader. */
export function Diagnostics({ id, items }: { id?: string; items: readonly { readonly severity: Severity; readonly message: string }[] }) {
  return (
    <ul className="st-diagnostics" id={id} hidden={!items.length}>
      {items.map((item, index) => (
        <li key={index + item.message} data-severity={item.severity}><span className="state-mark" aria-hidden="true" /><span className="sr-only">{SEVERITY_NAMES[item.severity]}: </span><span>{item.message}</span></li>
      ))}
    </ul>
  );
}

/** Text that hides its element when it is empty. */
export function Said({ as: Tag = 'span', id, className, text, tone }: { as?: 'span' | 'p' | 'strong'; id?: string; className?: string; text: string; tone?: string }) {
  return <Tag id={id} className={className} hidden={!text} data-tone={tone}>{text}</Tag>;
}
