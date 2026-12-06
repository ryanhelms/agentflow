import { useEffect, useMemo, useRef } from 'react';
import { usePart, useStore } from '../../sdk/core';
import type { HostApi } from '../host';
import { EXAMPLES, type ConsoleApi } from '../part';
import { useWireState } from '../contracts/react';
import { announce } from '../live/announce';
import { ACTION_NAMES, OFFLINE_NOTES } from '../live/overview';
import { CommandBox, Fact, LiveList, LiveRow, LiveUpdateProvider, useJoinedUpdate, useMarked } from '../molecules/LiveRows';
import { useLast, useTicker } from '../screens/overview/live';
import {
  approveCommand, attention, changes, clock, counting, detail, detailBasis, letterShort, MAX_LETTERS, orphanName, plainAction, pluginApprovals, pluginsModel, said,
  settingsRoute, STATE_VIEWS, summary, TIER_VIEWS, waitingChanges, waitingKey,
  type Extension, type Letter, type Permissions, type Plugin, type Plugins, type Waiting,
} from '../screens/plugins/model';
import '../screens/plugins/readers';

/** Identifiers in a sentence: each as code, with commas between. */
function Codes({ values }: { values: readonly string[] }) {
  return <>{values.map((value, index) => <span key={value}>{index ? ', ' : ''}<code>{value}</code></span>)}</>;
}

/** What one extension of a plugin does. A deny message is the plugin's text: shown as a quotation, as text. */
function ExtensionRow({ extension }: { extension: Extension }) {
  const handler = extension.point === 'handler';
  return (
    <li>
      <p className="pg-extension-head"><span className="pg-kind">{handler ? 'Handler' : 'Permission rule'}</span>{' '}<strong>{extension.name || 'unnamed'}</strong></p>
      <ul className="pg-extension-lines">
        {handler ? (
          <>
            {extension.on.length ? <li>Reacts to <Codes values={extension.on} /></li> : null}
            {extension.invokes.length ? <li>Runs <Codes values={extension.invokes} /></li> : null}
            {extension.annotates ? <li>Adds notes to the timeline</li> : null}
            {!extension.on.length && !extension.invokes.length && !extension.annotates ? <li>Declares no events or actions</li> : null}
          </>
        ) : (
          <>
            <li>Denies matching operations with the message: <q>{extension.deny || '(no message)'}</q></li>
            <li>A rule can only deny. It never allows an operation.</li>
          </>
        )}
      </ul>
    </li>
  );
}

function PermissionRows({ permissions }: { permissions: Permissions }) {
  const rows: readonly (readonly [string, readonly string[]])[] = [['Receive events', permissions.subscribe], ['Publish events', permissions.publish], ['Run commands', permissions.invoke]];
  return <>{rows.map(([label, values]) => <div key={label}><dt>{label}</dt><dd>{values.length ? <Codes values={values} /> : <span className="muted">None</span>}</dd></div>)}</>;
}

/** One delivery that failed. `name` is given when the plugin has no card of its own. */
function LetterRow({ letter, name, now }: { letter: Letter; name: string; now: number }) {
  return (
    <li>
      <p className="pg-letter-head">
        {name ? <><strong>{name}</strong>{' '}</> : null}
        <code>{letter.type || 'unknown event'}</code>{' '}<span className="pg-letter-code">{letterShort(letter.code)}</span>{' '}
        <time dateTime={letter.at ? new Date(letter.at).toISOString() : undefined} title={letter.at ? new Date(letter.at).toLocaleString() : undefined}>{clock(letter.at, now, true)}</time>
      </p>
      {letter.event ? <p className="pg-letter-id">Event ID <code>{letter.event}</code></p> : null}
    </li>
  );
}

const RESTARTED = 'The console daemon restarted after this plugin asked, so the write that waited is gone. Approving it runs nothing: the command below refuses the request and cancels it. The plugin asks again when it next needs the write.';
/**
 * One write of a plugin that waits for the person: what it is, how long it waits, and the
 * command that approves it. The row is kept while the request waits, so its Copy button keeps
 * focus across updates.
 */
