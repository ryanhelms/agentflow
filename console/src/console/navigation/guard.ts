/**
 * Navigation guards. A screen that holds work a navigation would lose registers a guard; the
 * tab-navigation receiver asks every guard before it moves the page. The receiver has no list
 * of screens to edit: Settings and the configuration editor register their own guards.
 */

/** Why a navigation may not happen now. The daemon reports the word to the caller. */
export type NavigationBlock = 'publishing' | 'storage';

/** `switching` is true when the navigation leaves this worktree's page, which drops what the browser could not store. */
export type NavigationGuard = (switching: boolean) => NavigationBlock | undefined;

const guards = new Set<NavigationGuard>();

/** Register a guard. The answer removes it again. */
export function addNavigationGuard(guard: NavigationGuard): () => void {
  guards.add(guard);
  return () => { guards.delete(guard); };
}

/** The first reason a guard gives, or undefined when the navigation may happen. */
export function navigationBlock(switching: boolean): NavigationBlock | undefined {
  for (const guard of guards) {
    const block = guard(switching);
    if (block) return block;
  }
  return undefined;
}

/** What a screen with drafts knows about them: Settings, and the configuration editor. `hasUnsavedDrafts` means a draft the browser could not store, which would be lost with the page. */
export interface DraftNavigationState { readonly hasUnsavedDrafts: boolean; readonly saveInProgress: boolean }

/** The guard of a screen with drafts: a save in progress blocks every navigation, an unstored draft blocks a switch. */
export function draftGuard(read: () => DraftNavigationState): NavigationGuard {
  return (switching) => {
    const state = read();
    if (state.saveInProgress) return 'publishing';
    if (switching && state.hasUnsavedDrafts) return 'storage';
    return undefined;
  };
}
