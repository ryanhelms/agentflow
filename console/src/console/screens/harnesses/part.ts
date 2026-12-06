/**
 * Console part "harnesses": the requests of the Harnesses page, as commands. None answers with
 * data: a probe's result, a check's findings and an install's output arrive over the event stream.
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
    install: command<{ id: string; command: string; kind?: string; method?: string }, void>({
      title: 'Install a harness, or run its sign-in',
      desc: 'Run the install of one harness, or its sign-in command (kind sign_in, with the method it came from). The command is the line the page showed: the daemon refuses when it is not what it would run. Its output arrives over the stream.',
      fields: { id: t.string, command: t.string },
      async run({ id, command: line, kind, method }) { await host.request('api/harnesses/fix', kind === 'sign_in' ? { id, command: line, kind, ...(method ? { method } : {}) } : { id, command: line }); },
    }),
    stopInstall: command<Record<string, never>, void>({
      title: 'Stop the running install',
      desc: 'Stop the install that is running and everything it started.',
      fields: {},
      async run() { await host.request('api/harnesses/fix/cancel', {}); },
    }),
    dismissInstall: command<Record<string, never>, void>({
      title: 'Close the report of an ended install',
      desc: 'Forget the output and result of the install that ended.',
      fields: {},
      async run() { await host.request('api/harnesses/fix/dismiss', {}); },
    }),
  });
}

export type HarnessesApi = ReturnType<typeof setup>;

export const harnessesPart = definePart<HarnessesApi>({
  id: 'harnesses',
  title: 'Harnesses',
  version: '0.1.0',
  desc: 'The Harnesses page: probe the harnesses found, look for them again, and install one that is missing.',
  requires: ['daemon'],
  setup,
});
