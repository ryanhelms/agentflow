/**
 * Console part "ai": the views of the AI sessions page. Each view is registered through the
 * `console.ai.view` seam with its place on the page and, when it has one, its entry in the
 * "Further down this page" line. The page draws what the seam holds, so a plugin adds a view
 * by registering it.
 */
import type { ComponentType } from 'react';
import { command, definePart, seam, t, usePart, useSdkVersion, type PartContext } from '../../../sdk/core';
import type { HostApi } from '../../host';
import { announce } from '../../live/announce';
import { OwnToolBody, ResolvedBody, type AskBodyProps } from '../../molecules/ai/AskBody';
import { useObserved } from '../../molecules/useObserved';
import { plural } from '../../text/untrusted';
import { CompareView, type CompareLinks } from '../../organisms/ai/CompareView';
import { DelegateView } from '../../organisms/ai/DelegateView';
import { DraftView, type DraftLinks } from '../../organisms/ai/DraftView';
import { HistoryView } from '../../organisms/ai/HistoryView';
import { ReportView, type ReportLinks } from '../../organisms/ai/ReportView';
import { SessionsView } from '../../organisms/ai/SessionsView';
import { UsageView } from '../../organisms/ai/UsageView';
import { CompareController } from './compare';
import { DelegateController } from './delegate';
import { cancelForm } from './delegate-model';
import { DraftController } from './draft';
import { onWindows } from './draft-model';
import { HistoryController, UsageController } from './history';
import { ReportController } from './report';
import { SessionsController, type Decision, type StreamFacts } from './sessions';

/** One view of the AI sessions page. */
export interface AiView {
  id: string;
  /** Where it stands among the views: a lower number comes first. */
  order: number;
  View: ComponentType;
  /** Its entry in the "Further down this page" line. */
  Jump?: ComponentType;
}

export const aiViewSeam = seam<AiView>('console.ai.view', {
  title: 'AI sessions view', seam: 'contribution', desc: 'Add a view to the AI sessions page, below the sessions. It reads the ai state from the part "ai".',
  fields: { id: t.string, order: t.number }, example: { id: 'reviews', order: 900 },
});

/** What a permission card says about a request of one kind. */
export interface AskKindBody {
  /** The kind of request, as the ai state names it: "permission", "fs_read", "fs_write", "terminal". */
  kind: string;
  Body: ComponentType<AskBodyProps>;
}

export const aiAskSeam = seam<AskKindBody>('console.ai.ask', {
  title: 'Permission card kind', seam: 'contribution', desc: 'Say what a permission card shows for one kind of request. The card keeps its heading, its clock and its two buttons. The last body registered for a kind is the one drawn.',
  fields: { kind: t.string }, example: { kind: 'terminal' },
});

const focus = (id: string): void => document.getElementById(id)?.focus({ preventScroll: true });
const holds = (id: string): boolean => Boolean(document.getElementById(id)?.contains(document.activeElement));
const jumpTo = (title: string, section: string) => () => {
  focus(title);
  document.getElementById(section)?.scrollIntoView({ block: 'start' });
};

/** What the views ask of the page. */
export interface PageLinks { settingsRoute(group: string): string }
/** What the views ask of each other. */
export interface ViewLinks extends CompareLinks, DraftLinks, ReportLinks {}

function SessionsPanel() {
  const ai = usePart<AiApi>('ai');
  // The card bodies come from the console.ai.ask seam: the view draws again when one is added or taken away.
  useSdkVersion();
  return <SessionsView controller={ai.sessions} bodyOf={ai.askBody} />;
}

function DraftPanel() {
  const ai = usePart<AiApi>('ai');
  return <DraftView controller={ai.drafts} links={ai.links} />;
}

