/**
 * Text a reader typed into a field of a repository file and has not staged yet (Memento).
 *
 * A staged edit is kept by the real config part. This keeps what came before it: JSON that does not
 * parse yet, a property name without its Add, text typed a moment before the page reloaded. It is kept
 * per worktree in the browser, given back when the field is drawn again, and dropped when the field is
 * staged or its file's edits are discarded or published.
 */
const storageKey = 'agentflow.unstaged:' + new URL('../', location.href).pathname;

type Notes = Record<string, string>;

function decode(raw: string | null): Notes {
  const notes: Notes = {};
  if (!raw) return notes;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return notes; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return notes;
  for (const [field, text] of Object.entries(parsed)) if (typeof text === 'string') notes[field] = text;
  return notes;
}

function load(): Notes {
  try { return decode(localStorage.getItem(storageKey)); } catch { return {}; }
}

function store(notes: Notes): void {
  try {
    if (Object.keys(notes).length) localStorage.setItem(storageKey, JSON.stringify(notes));
    else localStorage.removeItem(storageKey);
  } catch { /* the text stays on the page; only the copy for a reload is lost */ }
}

/** The name of one field of one file: its file path, a colon, and its keys joined with a slash. */
export type FieldName = string;

export const unstaged = {
  /** The text kept for a field, or undefined when none is. */
  read(field: FieldName): string | undefined { return load()[field]; },
  /** Keep the text of a field until it is staged. */
  write(field: FieldName, text: string): void { store({ ...load(), [field]: text }); },
  /** The field was staged, or its text is the staged value again. */
  clear(field: FieldName): void {
    const notes = load();
    if (!(field in notes)) return;
    delete notes[field];
    store(notes);
  },
  /** The file's edits were discarded or published: nothing typed into it is kept. */
  clearFile(path: string): void {
    const notes = load(), prefix = path + ':';
    const kept = Object.fromEntries(Object.entries(notes).filter(([field]) => !field.startsWith(prefix)));
    if (Object.keys(kept).length !== Object.keys(notes).length) store(kept);
  },
};
