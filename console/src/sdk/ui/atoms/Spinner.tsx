/** Work in progress. The design system's square spinner. */
export function Spinner({ label }: { label?: string }) {
  return <span className="btn-spin af-spin" role={label ? 'status' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}
