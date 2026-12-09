import type { CSSProperties, ReactNode } from 'react';
import { cx } from '../../sdk/ui/cx';

/** React 18 has no `inert` prop; the attribute still works. */
const inertIf = (on: boolean) => (on ? ({ inert: '' } as Record<string, string>) : {});

export interface ConsoleRegions {
  top: ReactNode;
  rail: ReactNode;
  status: ReactNode;
  /** Every page, keyed by view id. Only the current one is shown; the others keep their state. */
  pages: Array<{ id: string; label: string; node: ReactNode }>;
  current: string;
  right: ReactNode;
  bottom: ReactNode;
  overlays?: ReactNode;
  /** Shown over the page in focus mode. */
  exit?: ReactNode;
}

export interface ConsoleFrame {
  focus: boolean;
  /** Width of the side panel and height of the bottom panel, and how much of each the page gives up. */
  rw: number;
  bh: number;
  ir: number;
  ib: number;
  /** The strips of tabs on the right and bottom edges: 0 where there is none. */
  rs: number;
  bs: number;
}

/**
 * The console's layout, and nothing else: top bar, rail, the stage with its pages and two docks,
 * each with a strip of tabs on its edge, and the status bar. Regions only: the page fills them and owns state and shortcuts.
 * Focus mode folds everything but the page. The console is desktop only: 1280 pixels is its smallest window.
 */
export function ConsoleTemplate({ top, rail, status, pages, current, right, bottom, overlays, exit, frame }: ConsoleRegions & { frame: ConsoleFrame }) {
  const vars = { '--rw': frame.rw + 'px', '--bh': frame.bh + 'px', '--ir': frame.ir + 'px', '--ib': frame.ib + 'px', '--rs': frame.rs + 'px', '--bs': frame.bs + 'px' } as CSSProperties;
  return (
    <div className={cx('app', frame.focus && 'focus')} id="app">
      {top}
      {rail}
      <main className="stage" id="stage" style={vars}>
        <div className="center" id="center">
          {pages.map((p) => (
            <section key={p.id} className={cx('view', p.id === current && 'on')} id={'v-' + p.id} tabIndex={-1} aria-label={p.label} aria-hidden={p.id !== current} {...inertIf(p.id !== current)}>
              {p.node}
            </section>
          ))}
        </div>
        {bottom}
        {right}
        {exit}
      </main>
      {status}
      {overlays}
    </div>
  );
}
