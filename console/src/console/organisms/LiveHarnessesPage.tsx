import { useEffect, useRef } from 'react';
import { usePart, useStore } from '../../sdk/core';
import type { HostApi } from '../host';
import { EXAMPLES, type ConsoleApi } from '../part';
import { announce } from '../live/announce';
import { OFFLINE_NOTES } from '../live/overview';
import { createHarnesses } from '../live/harnesses';

/** The original Harnesses controller, fed by the repository stream. */
/** In the demo the page is drawn only while it is open, so its forms are not part of every example page. */
export function LiveHarnessesPage() {
  const open = useStore(usePart<ConsoleApi>('console').store, (c) => c.view === 'harnesses');
  return EXAMPLES && !open ? null : <LiveLiveHarnessesPageBody />;
}

function LiveLiveHarnessesPageBody() {
  const host = usePart<HostApi>('daemon');
  const con = usePart<ConsoleApi>('console');
  const hs = useStore(host.store), cs = useStore(con.store);
  const root = useRef<HTMLDivElement>(null);
  const controller = useRef<ReturnType<typeof createHarnesses> | null>(null);
  const previous = useRef<unknown>(null);
  const visible = useRef(false); visible.current = cs.view === 'harnesses' && hs.phase === 'connected';
  useEffect(() => {
    const made = createHarnesses({ root: root.current, request: host.request, announce, settingsRoute: (group: string) => '#settings?group=' + encodeURIComponent(group), visible: () => visible.current });
    controller.current = made;
    return () => { made.stop(); controller.current = null; };
  }, [host]);
  useEffect(() => { const raw = hs.live.harnesses; controller.current?.show(raw, !!previous.current && !!raw); previous.current = raw; }, [hs.live.harnesses]);
  useEffect(() => { controller.current?.status({state: hs.stream.state, offline: OFFLINE_NOTES[hs.stream.reason || ''] || '', ready: hs.ready, present: !!hs.live.harnesses}); }, [hs.stream, hs.ready, hs.live.harnesses]);
  useEffect(() => { controller.current?.tick(); }, [cs.view]);
  return <div className="live-harnesses-page" ref={root}>
        <section id="page-harnesses" aria-labelledby="harnesses-title">
          <div className="page-heading"><h1 id="harnesses-title" tabIndex={-1}>Harnesses</h1><p>A harness is a coding agent on this computer that speaks the Agent Client Protocol (ACP). Agentflow finds harnesses on your PATH and checks that each one answers. It never installs one, and this page starts no session.</p></div>
          <p id="harnesses-note" className="live-note" hidden></p>
          <p id="harnesses-wait" className="muted">Waiting for live updates…</p>
          <div id="harnesses-body" hidden>
            <div id="harnesses-detector" className="notice error hn-off" hidden>
              <p><strong>This console daemon does not detect harnesses, so the page has nothing live to show.</strong></p>
              <p>Update Agentflow, then stop the console and open it again with <code>agentflow ui</code>. Until then, list your harnesses in a terminal.</p>
              <pre data-command>agentflow ai harnesses</pre>
            </div>
            <section className="panel hn-header" aria-labelledby="harnesses-detection-title">
              <div className="hn-bar">
                <div>
                  <h2 id="harnesses-detection-title">Detection</h2>
                  <p id="harnesses-summary" className="muted hn-summary" hidden></p>
                </div>
                <div className="hn-probe">
                  <button id="harnesses-probe" className="button primary" type="button" aria-describedby="harnesses-probe-status harnesses-probe-hint">Probe now</button>
                  <p id="harnesses-probe-status" className="hn-probe-status"></p>
                </div>
              </div>
              <p id="harnesses-probe-hint" className="muted hn-hint">A probe starts each harness found once, asks it one question (ACP <code>initialize</code>) and stops it. It also runs the harness's own sign-in status command where Agentflow has a verified one. A harness a plugin added is skipped: probe it with its own card's Probe now.</p>
              <p id="harnesses-probe-error" className="notice error" hidden></p>
              <dl className="hn-detection">
                <div><dt>Registry copy</dt><dd id="harnesses-registry">Not reported</dd></div>
                <div><dt>Automatic probes</dt><dd><span id="harnesses-auto" className="fact"><span className="state-mark" aria-hidden="true"></span><span className="fact-text"></span></span> <span id="harnesses-auto-detail" className="muted"></span></dd></div>
                <div><dt>Settings</dt><dd>Automatic probes, the sign-in check and harness overrides are changed on the Settings page. <a href="#settings?group=ai" data-settings>Open AI harnesses in Settings</a></dd></div>
              </dl>
              <div id="harnesses-problems" className="notice error hn-problems" hidden>
                <p><strong id="harnesses-problems-title"></strong></p>
                <ul id="harnesses-problem-list" aria-labelledby="harnesses-problems-title"></ul>
                <p className="hn-hint">Agentflow ignores a definition it refuses. Fix it under Harness overrides on the <a href="#settings?group=ai" data-settings>Settings page</a>, or in the plugin that added it.</p>
              </div>
              <details id="harnesses-skipped" className="hn-skipped" hidden>
                <summary id="harnesses-skipped-title"></summary>
                <p className="muted hn-hint">Agentflow does not look for harnesses in these folders of your PATH. If you trust a harness there, name it by its full path under Harness overrides in Settings.</p>
                <ul id="harnesses-skipped-list" aria-labelledby="harnesses-skipped-title"></ul>
              </details>
            </section>
            <section id="harnesses-ready" className="hn-group" aria-labelledby="harnesses-ready-title" hidden>
              <h2 id="harnesses-ready-title">Ready <span id="harnesses-ready-count" className="hn-count"></span></h2>
              <p id="harnesses-ready-none" className="muted">No harness is ready yet. A harness is ready when it is installed and has answered a probe.</p>
              <ul id="harnesses-ready-list" className="hn-list" aria-labelledby="harnesses-ready-title"></ul>
            </section>
            <section id="harnesses-attention" className="hn-group" aria-labelledby="harnesses-attention-title" hidden>
              <h2 id="harnesses-attention-title" tabIndex={-1}>Needs attention <span id="harnesses-attention-count" className="hn-count"></span></h2>
              <p id="harnesses-attention-none" className="muted">Nothing needs attention.</p>
              <ul id="harnesses-attention-list" className="hn-list" aria-labelledby="harnesses-attention-title"></ul>
            </section>
            <section id="harnesses-empty" className="panel hn-empty" aria-labelledby="harnesses-empty-title" hidden>
              <div className="section-heading"><h2 id="harnesses-empty-title">No ACP harnesses found on your PATH</h2></div>
              <p>Install a harness yourself, for example Gemini CLI, or an ACP adapter for a CLI you already use. This page shows it as soon as it is on the PATH of the console daemon. To see every harness Agentflow knows and how to install each one, run this in a terminal.</p>
              <pre data-command>agentflow ai harnesses --all</pre>
              <p>If a harness is installed and does not show here, this lists what Agentflow checked and what it skipped.</p>
              <pre data-command>agentflow ai doctor</pre>
            </section>
          </div>
        </section>
  </div>;
}
