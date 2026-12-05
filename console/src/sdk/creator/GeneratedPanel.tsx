import type { ComponentType } from 'react';
import { useStore, type Store } from '../core';
import { Flag, ListRow } from '../ui';
import { Button } from '@agentflow/design-components/atoms';
import type { Draft, PluginRuntime } from './part';

/** The panel a plugin from the creator adds: what it sent and what it received. */
export function makePanel(d: Draft, store: Store<PluginRuntime>, send: (name: string) => boolean): ComponentType {
  return function GeneratedPanel() {
    const s = useStore(store);
    return (
      <div className="plugpanel">
        <div className="bar">
          <Flag tone="info">Plugin</Flag><span className="su">Panel from {d.id}, built in the plugin creator. Sent {s.sent}.</span>
          <span className="grow" />
          {d.events.map((e) => <Button key={e.name} size="sm" onClick={() => send(e.name)}>Send {e.name}</Button>)}
        </div>
        <div className="rows">
          {s.received.length ? s.received.map((r, i) => (
            <ListRow key={r.time + i} lead={<Flag>{r.source}</Flag>}><span className="mono">{r.type}</span><span className="su">  {JSON.stringify(r.payload).slice(0, 90)}</span></ListRow>
          )) : <div className="empty-line">{d.listens.length ? `Waiting for ${d.listens.join(', ')}.` : 'This plugin listens to nothing.'}</div>}
        </div>
      </div>
    );
  };
}
