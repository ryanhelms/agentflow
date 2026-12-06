import { useEffect, useRef, useState } from 'react';
import { useCatalog, usePart, useStore } from '../../sdk/core';
import type { HostApi } from '../host';
import { OFFLINE_NOTES } from '../live/overview';
import { LiveUpdateProvider, useLiveUpdate } from '../molecules/LiveRows';
import { readReadiness, type Requirement, type SuggestKind } from '../screens/settings/model';
import type { SettingsApi } from '../screens/settings/part';
import { statusView } from '../screens/settings/view';
import { EXAMPLES, type ConsoleApi } from '../part';
import { SettingsBar } from './settings/SettingsBar';
import { SettingsFields } from './settings/SettingsFields';
import { SettingsReview } from './settings/SettingsReview';
import { Diagnostics, Said, useController } from './settings/use';

/** The Settings page. In the demo it is drawn only while it is open, so its forms are not part of every example page. */
export function SettingsPage() {
  const open = useStore(usePart<ConsoleApi>('console').store, (c) => c.view === 'settings');
  return EXAMPLES && !open ? null : <SettingsScreen />;
}

const UNCHECKED = 'Check the providers selected in the configuration on disk.';
interface Checks { readonly status: string; readonly requirements: readonly Requirement[]; readonly ready: boolean }

/** The providers of the configuration on disk, checked on request. */
function Connections() {
  const host = usePart<HostApi>('daemon');
  const loaded = useStore(host.store, (s) => s.loaded);
  const [checks, setChecks] = useState<Checks>({ status: UNCHECKED, requirements: [], ready: true });
  const [checking, setChecking] = useState(false);
  const sequence = useRef(0);
  // Another checkout: the last answer says nothing about it.
  useEffect(() => {
    sequence.current++;
    setChecking(false);
    setChecks({ status: UNCHECKED, requirements: [], ready: true });
  }, [loaded]);
  const check = async () => {
    const mine = ++sequence.current;
    setChecking(true);
    setChecks({ status: 'Checking providers configured on disk…', requirements: [], ready: true });
    try {
      const { ready, requirements } = readReadiness(await host.request<unknown>('api/readiness', {}));
      if (mine !== sequence.current) return;
      const good = requirements.filter((item) => item.ready).length, verify = requirements.filter((item) => item.verifyInClient).length;
      setChecks({ status: requirements.length ? `${good} checks ready · ${verify} to verify in client · ${requirements.length - good - verify} needing attention` : 'No connection checks apply to the providers configured on disk.', requirements, ready });
    } catch (error) {
      if (mine === sequence.current) setChecks({ status: error instanceof Error ? error.message : 'Connection check failed.', requirements: [], ready: false });
    } finally {
      if (mine === sequence.current) setChecking(false);
    }
  };
  return (
    <section className="panel st-connections" aria-labelledby="connections-title">
      <div className="section-heading"><h2 id="connections-title">Checkout connections</h2><button id="check-connections" className="button secondary small" type="button" disabled={checking || !loaded?.config?.providers} onClick={() => void check()}>Check connections</button></div>
      <p id="connection-status" className="muted" role="status" aria-live="polite">{checks.status}</p>
      <details id="connection-results" hidden={!checks.requirements.length} open={!checks.ready}>
        <summary>Connection details</summary>
        <ul className="rows" id="connection-list">{checks.requirements.map((item, index) => (
          <li key={index}><div className="attention-item"><strong>{item.role.replaceAll('_', ' ') + ' · ' + item.provider}</strong><span className="tag">{item.verifyInClient ? 'Verify in client' : item.ready ? 'Ready' : 'Needs attention'}</span></div><p className="attention-detail">{item.detail}</p></li>
        ))}</ul>
      </details>
    </section>
  );
}

