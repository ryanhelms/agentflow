import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Untrusted } from '../atoms/Marked';
import { createPortal, flushSync } from 'react-dom';
import { usePart, useStore } from '../../sdk/core';
import type { HostApi } from '../host';
import { EXAMPLES, type ConsoleApi } from '../part';
import { useWireState } from '../contracts/react';
import { announce } from '../live/announce';
import { OFFLINE_NOTES } from '../live/overview';
import { CommandBox, Fact, LiveUpdateProvider, mark, useLiveUpdate, useMarked, useRowUpdate } from '../molecules/LiveRows';
import { useLast, useTicker } from '../screens/overview/live';
import {
  ASKED_FOR, authView, busy, capital, changes, CHECK_EVERY, clock, fixSentence, found, harnessesModel, installs, installTook, installWord, signInLink, runsSignIn, KIND_VIEWS, meaning, notesOf, plural, pluginLaunch, PROBE_EVERY,
  probeIsFix, probeStatus, probeText, prose, ready, registryText, said, SETTINGS_GROUP, shown, signsIn, skipReason, sourceName, STATE_NAMES, view,
  type Harness, type Harnesses, type Install, type ProbeWait, type RunKind, type SignInMethod,
} from '../screens/harnesses/model';
import type { HarnessesApi } from '../screens/harnesses/part';
import '../screens/harnesses/readers';

const SETTINGS_ROUTE = '#settings?group=' + encodeURIComponent(SETTINGS_GROUP);
/** Agentflow's fix for a probe that timed out is a setting. The Settings page has its control, so this page links to it and shows no command. */
const TIMEOUT_COMMAND = 'agentflow config set ai.harnesses.probe_timeout=15s';

/** Words with commands between backticks: each command is a code element whose content is text. */
function Prose({ text }: { text: string }) {
  return <>{prose(text).map((part, index) => (part.code ? <code key={index}>{part.text}</code> : <Fragment key={index}>{part.text}</Fragment>))}</>;
}
function Codes({ values }: { values: readonly string[] }) {
  return <>{values.map((value, index) => <Fragment key={index}>{index ? ' ' : ''}<code>{value}</code></Fragment>)}</>;
}

/** The fix: Agentflow's text for this state, the button that applies it or the command to copy, and the link. */
function FixParts({ harness, detector, install, onInstall }: { harness: Harness; detector: boolean; install: Install | null; onInstall(id: string, kind: RunKind, method: string): void }) {
  const fix = harness.fix;
  const word = installWord(harness);
  const signing = runsSignIn(harness, detector);
  const mine = install?.harness === harness.id;
  const running = install?.status === 'running';
  // One install runs at a time: while another harness installs, this button waits.
  const waits = running && !mine;
  const words = fixSentence(harness);
  const phrase = 'turn them on';
  const cut = harness.probe.code === 'needs_person' ? words.indexOf(phrase) : -1;
  return (
    <>
      <p className="hn-fix-text">
        {/* "Automatic probes are off. Probe it yourself, or turn them on." */}
        {cut >= 0 ? <><Prose text={words.slice(0, cut)} /><a href={SETTINGS_ROUTE} aria-label="Turn on automatic probes in Settings">{phrase}</a><Prose text={words.slice(cut + phrase.length)} /></> : <Prose text={words} />}
      </p>
      {fix && (installs(harness, detector) || signing) ? (
        <div className="hn-run" data-part="install">
          <button type="button" className="button primary small" data-part="install-open" aria-disabled={waits ? 'true' : undefined}
            aria-label={(mine && running ? (signing ? 'Signing in, show progress: ' : 'Installing, show progress: ') : mine ? 'Show the result: ' : (signing ? 'Sign in: ' : word + ': ')) + harness.name}
            onClick={() => { if (waits) announce('Another install or sign-in is running. Wait for it to end.'); else onInstall(harness.id, signing ? 'sign_in' : 'install', ''); }}>
            {mine && running ? (signing ? 'Signing in… Show progress' : 'Installing… Show progress') : mine ? 'Show result' : signing ? 'Sign in' : word}
          </button>
          <span className="hn-run-line">{waits ? 'Another install or sign-in is running.' : <>Runs <code>{fix.runs}</code></>}</span>
          {signing && fix.command ? <CommandBox prefix="hn" scrolls command={fix.command} what="Sign-in command" onSaid={announce} /> : null}
        </div>
      ) : fix?.command === TIMEOUT_COMMAND ? <p className="hn-fix-link"><a href={SETTINGS_ROUTE} data-settings aria-label="Allow more probe time in Settings">Allow more probe time in Settings</a></p>
        : fix?.command && !probeIsFix(harness, detector) ? <CommandBox prefix="hn" scrolls command={fix.command} what="Fix command" onSaid={announce} /> : null}
      {fix?.url ? <p className="hn-fix-link"><a href={fix.url} target="_blank" rel="noopener noreferrer">{fix.url}</a><span className="muted"> (opens in a new tab)</span></p> : null}
    </>
  );
}