function WaitingRow({ item, now }: { item: Waiting; now: number }) {
  return (
    <li data-state={item.restarted ? 'restarted' : undefined}>
      <p className="pg-approval-head">
        <strong>{ACTION_NAMES[item.action] || plainAction(item.action)}</strong>
        {item.expires ? <>{' '}<time dateTime={new Date(item.expires).toISOString()}>{'Expires at ' + clock(item.expires, now)}</time></> : null}
      </p>
      {/* Approving a request a restart left behind would run nothing. The command is still the way to clear it. */}
      {item.restarted ? <p className="pg-approval-gone">{RESTARTED}</p> : null}
      <CommandBox key={item.restarted ? 'cancel' : 'approve'} command={approveCommand(item.id)} what={item.restarted ? 'Command that cancels the request' : 'Approve command'} onSaid={announce} />
    </li>
  );
}

const COUNTERS: readonly (readonly [name: string, label: string])[] = [['delivered', 'Events delivered'], ['dead', 'Failed deliveries'], ['dropped', 'Events dropped'], ['invocations', 'Commands run'], ['published', 'Annotations added']];

function PluginCard({ plugin, state, waiting, now }: { plugin: Plugin; state: Plugins; waiting: readonly Waiting[]; now: number }) {
  const view = STATE_VIEWS[plugin.state];
  const [tier, tierHint] = TIER_VIEWS[plugin.tier];
  const href = settingsRoute(plugin);
  // While config.yml cannot be read nobody knows whether the plugin is enabled: the link names the place, not an action.
  const known = plugin.enabled || !!state.held;
  const asked = waiting.filter((item) => item.plugin === plugin.id);
  // A request the daemon's restart left behind waits for nothing: the heading and the lead do not
  // say that it runs after an approval when no request of this card does.
  const pending = asked.filter((item) => !item.restarted).length;
  const letters = state.letters.filter((letter) => letter.plugin === plugin.id);
  const asks = useMarked<HTMLElement>(JSON.stringify(asked.map((item) => [item.id, item.action, item.expires, item.restarted])), () => asked.length > 0);
  const failed = useMarked<HTMLElement>(JSON.stringify(letters), (node) => letters.length > 0 && !node.closest('details')?.open);
  const counts: Readonly<Record<string, readonly [value: number, state: string | undefined]>> = {
    delivered: [plugin.delivered, undefined], dead: [plugin.deadLetters, plugin.deadLetters ? 'bad' : ''], dropped: [plugin.dropped, plugin.dropped ? 'warn' : ''],
    invocations: [plugin.invocations, undefined], published: [plugin.published, undefined],
  };
  const id = 'plugin-' + plugin.id;
  return (
    <LiveRow id={plugin.id} className="pg-card panel" state={plugin.state || 'none'} labelledBy={id + '-name'}>
      <div className="pg-head">
        {/* The name is data: its text is isolated with its own direction. The heading itself keeps the page's. */}
        <h2 className="pg-name" id={id + '-name'} tabIndex={-1}><Fact name="name" untrusted value={plugin.name} state={plugin.state || 'none'} shape quiet textDir="auto" /></h2>
        <Fact name="status" className="tag" value={view.label} state={view.tone} />
      </div>
      <p className="pg-facts">
        <code>{plugin.id}</code>
        <Fact name="version" className="" quiet value={plugin.version ? 'Version ' + plugin.version : ''} />
        <Fact name="tier" className="" quiet value={tier} title={tierHint} />
        <Fact name="since" as="time" className="" quiet value={plugin.state && plugin.since ? view.label + ' since ' + clock(plugin.since, now) : ''} dateTime={plugin.since ? new Date(plugin.since).toISOString() : undefined} />
      </p>
      <Fact name="description" as="p" className="pg-description" quiet untrusted value={plugin.description} />
      {/* The countdown ticks once a second: only a new sentence is highlighted. */}
      <Fact name="detail" as="p" className="pg-detail" value={detail(plugin, state.host, now)} basis={detailBasis(plugin)} tone={view.tone} />
      <div className="pg-enable">
        <p className="pg-flags">
          {/* While config.yml cannot be read the layer says nothing, so "Turned off" would be a guess. */}
          <Fact name="enabled" shape value={state.held ? 'On or off: not known' : plugin.enabled ? 'Enabled' : 'Turned off'} state={state.held ? 'unknown' : plugin.enabled ? 'on' : 'off'} />
          <Fact name="here" className="tag" value={plugin.disabledHere ? 'Turned off in this repository' : ''} state="warn" />
        </p>
        <a className={'button small ' + (known ? 'secondary' : 'primary')} data-part="settings" hidden={!href} href={href || undefined}
          aria-label={href ? (known ? 'Open the settings of ' : 'Enable in Settings: ') + plugin.name : undefined}>{href ? (known ? 'Open its settings' : 'Enable in Settings') : ''}</a>
        <Fact name="no-settings" as="p" className="muted pg-hint" quiet value={href ? '' : 'This plugin\'s ID is not valid, so it has no Settings group.'} />
      </div>
      <section className="pg-approvals" data-part="approvals" hidden={!asked.length} ref={asks}>
        <h3 id={id + '-approvals'}>{pending || !asked.length ? 'Waiting for your approval' : 'Left behind by a daemon restart'}</h3>
        <p data-part="approvals-lead" hidden={!pending}>This plugin asked for a write. It runs only after it is approved with the command below. No button here can approve it.</p>
        <ul className="pg-approval-list" aria-labelledby={id + '-approvals'}>{asked.map((item) => <WaitingRow key={item.id} item={item} now={now} />)}</ul>
      </section>
      <div className="pg-columns">
        <section>
          <h3 id={id + '-adds'}>What it adds</h3>
          <ul className="pg-extensions" aria-labelledby={id + '-adds'}>
            {plugin.extensions.length ? plugin.extensions.map((extension, index) => <ExtensionRow key={index} extension={extension} />)
              : <li className="muted">Nothing. This plugin declares no handler and no permission rule.</li>}
          </ul>
        </section>
        <section>
          <h3 id={id + '-may'}>What it may do</h3>
          <dl className="pg-permissions" aria-labelledby={id + '-may'}><PermissionRows permissions={plugin.permissions} /></dl>
          <p className="muted pg-hint">These limits apply to what it does through Agentflow.</p>
        </section>
      </div>
      <section className="pg-activity">
        <h3 id={id + '-activity'}>Since the daemon started</h3>
        <dl className="pg-counters" aria-labelledby={id + '-activity'}>
          {COUNTERS.map(([name, label]) => <div key={name}><dt>{label}</dt><Fact name={name} as="dd" className="" value={String(counts[name]?.[0] ?? 0)} state={counts[name]?.[1]} /></div>)}
        </dl>
      </section>
      <details className="pg-letters" data-part="letters" hidden={!letters.length && !plugin.deadLetters}>
        <summary ref={failed}><Fact name="letters-title" className="" value={letters.length ? 'Recent failed deliveries (' + letters.length + ')' : 'Failed deliveries'} /></summary>
        <ul className="pg-letter-list">{letters.map((letter) => <LetterRow key={letter.key} letter={letter} name="" now={now} />)}</ul>
        <Fact name="letters-note" as="p" className="muted pg-hint" quiet value={letters.length
          ? 'An event that could not be delivered is kept, not sent again. Newest first.'
          : 'Its failed deliveries are older than the ' + MAX_LETTERS + ' newest this page lists. Run agentflow plugin list --json to see them.'} />
      </details>
      <details className="pg-about">
        <summary>Installed files and removal</summary>
        <dl className="pg-about-facts">
          <div><dt>Content hash</dt><Fact name="hash" as="dd" className="pg-hash" quiet value={plugin.hash || 'Not recorded'} /></div>
          <div><dt>Installed</dt><Fact name="installed" as="dd" className="" quiet value={plugin.installed ? new Date(plugin.installed).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'Not recorded'} /></div>
        </dl>
        <div className="pg-remove" data-part="remove">
          {plugin.valid
            ? <><p>To remove this plugin, its files, its data and its settings, run this in a terminal. Agentflow asks you to confirm.</p><CommandBox command={'agentflow plugin remove ' + plugin.id} what="Remove command" onSaid={announce} /></>
            : <p className="muted">Run agentflow plugin list in a terminal to see this plugin, then remove it by its ID.</p>}
        </div>
      </details>
    </LiveRow>
  );
}