/** The group an address opens: Providers and Autonomy keep their own addresses. */
function groupOf(hash: string): string {
  const [name, query] = hash.slice(1).split('?');
  const params = new URLSearchParams(query ?? '');
  const role = params.get('role');
  return name === 'providers' ? 'providers' + (role ? '.' + role : '') : name === 'autonomy' ? 'autonomy' : params.get('group') ?? '';
}

function SettingsScreen() {
  const host = usePart<HostApi>('daemon');
  const con = usePart<ConsoleApi>('console');
  const settings = usePart<SettingsApi>('settings');
  const c = settings.controller;
  const hs = useStore(host.store);
  const view = useStore(con.store, (s) => s.view);
  useController(c);
  // A control registered later is drawn as soon as it is there.
  useCatalog();

  // The values arrive only over the stream. An update that replaces values on screen is news: highlighted and announced.
  const previous = useRef<unknown>(null);
  useEffect(() => {
    const raw = hs.live.settings;
    c.quiet(() => c.show(raw, !!previous.current && !!raw));
    previous.current = raw;
  }, [c, hs.live.settings]);
  const update = useLiveUpdate(c.liveVersion);

  // The address chooses the group.
  useEffect(() => {
    if (view !== 'settings' || hs.phase !== 'connected' || !hs.loaded) return;
    const open = () => c.open(groupOf(location.hash));
    c.quiet(open);
    addEventListener('hashchange', open);
    return () => removeEventListener('hashchange', open);
  }, [c, view, hs.phase, hs.loaded]);

  // A draft the browser could not store is lost with the tab: ask before leaving.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (!c.stored && c.draft.size) { event.preventDefault(); event.returnValue = ''; } };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [c]);

  const status = statusView(c, { state: hs.stream.state, offline: OFFLINE_NOTES[hs.stream.reason ?? ''] ?? '', ready: hs.ready, present: !!hs.live.settings });
  // The names a control may offer: this checkout's branches and files, and the variables other settings already name.
  const suggest = (kind: SuggestKind): readonly string[] => {
    if (kind === 'variables') {
      return (c.catalog?.fields ?? []).filter((field) => field.meta.widget === 'credential-ref').map((field) => c.valueOf(field.key)?.effective.json).filter((name): name is string => typeof name === 'string');
    }
    const loaded = hs.loaded;
    if (kind === 'branches') return [loaded?.branch, ...(loaded?.completions?.branches ?? [])].filter((name): name is string => typeof name === 'string' && name !== '');
    return (loaded?.config?.files ?? []).map((file) => file.path);
  };
  // Problems of the files on disk that belong to no setting on the page.
  const loose = (c.current?.problems ?? []).filter((item) => !item.id || !c.fields.some((field) => field.id === item.id));
  return (
    <div className="settings-page" tabIndex={-1}>
      <section id="page-settings" aria-labelledby="settings-title">
        <div className="page-heading"><h1 id="settings-title" tabIndex={-1}>Settings</h1><p>Change any Agentflow option. Edits are checked as you make them and saved together, after a review.</p></div>
        <Said as="p" id="settings-note" className="live-note" text={status.note} />
        <div id="settings-error" className="notice error" role="status" aria-live="polite" hidden={!status.error}><span id="settings-error-text">{status.error}</span> <button id="settings-retry" className="button secondary small" type="button" onClick={() => void c.loadCatalog()}>Try again</button></div>
        <Said as="p" id="settings-wait" className="muted" text={status.wait} />
        <div id="settings-body" hidden={!status.ready}>
          {status.ready ? (
            <LiveUpdateProvider value={update}>
              <div id="settings-problems" className="notice error" hidden={!loose.length}><strong>The configuration on disk has problems</strong><Diagnostics id="settings-problem-list" items={loose} /></div>
              <SettingsFields suggest={suggest}><Connections /></SettingsFields>
            </LiveUpdateProvider>
          ) : null}
        </div>
        <SettingsBar />
      </section>
      <SettingsReview />
    </div>
  );
}

