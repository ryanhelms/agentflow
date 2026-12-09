// The console demo: the SDK core with its parts, the plugins, and the console page on top.
import { createRoot } from 'react-dom/client';
import './base.css';
import '@agentflow/design-tokens/tokens.css';
import '@agentflow/design-components/styles.css';
import '@agentflow/design-patterns/styles.css';
import './sdk/ui/ui.css';
import './console/classic.css';
import './console/console.css';
import { createSdk, SdkProvider, usePart, useStore } from './sdk/core';
import { assistantPart } from './sdk/assistant';
import { configPart } from './sdk/config';
import { creatorPart } from './sdk/creator';
import { diagramPart } from './sdk/diagram';
import { gatewayPart } from './sdk/gateway';
import { makePluginsPart, type PluginsApi } from './sdk/plugins';
import { storePart } from './sdk/store';
import { streamPart } from './sdk/stream';
import { uiPart, type UiApi } from './sdk/ui';
import { consolePart } from './console/part';
import { daemonPart, type DaemonApi, type ExampleDaemonApi } from './console/daemon';
import { hostPart } from './console/host';
import { overviewPart } from './console/screens/overview/part';
import { harnessesPart } from './console/screens/harnesses/part';
import { settingsPart } from './console/screens/settings/part';
import { aiPart } from './console/screens/ai/part';
import { screensPart } from './console/screens/part';
import { ConsolePage } from './console/pages';
import { LISTING, PREINSTALLED } from './plugins';
import { parseMarkdown, plainText, safeHref } from './console/text/markdown';
import { cut, step } from './console/text/pacer';

// The demo build runs on a simulated daemon. The embedded build talks to the real one.
const DEMO = import.meta.env.MODE === 'demo';

// Example plugins and the plugin creator are hidden until they are real: the demo build has them,
// the embedded build starts with no plugin, so none of their panels reaches the bottom dock.
const sdk = createSdk([
  uiPart, configPart, diagramPart, storePart, streamPart, consolePart, DEMO ? daemonPart : hostPart, overviewPart, harnessesPart, settingsPart, aiPart, screensPart, assistantPart,
  makePluginsPart(DEMO ? LISTING : [], DEMO ? PREINSTALLED : []), ...(DEMO ? [creatorPart] : []), gatewayPart,
]).start();
(window as unknown as { __sdk: typeof sdk }).__sdk = sdk;
// The demo build offers the chat's pure text logic to the browser tests (scripts/browser-tests.cjs).
if (DEMO) (window as unknown as { __chatText: unknown }).__chatText = { parseMarkdown, plainText, safeHref, step, cut };

if (sdk.has('daemon')) {
  // the simulated daemon: a few past events, then one every few seconds
  if (DEMO) sdk.use<ExampleDaemonApi>('daemon').warm(3);
  sdk.use<DaemonApi>('daemon').run();
}
// plugins start off; the two that were on last time are turned on again
if (DEMO) for (const id of ['agentflow-developer', 'linear-tasks']) sdk.use<PluginsApi>('plugins').enable({ id });
// that is the saved state, not news: no notices for it
sdk.use<UiApi>('ui').store.set((s) => ({ ...s, toasts: [] }));

function App() {
  const ui = usePart<UiApi>('ui');
  const theme = useStore(ui.store, (s) => s.theme);
  return (
    <div className="agentflow-ui af-app" data-theme={theme}>
      <ConsolePage />
    </div>
  );
}

createRoot(document.getElementById('root') as HTMLElement).render(<SdkProvider sdk={sdk}><App /></SdkProvider>);
