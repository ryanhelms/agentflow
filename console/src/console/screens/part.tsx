/**
 * Console part "screens": the built-in pages. Each page is one entry in the `console.screen`
 * seam, with its rail entry and what the rail counts for it. The rail, the page area, the
 * number keys and the command palette draw whatever the seam holds, so a page is added by
 * registering it here or from a plugin; none of them has a list to edit.
 */
import type { ComponentType } from 'react';
import { definePart, usePart, useStore, type PartContext } from '../../sdk/core';
import type { ConfigApi } from '../../sdk/config';
import { AiPage } from '../organisms/AiPage';
import { ComponentsPage } from '../organisms/ComponentsPage';
import { FilesPage } from '../organisms/FilesPage';
import { FlowCanvas } from '../organisms/FlowCanvas';
import { HarnessesScreen } from '../organisms/HarnessesScreen';
import { InstalledPlugins, usePluginAttention } from '../organisms/InstalledPlugins';
import { OverviewPage } from '../organisms/OverviewPage';
import { PipelinePage } from '../organisms/PipelinePage';
// the demo keeps its example plugin manager and shows the daemon's plugins below it
import { PluginsPage } from '../organisms/PluginsPage';
import { SdkPage } from '../organisms/SdkPage';
import { SettingsPage } from '../organisms/SettingsPage';
import { useObserved } from '../molecules/useObserved';
import type { AiApi } from './ai/part';
import { EXAMPLES, screenSeam, VIEWS, type BuiltInView, type RailAttention } from '../part';

const DemoPlugins = () => <><PluginsPage /><InstalledPlugins /></>;

const PAGES: Readonly<Record<BuiltInView, ComponentType>> = {
  overview: OverviewPage, settings: SettingsPage, plugins: EXAMPLES ? DemoPlugins : InstalledPlugins, harnesses: HarnessesScreen, ai: AiPage,
  flow: FlowCanvas, pipeline: PipelinePage, files: FilesPage, sdk: SdkPage, components: ComponentsPage,
};
const isBuiltIn = (id: string): id is BuiltInView => Object.hasOwn(PAGES, id);

/** Plugins that need a person. The count is also said in words. */
function usePluginsAttention(): RailAttention {
  const n = usePluginAttention();
  return { n, label: n ? `, ${n} ${n === 1 ? 'plugin needs' : 'plugins need'} attention` : '' };
}
/** CI conflicts of the pipeline. */
function usePipelineAttention(): RailAttention | null {
  const n = useStore(usePart<ConfigApi>('config').store, (s) => s.conflicts.length);
  return n ? { n } : null;
}
/** Requests of AI sessions that wait for the reader's answer. The count is also said in words. */
function useAiAttention(): RailAttention {
  const { sessions } = usePart<AiApi>('ai');
  useObserved(sessions);
  const n = sessions.waiting;
  return { n, label: n ? `, ${n} ${n === 1 ? 'request waits' : 'requests wait'} for your answer` : '' };
}
const ATTENTION: Readonly<Partial<Record<BuiltInView, () => RailAttention | null>>> = { plugins: usePluginsAttention, pipeline: usePipelineAttention, ai: useAiAttention };

function setup({ port }: PartContext) {
  VIEWS.forEach((view, index) => {
    if (isBuiltIn(view.id)) port.contribute(screenSeam, view.id, { ...view, order: (index + 1) * 10, Page: PAGES[view.id], useAttention: ATTENTION[view.id] });
  });
  return {};
}

export type ScreensApi = ReturnType<typeof setup>;

export const screensPart = definePart<ScreensApi>({
  id: 'screens',
  title: 'Pages',
  version: '0.1.0',
  desc: 'The built-in pages of the console, each registered through the console.screen seam.',
  requires: ['console', 'ai'],
  setup,
});
