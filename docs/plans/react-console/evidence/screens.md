# Screens evidence

Settings is integrated. The coordinator reports `TestNextSettingsBrowser` passed. `TestNextSettingsFullBrowser` adapts the complete original Settings checks and passed in the coordinator’s run. The coordinator reports `TestNextPluginsBrowser` passed. The coordinator reports `TestNextHarnessesBrowser` passed.

Request deviations from the stream-only shorthand, matching the original and authorized by the coordinator: `GET api/settings/catalog` on opening, retry and catalog revision change; `POST api/readiness` on Check connections. Preview, save and undo requests are reader actions. Existing `api/state` loading remains in `host.ts`.

| Row | React file and symbol | Test | Gap |
| --- | --- | --- | --- |
| T1 | `live/settings-widgets.ts` `settingsWidgets`; `live/settings.ts` `createSettings` | `TestNextSettingsFullBrowser` | Coordinator reports PASS. |
| T2 | `live/settings.ts` `createSettings` | `TestNextSettingsFullBrowser` | Coordinator reports PASS. |
| T3 | `live/settings.ts` `createSettings` | `TestNextSettingsFullBrowser` | Coordinator reports PASS. |
| T4 | `live/settings.ts` `createSettings` | `TestNextSettingsFullBrowser` | Coordinator reports PASS. |
| T5 | `live/settings.ts` `createSettings` | `TestNextSettingsFullBrowser` | Coordinator reports PASS. |
| T6 | `live/settings.ts` `createSettings` | `TestNextSettingsFullBrowser` | Coordinator reports PASS. |
| T7 | `live/settings.ts` `createSettings` | `TestNextSettingsFullBrowser` | Coordinator reports PASS. |
| T8 | `live/settings.ts` `createSettings` | `TestNextSettingsFullBrowser` | Coordinator reports PASS. |
| T9 | `live/settings.ts` `createSettings` | `TestNextSettingsFullBrowser` | Coordinator reports PASS. |
| T10 | `live/settings.ts` `createSettings` | `TestNextSettingsFullBrowser` | Coordinator reports PASS. |
| T11 | `organisms/SettingsPage.tsx` `SettingsPage` | `TestNextSettingsConnectionsAndRetryBrowser` | Coordinator reports PASS. |
| T12 | `live/settings.ts` `createSettings` | `TestNextSettingsConnectionsAndRetryBrowser` | Coordinator reports PASS. |
| P1 | `live/plugins.ts` `createPlugins`, `organisms/LivePluginsPage.tsx` | `TestNextPluginsBrowser` | Coordinator reports PASS. |
| P2 | `live/plugins.ts` `createPlugins`, `organisms/LivePluginsPage.tsx` | `TestNextPluginsBrowser` | Coordinator reports PASS. |
| P3 | `live/plugins.ts` `createPlugins`, `organisms/LivePluginsPage.tsx` | `TestNextPluginsBrowser` | Coordinator reports PASS. |
| P4 | `live/plugins.ts` `createPlugins`, `organisms/LivePluginsPage.tsx` | `TestNextPluginsBrowser` | Coordinator reports PASS. |
| P5 | `live/plugins.ts` `createPlugins`, `organisms/LivePluginsPage.tsx` | `TestNextPluginsBrowser` | Coordinator reports PASS. |
| P6 | `live/plugins.ts` `createPlugins`, `organisms/LivePluginsPage.tsx` | `TestNextPluginsBrowser` | Coordinator reports PASS. |
| P7 | `live/plugins.ts` `createPlugins`, `organisms/LivePluginsPage.tsx` | `TestNextPluginsBrowser` | Coordinator reports PASS. |
| H1 | `live/harnesses.ts` `createHarnesses`, `organisms/LiveHarnessesPage.tsx` | `TestNextHarnessesBrowser` | Coordinator reports PASS. |
| H2 | `live/harnesses.ts` `createHarnesses`, `organisms/LiveHarnessesPage.tsx` | `TestNextHarnessesBrowser` | Coordinator reports PASS. |
| H3 | `live/harnesses.ts` `createHarnesses`, `organisms/LiveHarnessesPage.tsx` | `TestNextHarnessesBrowser` | Coordinator reports PASS. |
| H4 | `live/harnesses.ts` `createHarnesses`, `organisms/LiveHarnessesPage.tsx` | `TestNextHarnessesBrowser` | Coordinator reports PASS. |
| H5 | `live/harnesses.ts` `createHarnesses`, `organisms/LiveHarnessesPage.tsx` | `TestNextHarnessesBrowser` | Coordinator reports PASS. |
| H6 | `live/harnesses.ts` `createHarnesses`, `organisms/LiveHarnessesPage.tsx` | `TestNextHarnessesBrowser` | Coordinator reports PASS. |
| H7 | `live/harnesses.ts` `createHarnesses`, `organisms/LiveHarnessesPage.tsx` | `TestNextHarnessesBrowser` | Coordinator reports PASS. |
| H8 | `live/harnesses.ts` `createHarnesses`, `organisms/LiveHarnessesPage.tsx` | `TestNextHarnessesBrowser` | Coordinator reports PASS. |

Plugin fixture gap: Timeline annotation checks remain classic-only because the React Overview does not yet contain the Timeline panel; plugin card and approval checks are retained.

Harness request deviation: `POST api/harnesses/check` on return to the visible page is retained from the original, throttled by its controller; it is not polling. `POST api/harnesses/probe` follows a reader action.

## Original testdata coverage

| Original file | Adapted file | Coverage and differences |
| --- | --- | --- |
| `testdata/settings/settings-test.js` | `testdata/next/screens-settings-full.js` | Settings checks retained; classic sign-in and rail selectors are adapted to the React shell. Added markup-as-text and CSP checks. The original Providers and Autonomy rail entries are replaced by group links in the new shell. |
| `testdata/plugins/plugins-test.js` | `testdata/next/screens-plugins.js` | Plugin screen and approval-panel checks retained with React navigation and CSP checks. **Not fully adapted:** its final Timeline annotation reader and rendering checks are omitted because the React Overview does not have the classic Timeline panel. |
| `testdata/harnesses/harnesses-test.js` | `testdata/next/screens-harnesses.js` | Harness checks retained with React sign-in, navigation and focus adaptations, named element checks, and a CSP check. |
| `testdata/settings/demo.js` | `console/src/console/live/settings-demo.ts` and `settings-example.ts` | Demo backend rather than a checks file; the React demo uses a smaller catalog and simulates preview, save and undo. It is not a line-for-line adaptation. |
| `testdata/plugins/demo.js` | `console/src/console/live/example.ts` | Demo data generator rather than a checks file; the React demo has a smaller plugin sample, not a line-for-line adaptation. |
| `testdata/harnesses/demo.js` | `console/src/console/live/example.ts`, `console/src/console/daemon.ts` | Demo data generator rather than a checks file; the React demo has a smaller harness sample and simulates a probe. It is not a line-for-line adaptation. |
| `testdata/settings/catalog.json` | Read by `TestNextSettingsFullBrowser` and `TestNextSettingsConnectionsAndRetryBrowser` | Original fixture is reused directly. The demo catalog is a subset. |

`console/src/console/live/tabs.ts` is absent in this worktree, so `registerSettingsNavigationState` was not registered; the coordinator will wire it at merge as instructed.
