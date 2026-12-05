import { Fragment, useEffect, useState } from 'react';
import { Brand } from '../atoms';
import { folders, LOADING, loadWorktrees, type PickerPorts, type PickerState } from '../picker/worktrees';

/**
 * A path is data, read left to right: it is isolated with that direction, so a right-to-left
 * folder name can reorder neither the text around the path nor the path's own folders. Each
 * folder is isolated too: two right-to-left folders in a row would otherwise be drawn swapped.
 */
function Path({ root }: { root: string }) {
  return (
    <bdi dir="ltr">
      {folders(root).map((folder, index) => <Fragment key={index}>{index ? '/' : null}{folder ? <bdi>{folder}</bdi> : null}</Fragment>)}
    </bdi>
  );
}

/**
 * The worktree picker: the page a clone's address shows when it names no worktree. Each
 * worktree is one link to its console; the address's fragment goes with it, so a launch link
 * opens in the worktree the reader picks.
 */
export function PickerPage({ ports, fragment }: { ports: PickerPorts; fragment: string }) {
  const [state, setState] = useState<PickerState>(LOADING);
  useEffect(() => {
    let current = true;
    void loadWorktrees(ports).then((next) => { if (current) setState(next); });
    return () => { current = false; };
  }, [ports]);
  return (
    <main className="conn-screen" aria-labelledby="picker-title">
      <div className="conn-brand"><Brand /></div>
      <div className="conn-card">
        <h1 id="picker-title">Choose a worktree</h1>
        <p id="picker-message" role="status" aria-live="polite" hidden={state.kind === 'list'}>{state.kind === 'loading' ? 'Loading worktrees…' : state.kind === 'message' ? state.text : ''}</p>
        <ul id="worktrees" className="picker-list">
          {state.kind === 'list' ? state.worktrees.map((worktree) => <li key={worktree.path}><a href={worktree.path + 'next/' + fragment}><Path root={worktree.root} /></a></li>) : null}
        </ul>
      </div>
    </main>
  );
}