const HIDDEN_COMMAND = 'Agentflow does not show the command for this method: it broke a rule for commands you copy. ';
/** One way to sign in. A command is shown, never run. */
function MethodRow({ method, harness, above, busyOther, onRun }: { method: SignInMethod; harness: Harness; above: string; busyOther: boolean; onRun(id: string, kind: RunKind, method: string): void }) {
  const start = 'Start ' + harness.name + ' in your terminal, sign in there, then probe again.';
  return (
    <li>
      <p className="hn-method-head"><strong><Untrusted text={method.name} /></strong>{' '}<span className="hn-kind">{method.type === 'terminal' ? 'A terminal command' : 'Inside the harness'}</span></p>
      {method.description ? <p className="hn-method-description"><Untrusted text={method.description} /></p> : null}
      {/* One command for one task: when the card's fix already gives the sign-in command that Agentflow checked, a terminal method points to it and shows no second command. */}
      {method.type === 'terminal' && above ? <p className="muted">{(method.unsafe ? HIDDEN_COMMAND : '') + 'Use the sign-in command above. It is the one Agentflow checked for this harness.'}</p>
        : method.command ? <>
          {method.runs ? <div className="hn-run" data-part="sign-in">
            <button type="button" className="button primary small" data-part="sign-in-open" aria-disabled={busyOther ? 'true' : undefined} aria-label={'Sign in: ' + method.name}
              onClick={() => { if (busyOther) announce('Another install or sign-in is running. Wait for it to end.'); else onRun(harness.id, 'sign_in', method.method); }}>Sign in</button>
            <span className="hn-run-line">{busyOther ? 'Another install or sign-in is running.' : <>Runs <code>{method.runs}</code></>}</span>
          </div> : <p className="muted" data-part="sign-in-copy-only">Agentflow does not run this one for you: it starts no shell, so it runs only a plain command from a program it found at a full path, and never on Windows. The harness advertised this method, and what a harness advertises is not trusted further. Run it in your own terminal, then probe again.</p>}
          <CommandBox prefix="hn" scrolls command={method.command} what="Sign-in command" onSaid={announce} /></>
          : <p className="muted">{(method.unsafe ? HIDDEN_COMMAND : '') + start}</p>}
    </li>
  );
}

/** What a plugin's harness runs when it is probed by name, as text with no Copy button: it is the plugin's command, not one to paste into a shell. */
function Launch({ harness }: { harness: Harness }) {
  const run = <code>{[harness.command, ...harness.args].join(' ')}</code>;
  // Without no_version a probe runs a version command: --version unless the definition names one.
  return (
    <p className="hn-launch" data-part="launch">
      {harness.noVersion ? <>Probe now runs {run}, with no version command.</>
        : <>Probe now runs <code>{[harness.command, ...(harness.versionArgs.length ? harness.versionArgs : ['--version'])].join(' ')}</code> for its version, then {run}.</>}
    </p>
  );
}

let serial = 0;
interface CardProps {
  harness: Harness; state: Harnesses;
  /** The card's list item. The page places it in a group; this component fills it. */
  host: HTMLLIElement;
  now: number; waits: string; blocked: boolean; onProbe(id: string): void; onInstall(id: string, kind: RunKind, method: string): void;
}

/** One harness. A card that arrived with an update is highlighted whole, and its values are then shown quietly. */
function HarnessCard(props: CardProps) {
  return <LiveUpdateProvider value={useRowUpdate()}><HarnessCardBody {...props} /></LiveUpdateProvider>;
}

