/**
 * The daemon, simulated. In agentflow the daemon watches git, GitHub and the deploys and publishes
 * what happens. Here a timer replays example activity on the same bus, under the owner `daemon`,
 * so the console has something live to show. Every event names the flow step it belongs to.
 */
import { createStore, definePart, event, t, type PartContext, type Store } from '../sdk/core';
import type { ConfigApi } from '../sdk/config';

/** How the console is connected to the daemon. `example` is the simulated daemon of the demo build. */
export type Link = 'example' | 'connecting' | 'live' | 'reconnecting' | 'offline' | 'signed-out';

export interface DaemonState {
  /** True when the daemon is real. The settings are still examples until the flow editor reads the repository. */
  real: boolean;
  link: Link;
  /** Why the link is not live, in words for a person. */
  note: string;
  repository: string;
  branch: string;
  head: string;
}

/** What every daemon part offers, simulated or real. */
export interface DaemonApi {
  store: Store<DaemonState>;
  /** Start delivering events. */
  run(): void;
  halt(): void;
}

const P = { text: t.doc(t.string, 'One line for people.'), step: t.doc(t.string, 'The flow step this event belongs to.') };
const ev = (type: string, title: string, step: string, text: string) => event(type, P, { title, example: { text, step } });

export const DAEMON_EVENTS = [
  ev('git.branch.created', 'A task branch was created', 'start', 'feat/482-flow-editor from develop'),
  ev('git.commit.created', 'A commit was made', 'commit', 'feat(482): add lane layout'),
  ev('gh.pr.opened', 'A pull request was opened', 'pr', '#241 into develop, draft'),
  ev('gh.checks.completed', 'Checks finished on a pull request', 'checks', '#241 ci / test passed in 3m 12s'),
  ev('gh.pr.merged', 'A pull request was merged', 'merge', '#239 merged into develop'),
  ev('release.version.published', 'A version was released', 'release', 'v0.69.1 tagged on main'),
  ev('deploy.staging.finished', 'A deploy to staging finished', 'stg', 'v0.69.1 on staging'),
  ev('deploy.production.finished', 'A deploy to production finished', 'prod', 'v0.69.0 on production'),
];

/** The example activity, in order. `{base}` and `{def}` become the integration and default branch. */
const FEED: Array<[type: string, text: string]> = [
  ['git.branch.created', 'feat/482-flow-editor from {base}'], ['git.commit.created', 'feat(482): add lane layout'],
  ['gh.pr.opened', '#241 into {base}, draft'], ['gh.checks.completed', '#241 ci / test passed in 3m 12s'],
  ['gh.pr.merged', '#239 merged into {base}'], ['release.version.published', 'v0.69.1 tagged on {def}'],
  ['deploy.staging.finished', 'v0.69.1 on staging'], ['gh.checks.completed', '#240 convention passed'],
  ['git.commit.created', 'fix(482): keep base lane next to work'], ['deploy.production.finished', 'v0.69.0 on production'],
];

export const FEED_MS = 5600;

function setup(ctx: PartContext) {
  const { port } = ctx;
  const store = createStore<DaemonState>({ real: false, link: 'example', note: '', repository: 'ryanhelms/agentflow', branch: 'develop', head: '' });
  let i = 0;
  const stepOf = (type: string) => (DAEMON_EVENTS.find((e) => e.type === type)?.example?.step as string) || '';
  const next = () => {
    const [type, raw] = FEED[i++ % FEED.length];
    let text = raw;
    if (ctx.has('config')) {
      const m = ctx.use<ConfigApi>('config').model();
      text = raw.replace('{base}', m.baseBranch().name).replace('{def}', m.defaultBranch().name);
    }
    port.publish({ type, payload: { text, step: stepOf(type) } });
  };
  let timer: ReturnType<typeof setInterval> | null = null;
  const run = () => { if (!timer) timer = setInterval(() => { if (!document.hidden) next(); }, FEED_MS); };
  const halt = () => { if (timer) clearInterval(timer); timer = null; };
  ctx.onStop(halt);
  return {
    store,
    /** Publish the next example event now. */
    next,
    /** Publish a few at once, as if they had happened before the page opened. */
    warm(n: number) { for (let k = 0; k < n; k++) next(); },
    run,
    halt,
  };
}

export type ExampleDaemonApi = ReturnType<typeof setup> & DaemonApi;

export const daemonPart = definePart<ExampleDaemonApi>({
  id: 'daemon',
  title: 'Daemon (simulated)',
  version: '0.69.0',
  desc: 'Stands in for the agentflow daemon: example git, GitHub, release and deploy events.',
  kind: 'daemon',
  source: 'daemon',
  events: DAEMON_EVENTS,
  setup,
});
