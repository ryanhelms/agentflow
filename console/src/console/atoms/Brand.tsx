/** The agentflow mark: a frame with one path through it. Drawn on load, then still. */
export function Brand({ compact }: { compact?: boolean }) {
  return (
    <span className="brand" aria-label="agentflow">
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" strokeWidth="1.5" aria-hidden="true">
        <path d="M1.5 1.5h17v17h-17z" stroke="currentColor" />
        <path className="brand-path" d="M5 12.5V10h10V7.5" stroke="var(--brand-spearmint)" strokeLinecap="square" pathLength={1} />
        <path d="M3.5 12.5h3v3h-3zM13.5 4.5h3v3h-3z" fill="var(--brand-midnight)" stroke="var(--brand-spearmint)" />
      </svg>
      {compact ? null : <b>agentflow</b>}
    </span>
  );
}
