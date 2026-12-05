/**
 * SDK part "assistant": a chat with the harness the person picks, over ACP. In the product the
 * console reaches the harness through CopilotKit and the AG-UI Node runtime; here the answers are
 * scripted, but the shape is the same: a turn is a list of steps (tool calls, words, proposals),
 * and a proposal changes the draft only through commands, with the same checks as a person.
 *
 * What the assistant knows comes from responders plugged into the `assistant.responder` seam,
 * so an app or a plugin teaches it about its own data. The first responder that answers wins.
 *
 * GoF: Chain of Responsibility (responders), Command (proposals). EIP: Request-Reply.
 */
import { command, createStore, definePart, event, seam, t, type PartContext } from '../core';

export interface Harness { id: string; name: string; models: string[] }
export const HARNESSES: [Harness, ...Harness[]] = [
  { id: 'claude-code', name: 'Claude Code', models: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'] },
  { id: 'codex', name: 'Codex', models: ['default', 'fast'] },
  { id: 'gemini-cli', name: 'Gemini CLI', models: ['default', 'fast'] },
  { id: 'copilot', name: 'Copilot', models: ['default'] },
];

/** A command to run, with its input. Proposals and links are lists of these. */
export interface Call { command: string; input?: unknown }
export interface ProposalLine { file: string; key: string; from?: unknown; to: unknown }
export interface Proposal { loose?: boolean; lines: ProposalLine[]; apply: Call[]; after?: Call[] }

export type Step =
  | { tool: string; ms?: number }
  | { say: string }
  | { propose: Proposal }
  | { links: Array<{ label: string; calls: Call[] }> }
  | { run: Call };

export type Msg =
  | { id: number; kind: 'user'; text: string }
  | { id: number; kind: 'bot'; text: string; streaming?: boolean }
  | { id: number; kind: 'tool'; text: string; done: boolean }
  | { id: number; kind: 'links'; links: Array<{ label: string; calls: Call[] }> }
  | { id: number; kind: 'proposal'; p: Proposal; state: 'open' | 'applied' | 'dismissed' | 'undone'; undo?: { before: number; at: number } };

/** A message before it has an id. Omit spread over each kind of message. */
type DistOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type NewMsg = DistOmit<Msg, 'id'>;

export interface Responder {
  /** Answer a question, or return null to let the next responder try. */
  respond(question: string): Step[] | null;
  /** Prompts worth offering now, most useful first. */
  suggest?(): string[];
}

export interface AssistantState { harness: string; model: string; msgs: Msg[]; busy: boolean }

export const responderSeam = seam<Responder>('assistant.responder', {
  title: 'Assistant knowledge', seam: 'contribution', desc: 'Teach the assistant about your data: answer questions, propose changes as commands, suggest prompts.',
  fields: {}, example: {},
});

export const harnessChanged = event('assistant.harness.changed', { harness: t.string, model: t.string },
  { title: 'The assistant uses another harness or model', visibility: 'private', delivery: 'transient', example: { harness: 'codex', model: 'default' } });
export const proposalApplied = event('assistant.proposal.applied', { lines: t.number, text: t.opt(t.string) },
  { title: 'A change the assistant proposed went into the draft', desc: 'The person applied it. Nothing is saved yet.', example: { lines: 2 } });

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

/** The draft's undo depth, read through the config part when it runs. Keeps "undo this proposal" honest. */
type UndoProbe = () => number;

function setup(ctx: PartContext) {
  const { port } = ctx;
  const store = createStore<AssistantState>({
    harness: 'claude-code', model: 'claude-sonnet-5-5', busy: false,
    msgs: [{ id: 1, kind: 'bot', text: 'I know these configuration files and their rules. Describe a change and I draft it. You review it before anything is saved.' }],
  });
  let seq = 1;
  const add = (m: NewMsg) => { const id = ++seq; store.set((s) => ({ ...s, msgs: [...s.msgs, { ...m, id } as Msg] })); return id; };
  const edit = (id: number, fn: (m: Msg) => Msg) => store.set((s) => ({ ...s, msgs: s.msgs.map((m) => (m.id === id ? fn(m) : m)) }));
  const responders = () => port.contributions(responderSeam).map((c) => c.item);
  const undoDepth: UndoProbe = () => (ctx.has('config') ? (ctx.use<{ store: { get(): { undo: unknown[] } } }>('config').store.get().undo.length) : 0);
  const run = (c: Call) => port.request(c.command, c.input);

  async function play(steps: Step[]) {
    for (const st of steps) {
      if ('tool' in st) {
        const id = add({ kind: 'tool', text: st.tool, done: false });
        await wait(reduced() ? 0 : st.ms || 480);
        edit(id, (m) => ({ ...m, done: true }) as Msg);
      } else if ('say' in st) {
        const words = st.say.split(' ');
        const id = add({ kind: 'bot', text: reduced() ? st.say : '', streaming: !reduced() });
        if (!reduced()) {
          for (let i = 0; i < words.length; i += 3) {
            const text = words.slice(0, i + 3).join(' ');
            edit(id, (m) => ({ ...m, text }) as Msg);
            await wait(26);
          }
          edit(id, (m) => ({ ...m, streaming: false }) as Msg);
        }
      } else if ('propose' in st) add({ kind: 'proposal', p: st.propose, state: 'open' });
      else if ('links' in st) add({ kind: 'links', links: st.links });
      else if ('run' in st) run(st.run);
    }
  }

  const api = ctx.commands({
    ask: command<{ text: string }, Promise<void>>({
      title: 'Ask the assistant', desc: 'It may answer, run read-only tools, or propose a change to the draft.', fields: { text: t.string },
      cli: 'agentflow assistant ask TEXT', mcp: 'agentflow_assistant',
      async run({ text }) {
        const q = text.trim();
        if (!q || store.get().busy) return;
        add({ kind: 'user', text: q });
        store.patch({ busy: true });
        const h = HARNESSES.find((x) => x.id === store.get().harness) as Harness;
        add({ kind: 'tool', text: `${h.name}, ${store.get().model}`, done: true });
        try {
          let steps: Step[] | null = null;
          for (const r of responders()) { steps = r.respond(q); if (steps) break; }
          await play(steps || [{ say: 'I can draft a change, explain a setting, or answer a question about this repository. Try one of the suggestions below.' }]);
        } catch (err) {
          add({ kind: 'bot', text: 'Something went wrong in the demo script: ' + (err instanceof Error ? err.message : String(err)) });
        }
        store.patch({ busy: false });
      },
    }),
    setHarness: command<{ harness: string; model?: string }, boolean>({
      title: 'Use another harness or model', desc: 'Every configured harness and each of its models can be chosen.', fields: { harness: t.string, model: t.opt(t.string) },
      run({ harness, model }) {
        const h = HARNESSES.find((x) => x.id === harness);
        if (!h) return false;
        const m = model && h.models.includes(model) ? model : h.models[0];
        if (store.get().harness === harness && store.get().model === m) return true;
        store.patch({ harness, model: m });
        add({ kind: 'tool', text: `Now using ${h.name}, ${m}.`, done: true });
        port.publish(harnessChanged, { harness, model: m });
        return true;
      },
    }),
    apply: command<{ id: number }, boolean>({
      title: 'Apply a proposed change to the draft', desc: 'Runs the proposal\'s commands. The draft checks them like any other edit. Nothing is saved.', fields: { id: t.number },
      run({ id }) {
        const m = store.get().msgs.find((x) => x.id === id);
        if (!m || m.kind !== 'proposal' || m.state !== 'open') return false;
        const before = undoDepth();
        m.p.apply.forEach(run);
        const at = undoDepth();
        edit(id, (x) => ({ ...x, state: 'applied', undo: { before, at } }) as Msg);
        (m.p.after || []).forEach(run);
        port.publish(proposalApplied, { lines: m.p.lines.length, text: m.p.lines.map((l) => l.key).join(', ') });
        return true;
      },
    }),
    takeBack: command<{ id: number }, boolean>({
      title: 'Take an applied proposal out of the draft', desc: 'Only while no other edit came after it.', fields: { id: t.number },
      run({ id }) {
        const m = store.get().msgs.find((x) => x.id === id);
        if (!m || m.kind !== 'proposal' || m.state !== 'applied' || !m.undo) return false;
        if (undoDepth() !== m.undo.at) { if (ctx.has('ui')) port.request('ui.toast', { text: 'Other edits came after this one. Use Undo in the top bar.' }); return false; }
        for (let i = m.undo.at; i > m.undo.before; i--) port.request('config.undo');
        edit(id, (x) => ({ ...x, state: 'undone' }) as Msg);
        return true;
      },
    }),
    dismiss: command<{ id: number }, void>({
      title: 'Dismiss a proposal', fields: { id: t.number },
      run({ id }) { edit(id, (x) => (x.kind === 'proposal' && x.state === 'open' ? { ...x, state: 'dismissed' } : x)); },
    }),
  });

  return {
    store,
    ...api,
    harnesses: () => HARNESSES,
    suggestions(): string[] {
      const out: string[] = [];
      for (const r of responders()) for (const s of r.suggest ? r.suggest() : []) if (!out.includes(s)) out.push(s);
      return out.slice(0, 4);
    },
    /** Run the commands of a link in a message. */
    follow(calls: Call[]) { calls.forEach(run); },
  };
}

export type AssistantApi = ReturnType<typeof setup>;

export const assistantPart = definePart<AssistantApi>({
  id: 'assistant',
  title: 'Assistant',
  version: '0.1.0',
  desc: 'Chat with any configured harness and model over ACP. Proposals change the draft only through commands.',
  events: [harnessChanged, proposalApplied],
  seams: [responderSeam],
  setup,
});
