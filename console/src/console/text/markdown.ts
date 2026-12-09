// The markdown an agent writes, read into a tree of plain objects
// (docs/design/ui/assistant.md, "Markdown"). Text in, data out: there is no
// HTML on this path, so markup in a message has nothing to be interpreted
// by. Raw HTML is ordinary text, and an address is a link only when
// safeHref() accepts it. Pure logic without DOM, so every level may use it.
import { unsafe } from './untrusted';

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'strong' | 'em' | 'del'; c: Inline[] }
  | { t: 'code'; v: string }
  | { t: 'link'; href: string; c: Inline[] }
  | { t: 'br' };

export type Align = 'left' | 'center' | 'right' | '';

/** One list item. `task` is null for a plain item, else whether its box is checked. */
export interface ListItem { task: boolean | null; c: Block[] }

export type Block =
  | { t: 'p'; c: Inline[] }
  | { t: 'h'; level: number; c: Inline[] }
  | { t: 'code'; lang: string; v: string; open: boolean }
  | { t: 'quote'; c: Block[] }
  | { t: 'list'; ordered: boolean; start: number; items: ListItem[] }
  | { t: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] }
  | { t: 'hr' };

export interface MarkdownOptions {
  /** The text is still arriving: a span or a link that is not closed yet at its end is drawn as if it were. */
  open?: boolean;
}

/** Blocks nest (a quote in a list in a quote) at most this deep; deeper text is a paragraph. */
const DEPTH = 8;
const SCHEMES = ['http:', 'https:', 'mailto:'];

/**
 * The address of a link, or '' when it must not be one. Only absolute http, https and mailto
 * addresses pass: the scheme is read by the URL parser, the way a browser would read it, so a
 * disguised `javascript:` cannot pass. An address with a hidden character or with credentials
 * (`https://bank.example@evil.example`) is refused too.
 */
export function safeHref(raw: string): string {
  const value = raw.trim();
  if (!value || value.length > 2048 || /\s/.test(value) || unsafe.test(value)) return '';
  let url: URL;
  try { url = new URL(value); } catch { return ''; }
  if (!SCHEMES.includes(url.protocol)) return '';
  if (url.username || url.password) return '';
  if (url.protocol !== 'mailto:' && !url.hostname) return '';
  return url.href;
}

// ── inline ──

