/**
 * The Usage view of the AI sessions page: a table per feature and harness. Cost is the
 * harness's own figure, shown per currency and never added across currencies
 * (docs/design/ui/ai-history.md).
 */
import { useObserved } from '../../molecules/useObserved';
import { number, plural } from '../../text/untrusted';
import { money, span, type Cost, type UsageRow } from '../../screens/ai/history-model';
import { totals, type UsageController } from '../../screens/ai/history';

/** One cell of reported cost: a line per currency. */
function CostCell({ costs, sessions }: { costs: readonly Cost[]; sessions: number }) {
  return (
    <td className="ai-history-usage-cost">
      {costs.length ? costs.map((each) => (
        <span key={each.currency} className="ai-history-usage-amount"><strong>{money(each.amount, each.currency)}</strong>{' '}<span className="ai-count">{'from ' + number(each.sessions) + ' of ' + plural(sessions, 'session')}</span></span>
      )) : <span className="muted">None reported</span>}
    </td>
  );
}

function Table({ rows }: { rows: readonly UsageRow[] }) {
  const total = totals(rows);
  return (
    <table className="ai-compare-table ai-history-usage-table">
      <caption>Usage for each feature and harness</caption>
      <thead><tr>
        <th scope="col">Feature</th><th scope="col">Harness</th><th scope="col" className="ai-history-usage-figure">Sessions</th><th scope="col" className="ai-history-usage-figure">Did not end well</th>
        <th scope="col" className="ai-history-usage-figure">Time</th><th scope="col">Cost, as reported</th>
      </tr></thead>
      <tbody>
        {rows.map((each) => (
          <tr key={each.feature + '\n' + each.harness}>
            {/* A feature this console does not know keeps its ID, as code. */}
            <th scope="row">{each.label || <code>{each.feature}</code>}</th>
            <td>{each.name}{each.harness !== each.name ? <>{' '}<span className="ai-count">{each.harness}</span></> : null}</td>
            <td className="ai-history-usage-figure">{number(each.sessions)}</td><td className="ai-history-usage-figure">{number(each.failed)}</td>
            <td className="ai-history-usage-figure">{span(each.duration)}</td><CostCell costs={each.costs} sessions={each.sessions} />
          </tr>
        ))}
      </tbody>
      {rows.length > 1 ? (
        <tfoot><tr>
          <th scope="row" colSpan={2}>All rows</th>
          <td className="ai-history-usage-figure">{number(total.sessions)}</td><td className="ai-history-usage-figure">{number(total.failed)}</td>
          <td className="ai-history-usage-figure">{span(total.duration)}</td><CostCell costs={total.costs} sessions={total.sessions} />
        </tr></tfoot>
      ) : null}
    </table>
  );
}

export function UsageView({ controller }: { controller: UsageController }) {
  useObserved(controller);
  const state = controller.state;
  const any = Boolean(state?.rows.length);
  const since = state?.since ? ' since ' + new Date(state.since).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '';
  const summary = !state || !state.offers ? '' : any ? plural(state.sessions || state.rows.reduce((sum, each) => sum + each.sessions, 0), 'session') + ' ended' + since + '.' + (state.left ? ' ' + plural(state.left, 'more row') + ' are not shown.' : '')
    : state.since ? 'No session of this repository has ended' + since + '.' : 'No usage is recorded for this repository yet.';
  return (
    <section id="ai-history-usage" className="panel ai-history-usage" aria-labelledby="ai-history-usage-title" hidden={!state}>
      <div className="section-heading"><h2 id="ai-history-usage-title" tabIndex={-1}>Usage</h2></div>
      <p className="ai-history-lead">What the ended sessions of this repository used, for each feature and harness. Agentflow keeps these numbers on this computer only, and enforces no limit on cost.</p>
      <p id="ai-history-usage-none" className="live-note" hidden={!state || state.offers}>{!state || state.offers ? '' : "This console's daemon does not show usage. Update Agentflow, then stop the console and open it again with agentflow ui."}</p>
      <p id="ai-history-usage-summary" className="muted ai-summary" hidden={!state?.offers}>{summary}</p>
      <div id="ai-history-usage-body" className="ai-history-usage-body" tabIndex={0} role="group" aria-label="Usage table" hidden={!any}>{state && any ? <Table rows={state.rows} /> : null}</div>
      <dl id="ai-history-usage-notes" className="ai-facts ai-history-usage-notes" hidden={!any}>
        <div><dt>Did not end well</dt><dd>The sessions that ended with any code other than <code>end_turn</code> (the harness finished its turn) or <code>cancelled</code>. The answer is not judged: a draft that was not usable and ended with <code>end_turn</code> is not counted.</dd></div>
        <div><dt>Time</dt><dd>How long the sessions ran, from start to end, added up.</dd></div>
        <div><dt>Cost</dt><dd>What each harness reported, if anything: as reported, may count resumed sessions twice. Agentflow does not check the figure, adds no currencies together and never stops a session over cost.</dd></div>
        <div><dt>Context use</dt><dd>How much of its context window a harness last reported for one session, not tokens spent. It is a figure of one session, so it is not added up here: the <a href="#overview">Timeline</a> shows it on the operation that started the session.</dd></div>
      </dl>
    </section>
  );
}
