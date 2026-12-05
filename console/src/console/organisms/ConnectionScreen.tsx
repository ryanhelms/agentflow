import { useEffect, useRef, useState } from 'react';
import { usePart, useStore } from '../../sdk/core';
import { Brand } from '../atoms';
import type { HostApi } from '../host';
import type { BuiltInView, ConsoleApi } from '../part';

/** The screen `agentflow ui --screen NAME` opens for each page, and its name in a chat request. */
const REOPEN: Readonly<Record<BuiltInView, readonly [screen: string, name: string]>> = {
  overview: ['overview', 'repository overview'], settings: ['providers', 'settings'], plugins: ['plugins', 'plugins page'],
  harnesses: ['harnesses', 'harnesses page'], ai: ['ai', 'AI sessions page'],
  flow: ['configuration', 'configuration editor'], pipeline: ['configuration', 'configuration editor'], files: ['configuration', 'configuration editor'],
  sdk: ['overview', 'repository overview'], components: ['overview', 'repository overview'],
};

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

/**
 * The opening screen while the console connects, and the reconnect help when it has no session:
 * a request to paste into the Agent Commander chat, the terminal command, and "Try again".
 * It covers the console, which stays loaded underneath but cannot be reached.
 */
export function ConnectionScreen() {
  const host = usePart<HostApi>('daemon'), con = usePart<ConsoleApi>('console');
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
  // A page a plugin registered reopens on the overview: the classic console has no screen of that name.
  const [screen, what] = Object.entries(REOPEN).find(([id]) => id === view)?.[1] ?? REOPEN.overview;
  return (
    <main id="connection" className="conn" aria-labelledby="connection-title">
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
              <p id="terminal-instructions">Run this command in the worktree you want to manage.</p>
              <code className="conn-example" id="reconnect-command" ref={command}>agentflow ui --screen {screen}</code>
              <button id="copy-command" type="button" className="btn" onClick={async () => setFeedback(await copyText(command.current, 'Command copied.'))}>Copy command</button>
            </section>
            <p id="connection-feedback" role="status" aria-live="polite">{feedback}</p>
            {hs.signed ? <button id="connection-retry" type="button" className="btn" disabled={hs.loading} onClick={() => void host.retry()}>Try again</button> : null}
          </div>
        ) : null}
      </div>
    </main>
  );
}