function DelegatePanel() {
  return <DelegateView controller={usePart<AiApi>('ai').delegations} />;
}
function DelegateJump() {
  const { delegations } = usePart<AiApi>('ai');
  useObserved(delegations);
  const count = delegations.state?.items.length ?? 0, waiting = delegations.waiting;
  return <button id="ai-delegate-jump" className="ai-delegate-jump-link" type="button" hidden={!delegations.state} onClick={jumpTo('ai-delegate-title', 'ai-delegate')}>{'Delegated sessions' + (count ? ' (' + count + (waiting ? ', ' + plural(waiting, 'request waits', 'requests wait') : '') + ')' : '')}</button>;
}
function ComparePanel() {
  const ai = usePart<AiApi>('ai');
  return <CompareView controller={ai.compares} links={ai.links} />;
}
function CompareJump() {
  const { compares } = usePart<AiApi>('ai');
  useObserved(compares);
  const count = compares.state?.items.length ?? 0, waiting = compares.waiting;
  return <button id="ai-compare-jump" className="ai-delegate-jump-link" type="button" hidden={!compares.state} onClick={jumpTo('ai-compare-title', 'ai-compare')}>{'Compares' + (count ? ' (' + count + (waiting ? ', ' + plural(waiting, 'run waits', 'runs wait') : '') + ')' : '')}</button>;
}
function ReportPanel() {
  const ai = usePart<AiApi>('ai');
  return <ReportView controller={ai.reports} links={ai.links} />;
}
function ReportJump() {
  const { reports } = usePart<AiApi>('ai');
  useObserved(reports);
  const count = reports.state?.items.length ?? 0;
  return <button id="ai-report-jump" className="ai-delegate-jump-link" type="button" hidden={!reports.state} onClick={jumpTo('ai-report-title', 'ai-report')}>{'Reports' + (count ? ' (' + count + ')' : '')}</button>;
}
function HistoryPanel() {
  const ai = usePart<AiApi>('ai');
  return <HistoryView controller={ai.history} links={ai.links} />;
}
function HistoryJump() {
  const { history } = usePart<AiApi>('ai');
  useObserved(history);
  const count = history.state?.items.length ?? 0;
  return <button id="ai-history-jump" className="ai-delegate-jump-link" type="button" hidden={!history.state} onClick={jumpTo('ai-history-title', 'ai-history')}>{'History' + (count ? ' (' + count + ')' : '')}</button>;
}
function UsagePanel() {
  return <UsageView controller={usePart<AiApi>('ai').usage} />;
}
function UsageJump() {
  const { usage } = usePart<AiApi>('ai');
  useObserved(usage);
  return <button id="ai-history-usage-jump" className="ai-delegate-jump-link" type="button" hidden={!usage.state} onClick={jumpTo('ai-history-usage-title', 'ai-history-usage')}>Usage</button>;
}

