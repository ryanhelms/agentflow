/**
 * Console part "harnesses": the two requests of the Harnesses page, as commands. Neither answers
 * with data: a probe's result and a check's findings arrive over the event stream.
 */
import { command, definePart, t, type PartContext } from '../../../sdk/core';
import type { HostApi } from '../../host';
import { ID_FORM } from './model';

function setup(ctx: PartContext) {
  const host = ctx.use<HostApi>('daemon');
  return ctx.commands({
    probe: command<{ ids?: readonly string[] }, void>({
      title: 'Probe harnesses',
      desc: 'Start each harness found once and ask it one question. With ids, only those harnesses; a harness a plugin chose how to start is probed only by its ID.',
      fields: { ids: t.opt(t.list(t.string)) },
      async run({ ids }) { await host.request('api/harnesses/probe', ids ? { ids: ids.filter((id) => ID_FORM.test(id)) } : {}); },
    }),
    check: command<Record<string, never>, void>({
      title: 'Look for harnesses again',
      desc: 'Ask the daemon to look at the PATH again, as when the window comes back into view.',
      fields: {},
      async run() { await host.request('api/harnesses/check', {}); },
    }),
  });
}

export type HarnessesApi = ReturnType<typeof setup>;

export const harnessesPart = definePart<HarnessesApi>({
  id: 'harnesses',
  title: 'Harnesses',
  version: '0.1.0',
  desc: 'The Harnesses page: probe the harnesses found and look for them again.',
  requires: ['daemon'],
  setup,
});
