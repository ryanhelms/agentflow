/**
 * Live changes are announced to screen readers politely, one sentence group per update. Messages
 * from the same update are joined, so one region's change does not replace another's. The node
 * is the page's `#live-announcer` (`LiveAnnouncer`).
 */
let pending: string[] = [];

export function announce(message: string): void {
  if (!message) return;
  pending.push(message);
  if (pending.length > 1) return;
  const node = document.getElementById('live-announcer');
  if (!node) { pending = []; return; }
  // Clearing first makes a repeated message audible again.
  node.textContent = '';
  requestAnimationFrame(() => {
    node.textContent = pending.join(' ');
    pending = [];
  });
}