function setup(ctx: PartContext) {
  const { port } = ctx;
  const host = ctx.use<HostApi>('daemon');
  const commands = ctx.commands({
    respond: command<{ session: string; ask: string; decision: Decision; fingerprint: string }, void>({
      title: 'Answer a request',
      desc: 'Allow once or reject what a session asks. It answers with no data: the answered request leaves the event stream.',
      fields: { session: t.string, ask: t.string, decision: t.string, fingerprint: t.string },
      async run(answer) { await host.request('api/ai/respond', answer); },
    }),
    cancel: command<{ session: string }, void>({
      title: 'Cancel a session or a compare',
      desc: 'Ask a running session, or every run of a compare, to stop. It answers with no data: what stopped arrives over the event stream.',
      fields: { session: t.string },
      async run({ session }) { if (cancelForm.test(session)) await host.request('api/ai/cancel', { session }); },
    }),
  });
  const reveal = (id: string): void => document.getElementById(id)?.scrollIntoView({ block: 'nearest' });
  const history = new HistoryController({ announce, focus, holds, reveal });
  const reports = new ReportController({ focus, holds, reveal });
  const visible = (): boolean => location.hash === '#ai';
  const send = async (session: string): Promise<void> => { await commands.cancel({ session }); };
  const compares = new CompareController({ focus, holds, reveal, announce, visible, send });
  const delegations = new DelegateController({ focus, holds, reveal, announce, visible, send });
  const usage = new UsageController();
  const sessions = new SessionsController({ focus, holds, reveal, announce, visible, respond: async (answer) => { await commands.respond(answer); }, cancel: send });
  // The page says where the settings are when it opens.
  const target: { current: PageLinks | null } = { current: null };
  const field = (id: string): string => {
    const input = document.getElementById(id);
    return input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement ? input.value : '';
  };
  // Where a control is on the page. Send answers only where it has stood still.
  const place = (id: string): string => {
    const node = document.getElementById(id);
    if (!node || node.hidden) return '';
    const box = node.getBoundingClientRect();
    return [Math.round(box.top + scrollY), Math.round(box.left + scrollX), Math.round(box.width)].join(':');
  };
  const drafts = new DraftController({
    focus, holds, reveal, announce, visible, idle: () => document.activeElement === document.body,
    request: (path, body) => host.request(path, body), cancel: send, value: field, place, windows: onWindows(navigator),
  });
  const links: ViewLinks = {
    showSession: (id) => sessions.open(id),
    showDraft: (key) => { drafts.select(key, true); reveal('ai-draft-item'); },
    windows: () => drafts.windows,
    settingsRoute: (group) => target.current?.settingsRoute(group) ?? '#settings?group=' + encodeURIComponent(group),
  };
  port.contribute(aiViewSeam, 'drafts', { id: 'drafts', order: 100, View: DraftPanel });
  port.contribute(aiViewSeam, 'sessions', { id: 'sessions', order: 200, View: SessionsPanel });
  // A request Agentflow performs itself shows what Agentflow resolved; one about the harness's own tool shows only what the agent says.
  for (const kind of ['fs_read', 'fs_write', 'terminal']) port.contribute(aiAskSeam, kind, { kind, Body: ResolvedBody });
  port.contribute(aiAskSeam, 'permission', { kind: 'permission', Body: OwnToolBody });
  port.contribute(aiViewSeam, 'delegations', { id: 'delegations', order: 500, View: DelegatePanel, Jump: DelegateJump });
  port.contribute(aiViewSeam, 'compares', { id: 'compares', order: 600, View: ComparePanel, Jump: CompareJump });
  port.contribute(aiViewSeam, 'reports', { id: 'reports', order: 700, View: ReportPanel, Jump: ReportJump });
  port.contribute(aiViewSeam, 'history', { id: 'history', order: 800, View: HistoryPanel, Jump: HistoryJump });
  port.contribute(aiViewSeam, 'usage', { id: 'usage', order: 900, View: UsagePanel, Jump: UsageJump });
  return {
    /** The stream's state: a view that follows running work says when it may have moved on. */
    status(next: StreamFacts): void {
      sessions.quiet(() => { sessions.status(next); });
      drafts.quiet(() => { drafts.status(next); });
      delegations.quiet(() => { delegations.status(next); });
      compares.quiet(() => { compares.status(next); });
    },
    /** The page came into view or left it. */
    tick(): void {
      sessions.quiet(() => { sessions.tick(); });
      drafts.quiet(() => { drafts.tick(); });
      delegations.quiet(() => { delegations.tick(); });
    },
    ...commands, history, usage, reports, compares, delegations, drafts, sessions, links,
    /** The body of a permission card for a kind of request. A kind nobody registered is shown as a request Agentflow resolved. */
    askBody: (kind: string): ComponentType<AskBodyProps> => port.contributions(aiAskSeam).map((c) => c.item).filter((each) => each.kind === kind).pop()?.Body ?? ResolvedBody,
    /** The views of the page, in order. */
    views: (): AiView[] => port.contributions(aiViewSeam).map((c) => c.item).sort((a, b) => a.order - b.order),
    /** The page says where the settings are. */
    connect(next: PageLinks | null): void { target.current = next; },
    /** Show the ai state of the stream. React starts this, so the views draw with its next pass. */
    show(raw: unknown, flash = false): void {
      sessions.quiet(() => { sessions.show(raw, flash); });
      drafts.quiet(() => { drafts.show(raw, flash); });
      delegations.quiet(() => { delegations.show(raw, flash); });
      compares.quiet(() => { compares.show(raw, flash); });
      reports.quiet(() => { reports.show(raw); });
      history.quiet(() => { history.show(raw); });
      usage.quiet(() => { usage.show(raw); });
    },
  };
}

export type AiApi = ReturnType<typeof setup>;

export const aiPart = definePart<AiApi>({
  id: 'ai',
  title: 'AI sessions',
  version: '0.1.0',
  desc: 'The views of the AI sessions page, each registered through the console.ai.view seam.',
  requires: ['daemon'],
  seams: [aiViewSeam, aiAskSeam],
  setup,
});
