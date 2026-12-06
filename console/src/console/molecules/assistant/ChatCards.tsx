/**
 * The cards of an assistant chat: the start confirmation, a permission request, the plan and
 * why a run ended. What the daemon resolved (harness, worktree, branch) and what the agent wrote
 * (the prompt it was given back, a permission title, option names) are text only.
 */
import { Button } from '@agentflow/design-components/atoms';
import type { Ask, Confirm, PlanItem, Problem } from '../../../sdk/assistant';
import { Glyph } from '../../../sdk/ui/atoms';
import { cx } from '../../../sdk/ui/cx';
import { Untrusted } from '../../atoms/Marked';

/** The daemon asks before a session starts: where it will run and what it will be told. */
export function ConfirmCard({ confirm, onAnswer }: { confirm: Confirm; onAnswer: (approve: boolean) => void }) {
  const { state } = confirm;
  const busy = state === 'sending';
  return (
    <section className={cx('as-card as-confirm', state)} aria-labelledby={'cf-' + confirm.token}>
      <p className="as-eyebrow"><Glyph name="shield" size={12} />Start the assistant</p>
      <h3 id={'cf-' + confirm.token} className="as-card-t">Start a Claude Agent session for this chat?</h3>
      <dl className="as-facts">
        <div><dt>Harness</dt><dd><Untrusted text={confirm.harness || 'not reported'} /></dd></div>
        <div><dt>{confirm.primary ? 'Runs in' : 'Worktree'}</dt><dd className="mono"><Untrusted text={confirm.worktree || 'not reported'} />{confirm.primary ? ' (your main checkout)' : null}</dd></div>
        <div><dt>Branch</dt><dd className="mono"><Untrusted text={confirm.branch || 'not reported'} /></dd></div>
      </dl>
      <p className="as-lab">Prompt it receives</p>
      <blockquote className="as-quote"><Untrusted text={confirm.prompt} block /></blockquote>
      {confirm.primary ? (
        <p className="as-fine">It runs in your main checkout, on the branch shown. It can read files freely, and asks before every file change and every command. It has no agentflow tools, and nothing is allowed without your answer.</p>
      ) : (
        <p className="as-fine">It works in that task worktree, never in your main checkout, and asks before it changes a file or runs a command.</p>
      )}
      {state === 'open' || state === 'sending' ? (
        <div className="as-acts">
          <Button size="sm" variant="primary" disabled={busy} onClick={() => onAnswer(true)}>Approve</Button>
          <Button size="sm" disabled={busy} onClick={() => onAnswer(false)}>Decline</Button>
          {busy ? <span className="su">Sending…</span> : null}
        </div>
      ) : (
        <p className={cx('as-done', state)}><Glyph name={state === 'approved' ? 'check' : 'x'} size={12} />{state === 'approved' ? 'Approved. The session started.' : 'Declined. Nothing was started.'}</p>
      )}
    </section>
  );
}

const allows = (kind: string) => kind.startsWith('allow');

/** The agent asks for a permission. One button for each option it listed. */
export function AskCard({ ask, onAnswer }: { ask: Ask; onAnswer: (option: string) => void }) {
  const chosen = ask.options.find((o) => o.id === ask.chosen);
  return (
    <section className={cx('as-card as-ask', ask.state)} aria-labelledby={'ask-' + ask.askId}>
      <p className="as-eyebrow"><Glyph name="lock" size={12} />Permission</p>
      <h3 id={'ask-' + ask.askId} className="as-card-t">{ask.title ? <Untrusted text={ask.title} /> : 'The agent asks for a permission'}</h3>
      <p className="as-fine">Written by the agent. Choose what it may do.</p>
      {ask.state === 'answered' && !chosen ? <p className="as-done"><Glyph name="x" size={12} />The turn ended before an answer.</p>
        : ask.state === 'answered' && chosen ? <p className="as-done approved"><Glyph name="check" size={12} />You chose: <Untrusted text={chosen.label} /></p>
          : (
            <div className="as-acts">
              {ask.options.map((o, i) => (
                <Button key={o.id} size="sm" variant={allows(o.kind) && i === ask.options.findIndex((x) => allows(x.kind)) ? 'primary' : 'secondary'} disabled={ask.state === 'sending'} onClick={() => onAnswer(o.id)}>
                  <Untrusted text={o.label} />
                </Button>
              ))}
              {ask.state === 'sending' ? <span className="su">Sending…</span> : null}
            </div>
          )}
    </section>
  );
}

/** The agent's plan, as a checklist. A finished plan folds to its count. */
export function PlanList({ items }: { items: readonly PlanItem[] }) {
  const done = items.filter((i) => i.status === 'completed').length;
  const folded = done === items.length;
  return (
    <section className={cx('as-plan', folded && 'folded')} aria-label="Plan">
      <p className="as-plan-hd"><span>{folded ? <Glyph name="check" size={11} /> : null}Plan</span><span className="su">{done} of {items.length} done</span></p>
      {folded ? null : <ul>
        {items.map((it, k) => (
          <li key={k} className={it.status === 'completed' ? 'done' : it.status === 'in_progress' ? 'now' : undefined}>
            <span className="as-box" aria-hidden="true">{it.status === 'completed' ? <Glyph name="check" size={10} /> : null}</span>
            <span className="sr-only">{it.status === 'completed' ? 'Done: ' : it.status === 'in_progress' ? 'In progress: ' : 'To do: '}</span>
            <span className="as-plan-t"><Untrusted text={it.content} /></span>
          </li>
        ))}
      </ul>}
    </section>
  );
}

const PROBLEM_TITLE: Record<string, string> = {
  not_ready: 'The assistant is not ready',
  declined: 'Not started',
  limit: 'A session limit was reached',
  refused: 'Policy refused the assistant',
  cancelled: 'Stopped',
};

/** Why the last run ended early, with the fix when the daemon sent one. A stop or a decline is a note, not an error. */
export function ChatProblem({ problem }: { problem: Problem }) {
  const quiet = problem.code === 'cancelled' || problem.code === 'declined';
  return (
    <div className={cx('as-problem', quiet ? 'quiet' : 'bad')} role={quiet ? undefined : 'alert'}>
      <Glyph name={quiet ? 'info' : 'bad'} size={14} />
      <div>
        <p className="as-problem-t">{PROBLEM_TITLE[problem.code] || 'The assistant stopped with an error'}</p>
        <p><Untrusted text={problem.message || 'No reason was given.'} block /></p>
        {problem.fix ? <><p className="as-lab">To fix it</p><code className="as-fix"><Untrusted text={problem.fix} /></code></> : null}
        {problem.code === 'declined' ? <p className="su">Your next message starts a new chat.</p> : null}
      </div>
    </div>
  );
}