function HarnessCardBody({ harness, state, host, now, waits, blocked, onProbe, onInstall }: CardProps) {
  const [number] = useState(() => ++serial);
  // The probe controls live in an element of their own: they sit in the fix box when a probe is
  // the fix, at the foot of the card otherwise, and move between the two without being rebuilt,
  // so the button keeps keyboard focus.
  const [actions] = useState(() => { const node = document.createElement('div'); node.className = 'hn-actions'; return node; });
  const shows = view(harness);
  const isReady = ready(harness);
  const probing = state.probing.includes(harness.id);
  const isFound = found(harness);
  const [kind, kindHint] = KIND_VIEWS[harness.kind];
  const noFix = isReady && !harness.fix;
  const inFix = !noFix && probeIsFix(harness, state.detector);
  const auth = authView(harness.auth);
  // The fix may already say the same sentence (env_credential). Automatic probes being off is already what the fix box says.
  const repeats = harness.fix?.text.toLowerCase() === auth.detail.toLowerCase() || (harness.auth.code === 'needs_person' && inFix);
  const above = signsIn(harness, state.detector) ? harness.fix?.command ?? '' : '';
  const notes = notesOf(harness);
  const needed = harness.state === 'needs_auth' || harness.auth.status === 'signed_out';
  const fixBox = useMarked<HTMLDivElement>(noFix ? '' : JSON.stringify([harness.fix, harness.fix ? '' : meaning(harness), inFix]), (node) => !node.hidden);
  const methods = useRef<HTMLDetailsElement>(null);
  const titleID = 'harness-' + number + '-name', waitID = 'harness-' + number + '-probe-status';

  useLayoutEffect(() => {
    host.className = 'hn-card panel' + (host.classList.contains('live-changed') ? ' live-changed' : '');
    host.dataset.key = harness.id;
    host.dataset.mark = shows.mark;
    host.dataset.kind = harness.kind;
    host.setAttribute('aria-labelledby', titleID);
    actions.hidden = !state.detector || !harness.probeable || !isFound;
    const home = inFix && fixBox.current ? fixBox.current : host;
    if (actions.parentNode !== home || home.lastChild !== actions) {
      const held = actions.contains(document.activeElement) ? document.activeElement : null;
      home.append(actions);
      if (held instanceof HTMLElement && held !== document.activeElement) held.focus({ preventScroll: true });
    }
  });
  // Open when the harness needs a sign-in, closed otherwise. The reader's own toggle stays until that changes.
  useLayoutEffect(() => { if (methods.current) methods.current.open = needed; }, [needed]);
  useLayoutEffect(() => () => actions.remove(), [actions]);

  const base = harness.base;
  const when = harness.probe.at ? clock(harness.probe.at, now) : '';
  const acp = harness.acp;
  const acpText = acp ? 'Protocol version ' + (acp.protocol || 'not reported') + (acp.agent ? ' · agent ' + acp.agent + (acp.agentVersion ? ' ' + acp.agentVersion : '') : '') : '';
  const can = acp ? capital(acp.can.join(', ')) || 'None of the optional capabilities' : '', cannot = acp ? capital(acp.cannot.join(', ')) : '';
  return (
    <>
      <div className="hn-head">
        {/* The registry's mark, drawn in the text colour through a mask: the file is never put in the page as markup. */}
        {harness.logo
          ? <span className="hn-icon hn-logo" aria-hidden="true" style={{ '--hn-logo': 'url("' + new URL('harness-icons/' + harness.id + '.svg', new URL('./', location.href)).href + '")' } as CSSProperties} />
          : <span className="hn-icon" aria-hidden="true" />}
        {/* The name is data: its text is isolated with its own direction. The heading itself keeps the page's. */}
        <h3 className="hn-name" id={titleID} tabIndex={-1}><Fact name="name" untrusted value={harness.name} state={shows.mark} shape quiet textDir="auto" /></h3>
        <span className="hn-tags">
          <Fact name="probing" className="tag hn-probing" shape quiet value={probing ? 'Probing' : ''} state="probing" />
          <Fact name="status" className="tag" value={shows.label} state={shows.tone} />
        </span>
      </div>
      <p className="hn-facts">
        <code>{harness.id}</code>
        <Fact name="kind" className="" quiet value={kind} title={kindHint} />
        <Fact name="version" className="" value={harness.version ? 'Version ' + harness.version : isFound ? 'Version not reported' : ''} />
        <Fact name="registry" className="" quiet value={harness.registryVersion && harness.registryVersion !== harness.version ? 'Registry lists ' + harness.registryVersion : ''} />
      </p>
      <Fact name="description" as="p" className="hn-description" quiet untrusted value={harness.description} />
      <dl className="hn-where">
        <div hidden={!harness.command}><dt>{isFound ? 'Runs' : 'Would run'}</dt><dd data-fact="runs"><Codes values={[harness.command, ...harness.args].filter(Boolean)} /></dd></div>
        <div hidden={!harness.path && isFound}><dt>Found at</dt><Fact name="path" as="dd" className={harness.path ? 'hn-path' : ''} value={harness.path || (isFound ? '' : 'Not on your PATH')} /></div>
        <div hidden={!base || !(base.name || base.command)}>
          <dt>Base CLI</dt>
          <dd data-fact="base">{base ? <>{base.name || base.command}{base.path ? <> at <code>{base.path}</code></> : base.command && base.name ? <> (<code>{base.command}</code>)</> : null}</> : null}</dd>
        </div>
      </dl>
      {/* A ready harness has no fix. */}
      <div className="hn-fix" data-part="fix" hidden={noFix} data-tone={shows.tone} ref={fixBox}>{noFix ? null : <FixParts harness={harness} detector={state.detector} install={state.install} onInstall={onInstall} />}</div>
      {/* Sign-in: the verdict, then how to sign in. Shown for a harness whose command was found. */}
      <section className="hn-signin" data-part="sign-in" aria-labelledby={'harness-' + number + '-sign-in'} hidden={!isFound}>
        <h4 id={'harness-' + number + '-sign-in'}>Sign-in</h4>
        <p className="hn-verdict">
          <Fact name="auth" shape value={auth.label} state={auth.mark} />
          <Fact name="auth-detail" className="" quiet untrusted value={repeats ? '' : auth.detail} />
          <Fact name="auth-at" as="time" className="" quiet value={harness.auth.at ? 'Checked ' + clock(harness.auth.at, now) : ''} dateTime={harness.auth.at ? new Date(harness.auth.at).toISOString() : undefined} />
        </p>
        <details className="hn-methods" data-part="methods" hidden={!harness.signIn.length} ref={methods}>
          <summary><Fact name="methods-title" className="" quiet value={harness.signIn.length === 1 ? 'How to sign in' : 'How to sign in (' + harness.signIn.length + ' ways)'} /></summary>
          <ul className="hn-method-list">{harness.signIn.map((method, index) => <MethodRow key={index} method={method} harness={harness} above={above} busyOther={state.install?.status === 'running' && state.install.harness !== harness.id} onRun={onInstall} />)}</ul>
        </details>
      </section>
      <ul className="hn-notes" data-part="notes" hidden={!notes.length}>{notes.map((note) => <li key={note}>{note}</li>)}</ul>
      <details className="hn-about">
        <summary>Detection details</summary>
        <dl className="hn-about-facts">
          <div><dt>State</dt><dd data-fact="state">{STATE_NAMES[harness.state]}{harness.code ? <>{' '}<code>{harness.code}</code></> : null}</dd></div>
          <div><dt>Probe</dt><dd data-fact="probe">{probeText(harness.probe)}{harness.probe.at ? <>{' · '}<time dateTime={new Date(harness.probe.at).toISOString()}>{when}</time></> : null}</dd></div>
          <div><dt>Defined by</dt><Fact name="sources" as="dd" className="" quiet value={harness.sources.map(sourceName).join(', then ') || 'Not reported'} /></div>
          <div hidden={!acpText}><dt>ACP</dt><Fact name="acp" as="dd" className="" quiet value={acpText} /></div>
          <div hidden={!can}><dt>Supports</dt><Fact name="can" as="dd" className="" quiet value={can} /></div>
          <div hidden={!cannot}><dt>Does not support</dt><Fact name="cannot" as="dd" className="" quiet value={cannot} /></div>
        </dl>
      </details>
      {createPortal(
        <>
          {/* A plugin's harness: what its Probe now runs, right before the button, wherever the button is. */}
          {pluginLaunch(harness) ? <Launch harness={harness} /> : null}
          <button type="button" className="button secondary small" data-part="probe" aria-describedby={waitID} aria-disabled={blocked ? 'true' : undefined}
            aria-label={(probing ? 'Probing: ' : 'Probe now: ') + harness.name} onClick={() => onProbe(harness.id)}><span className="hn-probe-label">{probing ? 'Probing…' : 'Probe now'}</span></button>
          {/* Each card says beside its own button why it waits. */}
          <span className="hn-probe-status" id={waitID} data-part="probe-status">{waits}</span>
        </>, actions)}
    </>
  );
}

