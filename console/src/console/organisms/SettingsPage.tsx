import { useEffect, useRef, useState } from 'react';
import { addNavigationGuard, settingsGuard } from '../navigation/guard';
import { usePart, useStore } from '../../sdk/core';
import type { HostApi } from '../host';
import { EXAMPLES, type ConsoleApi } from '../part';
import { announce } from '../live/announce';
import { OFFLINE_NOTES } from '../live/overview';
import { createSettings } from '../live/settings';

/** The classic Settings controller mounted on the daemon stream. */
/** In the demo the page is drawn only while it is open, so its forms are not part of every example page. */
export function SettingsPage() {
  const open = useStore(usePart<ConsoleApi>('console').store, (c) => c.view === 'settings');
  return EXAMPLES && !open ? null : <LiveSettingsPageBody />;
}

function LiveSettingsPageBody() {
  const host = usePart<HostApi>('daemon');
  const con = usePart<ConsoleApi>('console');
  const hs = useStore(host.store);
  const cs = useStore(con.store);
  const root = useRef<HTMLDivElement>(null);
  const controller = useRef<ReturnType<typeof createSettings> | null>(null);
  const [checks, setChecks] = useState<{ status: string; requirements: Array<{role?: string; provider?: string; detail?: string; ready?: boolean; verify_in_client?: boolean}>; ready: boolean }>({ status: 'Check the providers selected in the configuration on disk.', requirements: [], ready: true });
  const [checking, setChecking] = useState(false);
  const checkSequence = useRef(0);
  const checkConnections = async () => {
    const sequence = ++checkSequence.current;
    setChecking(true);
    setChecks({ status: 'Checking providers configured on disk…', requirements: [], ready: true });
    try {
      const result = await host.request<{ ready?: boolean; requirements?: typeof checks.requirements }>('api/readiness', {});
      if (sequence !== checkSequence.current) return;
      const requirements = result.requirements || [];
      const ready = requirements.filter(item => item.ready).length;
      const verify = requirements.filter(item => item.verify_in_client).length;
      setChecks({ status: requirements.length ? `${ready} checks ready · ${verify} to verify in client · ${requirements.length - ready - verify} needing attention` : 'No connection checks apply to the providers configured on disk.', requirements, ready: !!result.ready });
    } catch (error) { if (sequence === checkSequence.current) setChecks({status: error instanceof Error ? error.message : 'Connection check failed.', requirements: [], ready: false}); }
    finally { if (sequence === checkSequence.current) setChecking(false); }
  };
  useEffect(() => {
    checkSequence.current++;
    setChecking(false);
    setChecks({ status: 'Check the providers selected in the configuration on disk.', requirements: [], ready: true });
  }, [hs.loaded]);
  const previous = useRef<unknown>(null);
  const latest = useRef(hs); latest.current = hs;

  useEffect(() => {
    const route = (group: string) => group === 'providers' || group === 'autonomy' ? '#' + group : group.startsWith('providers.') ? '#providers?role=' + encodeURIComponent(group.slice(10)) : '#settings' + (group ? '?group=' + encodeURIComponent(group) : '');
    const made = createSettings({root: root.current, request: host.request, announce,
      storageKey: 'agentflow.settings:' + new URL('../', location.href).pathname, route,
      completions: () => ({ branches: [latest.current.loaded?.branch, ...(latest.current.loaded?.completions?.branches || [])].filter(Boolean), files: (latest.current.loaded?.config?.files || []).map(item => item.path) }) });
    controller.current = made;
    // A navigation sent to this tab waits for a save, and does not leave the worktree with a draft the browser could not store.
    const unregister = addNavigationGuard(settingsGuard(() => ({ saveInProgress: made.busy, hasUnsavedDrafts: !made.stored })));
    return () => { unregister(); controller.current = null; };
  }, [host]);
  useEffect(() => {
    const raw = hs.live.settings;
    controller.current?.show(raw, !!previous.current && !!raw);
    previous.current = raw;
  }, [hs.live.settings]);
  useEffect(() => {
    controller.current?.status({state: hs.stream.state, offline: OFFLINE_NOTES[hs.stream.reason || ''] || '', ready: hs.ready, present: !!hs.live.settings});
  }, [hs.stream, hs.ready, hs.live.settings]);
  useEffect(() => {
    if (cs.view !== 'settings' || hs.phase !== 'connected' || !hs.loaded) return;
    const open = () => {
      const [name, query] = location.hash.slice(1).split('?');
      const params = new URLSearchParams(query || '');
      const group = name === 'providers' ? 'providers' + (params.get('role') ? '.' + params.get('role') : '') : name === 'autonomy' ? 'autonomy' : params.get('group') || '';
      controller.current?.open(group);
    };
    open();
    addEventListener('hashchange', open);
    return () => removeEventListener('hashchange', open);
  }, [cs.view, hs.phase, hs.loaded]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      const page = controller.current;
      if (page && !page.stored && page.edits.length) { event.preventDefault(); event.returnValue = ''; }
    };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, []);
  return <div className="settings-page" ref={root}>
        <section id="page-settings" aria-labelledby="settings-title">
          <div className="page-heading"><h1 id="settings-title" tabIndex={-1}>Settings</h1><p>Change any Agentflow option. Edits are checked as you make them and saved together, after a review.</p></div>
          <p id="settings-note" className="live-note" hidden></p>
          <div id="settings-error" className="notice error" role="status" aria-live="polite" hidden><span id="settings-error-text"></span> <button id="settings-retry" className="button secondary small" type="button">Try again</button></div>
          <p id="settings-wait" className="muted">Waiting for live updates…</p>
          <div id="settings-body" hidden>
            <div id="settings-problems" className="notice error" hidden><strong>The configuration on disk has problems</strong><ul id="settings-problem-list" className="st-diagnostics"></ul></div>
            <form id="settings-tools" className="st-tools" role="search" aria-label="Find settings">
              <label className="st-search">Search settings<input type="search" id="settings-search" placeholder="Name, description or ID" autoComplete="off" /></label>
              <label className="st-check"><input type="checkbox" id="settings-modified" />Modified only</label>
              <label className="st-check"><input type="checkbox" id="settings-advanced" />Show advanced</label>
              <button id="settings-clear" className="button secondary small" type="button" hidden>Clear filters</button>
            </form>
            <p className="st-summary muted"><span id="settings-summary"></span> <button id="settings-all" className="st-link" type="button" hidden>Show all groups</button></p>
            <div className="st-layout">
              <nav id="settings-groups" className="st-nav" aria-label="Settings groups"></nav>
              <div className="st-main">
                <div id="settings-fields" className="st-groups"></div>
                <p id="settings-empty" className="muted" hidden></p>
                <section className="panel st-connections" aria-labelledby="connections-title">
                  <div className="section-heading"><h2 id="connections-title">Checkout connections</h2><button id="check-connections" className="button secondary small" type="button" disabled={checking || !hs.loaded?.config?.providers} onClick={checkConnections}>Check connections</button></div>
                  <p id="connection-status" className="muted" role="status" aria-live="polite">{checks.status}</p>
                  <details id="connection-results" hidden={!checks.requirements.length} open={!checks.ready}><summary>Connection details</summary><ul className="rows" id="connection-list">{checks.requirements.map((item, index) => <li key={index}><div className="attention-item"><strong>{(item.role || '').replaceAll('_', ' ') + ' · ' + (item.provider || '')}</strong><span className="tag">{item.verify_in_client ? 'Verify in client' : item.ready ? 'Ready' : 'Needs attention'}</span></div><p className="attention-detail">{item.detail}</p></li>)}</ul></details>
                </section>
              </div>
            </div>
          </div>
          <div id="settings-bar" className="st-bar" role="region" aria-label="Save settings" hidden>
            <p id="settings-storage" className="st-bar-note" data-tone="bad" hidden></p>
            <div id="settings-bar-draft" className="st-bar-row" hidden>
              <p className="st-bar-facts"><strong id="settings-bar-count"></strong><span id="settings-bar-removes" className="st-bar-removes" hidden></span><span id="settings-bar-checks" className="st-bar-checks"></span><span id="settings-bar-where" className="muted"></span></p>
              <div className="st-bar-actions"><button id="settings-discard" className="button secondary" type="button">Discard</button><button id="settings-review-open" className="button primary" type="button">Review and save</button></div>
            </div>
            <div id="settings-bar-last" className="st-bar-row st-bar-last" hidden>
              <p className="st-bar-facts"><span id="settings-last-text"></span><span id="settings-last-link"></span><span id="settings-undo-why" className="muted"></span></p>
              <div className="st-bar-actions"><button id="settings-undo" className="button secondary small" type="button">Undo</button></div>
            </div>
          </div>
        </section>
  <dialog id="settings-review" className="st-review" aria-labelledby="settings-review-title">
    <form id="settings-review-form" noValidate>
      <div className="section-heading"><h2 id="settings-review-title" tabIndex={-1}>Review and save</h2><span id="settings-review-count" className="tag"></span></div>
      <p id="settings-review-status" className="notice" role="status" aria-live="polite" hidden></p>
      <section aria-labelledby="settings-review-changes-title">
        <h3 id="settings-review-changes-title">Changes</h3>
        <ul id="settings-review-changes" className="st-changes"></ul>
      </section>
      <section id="settings-review-removals-section" aria-labelledby="settings-review-removals-title" hidden>
        <h3 id="settings-review-removals-title"></h3>
        <p id="settings-review-removals-why" className="st-change-note"></p>
        <ul id="settings-review-removals" className="st-changes"></ul>
      </section>
      <section id="settings-review-effects-section" aria-labelledby="settings-review-effects-title" hidden>
        <h3 id="settings-review-effects-title">Other settings this changes</h3>
        <ul id="settings-review-effects" className="st-changes"></ul>
      </section>
      <section id="settings-review-repo" aria-labelledby="settings-review-repo-title" hidden>
        <h3 id="settings-review-repo-title">Repository changes</h3>
        <fieldset id="settings-review-modes" className="st-modes">
          <legend>Save repository changes as</legend>
          <label><input type="radio" name="settings-mode" value="draft" defaultChecked /><span><strong>A draft pull request</strong><small>The team reviews the change. This worktree's file is not touched.</small></span></label>
          <label><input type="radio" name="settings-mode" value="worktree" /><span><strong>A file change in this worktree</strong><small>Agentflow writes .agentflow/config.yml here. You commit it with your task.</small></span></label>
          <label><input type="radio" name="settings-mode" value="direct" /><span><strong>A change on the default branch</strong><small>Applied at once through the repository's publication rules.</small></span></label>
          <p id="settings-mode-protected" className="muted" hidden></p>
        </fieldset>
        <div id="settings-review-publication" className="fields">
          <label>PR and commit title<input type="text" id="settings-review-commit" autoComplete="off" maxLength={64} /></label>
          <label>Task reference (optional)<input type="text" id="settings-review-task" autoComplete="off" /></label>
        </div>
        <p id="settings-review-destination" className="st-destination"></p>
        <details id="settings-review-diff" open hidden><summary>Repository file diff</summary><pre id="settings-review-diff-text" className="brief st-diff" tabIndex={0} aria-label="Diff of .agentflow/config.yml"></pre></details>
      </section>
      <p id="settings-review-personal" className="muted st-personal" hidden>Personal settings are saved to ~/.agentflow/config.yml on this computer. The file's contents are never shown here.</p>
      <ul id="settings-review-diagnostics" className="st-diagnostics" hidden></ul>
      <p id="settings-review-removes" className="st-confirm" hidden></p>
      <p id="settings-review-confirm" className="st-confirm" role="status" aria-live="polite" hidden></p>
      <div className="actions">
        <button id="settings-save" className="button primary" type="button" aria-describedby="settings-review-removes">Save</button>
        <button id="settings-undo-skip" className="button primary" type="button" hidden>Undo the other settings</button>
        <button id="settings-review-close" className="button secondary" type="button">Back to settings</button>
        <span id="settings-save-why" className="muted" hidden></span>
      </div>
    </form>
  </dialog>
  </div>;
}
