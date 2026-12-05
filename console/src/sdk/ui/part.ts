/**
 * SDK part "ui": the design-system binding. It owns the theme and the notices, and it ships the
 * console's atoms and molecules, which are built on the agentflow design system.
 *
 * Any part can show a notice with the `ui.toast` command. A notice may carry one action, and the
 * action is itself a command, so nothing in a notice calls another part directly.
 */
import { command, createStore, definePart, event, t, type PartContext } from '../core';

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'neutral';
export type Theme = 'dark' | 'light';

export interface ToastAction {
  label: string;
  command: string;
  input?: unknown;
}

export interface ToastItem {
  id: number;
  text: string;
  tone: Tone;
  ms: number;
  action?: ToastAction;
}

/** What the reader chose. `system` follows the operating system. */
export type Appearance = 'system' | 'light' | 'dark';

export interface UiState {
  toasts: ToastItem[];
  theme: Theme;
  appearance: Appearance;
}

/** The classic console stores the choice under the same key, so both consoles agree. */
const APPEARANCE_KEY = 'agentflow.appearance';
const asAppearance = (v: unknown): Appearance => (v === 'light' || v === 'dark' ? v : 'system');
function storedAppearance(): Appearance {
  try { return asAppearance(localStorage.getItem(APPEARANCE_KEY)); } catch { return 'system'; }
}

export const themeChanged = event('ui.theme.changed', { theme: t.enum('dark', 'light') },
  { title: 'The theme changed', desc: 'Interface only. It stays in the browser.', visibility: 'private', delivery: 'transient', example: { theme: 'light' } });

function systemTheme(): Theme {
  try { return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; } catch { return 'dark'; }
}
/** The theme on the page: `public/assets/appearance.js` set it before the first paint. */
function pageTheme(): Theme {
  const set = document.documentElement.dataset.theme;
  return set === 'dark' || set === 'light' ? set : systemTheme();
}

function setup(ctx: PartContext) {
  const { port } = ctx;
  const store = createStore<UiState>({ toasts: [], theme: pageTheme(), appearance: storedAppearance() });
  let seq = 0;
  const timers = new Map<number, ReturnType<typeof setTimeout>>();

  const drop = (id: number) => {
    const tm = timers.get(id);
    if (tm) clearTimeout(tm);
    timers.delete(id);
    store.set((s) => ({ ...s, toasts: s.toasts.filter((x) => x.id !== id) }));
  };
  const applyTheme = (theme: Theme) => {
    if (store.get().theme === theme) return;
    store.patch({ theme });
    port.publish(themeChanged, { theme });
  };

  // the choice decides the theme; with `system` the operating system does
  const paint = () => {
    const mode = store.get().appearance;
    const theme = mode === 'system' ? systemTheme() : mode;
    if (document.documentElement.dataset.theme !== theme) document.documentElement.dataset.theme = theme;
    applyTheme(theme);
  };
  const choose = (appearance: Appearance, remember = true) => {
    if (store.get().appearance !== appearance) store.patch({ appearance });
    if (remember) { try { localStorage.setItem(APPEARANCE_KEY, appearance); } catch { /* the choice still applies to this tab */ } }
    paint();
  };
  paint();

  // the host page may set the theme, the system may change, and another tab may choose
  const watch = new MutationObserver(() => applyTheme(pageTheme()));
  watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  let media: MediaQueryList | null = null;
  const onMedia = () => paint();
  try { media = window.matchMedia('(prefers-color-scheme: dark)'); media.addEventListener('change', onMedia); } catch { media = null; }
  const onStorage = (e: StorageEvent) => { if (e.key === APPEARANCE_KEY || e.key === null) choose(asAppearance(e.newValue), false); };
  window.addEventListener('storage', onStorage);
  ctx.onStop(() => { watch.disconnect(); media?.removeEventListener('change', onMedia); window.removeEventListener('storage', onStorage); timers.forEach((tm) => clearTimeout(tm)); });

  const api = ctx.commands({
    toast: command<{ text: string; tone?: Tone; ms?: number; action?: ToastAction }, number>({
      title: 'Show a notice',
      desc: 'One line, shown for a few seconds. It may offer one action, which is a command.',
      fields: { text: t.string, tone: t.opt(t.enum('ok', 'warn', 'bad', 'info', 'neutral')), ms: t.opt(t.number), action: t.opt(t.object({ label: t.string, command: t.string, input: t.opt(t.any) })) },
      run({ text, tone, ms, action }) {
        const id = ++seq;
        const item: ToastItem = { id, text, tone: tone || 'info', ms: ms || 4200, action };
        store.set((s) => ({ ...s, toasts: [...s.toasts.slice(-2), item] }));
        timers.set(id, setTimeout(() => drop(id), item.ms));
        return id;
      },
    }),
    dismiss: command<{ id: number }, void>({ title: 'Close a notice', fields: { id: t.number }, run: ({ id }) => drop(id) }),
    setAppearance: command<{ appearance: Appearance }, void>({
      title: 'Choose light, dark or the system appearance', desc: 'Remembered in this browser, for this console and the classic one.',
      fields: { appearance: t.enum('system', 'light', 'dark') },
      run({ appearance }) { choose(appearance); },
    }),
    setTheme: command<{ theme: Theme }, void>({
      title: 'Set light or dark', fields: { theme: t.enum('dark', 'light') },
      run({ theme }) { choose(theme); },
    }),
    toggleTheme: command<void, Theme>({
      title: 'Switch light and dark',
      run() {
        const theme: Theme = store.get().theme === 'dark' ? 'light' : 'dark';
        choose(theme);
        return theme;
      },
    }),
    copy: command<{ text: string; what?: string }, void>({
      title: 'Copy text',
      desc: 'Copies to the clipboard. Where the browser refuses, the text is shown instead so it can be selected.',
      fields: { text: t.string, what: t.opt(t.string) },
      run({ text, what }) {
        const done = () => { api.toast({ text: `${what || 'Text'} copied.`, tone: 'ok' }); };
        const shown = () => { api.toast({ text, ms: 6000 }); };
        try { navigator.clipboard.writeText(text).then(done, shown); } catch { shown(); }
      },
    }),
  });

  return { store, ...api };
}

export type UiApi = ReturnType<typeof setup>;

export const uiPart = definePart<UiApi>({
  id: 'ui',
  title: 'Interface kit',
  version: '0.1.0',
  desc: 'Atoms and molecules on the agentflow design system, the theme and the notices.',
  fixed: true,
  events: [themeChanged],
  setup,
});
