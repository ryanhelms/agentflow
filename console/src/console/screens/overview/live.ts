import { useEffect, useRef, useState } from 'react';
import { OFFLINE_NOTES, STREAM_LABELS } from '../../live/overview';

/** The last value that was not null: a panel keeps its rows while the stream is away. */
export function useLast<T>(value: T | null): T | null {
  const last = useRef<T | null>(null);
  if (value !== null) last.current = value;
  return last.current;
}

/**
 * A clock for values that count down. While `active`, the component is drawn again once a
 * second; the number returned is how many seconds have ticked, 0 before the first.
 */
export function useTicker(active: boolean): number {
  const [ticks, setTicks] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setTicks((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return ticks;
}

interface StreamView { readonly stream: { readonly state: string; readonly reason?: string }; readonly ready: boolean }

/** What a live panel says when it has no current values: offline, or nothing sent yet. "" when all is well. */
export function streamNote(host: StreamView, current: boolean, shown: boolean, label: string, empty: string): string {
  const stream = Object.hasOwn(STREAM_LABELS, host.stream.state) ? host.stream.state : 'connecting';
  if (stream === 'offline') {
    return OFFLINE_NOTES[host.stream.reason || ''] || 'Live updates are offline. ' + (shown ? label + ' shows the last values it received.' : label + ' appears when they return.') + ' The console keeps retrying.';
  }
  if (stream === 'live' && host.ready && !current) return empty;
  return '';
}
