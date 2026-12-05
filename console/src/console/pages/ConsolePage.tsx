import { useEffect, useRef, type ReactNode } from 'react';
import { usePart, useSdk, useStore } from '../../sdk/core';
import type { ConfigApi } from '../../sdk/config';
import type { DiagramApi } from '../../sdk/diagram';
import { Glyph, TipLayer, Toasts, type UiApi } from '../../sdk/ui';
import { Button } from '@agentflow/design-components/atoms';
import { ConsoleTemplate } from '../templates';
import { BottomDock, RightDock } from '../organisms/Dock';
import { ClassicPage } from '../organisms/ClassicPage';
import { AiPage } from '../organisms/AiPage';
import { ComponentsPage } from '../organisms/ComponentsPage';
import { ConnectionScreen } from '../organisms/ConnectionScreen';
import { Dialogs } from '../organisms/Dialogs';
import { FilesPage } from '../organisms/FilesPage';
import { FlowCanvas } from '../organisms/FlowCanvas';
import { LiveAnnouncer, OverviewPage } from '../organisms/OverviewPage';
import { PipelinePage } from '../organisms/PipelinePage';
import { InstalledPlugins } from '../organisms/InstalledPlugins';
// the demo keeps its example plugin manager and shows the daemon's plugins below it
import { PluginsPage } from '../organisms/PluginsPage';
import { LiveHarnessesPage } from '../organisms/LiveHarnessesPage';
import { Rail } from '../organisms/Rail';
import { SdkPage } from '../organisms/SdkPage';
import { StatusBar } from '../organisms/StatusBar';
import { SettingsPage } from '../organisms/SettingsPage';
import { TopBar } from '../organisms/TopBar';
import { EXAMPLES, VIEWS, type ConsoleApi, type Mode, type ViewItem } from '../part';
import type { HostApi } from '../host';

const modeOf = (w: number): Mode => (w <= 720 ? 'phone' : w <= 1100 ? 'tablet' : 'desk');
const typingIn = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
};

const PAGES: Record<string, () => ReactNode> = {
  ai: () => <AiPage />,
  // Settings is a live worktree page.
  settings: () => <SettingsPage />,
  harnesses: () => <LiveHarnessesPage />,
  overview: () => <OverviewPage />, flow: () => <FlowCanvas />, pipeline: () => <PipelinePage />, files: () => <FilesPage />, plugins: () => (EXAMPLES ? <><PluginsPage /><InstalledPlugins /></> : <InstalledPlugins />), sdk: () => <SdkPage />, components: () => <ComponentsPage />,
};
/** A page that is still in the classic console links there; every other page is its own organism. */
const pageOf = (v: ViewItem): ReactNode => (v.classic ? <ClassicPage view={v} /> : PAGES[v.id]?.());

/** The console: the template filled with organisms, plus the shortcuts, the screen size and the address. */
export function ConsolePage() {
  const sdk = useSdk();
  const con = usePart<ConsoleApi>('console'), cfg = usePart<ConfigApi>('config'), ui = usePart<UiApi>('ui');
  const cs = useStore(con.store);
  const host = usePart<HostApi>('daemon');
  const phase = useStore(host.store, state => state.phase);

  // screen size class, now and on resize
  useEffect(() => {
    const apply = () => { const m = modeOf(innerWidth); if (m !== con.store.get().mode) con.setMode({ mode: m }); };
    apply();
    if (con.store.get().mode === 'phone') ui.toast({ text: 'On a phone you can view and review. Editing needs a tablet or larger.', ms: 5200 });
    addEventListener('resize', apply);
    return () => removeEventListener('resize', apply);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // the address names the page (#overview, #flow, ...); back and forward move between pages
  useEffect(() => {
    const fromHash = () => {
      const address = location.hash;
      const name = address.slice(1).split('?')[0] ?? '';
      const v = name === 'providers' || name === 'autonomy' ? 'settings' : name;
      if (VIEWS.some((x) => x.id === v) && v !== con.store.get().view) {
        con.go({ view: v });
        if (v === 'settings' && address !== '#settings') history.replaceState(null, '', address);
      }
    };
    fromHash();
    addEventListener('hashchange', fromHash);
    return () => removeEventListener('hashchange', fromHash);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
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
      if (mod && k.toLowerCase() === 'z' && !typing && !s.dialog && !s.ro) { e.preventDefault(); const real = cfg.real(); if (real) void (e.shiftKey ? real.redo() : real.undo()); else if (e.shiftKey) cfg.redo(); else cfg.undo(); return; }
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
      const view = (i: number) => () => { if (VIEWS[i]) con.go({ view: VIEWS[i].id }); };
      const map: Record<string, () => void> = {
        ...Object.fromEntries(VIEWS.map((_, i) => [String(i + 1), view(i)])),
        f: () => { if (s.view === 'flow' && sdk.has('diagram')) sdk.use<DiagramApi>('diagram').fit(); },
        r: () => con.walk(),
        i: () => { if (s.right.open && s.right.tab === 'inspector') con.toggleDock({ side: 'right' }); else con.openDock({ side: 'right', tab: 'inspector' }); },
        b: () => con.toggleDock({ side: 'bottom' }),
        a: () => {
          if (!sdk.has('assistant')) return;
          if (s.right.open && s.right.tab === 'assistant') con.toggleDock({ side: 'right' });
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

  const pinned = (d: typeof cs.right) => d.open && d.pin && !cs.focus && cs.mode === 'desk';
  // The AI session's permission cards and side-by-side comparisons need the full page width.
  const aiPage = cs.view === 'ai';
  const views = VIEWS.filter((v) => (v.id === 'plugins' ? sdk.has('plugins') : true));
  return (
    <>
      <ConsoleTemplate
        frame={{ mode: cs.mode, focus: cs.focus, rw: cs.right.size, bh: cs.bottom.size, ir: !aiPage && pinned(cs.right) ? cs.right.size : 0, ib: !aiPage && pinned(cs.bottom) ? cs.bottom.size : 0 }}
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
      <LiveAnnouncer />
      <Toasts />
      <TipLayer />
    </>
  );
}
