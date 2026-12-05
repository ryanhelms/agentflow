/**
 * Event type patterns (EIP: Message Filter). Same grammar as `bus.Pattern` in the daemon:
 * `*` matches one segment and a final `**` matches one or more, so `git.**` matches every git
 * event and `**` matches everything.
 */
const TYPE = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9_-]*)+$/;

export function validType(type: string): boolean {
  return TYPE.test(type);
}

export function validPattern(pattern: string): boolean {
  if (pattern === '**') return true;
  const parts = pattern.split('.');
  return parts.every((p, i) => p === '*' || (p === '**' && i === parts.length - 1) || /^[a-z][a-z0-9_-]*$/.test(p));
}

export function matches(pattern: string, type: string): boolean {
  if (pattern === '**' || pattern === type) return true;
  const p = pattern.split('.');
  const t = type.split('.');
  for (let i = 0; i < p.length; i++) {
    if (p[i] === '**') return i === p.length - 1 && t.length > i;
    if (i >= t.length) return false;
    if (p[i] !== '*' && p[i] !== t[i]) return false;
  }
  return p.length === t.length;
}

export function matchesAny(patterns: readonly string[], type: string): boolean {
  return patterns.some((p) => matches(p, type));
}

/** The first segment of a type: its family. */
export function familyOf(type: string): string {
  const i = type.indexOf('.');
  return i < 0 ? type : type.slice(0, i);
}