const PUNCT = /[!-/:-@[-`{-~]/;
const WORD = /[\p{L}\p{N}]/u;
const isWord = (ch: string | undefined): boolean => ch !== undefined && WORD.test(ch);
const isSpace = (ch: string | undefined): boolean => ch === undefined || /\s/.test(ch);

class InlineParser {
  private readonly out: Inline[] = [];
  private buf = '';
  /** A closer that was looked for and is not in the rest of the text: it is not looked for again. */
  private readonly none = new Set<string>();

  constructor(private readonly s: string, private readonly open: boolean, private readonly depth: number) {}

  private text(v: string) { this.buf += v; }
  private flush() { if (this.buf) { this.out.push({ t: 'text', v: this.buf }); this.buf = ''; } }
  private push(node: Inline) { this.flush(); this.out.push(node); }
  private inner(v: string, open = false): Inline[] { return this.depth >= DEPTH ? [{ t: 'text', v }] : new InlineParser(v, open, this.depth + 1).run(); }

  run(): Inline[] {
    const s = this.s;
    let i = 0;
    while (i < s.length) {
      const ch = s[i] as string;
      if (ch === '\\' && i + 1 < s.length && PUNCT.test(s[i + 1] as string)) { this.text(s[i + 1] as string); i += 2; continue; }
      if (ch === '\n') {
        // a line break is kept; the spaces or the backslash that asked for one are not text
        this.buf = this.buf.replace(/(?: +|\\)$/, '');
        this.push({ t: 'br' });
        i++;
        continue;
      }
      let next = -1;
      if (ch === '`') next = this.code(i);
      else if (ch === '*' || ch === '_' || ch === '~') next = this.emphasis(i);
      else if (ch === '[') next = this.link(i, false);
      else if (ch === '!' && s[i + 1] === '[') next = this.link(i + 1, true);
      else if (ch === '<') next = this.angle(i);
      else if ((ch === 'h' || ch === 'H') && !isWord(s[i - 1])) next = this.bare(i);
      if (next > i) { i = next; continue; }
      this.text(ch);
      i++;
    }
    this.flush();
    return this.out;
  }

  /** `code`: a run of backticks up to the next run of the same length. */
  private code(i: number): number {
    const s = this.s;
    let n = 1;
    while (s[i + n] === '`') n++;
    const fence = '`'.repeat(n);
    let end = -1;
    if (!this.none.has(fence)) {
      for (let j = s.indexOf(fence, i + n); j >= 0; j = s.indexOf(fence, j + 1)) {
        let m = n;
        while (s[j + m] === '`') m++;
        if (m === n && s[j - 1] !== '`') { end = j; break; }
        j += m - 1;
      }
      if (end < 0) this.none.add(fence);
    }
    if (end < 0) {
      if (!this.open) return -1;
      // the marker is the last thing that arrived: it is the start of a span, not text
      if (i + n >= s.length) return s.length;
      end = s.length;
    }
    let v = s.slice(i + n, end).replace(/\n/g, ' ');
    if (v.length > 1 && v.startsWith(' ') && v.endsWith(' ') && v.trim()) v = v.slice(1, -1);
    this.push({ t: 'code', v });
    return Math.min(end + n, s.length);
  }

  /** **strong**, *em*, _em_, __strong__ and ~~strike~~. */
  private emphasis(i: number): number {
    const s = this.s, ch = s[i] as string;
    const two = s[i + 1] === ch;
    if (ch === '~' && !two) return -1;
    const mark = two ? ch + ch : ch;
    const from = i + mark.length;
    // an opener stands before text; `_` only opens at the start of a word
    if (isSpace(s[from])) {
      // the marker is the last thing that arrived: it is the start of a span, not text
      return this.open && from >= s.length ? s.length : -1;
    }
    if (ch === '_' && isWord(s[i - 1])) return -1;
    let end = -1;
    if (!this.none.has(mark)) {
      for (let j = s.indexOf(mark, from); j >= 0; j = s.indexOf(mark, j + 1)) {
        if (s[j - 1] === '\\') continue;
        if (!two) {
          // a pair inside a single span belongs to its own span: step over it
          if (s[j + 1] === ch) {
            const k = this.none.has(ch + ch) ? -1 : s.indexOf(ch + ch, j + 2);
            if (k < 0) this.none.add(ch + ch);
            j = k < 0 ? j + 1 : k + 1;
            continue;
          }
        } else {
          // of a longer run, the last pair closes
          while (s[j + 2] === ch) j++;
        }
        if (isSpace(s[j - 1])) continue;
        if (ch === '_' && isWord(s[j + mark.length])) continue;
        end = j;
        break;
      }
      if (end < 0) this.none.add(mark);
    }
    if (end < 0) {
      if (!this.open) return -1;
      end = s.length;
    }
    const body = s.slice(from, end);
    if (!body) return -1;
    this.push({ t: two ? (ch === '~' ? 'del' : 'strong') : 'em', c: this.inner(body, this.open && end === s.length) });
    return Math.min(end + mark.length, s.length);
  }

  /** [text](address) and ![text](address). An address that is not allowed leaves the whole thing as text. */
  private link(i: number, image: boolean): number {
    const s = this.s;
    let depth = 0, close = -1;
    for (let j = i; j < s.length && j < i + 1000; j++) {
      const c = s[j];
      if (c === '\\') { j++; continue; }
      if (c === '[') depth++;
      else if (c === ']' && --depth === 0) { close = j; break; }
    }
    if (close < 0 || s[close + 1] !== '(') return -1;
    const label = s.slice(i + 1, close);
    let j = close + 2, parens = 0, end = -1;
    for (; j < s.length && j < close + 2100; j++) {
      const c = s[j];
      if (c === '\\') { j++; continue; }
      if (c === '\n') break;
      if (c === '(') parens++;
      else if (c === ')') { if (parens === 0) { end = j; break; } parens--; }
    }
    if (end < 0) {
      // the address is still arriving: show the text of the link
      if (!this.open || j < s.length) return -1;
      for (const node of this.inner(label)) { if (node.t === 'text') this.text(node.v); else this.push(node); }
      return s.length;
    }
    // (address "title"): the title is dropped
    let dest = s.slice(close + 2, end).trim().replace(/\s+(?:"[^"]*"|'[^']*')$/, '');
    if (dest.startsWith('<') && dest.endsWith('>')) dest = dest.slice(1, -1);
    const href = safeHref(dest.replace(/\\([!-/:-@[-`{-~])/g, '$1'));
    if (!href) return -1;
    const c = this.inner(label);
    this.push({ t: 'link', href, c: c.length ? c : [{ t: 'text', v: image ? 'image' : href }] });
    return end + 1;
  }

  /** <https://example.com>: an address between angle brackets. Any other `<` is text. */
  private angle(i: number): number {
    const m = /^<((?:https?:\/\/|mailto:)[^\s<>]+)>/i.exec(this.s.slice(i, i + 2100));
    const href = m ? safeHref(m[1] as string) : '';
    if (!m || !href) return -1;
    this.push({ t: 'link', href, c: [{ t: 'text', v: m[1] as string }] });
    return i + m[0].length;
  }

  /** A bare https:// address in the text. */
  private bare(i: number): number {
    const m = /^https?:\/\/[^\s<>`]+/i.exec(this.s.slice(i, i + 2100));
    if (!m) return -1;
    let raw = m[0];
    // punctuation that ends the sentence is not part of the address; a closing bracket is, only when it has its opening one
    for (;;) {
      const last = raw[raw.length - 1] as string;
      if (/[.,;:!?'"*_~\]]/.test(last)) { raw = raw.slice(0, -1); continue; }
      if (last === ')' && raw.split('(').length < raw.split(')').length) { raw = raw.slice(0, -1); continue; }
      break;
    }
    const href = safeHref(raw);
    if (!href) return -1;
    this.push({ t: 'link', href, c: [{ t: 'text', v: raw }] });
    return i + raw.length;
  }
}

export function parseInline(text: string, open = false): Inline[] {
  return new InlineParser(text, open, 0).run();
}

// ── blocks ──

const FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*([^`\s]*)[^`]*$/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}>/;
const ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])(?:[ \t]+(.*))?$/;
const DELIM = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const LANG = /^[A-Za-z0-9+#.-]{1,20}$/;
const blank = (line: string | undefined): boolean => line === undefined || !line.trim();
const indentOf = (line: string): number => (/^ */.exec(line) as RegExpExecArray)[0].length;

/** The cells of one table row. A `\|` is a bar in a cell; a bar inside `code` stays in it. */
function cells(line: string): string[] {
  const out: string[] = [];
  let cell = '', code = false;
  const row = line.trim().replace(/^\|/, '');
  for (let i = 0; i < row.length; i++) {
    const c = row[i] as string;
    if (c === '\\' && row[i + 1] === '|') { cell += '|'; i++; continue; }
    if (c === '`') code = !code;
    if (c === '|' && !code) { out.push(cell.trim()); cell = ''; continue; }
    cell += c;
  }
  if (cell.trim()) out.push(cell.trim());
  return out;
}

class BlockParser {
  constructor(private readonly open: boolean) {}

  /** `tail`: these lines end the text, so the last block may still be arriving. */
  parse(lines: string[], depth: number, tail: boolean): Block[] {
    const out: Block[] = [];
    let i = 0;
    let last = lines.length;
    while (last > 0 && blank(lines[last - 1])) last--;
    const live = (end: number) => this.open && tail && end >= last;
    while (i < lines.length) {
      const line = lines[i] as string;
      if (blank(line)) { i++; continue; }
      if (depth >= DEPTH) { out.push({ t: 'p', c: parseInline(lines.slice(i).join('\n'), live(lines.length)) }); break; }

      const fence = FENCE.exec(line);
      if (fence) {
        const mark = fence[1] as string, pad = indentOf(line);
        const closer = new RegExp('^ {0,3}' + (mark[0] === '`' ? '`' : '~') + '{' + mark.length + ',}[ \\t]*$');
        let j = i + 1;
        while (j < lines.length && !closer.test(lines[j] as string)) j++;
        const body = lines.slice(i + 1, j).map((l) => l.slice(Math.min(pad, indentOf(l))));
        const lang = fence[2] as string;
        out.push({ t: 'code', lang: LANG.test(lang) ? lang : '', v: body.join('\n'), open: j >= lines.length });
        i = j + 1;
        continue;
      }
      const heading = HEADING.exec(line);
      if (heading) { out.push({ t: 'h', level: (heading[1] as string).length, c: parseInline(heading[2] || '', live(i + 1)) }); i++; continue; }
      if (RULE.test(line)) { out.push({ t: 'hr' }); i++; continue; }
      if (QUOTE.test(line)) {
        let j = i;
        while (j < lines.length && QUOTE.test(lines[j] as string)) j++;
        out.push({ t: 'quote', c: this.parse(lines.slice(i, j).map((l) => l.replace(/^ {0,3}> ?/, '')), depth + 1, tail && j >= lines.length) });
        i = j;
        continue;
      }
      if (ITEM.test(line)) { i = this.list(lines, i, depth, tail, out); continue; }
      if (this.table(lines, i)) {
        const head = cells(line), marks = cells(lines[i + 1] as string);
        {
          const align: Align[] = marks.map((m) => (m.startsWith(':') && m.endsWith(':') ? 'center' : m.endsWith(':') ? 'right' : m.startsWith(':') ? 'left' : ''));
          let j = i + 2;
          const rows: Inline[][][] = [];
          while (j < lines.length && !blank(lines[j]) && (lines[j] as string).includes('|')) {
            const row = cells(lines[j] as string).slice(0, head.length);
            while (row.length < head.length) row.push('');
            const last = live(j + 1);
            rows.push(row.map((c, k) => parseInline(c, last && k === row.length - 1)));
            j++;
          }
          out.push({ t: 'table', align, head: head.map((c) => parseInline(c)), rows });
          i = j;
          continue;
        }
      }
      // a paragraph: up to a blank line or the start of another block
      let j = i + 1;
      while (j < lines.length && !blank(lines[j]) && !this.starts(lines, j)) j++;
      out.push({ t: 'p', c: parseInline(lines.slice(i, j).map((l) => l.replace(/^ +/, '')).join('\n'), live(j)) });
      i = j;
    }
    return out;
  }

  /** Whether a table starts here: a row of cells, then a row of dashes with as many cells. */
  private table(lines: string[], i: number): boolean {
    const line = lines[i] as string, next = lines[i + 1];
    if (!line.includes('|') || next === undefined || !next.includes('-') || !DELIM.test(next)) return false;
    const head = cells(line);
    return head.length > 0 && head.length === cells(next).length;
  }

  /** Whether the line starts a block that ends the paragraph before it. */
  private starts(lines: string[], j: number): boolean {
    const line = lines[j] as string;
    if (FENCE.test(line) || RULE.test(line) || QUOTE.test(line)) return true;
    const h = HEADING.exec(line);
    if (h && h[2] !== undefined) return true;
    if (this.table(lines, j)) return true;
    const item = ITEM.exec(line);
    // a number ends a paragraph only when it starts a list at 1
    return !!item && item[3] !== undefined && (!/\d/.test(item[2] as string) || /^1[.)]$/.test(item[2] as string));
  }

  private list(lines: string[], at: number, depth: number, tail: boolean, out: Block[]): number {
    const first = ITEM.exec(lines[at] as string) as RegExpExecArray;
    const ordered = /\d/.test(first[2] as string);
    const lead = (first[1] as string).length;
    const items: ListItem[] = [];
    let i = at;
    while (i < lines.length) {
      const m = ITEM.exec(lines[i] as string);
      if (!m || (m[1] as string).length !== lead || /\d/.test(m[2] as string) !== ordered || RULE.test(lines[i] as string)) break;
      const width = lead + (m[2] as string).length + 1;
      const body: string[] = [m[3] || ''];
      let j = i + 1;
      for (; j < lines.length; j++) {
        const l = lines[j] as string;
        if (blank(l)) {
          // a blank line stays in the item only when indented text follows it
          let k = j + 1;
          while (k < lines.length && blank(lines[k])) k++;
          if (k < lines.length && indentOf(lines[k] as string) >= lead + 2) { body.push(''); continue; }
          break;
        }
        const pad = indentOf(l);
        if (pad >= lead + 2) { body.push(l.slice(Math.min(pad, width))); continue; }
        // text that goes on at the margin belongs to the item's paragraph
        if (ITEM.test(l) || this.starts(lines, j) || blank(lines[j - 1])) break;
        body.push(l.trim());
      }
      let task: boolean | null = null;
      const box = /^\[([ xX])\](?:[ \t]+|$)/.exec(body[0] as string);
      if (box) { task = box[1] !== ' '; body[0] = (body[0] as string).slice(box[0].length); }
      items.push({ task, c: this.parse(body, depth + 1, tail && j >= lines.length) });
      i = j;
      while (i < lines.length && blank(lines[i])) {
        // blank lines between items: the list goes on when another item of it follows
        let k = i;
        while (k < lines.length && blank(lines[k])) k++;
        const n = k < lines.length ? ITEM.exec(lines[k] as string) : null;
        if (n && (n[1] as string).length === lead && /\d/.test(n[2] as string) === ordered) i = k; else break;
      }
    }
    const n = ordered ? parseInt(first[2] as string, 10) : 1;
    out.push({ t: 'list', ordered, start: Number.isSafeInteger(n) ? n : 1, items });
    return i;
  }
}

/** Markdown as a tree. It never throws and never returns markup: every leaf is text. */
export function parseMarkdown(text: string, options: MarkdownOptions = {}): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  return new BlockParser(options.open === true).parse(lines, 0, true);
}

// ── plain text ──

const inlineText = (nodes: readonly Inline[]): string => nodes.map((n) => (n.t === 'text' || n.t === 'code' ? n.v : n.t === 'br' ? ' ' : inlineText(n.c))).join('');

/** The words of a tree with no markers, one block a line: what a screen reader is told. */
export function plainText(blocks: readonly Block[]): string {
  const out: string[] = [];
  for (const b of blocks) {
    if (b.t === 'p' || b.t === 'h') out.push(inlineText(b.c));
    else if (b.t === 'code') out.push(b.v);
    else if (b.t === 'quote') out.push(plainText(b.c));
    else if (b.t === 'list') for (const item of b.items) out.push(plainText(item.c));
    else if (b.t === 'table') for (const row of [b.head, ...b.rows]) out.push(row.map(inlineText).join(', '));
  }
  return out.filter(Boolean).join('\n');
}
