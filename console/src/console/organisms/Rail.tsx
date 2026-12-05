import { Fragment } from 'react';
import { useHasPart, usePart, useStore } from '../../sdk/core';
import type { ConfigApi } from '../../sdk/config';
import { Glyph, type UiApi } from '../../sdk/ui';
import { VIEWS, type ConsoleApi } from '../part';
import type { HostApi } from '../host';
import { pluginsState } from '../live/plugins';

/** The pages, then the assistant, theme and help. Icons only on desk and tablet; a tab bar with labels on a phone. */
export function Rail() {
  const con = usePart<ConsoleApi>('console'), cfg = usePart<ConfigApi>('config'), ui = usePart<UiApi>('ui');
  const view = useStore(con.store, (s) => s.view);
  const right = useStore(con.store, (s) => s.right), focus = useStore(con.store, (s) => s.focus);
  const conflicts = useStore(cfg.store, (s) => s.conflicts.length);
  const host = usePart<HostApi>('daemon');
  const livePlugins = useStore(host.store, state => state.live.plugins);
  const pluginCount = pluginsState(livePlugins)?.plugins.filter((plugin: { state: string }) => ['degraded', 'backoff', 'failed'].includes(plugin.state)).length || 0;
  const assistant = useHasPart('assistant');
  const chat = right.open && right.tab === 'assistant' && !focus;
  return (
    <nav className="rail" id="rail" aria-label="Pages">
      {VIEWS.map((v, i) => (
        <Fragment key={v.id}>
          {v.group && i ? <span className="rule" aria-hidden="true" /> : null}
          <button type="button" data-view={v.id} aria-label={v.name + (v.id === 'plugins' && pluginCount ? `, ${pluginCount} ${pluginCount === 1 ? 'plugin needs' : 'plugins need'} attention` : '')} data-tip={v.name} data-key={String(i + 1)} aria-current={view === v.id ? 'page' : undefined}
            className={v.id === 'components' || v.id === 'sdk' ? 'desk' : undefined} onClick={() => con.go({ view: v.id })}>
            <Glyph name={v.icon} size={18} />
            <span className="lbl">{v.name}</span>
            {v.id === 'plugins' ? <><span id="plugins-nav-count" className="cnt" hidden={!pluginCount}>{pluginCount || ''}</span><span id="plugins-nav-label" className="sr-only">{pluginCount ? `, ${pluginCount} ${pluginCount === 1 ? 'plugin needs' : 'plugins need'} attention` : ''}</span></> : null}
            {v.id === 'pipeline' && conflicts ? <span className="cnt" key={conflicts}>{conflicts}</span> : null}
          </button>
        </Fragment>
      ))}
      <span className="sp" />
      {assistant ? (
        <button type="button" id="railchat" aria-label="Assistant" data-tip="Assistant" data-key="A" aria-pressed={chat} onClick={() => con.toggleTab({ side: 'right', tab: 'assistant' })}>
          <Glyph name="chat" size={18} /><span className="lbl">Assistant</span>
        </button>
      ) : null}
      <button type="button" className="desk" aria-label="Switch light and dark" data-tip="Switch light and dark" onClick={() => ui.toggleTheme()}><Glyph name="theme" size={18} /></button>
      <button type="button" className="desk" aria-label="Keyboard and pointer help" data-tip="Help" data-key="?" onClick={() => con.open({ dialog: 'help' })}><Glyph name="help" size={18} /></button>
    </nav>
  );
}
