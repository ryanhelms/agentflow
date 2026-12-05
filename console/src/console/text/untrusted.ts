// Untrusted text: what an agent, a model, a task, a file name or any other
// outside source wrote. One rule for the whole console (checklist G7): it is
// read defensively, shown as text and never as markup, and every character
// that can hide, reorder or disguise text is replaced or drawn as a mark.
// Pure logic without DOM, so every level may use it.

export const text = (value: unknown): string => typeof value === "string" ? value : "";
export const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
export type Fields = Record<string, unknown>;
export const record = (value: unknown): Fields | null => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Fields : null;
export const count = (value: unknown): number => typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
export const time = (value: unknown): number => { const at = Date.parse(text(value)); return Number.isFinite(at) && at > 0 ? at : 0; };
export function pick<T extends string, F extends string = "">(value: unknown, known: readonly T[], fallback?: F): T | F {
  return known.find(each => each === value) ?? (fallback ?? "") as F;
}
export const words = (value: string): string => value.replaceAll("_", " ");
export const plural = (n: number, one: string, many: string = one + "s"): string => n + " " + (n === 1 ? one : many);
export const number = (value: number): string => value.toLocaleString("en-US");

// Characters that can hide, reorder or disguise text: control and
// format characters (the bidirectional controls, zero-width characters
// and tags among them), line separators, private-use and unpaired
// characters, variation selectors, the fillers that draw nothing, and
// every space that is not the plain space. The session store removes
// most of them; the page does not rely on that.
const hazards = "\\p{Cc}\\p{Cf}\\p{Cs}\\p{Co}\\p{Zl}\\p{Zp}\\u00a0\\u1680\\u2000-\\u200a\\u202f\\u205f\\u3000\\u034f\\u115f\\u1160\\u17b4\\u17b5\\u180b-\\u180f\\u3164\\ufe00-\\ufe0f\\uffa0\\u{e0100}-\\u{e01ef}";
export const unsafe = new RegExp("[" + hazards + "]", "u");
export const unsafeAll = new RegExp("[" + hazards + "]+", "gu");
// The same set without the line break and the tab, for text of several lines.
export const unsafeInBlock = new RegExp("(?![\\n\\t])[" + hazards + "]", "gu");
export const unsafeBlock = new RegExp("(?![\\n\\t])[" + hazards + "]", "u");
// One line of display text, bounded.
export const shown = (value: unknown, max: number): string => {
  const line = text(value).replace(unsafeAll, " ").replace(/\s+/g, " ").trim();
  return line.length > max ? line.slice(0, max - 1) + "…" : line;
};
// Text of several lines, bounded. A character that could hide or reorder
// text shows as the replacement character, so the reader sees it was there.
export const block = (value: unknown, max: number): string => {
  const lines = text(value).replace(/\r\n?/g, "\n").replace(unsafeInBlock, "\ufffd");
  return lines.length > max ? lines.slice(0, max) + "\n…" : lines;
};
// A path or a command line the reader decides on is shown complete, on
// one line. It is never cut silently, because the hidden part could be
// the part that matters: whole() says whether the page can show a value
// as it is, and a request with a value it cannot is not offered to allow.
export const whole = (value: unknown, max = Infinity): value is string => typeof value === "string" && value.length <= max && !unsafe.test(value);
export const wholeBlock = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max && !unsafeBlock.test(value.replace(/\r\n?/g, "\n"));
export const exact = (value: unknown, max = Infinity): string => {
  const line = text(value).replace(unsafeAll, "\ufffd");
  return line.length > max ? line.slice(0, max) + "…" : line;
};
// A value's length in UTF-8 bytes (the drafts page shows sizes).
export const bytes = (value: string): number => new TextEncoder().encode(value).length;
// The host writes every character that hides or reorders text as
// "<U+XXXX>" (aisession.Visible), in paths, command lines, folders,
// programs and environment values. parts() splits a value into its text
// and those markers, so the card can draw each one as a mark that cannot
// pass for ordinary text. Only a code of the hazard set is a marker.
const markForm = /<U\+([0-9A-F]{4,6})>/g;
const hazardCode = (code: number): boolean => code <= 0x10ffff && unsafe.test(String.fromCodePoint(code));
/** A piece of a value: plain text, or the marker of a hidden character with its code. */
export interface TextPart { text: string; code?: number }
export function parts(value: string): TextPart[] {
  const out: TextPart[] = [];
  let last = 0;
  for (const match of value.matchAll(markForm)) {
    const code = parseInt(match[1] ?? "", 16);
    if (!hazardCode(code)) continue;
    if ((match.index ?? 0) > last) out.push({text: value.slice(last, match.index)});
    out.push({text: match[0], code});
    last = (match.index ?? 0) + match[0].length;
  }
  if (last < value.length || !out.length) out.push({text: value.slice(last)});
  return out;
}
const unsafeEach = new RegExp(unsafe.source, "gu");
/**
 * A value's text with every hidden character as a marker: the ones the host wrote out as
 * "<U+XXXX>", and the ones still in the text, which the page writes out the same way. With
 * block, a line break and a tab stay text. This is the rule for untrusted text that no reader
 * of a state has cleaned: a character that hides, reorders or disguises text is always seen.
 */