const INSTALL_ENDS: Record<Install['status'], string> = { running: 'Running', installed: 'Installed', failed: 'Did not install', cancelled: 'Stopped' };
const SIGN_IN_ENDS: Record<Install['status'], string> = { running: 'Running', installed: 'Signed in', failed: 'Did not sign in', cancelled: 'Stopped' };
/** What the dialog reports on: its harness, what runs, and which run it is. method is the sign-in method's ID, empty for Agentflow's own. */
interface RunTarget { id: string; name: string; command: string; word: string; kind: RunKind; method: string }

/**
 * The install of one harness, in a dialog in the middle of the page: the exact command, a Run
 * button, then what the package manager prints as it prints it, and how it ended. The reader
 * types nothing: the daemon runs only the command it built from its registry copy, and the page
 * sends that line back so the daemon can refuse when it is no longer what it would run. Closing
 * the dialog leaves a running install running; the harness's card opens it again.
 */
function InstallDialog({ target, install, now, next, onNext, onClose }: { target: RunTarget | null; install: Install | null; now: number; next: RunTarget | null; onNext(next: RunTarget): void; onClose(): void }) {
  const part = usePart<HarnessesApi>('harnesses');
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const output = useRef<HTMLPreElement>(null);
  const [starting, setStarting] = useState(false);
  const [failure, setFailure] = useState('');
  const mine = target && install?.harness === target.id ? install : null;
  const signIn = (mine?.kind ?? target?.kind) === 'sign_in';
  const other = !mine && install?.status === 'running';
  const running = mine?.status === 'running';
  const ended = mine && mine.status !== 'running' ? mine : null;

  // The dialog follows the page. Each opening moves focus to the title and forgets the last failure.
  const openFor = useRef('');
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (target && !node.open) node.showModal();
    else if (!target && node.open) node.close();
    if (target && openFor.current !== target.id + ':' + target.kind) { title.current?.focus(); setFailure(''); setStarting(false); }
    openFor.current = target ? target.id + ':' + target.kind : '';
  });
  // The stream shows the install that was asked for.
  useEffect(() => { if (mine) setStarting(false); }, [mine]);
  // New output keeps the last line in view, unless the reader scrolled back to read.
  const atEnd = useRef(true);
  const lines = mine?.lines.length ?? 0, dropped = mine?.dropped ?? 0;
  useLayoutEffect(() => { const node = output.current; if (node && atEnd.current) node.scrollTop = node.scrollHeight; }, [lines, dropped, ended]);
  // How it ended is said once.
  const saidFor = useRef('');
  useEffect(() => {
    const key = ended ? ended.harness + ' ' + ended.started : '';
    if (ended && target && saidFor.current !== key) announce((ended.kind === 'sign_in' ? SIGN_IN_ENDS : INSTALL_ENDS)[ended.status] + '. ' + ended.message);
    saidFor.current = key;
  }, [ended, target]);

  async function run() {
    if (!target || starting || running || other) return;
    setFailure('');
    setStarting(true);
    try {
      await part.install({ id: target.id, command: target.command, kind: target.kind, method: target.method });
      announce(target.word + ' started for ' + target.name + '.');
    } catch (error) {
      setStarting(false);
      const why = (signIn ? 'The sign-in did not start. ' : 'The install did not start. ') + (shown(error instanceof Error ? error.message : '', 200) || 'The console did not say why.');
      setFailure(why);
      announce(why);
    }
  }
  const stop = () => { void Promise.resolve().then(() => part.stopInstall({})).catch(() => setFailure('The console could not be reached to stop the install.')); };
  // An ended install is forgotten when its report is closed; a running one goes on.
  const close = () => { if (!target) return; if (ended) void Promise.resolve().then(() => part.dismissInstall({})).catch(() => undefined); onClose(); };

  const command = mine?.command || target?.command || '';
  const took = mine ? installTook(mine, now) : '';
  const ends = signIn ? SIGN_IN_ENDS : INSTALL_ENDS;
  // A sign-in prints a page to open: offered as a link, and still in the output as text.
  const link = signIn && mine ? signInLink(mine.lines) : '';
  const state = ended ? ended.status : running || starting ? 'running' : 'ready';
  return (
    <dialog id="harness-install" className="hn-install" aria-labelledby="harness-install-title" data-state={state} ref={dialog} onClose={close}>
      <div className="section-heading">
        <h2 id="harness-install-title" tabIndex={-1} ref={title}>{target ? target.word + ' ' : ''}<Untrusted text={target?.name ?? ''} /></h2>
        <span className="tag" id="harness-install-state" data-state={state}>{ended ? ends[ended.status] : running || starting ? 'Running' + (took ? ' · ' + took : '') : 'Not started'}</span>
      </div>
      <p className="hn-install-about">{signIn
        ? "Agentflow runs this command on your computer, as you, and cannot type into it. If it prints a page to open, open it and sign in there. If it asks you for anything, run it in your own terminal instead. Agentflow then asks the harness whether you are signed in."
        : "Agentflow runs this command on your computer, as you. The package and its version come from Agentflow's copy of the ACP registry, and it goes into Agentflow's own tools folder, not your global packages."}</p>
      {link ? <p className="hn-install-link"><a href={link} target="_blank" rel="noopener noreferrer" id="harness-install-link">Open the sign-in page</a><span className="muted"> (opens in a new tab)</span></p> : null}
      <pre className="hn-term" id="harness-install-output" tabIndex={0} role="log" aria-live="off" aria-label={signIn ? 'Sign-in output' : 'Install output'} ref={output}
        onScroll={(event) => { const node = event.currentTarget; atEnd.current = node.scrollHeight - node.scrollTop - node.clientHeight < 24; }}>
        <span className="hn-term-command"><span className="hn-term-prompt" aria-hidden="true">$ </span>{command}</span>{'\n'}
        {dropped ? <span className="hn-term-note">{'… ' + plural(dropped, 'earlier line') + ' not shown\n'}</span> : null}
        {mine?.lines.map((line, index) => <Fragment key={dropped + index}>{line + '\n'}</Fragment>)}
        {running || starting ? <span className="hn-term-note" data-part="cursor">{mine?.lines.length ? '' : 'Waiting for output…'}</span> : null}
        {ended ? <span className="hn-term-note">{ended.code === 'ok' || ended.code === 'failed' ? 'Exit code ' + ended.exitCode + (took ? ' after ' + took : '') : ends[ended.status]}</span> : null}
      </pre>
      <p id="harness-install-result" className={'notice' + (ended && ended.status !== 'installed' ? ' error' : '')} role="status" aria-live="polite" hidden={!ended?.message}>{ended?.message}</p>
      <p id="harness-install-error" className="notice error" role="alert" hidden={!failure && !other}>{failure || 'Another install or sign-in is running. Wait for it to end.'}</p>
      <div className="actions">
        {state === 'ready' ? <>
          <button type="button" id="harness-install-run" className="button primary" aria-disabled={other ? 'true' : undefined} onClick={() => void run()}>Run</button>
          <button type="button" className="button secondary" onClick={close}>Cancel</button>
        </> : state === 'running' ? <>
          <button type="button" id="harness-install-stop" className="button secondary" aria-disabled={running ? undefined : 'true'} onClick={() => { if (running) stop(); }}>Stop</button>
          <button type="button" id="harness-install-hide" className="button secondary" onClick={close}>Hide</button>
          <span className="muted hn-install-hint">{signIn ? 'The sign-in' : 'The install'} keeps running when you hide this.</span>
        </> : <>
          {/* An install that ends with a harness that needs a sign-in offers that sign-in, the same flow, in one press. */}
          {next && ended?.kind === 'install' && ended.status === 'installed' ? <button type="button" id="harness-install-next" className="button primary" onClick={() => onNext(next)}>Sign in to <Untrusted text={next.name} /></button> : null}
          <button type="button" id="harness-install-close" className={next && ended?.kind === 'install' && ended.status === 'installed' ? 'button secondary' : 'button primary'} onClick={close}>Close</button>
          {ended && ended.status !== 'installed' ? <button type="button" id="harness-install-again" className="button secondary" onClick={() => void run()}>Run again</button> : null}
        </>}
      </div>
    </dialog>
  );
}

