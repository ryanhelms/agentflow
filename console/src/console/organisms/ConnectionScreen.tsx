import { useEffect, useRef, useState } from 'react';
import { usePart, useStore } from '../../sdk/core';
import type { ConfigApi } from '../../sdk/config';
import type { RealConfig } from '../../sdk/config/real';
import { Brand } from '../atoms';
import { PROVIDER_ROLES, type HostApi } from '../host';
import type { BuiltInView, ConsoleApi } from '../part';

/** The screen `agentflow ui --screen NAME` opens for each page, and its name in a chat request. */
const REOPEN: Readonly<Record<BuiltInView, readonly [screen: string, name: string]>> = {
  overview: ['overview', 'repository overview'], settings: ['settings', 'settings'], plugins: ['plugins', 'plugins page'],
  harnesses: ['harnesses', 'harnesses page'], ai: ['ai', 'AI sessions page'],
  flow: ['configuration', 'configuration editor'], pipeline: ['configuration', 'configuration editor'], files: ['configuration', 'configuration editor'],
  sdk: ['overview', 'repository overview'], components: ['overview', 'repository overview'],
};

/** What reopens the Settings group an address names: Providers with its role, Autonomy, or Settings. */
function reopenSettings(hash: string): readonly [screen: string, name: string] {
  const [name, query] = hash.slice(1).split('?');
  if (name === 'autonomy') return ['autonomy', 'autonomy settings'];
  if (name !== 'providers') return ['settings', 'settings'];
  const role = new URLSearchParams(query ?? '').get('role') || '';
  if (!PROVIDER_ROLES.includes(role)) return ['providers', 'provider editor'];
  return ['providers --role ' + role, role.replace(/^devops\./, '').replaceAll('_', ' ') + ' provider editor'];
}

/** Copy a node's text. Where the browser refuses, select it so the reader can copy it. */
async function copyText(node: HTMLElement | null, success: string): Promise<string> {
  if (!node) return '';
  try {
    await navigator.clipboard.writeText(node.textContent || '');
    return success;
  } catch {
    const range = document.createRange();
    range.selectNodeContents(node);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return 'Text selected. Use your browser’s Copy command.';
  }
}

/** Save text as a file of the reader's own. */
function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** What the terminal command does: with staged edits in this tab, it brings them back. */
function Instructions({ real }: { real: RealConfig }) {
  const staged = useStore(real.store, (s) => Object.keys(s.drafts).length > 0);
  return <>{staged ? 'Run this command in the same worktree to resume its saved edits.' : 'Run this command in the worktree you want to manage.'}</>;
}

/** The edits staged in this tab, each with a button that saves a copy: they are not in the repository yet. */
function StagedEdits({ real }: { real: RealConfig }) {
  const drafts = useStore(real.store, (s) => s.drafts);
  const paths = Object.keys(drafts);
  if (!paths.length) return null;
  return (
    <section id="reconnect-drafts" aria-labelledby="draft-recovery-title">
      <h2 id="draft-recovery-title">Staged edits in this tab</h2>
      <p>Download a local copy before switching tabs or closing this one.</p>
      <div className="conn-drafts" id="draft-downloads">
        {paths.map((path) => <button key={path} type="button" className="btn" onClick={() => downloadText(path.split('/').pop() || 'draft.txt', drafts[path]?.content ?? '')}>Download {path}</button>)}
      </div>
    </section>
  );
}

/**
 * The opening screen while the console connects, and the reconnect help when it has no session:
 * a request to paste into the Agent Commander chat, the terminal command, and "Try again".
 * It covers the console, which stays loaded underneath but cannot be reached.
 */
export function ConnectionScreen() {
  const host = usePart<HostApi>('daemon'), con = usePart<ConsoleApi>('console'), cfg = usePart<ConfigApi>('config');
  const hs = useStore(host.store);
  const view = useStore(con.store, (s) => s.view);
  const [feedback, setFeedback] = useState('');
  const title = useRef<HTMLHeadingElement>(null), prompt = useRef<HTMLParagraphElement>(null), command = useRef<HTMLElement>(null);
  const was = useRef(hs.phase);
  const away = hs.phase !== 'connected';
  const name = hs.loaded?.repository || hs.repository || hs.loaded?.root?.split(/[\\/]/).pop() || 'Local checkout';

  useEffect(() => {
    const app = document.getElementById('app');
    if (app) app.inert = away;
    // leaving the console: the reader lands on the reason
    if (hs.phase === 'reconnect' && was.current === 'connected') title.current?.focus();
    if (!away) setFeedback('');
    was.current = hs.phase;
  }, [hs.phase, away]);
  useEffect(() => {
    if (!hs.real) return; // the demo keeps its own title
    document.title = hs.phase === 'reconnect' ? 'Reconnect · agentflow' : hs.phase === 'connected' ? name + ' · agentflow' : 'agentflow · Repository console';
  }, [hs.phase, hs.real, name]);

  if (!away) return null;
  const real = cfg.real();
  // A page a plugin registered reopens on the overview: `agentflow ui` has no screen of that name.
  const [screen, what] = view === 'settings' ? reopenSettings(location.hash) : Object.entries(REOPEN).find(([id]) => id === view)?.[1] ?? REOPEN.overview;
  return (
    <main id="connection" className="conn-screen" aria-labelledby="connection-title">
      <div className="conn-brand"><Brand /></div>
      <div className="conn-card">
        <h1 id="connection-title" tabIndex={-1} ref={title}>{hs.phase === 'reconnect' ? 'Reconnect to agentflow' : 'Opening your console…'}</h1>
        <p id="connection-message" role="status" aria-live="polite">{hs.phase === 'reconnect' ? hs.reason : ''}</p>
        {hs.phase === 'reconnect' ? (
          <div id="connection-options">
            <section aria-labelledby="chat-reconnect">
              <h2 id="chat-reconnect">Ask Agent Commander</h2>
              <p>Paste this request into the chat for your repository.</p>
              <p className="conn-example" id="chat-prompt" ref={prompt}>Open the agentflow {what} for this repository.</p>
              <button id="copy-prompt" type="button" className="btn btn-primary" onClick={async () => setFeedback(await copyText(prompt.current, 'Chat request copied.'))}>Copy chat request</button>
            </section>
            <section aria-labelledby="terminal-reconnect">
              <h2 id="terminal-reconnect">Open from your terminal</h2>
              <p id="terminal-instructions">{real ? <Instructions real={real} /> : 'Run this command in the worktree you want to manage.'}</p>
              <code className="conn-example" id="reconnect-command" ref={command}>agentflow ui --screen {screen}</code>
              <button id="copy-command" type="button" className="btn" onClick={async () => setFeedback(await copyText(command.current, 'Command copied.'))}>Copy command</button>
            </section>
            {real ? <StagedEdits real={real} /> : null}
            <p id="connection-feedback" role="status" aria-live="polite">{feedback}</p>
            {hs.signed ? <button id="connection-retry" type="button" className="btn" disabled={hs.loading} onClick={() => void host.retry()}>Try again</button> : null}
          </div>
        ) : null}
      </div>
    </main>
  );
}
