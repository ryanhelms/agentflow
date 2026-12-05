import { usePart, useStore } from '../../sdk/core';
import type { HostApi } from '../host';

/**
 * Why the last navigation sent to this tab was refused. The reason is read out once when it
 * happens; this line keeps it on the page until a navigation is followed or the reader closes it.
 */
export function NavigationNote() {
  const host = usePart<HostApi>('daemon');
  const note = useStore(host.store, (s) => s.navigationNote);
  if (!note) return null;
  return (
    <div id="navigation-note" className="nav-note live-note">
      <p>{note}</p>
      <button type="button" className="btn btn-sm" onClick={() => host.dismissNavigationNote()}>Dismiss</button>
    </div>
  );
}
