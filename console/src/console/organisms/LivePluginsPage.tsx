import { useEffect, useRef } from 'react';
import { usePart, useStore } from '../../sdk/core';
import type { HostApi } from '../host';
import { EXAMPLES, type ConsoleApi } from '../part';
import { announce } from '../live/announce';
import { ACTION_NAMES, OFFLINE_NOTES } from '../live/overview';
import { createPlugins } from '../live/plugins';

/** The original Plugins controller, fed by repository stream states. */
/** In the demo the page is drawn only while it is open, so its forms are not part of every example page. */
export function LivePluginsPage() {
  const open = useStore(usePart<ConsoleApi>('console').store, (c) => c.view === 'plugins');
  return EXAMPLES && !open ? null : <LiveLivePluginsPageBody />;
}

function LiveLivePluginsPageBody() {
  const host = usePart<HostApi>('daemon');
  const con = usePart<ConsoleApi>('console');
  const hs = useStore(host.store), cs = useStore(con.store);
  const root = useRef<HTMLDivElement>(null);
  const controller = useRef<ReturnType<typeof createPlugins> | null>(null);
  const previous = useRef<{ plugins: unknown; approvals: unknown }>({ plugins: null, approvals: null });
  const visible = useRef(false); visible.current = cs.view === 'plugins';
  useEffect(() => {
    const made = createPlugins({ root: root.current, announce, actionName: (action: string) => ACTION_NAMES[action], visible: () => visible.current });
    controller.current = made;
    return () => { made.stop(); controller.current = null; };
  }, []);
  useEffect(() => { const raw = hs.live.plugins; controller.current?.show(raw, !!previous.current.plugins && !!raw); previous.current.plugins = raw; }, [hs.live.plugins]);
  useEffect(() => { const raw = hs.live.approvals; controller.current?.showApprovals(raw, !!previous.current.approvals && !!raw); previous.current.approvals = raw; }, [hs.live.approvals]);
  useEffect(() => { controller.current?.status({state: hs.stream.state, offline: OFFLINE_NOTES[hs.stream.reason || ''] || '', ready: hs.ready, present: !!hs.live.plugins}); }, [hs.stream, hs.ready, hs.live.plugins]);
  useEffect(() => { controller.current?.tick(); }, [cs.view]);
  return <div className="live-plugins-page" ref={root}>
        <section id="page-plugins" aria-labelledby="plugins-title">
          <div className="page-heading"><h1 id="plugins-title" tabIndex={-1}>Plugins</h1><p>Plugins add event handlers and permission rules to Agentflow. They run in the console daemon on this computer, for every repository it serves.</p></div>
          <div className="notice pg-trust" role="note" aria-labelledby="plugins-trust-title">
            <p><strong id="plugins-trust-title">A plugin runs as you and is not sandboxed.</strong></p>
            <p>A process plugin is a program on this computer: it can read your files and use the network. The permissions on a card limit what a plugin does through Agentflow, not what its program does by itself. Install only plugins whose code you trust.</p>
          </div>
          <p id="plugins-note" className="live-note" hidden></p>
          <p id="plugins-wait" className="muted">Waiting for live updates…</p>
          <div id="plugins-body" hidden>
            <p id="plugins-host" className="notice error" hidden>The plugin host is not running in this console daemon, so no plugin runs. The cards show what is installed.</p>
            <div id="plugins-held" className="notice error pg-held" role="group" aria-labelledby="plugins-held-title" hidden>
              <p id="plugins-held-title"><strong>Your personal config.yml cannot be read.</strong> No plugin starts, and every write a plugin asks for is held until Agentflow can read the file again. A plugin that already runs keeps running. The cards cannot say which plugins are enabled.</p>
              <p className="pg-held-lead">What Agentflow reported, as it is:</p>
              <pre id="plugins-held-reason" className="pg-held-reason" tabIndex={0} role="group" aria-label="What Agentflow reported about config.yml"></pre>
            </div>
            <p id="plugins-summary" className="muted pg-summary" hidden></p>
            <ul id="plugins-list" className="pg-list" aria-label="Installed plugins"></ul>
            <section id="plugins-orphans" className="panel pg-orphans" aria-labelledby="plugins-orphans-title" hidden>
              <div className="section-heading"><h2 id="plugins-orphans-title">Failed deliveries of plugins no longer installed</h2></div>
              <ul id="plugins-orphan-list" className="pg-letter-list" aria-labelledby="plugins-orphans-title"></ul>
            </section>
            <section className="panel pg-add" aria-labelledby="plugins-add-title">
              <div className="section-heading"><h2 id="plugins-add-title">Add a plugin</h2></div>
              <p id="plugins-add-lead" hidden>Nothing is installed for your user on this computer.</p>
              <p>Install a plugin from a folder or a YAML file on this computer. Replace <code>PATH</code> with its location. Agentflow lists every permission the plugin asks for and waits for you to confirm.</p>
              <pre id="plugins-add-command"><code>agentflow plugin add PATH</code></pre>
              <ul className="pg-add-notes">
                <li>A new plugin is installed turned off. Turn it on in <a href="#settings">Settings</a>, in its own group.</li>
                <li>Installing and removing are commands. No button in this console can do either. An agent session can run them for you.</li>
                <li>Agentflow never downloads a plugin. It copies the files you point it to and checks them before every start.</li>
              </ul>
            </section>
          </div>
        </section>
  </div>;
}
