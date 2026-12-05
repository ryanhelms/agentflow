/**
 * The worktree picker's data. A clone's address without a worktree shows the worktrees of that
 * clone; the daemon lists them for a browser that holds the clone's grant.
 */

/** One worktree of the clone: the address of its console and its folder on disk. */
export interface Worktree { readonly path: string; readonly root: string }

/** What the picker shows: the first line while it loads, the list, or one line that says what to do. */
export type PickerState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'list'; readonly worktrees: readonly Worktree[] }
  | { readonly kind: 'message'; readonly text: string };

export const LOADING: PickerState = { kind: 'loading' };
const MOVED = 'The registered worktrees moved or were removed. Open a current checkout from Agent Commander.';
const ASK = 'In Agent Commander, ask to open agentflow for the worktree you want. You can also run agentflow ui from that checkout.';
const FAILED = 'Open agentflow from Agent Commander or run agentflow ui in the worktree to reconnect.';

const WORKTREE_PATH = /^\/w\/[a-z0-9][a-z0-9-]{0,62}\/$/;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Read the daemon's answer. An entry that is not a worktree address with a folder is left out. */
export function readWorktrees(raw: unknown): Worktree[] {
  if (!Array.isArray(raw)) return [];
  const out: Worktree[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const path = entry['path'], root = entry['root'];
    if (typeof path === 'string' && WORKTREE_PATH.test(path) && typeof root === 'string') out.push({ path, root });
  }
  return out;
}

/** The folders of a path, in order. A path is data: each folder is drawn on its own. */
export const folders = (root: string): string[] => root.split('/');

/** What the picker needs from the browser, so a test can stand in for it. */
export interface PickerPorts {
  /** The grant this browser holds for the clone, or null. */
  readonly grant: () => string | null;
  readonly fetch: (path: string, init: RequestInit) => Promise<Response>;
}

/** Load the worktrees of this clone. */
export async function loadWorktrees(ports: PickerPorts): Promise<PickerState> {
  try {
    const grant = ports.grant();
    if (grant) {
      const response = await ports.fetch('/_agentflow/worktrees', { headers: { Authorization: 'Bearer ' + grant }, cache: 'no-store', redirect: 'error' });
      if (response.ok) {
        const worktrees = readWorktrees(await response.json());
        return worktrees.length ? { kind: 'list', worktrees } : { kind: 'message', text: MOVED };
      }
    }
    return { kind: 'message', text: ASK };
  } catch {
    return { kind: 'message', text: FAILED };
  }
}