/** The value of "Automatic probes", highlighted when a live update changes it. */
function AutoProbe({ on }: { on: boolean }) {
  const node = useMarked<HTMLSpanElement>(on ? 'On' : 'Off');
  return <span id="harnesses-auto" className="fact" data-state={on ? 'on' : 'off'} ref={node}><span className="state-mark" aria-hidden="true" /><span className="fact-text">{on ? 'On' : 'Off'}</span></span>;
}

/**
 * The Harnesses page (docs/design/ui/harnesses.md). It shows the repository-wide "harnesses"
 * state of the event stream. It sends two requests and neither answers with data: a probe when
 * the reader asks for one, and a check when the window comes back into view. It edits nothing.
 */
/** In the demo the page is drawn only while it is open, so its text is not part of every example page. */
export function HarnessesScreen() {
  const view = useStore(usePart<ConsoleApi>('console').store, (c) => c.view);
  return EXAMPLES && view !== 'harnesses' ? null : <HarnessesBody shown={view === 'harnesses'} />;
}

function HarnessesBody({ shown: onPage }: { shown: boolean }) {
  const hs = useStore(usePart<HostApi>('daemon').store);
  const part = usePart<HarnessesApi>('harnesses');
  const raw = useWireState('harnesses');
  const model = useMemo(() => (raw ? harnessesModel(raw) : null), [raw]);
  const state = useLast(model);
  const update = useLiveUpdate(model);
  const open = onPage && hs.phase === 'connected';
  const visible = useRef(open); visible.current = open;
  const current = useRef(state); current.current = state;

  // A probe the stream has not shown yet, and when the console may probe again.
  const wait = useRef<ProbeWait>({ asked: 0, until: 0 });
  const seenModel = useRef(model);
  if (seenModel.current !== model) {
    seenModel.current = model;
    // The stream now shows the probe that was asked for.
    if (model && wait.current.asked && (model.probing.length || model.checked > wait.current.asked)) wait.current = { ...wait.current, asked: 0 };
  }
  const [failure, setFailure] = useState('');
  const [, redraw] = useState(0);
  const now = Date.now();
  const asking = wait.current.asked > 0 && now - wait.current.asked <= ASKED_FOR;
  // One clock runs while the probe line counts down and the page is open. A tick is never highlighted or announced.
  useTicker(!!state && open && (now < wait.current.until || asking));
  const waits = probeStatus(state, wait.current, now);
  const blocked = busy(state, wait.current, now);

  async function requestProbe(ids: readonly string[] | null) {
    const have = current.current;
    if (!have) return;
    const at = Date.now();
    if (busy(have, wait.current, at)) { announce(probeStatus(have, wait.current, at) || 'A probe is running.'); return; }
    wait.current = { ...wait.current, asked: at };
    flushSync(() => { setFailure(''); redraw((n) => n + 1); });
    try {
      await part.probe(ids ? { ids } : {});
      wait.current = { ...wait.current, until: Date.now() + PROBE_EVERY };
      announce(ids ? 'Probe requested for ' + (have.harnesses.find((harness) => harness.id === ids[0])?.name || ids[0]) + '.' : 'Probe requested for every harness found.');
    } catch (error) {
      wait.current = { ...wait.current, asked: 0 };
      const why = 'The probe did not start. ' + (shown(error instanceof Error ? error.message : '', 200) || 'The console did not say why.');
      setFailure(why);
      announce(why);
    }
    redraw((n) => n + 1);
  }

  // The harness whose install dialog is open. Its name and command are kept as they were when it
  // opened: a successful install changes the card, and the dialog still reports on what ran.
  const [installing, setInstalling] = useState<RunTarget | null>(null);
  const openInstall = (id: string, kind: RunKind, method: string) => {
    const harness = current.current?.harnesses.find((item) => item.id === id);
    const running = current.current?.install;
    if (!harness) return;
    // A run that is already going is shown as it is, whatever the button that opened it.
    if (running?.harness === id) { setInstalling({ id, name: harness.name, command: running.command, word: running.kind === 'sign_in' ? 'Sign in to' : installWord(harness), kind: running.kind, method }); return; }
    const command = kind === 'sign_in' ? (method ? harness.signIn.find((item) => item.method === method)?.runs : harness.fix?.kind === 'sign_in' ? harness.fix.runs : '') : harness.fix?.runs;
    if (command) setInstalling({ id, name: harness.name, command, word: kind === 'sign_in' ? 'Sign in to' : installWord(harness), kind, method });
  };
  const install = state?.install ?? null;
  // A harness that was just installed and now needs a sign-in Agentflow can run: the dialog offers it.
  const signing = installing && install?.harness === installing.id && install.kind === 'install' && install.status === 'installed' ? state?.harnesses.find((item) => item.id === installing.id) : undefined;
  const next: RunTarget | null = signing && runsSignIn(signing, state?.detector ?? false) && signing.fix
    ? { id: signing.id, name: signing.name, command: signing.fix.runs, word: 'Sign in to', kind: 'sign_in', method: '' } : null;
  // The dialog's clock runs while its install does.
  useTicker(!!installing && install?.status === 'running');

  // The window came back into view: ask the daemon to look again. The answer carries no data; a change arrives over the stream.
  const lastCheck = useRef(0);
  useEffect(() => {
    const check = () => {
      if (!visible.current || document.visibilityState !== 'visible') return;
      if (current.current && !current.current.detector) return;
      const at = Date.now();
      if (at - lastCheck.current < CHECK_EVERY) return;
      lastCheck.current = at;
      // The stream indicator already says when the console is unreachable.
      void Promise.resolve().then(() => part.check({})).catch(() => undefined);
    };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => { document.removeEventListener('visibilitychange', check); window.removeEventListener('focus', check); };
  }, [part]);

  // What changed, said once, in the same step that draws it. Nothing is said while another page is open.
  const before = useRef<{ model: Harnesses | null; last: Harnesses | null }>({ model: null, last: null });
  useLayoutEffect(() => {
    const was = before.current;
    if (model === was.model) return;
    const message = model && was.model && was.last ? said(changes(was.last, model)) : '';
    before.current = { model, last: model ?? was.last };
    if (message && visible.current) announce(message);
  }, [model]);

  // The cards. Each has a list item of its own that is kept while the harness is listed, and the
  // page moves that item between the two groups: a card that stays is never rebuilt, so focus,
  // open details and a running highlight survive, also when a probe moves it to the other group.
  const hosts = useRef(new Map<string, HTMLLIElement>());
  const fresh = useRef(new Set<string>());
  const hostOf = (id: string): HTMLLIElement => {
    let host = hosts.current.get(id);
    if (!host) { host = document.createElement('li'); hosts.current.set(id, host); fresh.current.add(id); }
    return host;
  };
  const fine = state?.harnesses.filter(ready) ?? [], rest = state?.harnesses.filter((harness) => !ready(harness)) ?? [];
  const readyList = useRef<HTMLUListElement>(null), attentionList = useRef<HTMLUListElement>(null), body = useRef<HTMLDivElement>(null), title = useRef<HTMLHeadingElement>(null);
  // Read while drawing: the update is marked as drawn before this page's own effect runs.
  const flash = update.flash && !update.drawn.done;
  // The element that has focus, and its card, before React changes the page: a card that goes away is emptied first.
  const focused = typeof document === 'undefined' ? null : document.activeElement;
  let focusedCard = '';
  for (const [id, host] of hosts.current) if (host.contains(focused)) focusedCard = id;
  useLayoutEffect(() => {
    place(readyList.current, fine, hosts.current, fresh.current, flash);
    place(attentionList.current, rest, hosts.current, fresh.current, flash);
    fresh.current.clear();
    const kept = new Set(state?.harnesses.map((harness) => harness.id));
    for (const [id, host] of hosts.current) {
      if (kept.has(id)) continue;
      // A card that goes away must not take keyboard focus with it.
      if (id === focusedCard) title.current?.focus({ preventScroll: true });
      host.remove();
      hosts.current.delete(id);
    }
    // Moving a card between the groups drops focus in the browser; give it back.
    if (focused instanceof HTMLElement && focused !== document.activeElement && body.current?.contains(focused)) focused.focus({ preventScroll: true });
  });

  const note = hs.stream.state === 'offline'
    ? OFFLINE_NOTES[hs.stream.reason || ''] || 'Live updates are offline. ' + (state ? 'The page shows the last harness states it received.' : 'Harnesses appear when they return.') + ' The console keeps retrying.'
    : hs.stream.state === 'live' && hs.ready && !raw ? 'The live stream has no harness state for this repository yet. Harness detection needs a console daemon that runs it.' : '';
  const total = state?.harnesses.length ?? 0, needs = total - fine.length;
  const checked = state?.checked ? 'Checked at ' + clock(state.checked, now) + '.' : '';
  const noProbe = !state?.detector || !state.harnesses.some((harness) => harness.probeable && found(harness));
  const attentionTitle = useRef<HTMLHeadingElement>(null);
  return (
    <div className="live-harnesses-page" tabIndex={-1}>
      <section id="page-harnesses" aria-labelledby="harnesses-title">
        <div className="page-heading"><h1 id="harnesses-title" tabIndex={-1} ref={title}>Harnesses</h1><p>A harness is a coding agent on this computer that speaks the Agent Client Protocol (ACP). Agentflow finds harnesses on your PATH and checks that each one answers. It installs one only when you press Install, and this page starts no session.</p></div>
        <p id="harnesses-note" className="live-note" hidden={!note}>{note}</p>
        <p id="harnesses-wait" className="muted" hidden={!!state || !!note}>Waiting for live updates…</p>
        <LiveUpdateProvider value={update}>
          <div id="harnesses-body" hidden={!state} ref={body}>
            <div id="harnesses-detector" className="notice error hn-off" hidden={!state || state.detector}>
              <p><strong>This console daemon does not detect harnesses, so the page has nothing live to show.</strong></p>
              <p>This console was started by an older Agentflow, and this page cannot restart it. Update Agentflow, then close the console and open it again.</p>
            </div>
            <section className="panel hn-header" aria-labelledby="harnesses-detection-title">
              <div className="hn-bar">
                <div>
                  <h2 id="harnesses-detection-title">Detection</h2>
                  {/* "8 harnesses found · 3 ready · 5 need attention." The last part is a button that moves to the Needs attention group, which can be several screens down. */}
                  <p id="harnesses-summary" className="muted hn-summary" hidden={!total && !checked}>
                    {total ? <>{plural(total, 'harness', 'harnesses') + ' found · ' + fine.length + ' ready'}{needs ? <>{' · '}<button type="button" className="hn-jump" onClick={() => { attentionTitle.current?.focus({ preventScroll: true }); attentionTitle.current?.scrollIntoView({ block: 'start' }); }}>{needs === 1 ? '1 needs attention' : needs + ' need attention'}</button></> : null}.</> : null}
                    {(total && checked ? ' ' : '') + checked}
                  </p>
                </div>
                <div className="hn-probe" hidden={noProbe}>
                  <button id="harnesses-probe" className="button primary" type="button" aria-describedby="harnesses-probe-status harnesses-probe-hint" aria-disabled={blocked ? 'true' : undefined} onClick={() => void requestProbe(null)}>Probe now</button>
                  <p id="harnesses-probe-status" className="hn-probe-status">{waits}</p>
                </div>
              </div>
              <p id="harnesses-probe-hint" className="muted hn-hint" hidden={noProbe}>A probe starts each harness found once, asks it one question (ACP <code>initialize</code>) and stops it. It also runs the harness's own sign-in status command where Agentflow has a verified one. A harness a plugin added is skipped: probe it with its own card's button. Agentflow asks for at most one probe a minute.</p>
              <p id="harnesses-probe-error" className="notice error" hidden={!failure}>{failure}</p>
              <dl className="hn-detection">
                <div><dt>Registry copy</dt><dd id="harnesses-registry" title={state?.registry.commit}>{state ? registryText(state.registry) : 'Not reported'}</dd></div>
                <div><dt>Automatic probes</dt><dd><AutoProbe on={!!state?.autoProbe} />{' '}<span id="harnesses-auto-detail" className="muted">{!state?.detector ? 'This daemon does not detect harnesses, so the setting has no effect here.'
                  : state.autoProbe ? 'Agentflow starts a new or changed harness once, to check that it answers.' : 'Agentflow only looks at files. It starts a harness when you press Probe now.'}</span></dd></div>
                <div><dt>Settings</dt><dd>Automatic probes, the sign-in check and harness overrides are changed on the Settings page. <a href={SETTINGS_ROUTE} data-settings>Open AI harnesses in Settings</a></dd></div>
              </dl>
              <div id="harnesses-problems" className="notice error hn-problems" hidden={!state?.problems.length}>
                <p><strong id="harnesses-problems-title">{state?.problems.length === 1 ? '1 harness definition has a problem' : (state?.problems.length ?? 0) + ' harness definitions have problems'}</strong></p>
                <ul id="harnesses-problem-list" aria-labelledby="harnesses-problems-title">
                  {(state?.problems ?? []).map((item, index) => {
                    const from = [item.id, item.layer ? 'from ' + sourceName(item.layer) : ''].filter(Boolean).join(' ');
                    // The message ends the sentence; the code follows in words, so the row does not end in a bare code.
                    const message = item.message || 'No message.';
                    return <li key={index}>{from ? <><strong>{from}</strong>{' '}</> : null}{/[.!?]$/.test(message) ? message : message + '.'}{item.code ? <>{' '}<span className="muted">Reason code </span><code>{item.code}</code>.</> : null}</li>;
                  })}
                </ul>
                <p className="hn-hint">Agentflow ignores a definition it refuses. Fix it under Harness overrides on the <a href={SETTINGS_ROUTE} data-settings>Settings page</a>, or in the plugin that added it.</p>
              </div>
              <details id="harnesses-skipped" className="hn-skipped" hidden={!state?.skipped.length}>
                <summary id="harnesses-skipped-title">{plural(state?.skipped.length ?? 0, 'PATH entry', 'PATH entries') + ' skipped'}</summary>
                <p className="muted hn-hint">Agentflow does not look for harnesses in these folders of your PATH. If you trust a harness there, name it by its full path under Harness overrides in Settings.</p>
                <ul id="harnesses-skipped-list" aria-labelledby="harnesses-skipped-title">{(state?.skipped ?? []).map((item, index) => <li key={index}><code>{item.dir}</code>{' '}<span>{skipReason(item.reason)}</span></li>)}</ul>
              </details>
            </section>
            <section id="harnesses-ready" className="hn-group" aria-labelledby="harnesses-ready-title" hidden={!total}>
              <h2 id="harnesses-ready-title">Ready <span id="harnesses-ready-count" className="hn-count">{fine.length || ''}</span></h2>
              <p id="harnesses-ready-none" className="muted" hidden={!!fine.length}>No harness is ready yet. A harness is ready when it is installed and has answered a probe.</p>
              <ul id="harnesses-ready-list" className="hn-list" aria-labelledby="harnesses-ready-title" hidden={!fine.length} ref={readyList} />
            </section>
            <section id="harnesses-attention" className="hn-group" aria-labelledby="harnesses-attention-title" hidden={!total}>
              <h2 id="harnesses-attention-title" tabIndex={-1} ref={attentionTitle}>Needs attention <span id="harnesses-attention-count" className="hn-count">{rest.length || ''}</span></h2>
              <p id="harnesses-attention-none" className="muted" hidden={!!rest.length}>Nothing needs attention.</p>
              <ul id="harnesses-attention-list" className="hn-list" aria-labelledby="harnesses-attention-title" hidden={!rest.length} ref={attentionList} />
            </section>
            <section id="harnesses-empty" className="panel hn-empty" aria-labelledby="harnesses-empty-title" hidden={!!total || !state?.detector}>
              <div className="section-heading"><h2 id="harnesses-empty-title">No ACP harnesses found on your PATH</h2></div>
              <p>This page lists every harness in Agentflow's copy of the ACP registry, installed or not, and installs one when you press Install. It lists none now, so detection has nothing to show. A harness you installed yourself appears as soon as it is on the PATH of the console daemon.</p>
              <p className="hn-empty-actions"><button type="button" id="harnesses-recheck" className="button primary small" onClick={() => { void Promise.resolve().then(() => part.check({})).then(() => announce('Asked the console to look again.')).catch(() => announce('The console could not be reached to look again.')); }}>Look again</button>
                <span className="muted"> Agentflow looks at your PATH again. A change arrives here by itself.</span></p>
              <p className="muted">If a harness is installed and does not show, the skipped PATH entries above say what Agentflow did not look at, and <a href={SETTINGS_ROUTE} data-settings>Harness overrides in Settings</a> names a harness by its full path.</p>
            </section>
          </div>
          {state ? state.harnesses.map((harness) => createPortal(
            <HarnessCard harness={harness} state={state} host={hostOf(harness.id)} now={now} waits={waits} blocked={blocked} onProbe={(id) => void requestProbe([id])} onInstall={openInstall} />, hostOf(harness.id), harness.id)) : null}
        </LiveUpdateProvider>
        <InstallDialog target={installing} install={install} now={now} next={next} onClose={() => setInstalling(null)}
          onNext={(to) => { void Promise.resolve().then(() => part.dismissInstall({})).catch(() => undefined).then(() => setInstalling(to)); }} />
      </section>
    </div>
  );
}

/** Bring one group's list in line with its harnesses: each card's item is moved into place, never rebuilt. */
function place(target: HTMLUListElement | null, harnesses: readonly Harness[], hosts: ReadonlyMap<string, HTMLLIElement>, fresh: ReadonlySet<string>, flash: boolean): void {
  if (!target) return;
  let previous: HTMLLIElement | null = null;
  for (const harness of harnesses) {
    const host = hosts.get(harness.id);
    if (!host) continue;
    const spot: ChildNode | null = previous ? previous.nextSibling : target.firstChild;
    if (host !== spot) {
      const moved = !!host.parentNode && host.parentNode !== target;
      target.insertBefore(host, spot);
      if (moved && flash) mark(host);
    }
    if (fresh.has(harness.id) && flash) mark(host);
    previous = host;
  }
}
