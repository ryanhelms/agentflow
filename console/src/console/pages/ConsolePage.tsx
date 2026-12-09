import { useEffect, useRef, type ReactNode } from 'react';
import { useCatalog, usePart, useSdk, useStore } from '../../sdk/core';
import type { ConfigApi } from '../../sdk/config';
import type { DiagramApi } from '../../sdk/diagram';
import { Glyph, TipLayer, Toasts, type UiApi } from '../../sdk/ui';
import { Button } from '@agentflow/design-components/atoms';
import { ConsoleTemplate } from '../templates';
import { BottomDock, RightDock, focusDock, useStageSize } from '../organisms/Dock';
import { ConnectionScreen } from '../organisms/ConnectionScreen';
import { Dialogs } from '../organisms/Dialogs';
import { LiveAnnouncer } from '../organisms/OverviewPage';
import { NavigationNote } from '../organisms/NavigationNote';
import { Rail } from '../organisms/Rail';
import { StatusBar } from '../organisms/StatusBar';
import { TopBar } from '../organisms/TopBar';
import { HOME, STRIP, clampDock, type ConsoleApi, type ScreenItem, type Side } from '../part';
import type { HostApi } from '../host';

const typingIn = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
};

/** Every page is its own organism. */
const pageOf = (v: ScreenItem): ReactNode => <v.Page />;

