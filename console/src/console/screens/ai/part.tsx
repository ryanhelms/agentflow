/**
 * Console part "ai": the views of the AI sessions page. Each view is registered through the
 * `console.ai.view` seam with its place on the page and, when it has one, its entry in the
 * "Further down this page" line. The page draws what the seam holds, so a plugin adds a view
 * by registering it.
 */
import type { ComponentType } from 'react';
import { command, definePart, seam, t, usePart, type PartContext } from '../../../sdk/core';
import type { HostApi } from '../../host';
import { announce } from '../../live/announce';
import { useObserved } from '../../molecules/useObserved';
import { plural } from '../../text/untrusted';
import { CompareView, type CompareLinks } from '../../organisms/ai/CompareView';
import { DelegateView } from '../../organisms/ai/DelegateView';
import { DraftView, type DraftLinks } from '../../organisms/ai/DraftView';
import { HistoryView } from '../../organisms/ai/HistoryView';
import { ReportView, type ReportLinks } from '../../organisms/ai/ReportView';
import { UsageView } from '../../organisms/ai/UsageView';
import { CompareController } from './compare';
import { DelegateController } from './delegate';
import { cancelForm } from './delegate-model';
import { DraftController } from './draft';
import { onWindows } from './draft-model';
import { HistoryController, UsageController } from './history';
import { ReportController } from './report';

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

const focus = (id: string): void => document.getElementById(id)?.focus({ preventScroll: true });
const holds = (id: string): boolean => Boolean(document.getElementById(id)?.contains(document.activeElement));
const jumpTo = (title: string, section: string) => () => {
  focus(title);
  document.getElementById(section)?.scrollIntoView({ block: 'start' });
};

/** What the views ask of the page and of its view that is not a component yet. */
export interface PageLinks extends CompareLinks, DraftLinks {}
/** What the views ask of each other. */
export interface ViewLinks extends PageLinks, ReportLinks {}

/** The page's own view of the sessions stands here among the views: a view with a lower order is drawn above it. */
export const sessionsOrder = 200;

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
  // The views that are still drawn by the page itself answer these; the page sets them when it opens.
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
    showSession: (id) => target.current?.showSession(id),
    showDraft: (key) => { drafts.select(key, true); reveal('ai-draft-item'); },
    windows: () => drafts.windows,
    settingsRoute: (group) => target.current?.settingsRoute(group) ?? '#settings?group=' + encodeURIComponent(group),
  };
  port.contribute(aiViewSeam, 'drafts', { id: 'drafts', order: 100, View: DraftPanel });
  port.contribute(aiViewSeam, 'delegations', { id: 'delegations', order: 500, View: DelegatePanel, Jump: DelegateJump });
  port.contribute(aiViewSeam, 'compares', { id: 'compares', order: 600, View: ComparePanel, Jump: CompareJump });
  port.contribute(aiViewSeam, 'reports', { id: 'reports', order: 700, View: ReportPanel, Jump: ReportJump });
  port.contribute(aiViewSeam, 'history', { id: 'history', order: 800, View: HistoryPanel, Jump: HistoryJump });
  port.contribute(aiViewSeam, 'usage', { id: 'usage', order: 900, View: UsagePanel, Jump: UsageJump });
  return {
    /** The stream's state: a view that follows running work says when it may have moved on. */
    status(next: { state: string }): void {
      drafts.quiet(() => { drafts.status(next); });
      delegations.quiet(() => { delegations.status(next); });
      compares.quiet(() => { compares.status(next); });
    },
    /** The page came into view or left it. */
    tick(): void {
      drafts.quiet(() => { drafts.tick(); });
      delegations.quiet(() => { delegations.tick(); });
    },
    ...commands, history, usage, reports, compares, delegations, drafts, links,
    /** The views of the page, in order. */
    views: (): AiView[] => port.contributions(aiViewSeam).map((c) => c.item).sort((a, b) => a.order - b.order),
    /** The page says how its own view opens a session, and where the settings are. */
    connect(next: PageLinks | null): void { target.current = next; },
    /** Show the ai state of the stream. React starts this, so the views draw with its next pass. */
    show(raw: unknown, flash = false): void {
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
  seams: [aiViewSeam],
  setup,
});
