/**
 * Console part "ai": the views of the AI sessions page. Each view is registered through the
 * `console.ai.view` seam with its place on the page and, when it has one, its entry in the
 * "Further down this page" line. The page draws what the seam holds, so a plugin adds a view
 * by registering it.
 */
import type { ComponentType } from 'react';
import { definePart, seam, t, usePart, type PartContext } from '../../../sdk/core';
import { announce } from '../../live/announce';
import { useObserved } from '../../molecules/useObserved';
import { HistoryView } from '../../organisms/ai/HistoryView';
import { ReportView, type ReportLinks } from '../../organisms/ai/ReportView';
import { UsageView } from '../../organisms/ai/UsageView';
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
  const reveal = (id: string): void => document.getElementById(id)?.scrollIntoView({ block: 'nearest' });
  const history = new HistoryController({ announce, focus, holds, reveal });
  const reports = new ReportController({ focus, holds, reveal });
  const usage = new UsageController();
  // The views that are still drawn by the page itself answer these; the page sets them when it opens.
  const target: { current: ReportLinks | null } = { current: null };
  const links: ReportLinks = {
    showSession: (id) => target.current?.showSession(id),
    showDraft: (key) => target.current?.showDraft(key),
    windows: () => target.current?.windows() ?? false,
  };
  port.contribute(aiViewSeam, 'reports', { id: 'reports', order: 700, View: ReportPanel, Jump: ReportJump });
  port.contribute(aiViewSeam, 'history', { id: 'history', order: 800, View: HistoryPanel, Jump: HistoryJump });
  port.contribute(aiViewSeam, 'usage', { id: 'usage', order: 900, View: UsagePanel, Jump: UsageJump });
  return {
    history, usage, reports, links,
    /** The views of the page, in order. */
    views: (): AiView[] => port.contributions(aiViewSeam).map((c) => c.item).sort((a, b) => a.order - b.order),
    /** The page says how its own views open a session and a draft. */
    connect(next: ReportLinks | null): void { target.current = next; },
    /** Show the ai state of the stream. React starts this, so the views draw with its next pass. */
    show(raw: unknown): void {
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
