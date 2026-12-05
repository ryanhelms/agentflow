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

export interface UiState {
  toasts: ToastItem[];
  theme: Theme;
}

export const themeChanged = event('ui.theme.changed', { theme: t.enum('dark', 'light') },
  { title: 'The theme changed', desc: 'Interface only. It stays in the browser.', visibility: 'private', delivery: 'transient', example: { theme: 'light' } });

function systemTheme(): Theme {
  const set = document.documentElement.dataset.theme;
  if (set === 'dark' || set === 'light') return set;
  try { return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; } catch { return 'dark'; }
}

function setup(ctx: PartContext) {
  const { port } = ctx;
  const store = createStore<UiState>({ toasts: [], theme: systemTheme() });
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

  // the host page or the system may change the theme at any time
  const watch = new MutationObserver(() => applyTheme(systemTheme()));
  watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  let media: MediaQueryList | null = null;
  const onMedia = () => applyTheme(systemTheme());
  try { media = window.matchMedia('(prefers-color-scheme: light)'); media.addEventListener('change', onMedia); } catch { media = null; }
  ctx.onStop(() => { watch.disconnect(); media?.removeEventListener('change', onMedia); timers.forEach((tm) => clearTimeout(tm)); });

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
    setTheme: command<{ theme: Theme }, void>({
      title: 'Set light or dark', fields: { theme: t.enum('dark', 'light') },
      run({ theme }) { document.documentElement.dataset.theme = theme; applyTheme(theme); },
    }),
    toggleTheme: command<void, Theme>({
      title: 'Switch light and dark',
      run() {
        const theme: Theme = store.get().theme === 'dark' ? 'light' : 'dark';
        document.documentElement.dataset.theme = theme;
        applyTheme(theme);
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
