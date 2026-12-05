/** The corner mark of a node: something changed here, or a check warns or blocks. */
export function Mark({ kind }: { kind?: 'changed' | 'warn' | 'bad' }) {
  if (!kind) return null;
  return <span className={kind === 'changed' ? 'mk' : 'mk ' + kind} role="img" aria-label={kind === 'changed' ? 'Changed' : kind === 'warn' ? 'Warning' : 'Blocks save'} />;
}
