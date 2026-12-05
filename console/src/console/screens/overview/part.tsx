/**
 * Console part "overview": the panels of the Overview page. The page draws whatever the
 * `console.overview.panel` seam holds, in order, so a panel is added by registering it here or
 * from a plugin; the page itself has no list to edit.
 */
import type { ComponentType } from 'react';
import { command, createStore, definePart, seam, t, type PartContext } from '../../../sdk/core';
import { ActivityPanel } from '../../organisms/ActivityPanel';
import { ApprovalsPanel } from '../../organisms/ApprovalsPanel';
import { Timeline } from '../../organisms/Timeline';

export interface OverviewPanel {
  id: string;
  /** Panels are drawn in ascending order. The built-in ones use 10, 20 and 30. */
  order: number;
  Panel: ComponentType;
}

export const overviewPanelSeam = seam<OverviewPanel>('console.overview.panel', {
  title: 'Overview panel', seam: 'contribution', desc: 'Add a panel to the Overview page, between the checkout facts and the provider roles.',
  fields: { id: t.string, order: t.number }, example: { id: 'deploys', order: 40 },
});

const BUILT_IN: OverviewPanel[] = [
  { id: 'approvals', order: 10, Panel: ApprovalsPanel },
  { id: 'activity', order: 20, Panel: ActivityPanel },
  { id: 'timeline', order: 30, Panel: Timeline },
];

export interface OverviewState {
  /** The approval request to bring into view: "Show in Approvals" of the timeline sets it. `n` makes a repeat count. */
  spotlight: { id: string; n: number } | null;
}

function setup(ctx: PartContext) {
  const { port } = ctx;
  const store = createStore<OverviewState>({ spotlight: null });
  BUILT_IN.forEach((panel) => port.contribute(overviewPanelSeam, panel.id, panel));
  const api = ctx.commands({
    showApproval: command<{ id: string }, void>({
      title: 'Show an approval request',
      desc: 'Move to the Approvals panel and highlight the request of one operation.',
      fields: { id: t.string },
      run({ id }) { store.set((s) => ({ spotlight: { id, n: (s.spotlight?.n ?? 0) + 1 } })); },
    }),
  });
  return {
    store,
    ...api,
    panels(): OverviewPanel[] { return port.contributions(overviewPanelSeam).map((c) => c.item).sort((a, b) => a.order - b.order); },
  };
}

export type OverviewApi = ReturnType<typeof setup>;

export const overviewPart = definePart<OverviewApi>({
  id: 'overview',
  title: 'Overview',
  version: '0.1.0',
  desc: 'The Overview page: approvals, activity and the timeline, each a panel in a seam.',
  requires: ['daemon'],
  seams: [overviewPanelSeam],
  setup,
});
