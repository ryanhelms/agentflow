/**
 * What a report feature wrote: the report, the summary and the findings. These are the model's
 * words, which anything the model read can steer. They are always text, never markup, in a box
 * that names the model, and no address in them is a link. The Reports view and the draft view
 * draw a report with this, so it reads the same in both places.
 */
import { bytes, plural, wholeBlock } from '../../text/untrusted';
import { inSentence, maxText, severities, size, written, type Finding, type Written as WrittenText } from '../../screens/ai/written';
import { StateTag, TextBox, useCopy } from './parts';

/** Copy a text of the model. A copy that fails says to select the text instead. */
export function CopyText({ name, value, what }: { name: string; value: string; what: string }) {
  const { label, copy } = useCopy(name);
  return (
    <button className="button secondary small ai-draft-copy" type="button" aria-label={name + ': ' + what}
      onClick={() => { void copy(value, what, 'The browser did not allow copying. Select the text to copy it.'); }}>
      <span>{label}</span>
    </button>
  );
}

/** One text of the model with its size and, when the whole text can be shown as it is, a button that copies it. */
function Text({ name, value, cut, of }: { name: string; value: string; cut: boolean; of: string }) {
  const whole = wholeBlock(value, maxText);
  return (
    <>
      <div className="ai-report-head">
        <span className="ai-report-name">{name}</span><span className="ai-count">{size(bytes(value)) + (cut ? ' shown' : '')}</span>
        {/* A copy of a text the page cut says so: in the button, in what is announced and in the line under the text. */}
        {whole ? <CopyText key={cut ? 'part' : 'whole'} name={cut ? 'Copy the part shown' : 'Copy text'} value={value.replace(/\r\n?/g, '\n')} what={(cut ? 'The part shown of the ' + name.toLowerCase() : name) + of} /> : null}
      </div>
      <TextBox value={value} what={name + of + ', written by the model'} className="ai-report-text" max={maxText} />
      {cut ? <p className="ai-said-note ai-report-cut">{'This page shows the first ' + size(maxText) + ' of this text and cut the rest.' + (whole ? ' A copy holds only the part shown.' : '')}</p> : null}
      {whole ? null : <p className="ai-said-note">This text is too long, or has characters this page cannot show as they are (marked �), so it is not offered to copy.</p>}
    </>
  );
}

function FindingItem({ each }: { each: Finding }) {
  const [label, tone] = severities[each.severity];
  return (
    <li className="ai-report-finding" data-severity={each.severity}>
      <div className="ai-report-finding-head"><StateTag label={label} tone={tone} className="ai-report-severity" /><strong className="ai-report-finding-title">{each.title}</strong></div>
      <p className="ai-report-place">{each.file ? <>In <code>{each.file}</code>{each.line ? ', line ' + each.line : ''}</> : 'About the change as a whole'}</p>
      {each.detail ? <TextBox value={each.detail} what={'Detail of the finding: ' + each.title} className="ai-report-detail" max={maxText} /> : null}
      {each.cut ? <p className="ai-said-note ai-report-cut">{'This page shows the first ' + size(maxText) + ' of this detail and cut the rest.'}</p> : null}
    </li>
  );
}

/** Whether the model wrote any of the three. */
export const wrote = (result: WrittenText | null | undefined): result is WrittenText => Boolean(result && (result.report || result.summary || result.findings.length));

/** what names the report in the labels a screen reader hears. Nothing is drawn when the model wrote none of the three. */
export function Written({ result, what }: { result: WrittenText | null | undefined; what: string }) {
  if (!wrote(result)) return null;
  const of = ' of the ' + inSentence(what);
  return (
    <div className="ai-said ai-report-said">
      <p className="ai-said-label">{written}</p>
      {result.report ? <Text name="Report" value={result.report} cut={result.cut.report} of={of} /> : null}
      {result.summary ? <Text name="Summary" value={result.summary} cut={result.cut.summary} of={of} /> : null}
      {result.findings.length ? (
        <>
          <p className="ai-report-name ai-report-count">{plural(result.findings.length, 'finding')}</p>
          <ol className="ai-report-findings" aria-label={'Findings' + of}>
            {result.findings.map((each, index) => <FindingItem key={index} each={each} />)}
          </ol>
          {result.more ? <p className="ai-said-note">{'and ' + plural(result.more, 'more finding') + ' that this page does not show.'}</p> : null}
        </>
      ) : null}
    </div>
  );
}
