/** Where floating layers (menus, tooltips) are mounted: the application root, so they read its tokens and theme. */
export function overlayRoot(): HTMLElement {
  return (document.querySelector('.agentflow-ui.af-app') as HTMLElement | null) || document.body;
}