/** The console: the template filled with organisms, plus the shortcuts and the address. */
export function ConsolePage() {
  const sdk = useSdk();
  const con = usePart<ConsoleApi>('console'), cfg = usePart<ConfigApi>('config'), ui = usePart<UiApi>('ui');
  const cs = useStore(con.store);
  const host = usePart<HostApi>('daemon');
  const phase = useStore(host.store, state => state.phase);


  // the address names the page (#overview, #flow, ...); back and forward move between pages
  useEffect(() => {
    const fromHash = () => {
      const address = location.hash;
      const name = address.slice(1).split('?')[0] ?? '';
      const v = name === 'providers' || name === 'autonomy' ? 'settings' : name;
      if (con.screens().some((x) => x.id === v) && v !== con.store.get().view) {
        con.go({ view: v });
        if (v === 'settings' && address !== '#settings') history.replaceState(null, '', address);
      }
    };
    fromHash();
    addEventListener('hashchange', fromHash);
    return () => removeEventListener('hashchange', fromHash);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // The address may just have chosen another page (a launch for Providers or Autonomy on a
    // new page): the page drawn here is then out of date, and its name would replace that address.
    if (con.store.get().view !== cs.view) return;
    const name = location.hash.slice(1).split('?')[0] ?? '';
    const settingsAddress = cs.view === 'settings' && ['settings', 'providers', 'autonomy'].includes(name);
    if (!settingsAddress && name !== cs.view) { try { history.replaceState(null, '', '#' + cs.view); } catch { /* the frame may refuse */ } }
  }, [cs.view]);
  // a new page takes the focus to its heading, so a keyboard or screen reader user lands on it
  const shown = useRef(cs.view);
  const focusPending = useRef(false);
  useEffect(() => {
    if (shown.current !== cs.view) {
      shown.current = cs.view;
      focusPending.current = true;
    }
    if (!focusPending.current || phase !== 'connected') return;
    // ConnectionScreen clears the shell's inert state in its own effect. Wait
    // for that commit before focusing the newly visible page.
    const frame = requestAnimationFrame(() => {
      const page = document.getElementById('v-' + cs.view);
      const heading = page?.querySelector<HTMLElement>('h1[tabindex]') || page;
      if (!heading) return;
      heading.focus({ preventScroll: true });
      if (document.activeElement === heading) focusPending.current = false;
    });
    return () => cancelAnimationFrame(frame);
  }, [cs.view, phase]);

  // shortcuts
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const k = e.key, mod = e.metaKey || e.ctrlKey, typing = typingIn(e.target);
      const s = con.store.get();
      if (mod && k.toLowerCase() === 'k') { e.preventDefault(); con.palette({}); return; }
      if (mod && k.toLowerCase() === 's') { e.preventDefault(); if (!s.dialog) con.open({ dialog: 'save' }); return; }
      if (mod && k.toLowerCase() === 'z' && !typing && !s.dialog) { e.preventDefault(); const real = cfg.real(); if (real) void (e.shiftKey ? real.redo() : real.undo()); else if (e.shiftKey) cfg.redo(); else cfg.undo(); return; }
      if (k === 'Escape') {
        if (s.palette) { con.palette({ open: false }); return; }
        if (s.dialog) return; // the dialog closes itself
        if (typing) { (e.target as HTMLElement).blur(); return; }
        if (s.walk) { con.walk(); return; }
        if (s.focus) { con.focus({ on: false }); return; }
        if (con.hideFloating()) return;
        if (s.sel) con.select({});
        return;
      }
      if (typing || mod || e.altKey || s.dialog || s.palette) return;
      const screens = con.screens();
      const view = (i: number) => () => { const screen = screens[i]; if (screen) con.go({ view: screen.id }); };
      // the AI sessions page has no docks: their keys do nothing there
      const docks = s.view !== 'ai';
      // a flyout opened by a key takes the focus, so Tab moves through it and Esc closes it
      const into = (side: Side) => { const d = con.store.get()[side]; if (d.open && !d.pin) focusDock(side); };
      const map: Record<string, () => void> = {
        ...Object.fromEntries(screens.map((_, i) => [String(i + 1), view(i)])),
        f: () => { if (s.view === 'flow' && sdk.has('diagram')) sdk.use<DiagramApi>('diagram').fit(); },
        r: () => con.walk(),
        i: () => {
          if (!docks) return;
          if (s.right.open && s.right.tab === 'inspector' && !s.focus) con.toggleDock({ side: 'right' }); else { con.openDock({ side: 'right', tab: 'inspector' }); into('right'); }
        },
        b: () => { if (docks && con.toggleDock({ side: 'bottom' })) into('bottom'); },
        a: () => {
          if (!docks || !sdk.has('assistant')) return;
          if (s.right.open && s.right.tab === 'assistant' && !s.focus) con.toggleDock({ side: 'right' });
          else { con.openDock({ side: 'right', tab: 'assistant' }); setTimeout(() => document.getElementById('chatin')?.focus(), 60); }
        },
        '.': () => con.focus({}),
        '?': () => con.open({ dialog: 'help' }),
      };
      const fn = map[k.length === 1 ? k.toLowerCase() : k];
      if (fn) { e.preventDefault(); fn(); }
    };
    document.addEventListener('keydown', keys);
    return () => document.removeEventListener('keydown', keys);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pinned = (d: typeof cs.right) => d.open && d.pin && !cs.focus;
  // The AI session's permission cards and side-by-side comparisons need the full page width.
  const aiPage = cs.view === 'ai';
  // Each dock keeps a strip of tabs on its edge, except in focus mode and on the AI sessions page.
  const strips = !aiPage && !cs.focus;
  const stage = useStageSize();
  const fit = (side: Side, size: number) => (stage.w ? clampDock(side, size, stage) : size);
  const rw = fit('right', cs.right.size), bh = fit('bottom', cs.bottom.size);
  // The pages are what the console.screen seam holds; the catalog redraws this when one is added or taken away.
  useCatalog();
  const views = con.screens().filter((v) => (v.id === 'plugins' ? sdk.has('plugins') : true));
  // A page that was taken away while it was open gives way to the first page.
  const gone = views.length > 0 && !views.some((v) => v.id === cs.view);
  useEffect(() => { if (gone) con.go({ view: HOME }); }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <ConsoleTemplate
        frame={{ focus: cs.focus, rw, bh, ir: !aiPage && pinned(cs.right) ? rw : 0, ib: !aiPage && pinned(cs.bottom) ? bh : 0,
          rs: strips ? STRIP : 0, bs: strips && con.panels().length ? STRIP : 0 }}
        top={<TopBar />}
        rail={<Rail />}
        status={<StatusBar />}
        current={cs.view}
        pages={views.map((v) => ({ id: v.id, label: v.name, node: pageOf(v) }))}
        right={aiPage ? null : <RightDock />}
        bottom={aiPage ? null : <BottomDock />}
        exit={cs.focus ? <div className="exitfocus"><Button size="sm" onClick={() => con.focus({ on: false })}><Glyph name="shrink" size={12} />Leave focus mode</Button></div> : null}
        overlays={<Dialogs />}
      />
      <ConnectionScreen />
      <NavigationNote />
      <LiveAnnouncer />
      <Toasts />
      <TipLayer />
    </>
  );
}
