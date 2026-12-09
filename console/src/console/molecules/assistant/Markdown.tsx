/**
 * The agent's markdown, drawn (docs/design/ui/assistant.md, "Markdown"). The parser returns a
 * tree of plain objects and this file builds React elements from it: there is no HTML string
 * and no `dangerouslySetInnerHTML`, so nothing the agent wrote is read as markup. Every text
 * leaf is `Untrusted` text, and a link exists only for an address `safeHref` accepted.
 */
import { memo, useMemo, type ReactNode } from 'react';
import { Glyph } from '../../../sdk/ui/atoms';
import { cx } from '../../../sdk/ui/cx';
import { Untrusted } from '../../atoms/Marked';
import { parseMarkdown, type Block, type Inline, type ListItem } from '../../text/markdown';
import { useCopy } from '../ai/parts';

/** The mark that follows the last character while the text arrives. */
const Caret = () => <span className="as-caret" aria-hidden="true" />;

function Inlines({ nodes }: { nodes: readonly Inline[] }) {
  return <>{nodes.map((n, i) => <InlineView key={i} node={n} />)}</>;
}

function InlineView({ node }: { node: Inline }) {
  switch (node.t) {
    case 'text': return <Untrusted text={node.v} />;
    case 'br': return <br />;
    case 'code': return <code className="md-ic"><Untrusted text={node.v} /></code>;
    case 'strong': return <strong><Inlines nodes={node.c} /></strong>;
    case 'em': return <em><Inlines nodes={node.c} /></em>;
    case 'del': return <del><Inlines nodes={node.c} /></del>;
    case 'link': return <a href={node.href} target="_blank" rel="noopener noreferrer" title={node.href}><Inlines nodes={node.c} /></a>;
  }
}

/** A fenced code block: its language, a Copy button, and the code as text. */
function CodeBlock({ lang, code, caret }: { lang: string; code: string; caret: boolean }) {
  const { label, copy } = useCopy('Copy');
  const name = lang || 'text';
  return (
    <div className="md-code">
      <div className="md-code-hd">
        <span className="md-lang">{name}</span>
        <button type="button" className="md-copy" aria-label={label === 'Copy' ? 'Copy the code' : 'Copied'}
          onClick={() => { void copy(code, 'Code', 'The browser did not allow copying. Select the code to copy it.'); }}>
          <Glyph name={label === 'Copy' ? 'copy' : 'check'} size={11} /><span>{label}</span>
        </button>
      </div>
      <pre tabIndex={0} role="group" aria-label={'Code, ' + name}><code><Untrusted text={code} block />{caret ? <Caret /> : null}</code></pre>
    </div>
  );
}

function Item({ item, caret }: { item: ListItem; caret: boolean }) {
  const only = item.c.length === 1 ? item.c[0] : undefined;
  // an item of one paragraph is its words; an item with more holds blocks
  const body: ReactNode = only && only.t === 'p' ? <><Inlines nodes={only.c} />{caret ? <Caret /> : null}</>
    : item.c.length ? <Blocks blocks={item.c} caret={caret} /> : caret ? <Caret /> : null;
  if (item.task === null) return <li>{body}</li>;
  return (
    <li className={cx('md-task', item.task && 'done')}>
      <span className="md-box" aria-hidden="true">{item.task ? <Glyph name="check" size={10} /> : null}</span>
      <span className="sr-only">{item.task ? 'Done: ' : 'To do: '}</span>
      <div className="md-task-t">{body}</div>
    </li>
  );
}

const HEADINGS = ['h4', 'h4', 'h5', 'h6', 'h6', 'h6'] as const;

function BlockView({ block, caret }: { block: Block; caret: boolean }) {
  const tail = caret ? <Caret /> : null;
  switch (block.t) {
    case 'p': return <p><Inlines nodes={block.c} />{tail}</p>;
    case 'h': { const H = HEADINGS[block.level - 1] || 'h6'; return <H className={'md-h md-h' + block.level}><Inlines nodes={block.c} />{tail}</H>; }
    case 'hr': return <hr />;
    case 'code': return <CodeBlock lang={block.lang} code={block.v} caret={caret} />;
    case 'quote': return <blockquote><Blocks blocks={block.c} caret={caret} /></blockquote>;
    case 'list': {
      const items = block.items.map((item, i) => <Item key={i} item={item} caret={caret && i === block.items.length - 1} />);
      return block.ordered ? <ol start={block.start}>{items}</ol> : <ul>{items}</ul>;
    }
    case 'table': {
      const al = (k: number) => (block.align[k] ? 'md-al-' + block.align[k] : undefined);
      return (
        <div className="md-table" tabIndex={0} role="group" aria-label="Table">
          <table>
            <thead><tr>{block.head.map((c, k) => <th key={k} scope="col" className={al(k)}><Inlines nodes={c} /></th>)}</tr></thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>{row.map((c, k) => <td key={k} className={al(k)}><Inlines nodes={c} />{caret && r === block.rows.length - 1 && k === row.length - 1 ? <Caret /> : null}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
  }
}

function Blocks({ blocks, caret }: { blocks: readonly Block[]; caret: boolean }) {
  return <>{blocks.map((b, i) => <BlockView key={i} block={b} caret={caret && i === blocks.length - 1} />)}</>;
}

/**
 * Markdown as elements. `open` says the text is still arriving (a span that is not closed yet
 * is drawn closed); `caret` puts the caret after the last character.
 */
export const Markdown = memo(function Markdown({ text, open = false, caret = false }: { text: string; open?: boolean; caret?: boolean }) {
  const blocks = useMemo(() => parseMarkdown(text, { open }), [text, open]);
  return <div className="md">{blocks.length ? <Blocks blocks={blocks} caret={caret} /> : caret ? <p><Caret /></p> : null}</div>;
});