/**
 * The Plugins page (docs/design/ui/plugins.md). It shows the repository-wide "plugins" state of
 * the event stream and sends no request: enabling is a Settings change, and installing and
 * removing are commands the page only shows.
 */
/** In the demo the page is drawn only while it is open, so its text is not part of every example page. */
export function InstalledPlugins() {
  const open = useStore(usePart<ConsoleApi>('console').store, (c) => c.view === 'plugins');
  return EXAMPLES && !open ? null : <InstalledPluginsBody open={open} />;
}

function InstalledPluginsBody({ open }: { open: boolean }) {
  const hs = useStore(usePart<HostApi>('daemon').store);
  const raw = useWireState('plugins'), approvals = useWireState('approvals');
  const model = useMemo(() => (raw ? pluginsModel(raw) : null), [raw]);
  const state = useLast(model);
  const waiting = useMemo(() => pluginApprovals(approvals), [approvals]);
  const update = useJoinedUpdate([model, approvals]);
  const now = Date.now();
  // One clock runs while a restart counts down and the page is open. A tick is never highlighted or announced.
  useTicker(open && counting(state, now));

  // What changed, said once. Nothing is said while another page is open.
  const visible = useRef(open); visible.current = open;
  const seen = useRef<{ model: Plugins | null; last: Plugins | null; approvals: unknown; waiting: readonly Waiting[] }>({ model: null, last: null, approvals: null, waiting: [] });
  useEffect(() => {
    const was = seen.current;
    const sentences: string[] = [];
    if (model && model !== was.model && was.model && was.last) sentences.push(...changes(was.last, model));
    const current = model ?? was.last;
    if (approvals !== was.approvals && approvals && was.approvals && current && waitingKey(was.waiting) !== waitingKey(waiting)) sentences.push(...waitingChanges(was.waiting, waiting, current));
    seen.current = { model, last: current, approvals, waiting };
    const message = said(sentences);
    if (message && visible.current) announce(message);
  }, [model, approvals, waiting]);

  const note = hs.stream.state === 'offline'
    ? OFFLINE_NOTES[hs.stream.reason || ''] || 'Live updates are offline. ' + (state ? 'The page shows the last plugin states it received.' : 'Plugins appear when they return.') + ' The console keeps retrying.'
    : hs.stream.state === 'live' && hs.ready && !raw ? 'The live stream has no plugin state for this repository yet. Plugins need a console daemon that runs the plugin host.' : '';
  const installed = new Set(state?.plugins.map((plugin) => plugin.id));
  const orphans = state?.letters.filter((letter) => !installed.has(letter.plugin)) ?? [];
  const totals = state ? summary(state) : '';
  const some = !!state?.plugins.length;
  return (
    <div className="live-plugins-page" tabIndex={-1}>
      <section id="page-plugins" aria-labelledby="plugins-title">
        <div className="page-heading"><h1 id="plugins-title" tabIndex={-1}>Plugins</h1><p>Plugins add event handlers and permission rules to Agentflow. They run in the console daemon on this computer, for every repository it serves.</p></div>
        <div className="notice pg-trust" role="note" aria-labelledby="plugins-trust-title">
          <p><strong id="plugins-trust-title">A plugin runs as you and is not sandboxed.</strong></p>
          <p>A process plugin is a program on this computer: it can read your files and use the network. The permissions on a card limit what a plugin does through Agentflow, not what its program does by itself. Install only plugins whose code you trust.</p>
        </div>
        <p id="plugins-note" className="live-note" hidden={!note}>{note}</p>
        <p id="plugins-wait" className="muted" hidden={!!state || !!note}>Waiting for live updates…</p>
        <div id="plugins-body" hidden={!state}>
          <p id="plugins-host" className="notice error" hidden={!state || state.host}>The plugin host is not running in this console daemon, so no plugin runs. The cards show what is installed.</p>
          <div id="plugins-held" className="notice error pg-held" role="group" aria-labelledby="plugins-held-title" hidden={!state?.held}>
            <p id="plugins-held-title"><strong>Your personal config.yml cannot be read.</strong> No plugin starts, and every write a plugin asks for is held until Agentflow can read the file again. A plugin that already runs keeps running. The cards cannot say which plugins are enabled.</p>
            <p className="pg-held-lead">What Agentflow reported, as it is:</p>
            <pre id="plugins-held-reason" className="pg-held-reason" tabIndex={0} role="group" aria-label="What Agentflow reported about config.yml">{state?.held}</pre>
          </div>
          <p id="plugins-summary" className="muted pg-summary" hidden={!totals}>{totals}</p>
          <LiveUpdateProvider value={update}>
            <LiveList id="plugins-list" className="pg-list" label="Installed plugins" hidden={!some} focusTo="plugins-title">
              {(state?.plugins ?? []).map((plugin) => <PluginCard key={plugin.id} plugin={plugin} state={state ?? EMPTY} waiting={waiting} now={now} />)}
            </LiveList>
          </LiveUpdateProvider>
          {/* Letters of a plugin that is no longer installed have no card. */}
          <section id="plugins-orphans" className="panel pg-orphans" aria-labelledby="plugins-orphans-title" hidden={!orphans.length}>
            <div className="section-heading"><h2 id="plugins-orphans-title">Failed deliveries of plugins no longer installed</h2></div>
            <ul id="plugins-orphan-list" className="pg-letter-list" aria-labelledby="plugins-orphans-title">{orphans.map((letter) => <LetterRow key={letter.key} letter={letter} name={orphanName(letter.plugin)} now={now} />)}</ul>
          </section>
          <section className="panel pg-add" aria-labelledby="plugins-add-title">
            <div className="section-heading"><h2 id="plugins-add-title">{some ? 'Add a plugin' : 'No plugins installed'}</h2></div>
            <p id="plugins-add-lead" hidden={some}>Nothing is installed for your user on this computer.</p>
            <p>Install a plugin from a folder or a YAML file on this computer. Replace <code>PATH</code> with its location. Agentflow lists every permission the plugin asks for and waits for you to confirm.</p>
            <CommandBox command="agentflow plugin add PATH" what="Install command" onSaid={announce} />
            <ul className="pg-add-notes">
              <li>A new plugin is installed turned off. Turn it on in <a href="#settings">Settings</a>, in its own group.</li>
              <li>Installing and removing are commands. No button in this console can do either. An agent session can run them for you.</li>
              <li>Agentflow never downloads a plugin. It copies the files you point it to and checks them before every start.</li>
            </ul>
          </section>
        </div>
      </section>
    </div>
  );
}
const EMPTY: Plugins = { host: false, held: '', plugins: [], letters: [] };

/** How many plugins need a person, for the rail. */
export function usePluginAttention(): number {
  const raw = useWireState('plugins');
  return useMemo(() => (raw ? attention(pluginsModel(raw)) : 0), [raw]);
}
