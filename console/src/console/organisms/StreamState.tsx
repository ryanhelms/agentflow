import { useEffect, useRef } from 'react';
import { usePart, useStore } from '../../sdk/core';
import { Button } from '@agentflow/design-components/atoms';
import type { HostApi } from '../host';
import { announce } from '../live/announce';
import { STREAM_LABELS } from '../live/overview';

/** Live updates: the stream's state in words, and Resync, which reloads the checkout and restarts the stream. */
export function StreamState() {
  const host = usePart<HostApi>('daemon');
  const state = useStore(host.store, (s) => s.stream.state), loading = useStore(host.store, (s) => s.loading);
  const name = Object.hasOwn(STREAM_LABELS, state) ? state : 'connecting';
  const before = useRef(name);
  useEffect(() => {
    if (name === 'offline' && before.current !== 'offline') announce('Live updates are offline. The overview shows the last loaded values.');
    if (name === 'live' && before.current === 'offline') announce('Live updates restored.');
    before.current = name;
  }, [name]);
  return (
    <div className="stream" role="group" aria-label="Live updates">
      <span id="stream-state" className="stream-state" data-state={name}><span className="stream-mark" aria-hidden="true" /><span id="stream-label">{STREAM_LABELS[name]}</span></span>
      <Button id="refresh" size="sm" disabled={loading} aria-describedby="stream-state" data-tip="Reload this checkout and restart live updates" onClick={() => void host.resync()}>Resync</Button>
    </div>
  );
}
