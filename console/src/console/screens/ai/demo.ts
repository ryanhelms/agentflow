/**
 * Draft with AI on example data. The demo build has no daemon, so this stands in for the three
 * requests of the draft view: the list of what would be sent is made up, Send adds an example
 * draft that is ready two seconds later, and Cancel stops it. Nothing leaves the browser.
 */
import { list, record, text, type Fields } from '../../text/untrusted';
import { featureIDs } from './draft-model';

const STARTS_AFTER = 300, WRITES_AFTER = 2000;

/** What the example writes for a feature: a report for the report features, a commit message otherwise. */
function written(session: string, feature: string): Fields {
  if (feature === 'standup' || feature === 'eod' || feature === 'ci') return { session, feature, state: 'ready', report: 'Yesterday: reviewed the greeting.\nToday: run the tests.\nBlocked: nothing.' };
  return { session, feature, state: 'ready', candidates: [{ operation: 'commit.prepare', cli: ['agentflow', 'commit', '--prepare', '-m', 'feat: improve greeting'], fields: [{ name: 'message', label: 'Message', value: 'feat: improve greeting' }] }] };
}

/** changed is told whenever the example drafts change, so the store shows them. */
export function createDraftDemo(changed: () => void) {
  let drafts: Fields[] = [], asked: { confirm: string; manifest: Fields } | null = null, count = 0;
  const timers = new Map<string, number>();
  const put = (session: string, next: Fields): void => {
    drafts = drafts.map((each) => (each.session === session ? { ...each, ...next } : each));
    changed();
  };
  return {
    /** The ai state with the example drafts first, as the newest are. */
    merge(ai: unknown): unknown {
      const state = record(ai);
      return state && drafts.length ? { ...state, drafts: [...drafts, ...list(state.drafts)] } : ai;
    },
    /** The answer to a request of the draft view, or undefined for any other request. */
    request(path: string, body: unknown): Fields | undefined {
      const fields = record(body);
      if (path === 'api/ai/draft') {
        const feature = featureIDs.find((each) => each === fields?.feature) ?? 'commit', input = record(fields?.input);
        const manifest: Fields = {
          feature, harness: 'example', harness_name: 'Example agent', worktree: '/work/agentflow', branch: 'develop', bytes: 2048, prompt_sha256: 'e'.repeat(64), max_duration: 120e9,
          parts: [{ kind: 'diff', source: 'git', bytes: 1536 }, { kind: 'rules', source: 'git', bytes: 512 }],
          hint: text(input?.hint), text: text(input?.text), never_sent: ['Files that look like secrets', 'Your tokens and sign-ins'],
        };
        asked = { confirm: 'cf_' + String(++count).padStart(32, 'c'), manifest };
        return { ...asked };
      }
      if (path === 'api/ai/draft/confirm') {
        if (!asked || fields?.confirm !== asked.confirm) return { };
        const session = 'ais_' + String(count).padStart(32, 'd'), feature = text(asked.manifest.feature);
        const manifest = asked.manifest;
        asked = null;
        // As with a daemon, the answer comes first and the draft arrives over the stream a moment later.
        timers.set(session, window.setTimeout(() => {
          drafts = [{ session, feature, harness: 'example', harness_name: 'Example agent', state: 'running', started_by: 'person', created_at: new Date().toISOString(), manifest }, ...drafts];
          changed();
          timers.set(session, window.setTimeout(() => put(session, { state: 'ready', ended_at: new Date().toISOString(), draft: written(session, feature) }), WRITES_AFTER));
        }, STARTS_AFTER));
        return { };
      }
      if (path === 'api/ai/cancel' && drafts.some((each) => each.session === fields?.session && each.state === 'running')) {
        const session = text(fields?.session);
        window.clearTimeout(timers.get(session));
        put(session, { state: 'cancelled', ended_at: new Date().toISOString() });
        return { };
      }
      return undefined;
    },
    stop(): void { for (const timer of timers.values()) window.clearTimeout(timer); },
  };
}
