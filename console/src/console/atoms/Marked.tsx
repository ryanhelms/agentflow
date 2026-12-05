import { codeName, markName, parts, visible, type TextPart } from '../text/untrusted';

function Parts({ parts: pieces }: { parts: TextPart[] }) {
  return (
    <>
      {pieces.map((part, index) => part.code === undefined ? part.text
        : <span key={index} className="ai-mark" title={'Hidden character ' + codeName(part.code) + ': ' + markName(part.code)}>{part.text}</span>)}
    </>
  );
}

/** Text that a reader of a state already cleaned. Each marker of a hidden character that the host wrote out is drawn as a mark; its text stays, so a copy keeps it. */
export function Marked({ text }: { text: string }) {
  return <Parts parts={parts(text)} />;
}

/**
 * Untrusted text as it arrived: a commit subject, a title, a note, a name. It is always text,
 * and a character that hides, reorders or disguises text is drawn as a mark that names it,
 * whether the host wrote it out or it is still in the text. With block, a line break and a tab
 * stay text.
 */
export function Untrusted({ text, block = false }: { text: string; block?: boolean }) {
  return <Parts parts={visible(text, block)} />;
}
