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
  // The text follows with the next frame. A page that draws no frame for a while (a hidden
  // tab, a starved machine) still gets it: a timer delivers it then.
  let sent = false;
  const send = (): void => {
    if (sent) return;
    sent = true;
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    const text = pending.join(' ');
    pending = [];
    const now = document.getElementById('live-announcer');
    if (now) now.textContent = text;
  };
  const frame = requestAnimationFrame(send), timer = setTimeout(send, 250);
}