export function visible(value: string, block = false): TextPart[] {
  const out: TextPart[] = [];
  for (const part of parts(value)) {
    if (part.code !== undefined) { out.push(part); continue; }
    let last = 0;
    for (const match of part.text.matchAll(block ? unsafeInBlock : unsafeEach)) {
      const at = match.index ?? 0, code = match[0].codePointAt(0) ?? 0;
      if (at > last) out.push({text: part.text.slice(last, at)});
      out.push({text: "<" + codeName(code) + ">", code});
      last = at + match[0].length;
    }
    if (last < part.text.length) out.push({text: part.text.slice(last)});
  }
  if (!out.length) out.push({text: ""});
  return out;
}
const markNames: Record<number, string> = {
  0x0: "null character", 0x9: "tab", 0xa: "line break", 0xd: "carriage return", 0x1b: "escape character", 0x7f: "delete character",
  0xa0: "no-break space", 0xad: "soft hyphen", 0x200b: "zero-width space", 0x200c: "zero-width non-joiner", 0x200d: "zero-width joiner",
  0x200e: "left-to-right mark", 0x200f: "right-to-left mark", 0x2028: "line separator", 0x2029: "paragraph separator", 0x2060: "word joiner",
  0x202a: "left-to-right embedding", 0x202b: "right-to-left embedding", 0x202c: "end of embedding", 0x202d: "left-to-right override", 0x202e: "right-to-left override",
  0x2066: "left-to-right isolate", 0x2067: "right-to-left isolate", 0x2068: "first-strong isolate", 0x2069: "end of isolate", 0x3000: "wide space", 0xfeff: "byte order mark"
};
const reorders = (code: number): boolean => code === 0x61c || code === 0x200e || code === 0x200f || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);
export function markName(code: number): string {
  if (markNames[code]) return markNames[code] + (reorders(code) ? ", changes the order text is read in" : "");
  const char = String.fromCodePoint(code);
  if (reorders(code)) return "text direction control, changes the order text is read in";
  if (/\p{Cc}/u.test(char)) return "control character";
  if (/\p{Zs}/u.test(char)) return "a space that is not the plain space";
  if (/\p{Co}/u.test(char)) return "private-use character";
  return "invisible character";
}
export const codeName = (code: number): string => "U+" + code.toString(16).toUpperCase().padStart(4, "0");
// The markers in a set of values, each once, in words.
export function marksIn(values: Iterable<string>): string[] {
  const seen = new Map<number, string>();
  for (const value of values) for (const part of parts(value)) if (part.code !== undefined && !seen.has(part.code)) seen.set(part.code, codeName(part.code) + " (" + markName(part.code) + ")");
  return [...seen.values()];
}
// Letters outside plain ASCII in a path or a command can look like
// other letters. They are allowed, and the card points each one out.
export const foreign = (value: string): string[] => [...new Set([...value].filter(char => (char.codePointAt(0) ?? 0) > 0x7e && char !== "\ufffd" && char !== "…"))].slice(0, 12)
  .map(char => char + " (U+" + (char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0") + ")");
// The agent's words on a permission card: one line, with every emoji
// written out as "[emoji]", so none can pass for a mark of the console.
export const quoted = (value: unknown, max: number): string => shown(shown(value, max).replace(/\p{Extended_Pictographic}/gu, " [emoji] "), max + 200);
// The program of a POSIX-quoted command line: its first word.
export const program = (line: string): string => /^(?:'[^']*'|[^\s'])+/.exec(line)?.[0] || "";

