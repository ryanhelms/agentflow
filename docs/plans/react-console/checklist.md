# React console migration checklist

This list names every feature of the original console (`internal/webui/static`). The
original is removed only when every row is checked with evidence.

**Status: complete. The original console is removed (2026-12-05).** Every feature row is `done` or `not applicable`: each has code, a browser test that passes, and a picture where the page shows something. The removal rows R1 to R4 are done too: the console is served at each worktree's address, and the rows below that name a file of the original console or `next/` describe what was compared, not what exists now. The Removal section lists the checks that moved and the checks that were dropped. Rows come from the page markup, the scripts, the design notes
in `docs/design/ui/` and the browser tests. Each row is read against the script again
before its React work starts, and split when it hides more than one behaviour.

## How the screens are built

Ryan decided on 2026-12-05: every ported screen is rewritten as typed React before the
original console is removed. [architecture.md](architecture.md) says how. This table is
kept current.

| Screen or part | How it is built today |
| --- | --- |
| Shell: rail, top bar, status bar, docks, appearance, address | React components |
| Opening and reconnect screen | React components |
| Overview: checkout facts, needs attention, provider roles, reply form | React components |
| Flow editor: diagram, inspector, Files, save dialog | React components |
| Overview: approvals, activity and timeline panels | Typed React components, each registered through the `console.overview.panel` seam (converted 2026-12-05; the ported controllers are deleted) |
| Tab navigation | Typed receiver (`navigation/tabs.ts`) over the generated `TabsState` contract, called by the host part; converted 2026-12-05, the port is deleted |
| Pages and rail entries | Each page is registered through the `console.screen` seam (`screens/part.tsx`) with its rail count; the rail, the page area, the number keys and the palette draw what the seam holds |
| Settings | Typed React components (`organisms/SettingsPage.tsx`, `organisms/settings/`) over a controller without DOM (`screens/settings/controller.ts`), view models (`screens/settings/view.ts`) and a pure model (`screens/settings/model.ts`). Each control is registered through the `console.settings.widget` seam. Converted 2026-12-05; the ported controller and widget registry are deleted. Three small differences from the original: the search field keeps a trailing space while you type (the search itself ignores it); the up and down buttons of a list row stay disabled at the ends (the original enabled them again by accident); a row that a live update adds is highlighted only when it has a value |
| Plugins | Typed React components (`organisms/InstalledPlugins.tsx`) over a pure model (`screens/plugins/model.ts`); converted 2026-12-05, the ported controller is deleted |
| Harnesses | Typed React components (`organisms/HarnessesScreen.tsx`) over a pure model (`screens/harnesses/model.ts`); its two requests are commands of the `harnesses` part; converted 2026-12-05, the ported controller is deleted |
| AI sessions: panel | Typed React component (`organisms/ai/SessionsView.tsx`) over a controller without DOM (`screens/ai/sessions.ts`), registered through the `console.ai.view` seam. A permission card takes its body from the `console.ai.ask` seam by the kind of request (`molecules/ai/AskBody.tsx`). Converted 2026-12-05; the ported controller `live/ai-panel.ts` is deleted, and no ported controller is left |
| AI sessions: draft, delegated sessions, compares, reports, history, usage | Typed React components (`organisms/ai/DraftView.tsx`, `DelegateView.tsx`, `CompareView.tsx`, `ReportView.tsx`, `HistoryView.tsx`, `UsageView.tsx`) over controllers without DOM (`screens/ai/draft.ts`, `delegate.ts`, `compare.ts`, `report.ts`, `history.ts`), each registered through the `console.ai.view` seam (`screens/ai/part.tsx`); converted 2026-12-05, the ported controllers are deleted |
| Stream states | Typed contracts and decoders generated from the Go structs (`contracts/wire.gen.ts`); converted screens read only these |

A port is the original script moved to TypeScript with type checks off, drawing its own
markup inside a React container. It behaves like the original but is not React code.

## How a row gets checked

A row is checked when all of these are filled in:

1. **React code**: the file and line that does it in `console/src/`.
2. **Test**: a passing test by name (a Vitest unit test, or a Go browser test in
   `internal/webui`).
3. **Screenshot**: a picture or a browser test for anything a reader sees or clicks.
   Rows marked "no picture" need only code and a test.

Status values: `todo`, `built` (code exists, evidence missing), `done` (all evidence). `not applicable` marks a row whose behaviour belongs to the original console only; the row says why, and it counts as `done`.

## Rules that apply to every screen

| ID | Feature | Original | React code | Test | Screenshot | Status |
| --- | --- | --- | --- | --- | --- | --- |
| G1 | One shared event stream per browser (SharedWorker, with a single-tab fallback) | `event-worker.js` | `console/src/console/events/stream.ts` `createHub`, `connect`; `events/worker.ts`; `host.ts` `connect` | `TestNextEventStreamBrowser`, `TestNextConsoleBrowser` | no picture | done |
| G2 | The stream is read with `fetch`, so the session key stays in a header | `event-worker.js` | `console/src/console/events/stream.ts` `run` | `TestNextEventStreamBrowser` | no picture | done |
| G3 | Initial and Resync checkout reads and worker requests; other live values follow the stream | `app.js` `loadState`, `loadCommanderActivity` | `host.ts` `load`, `loadRequests`, `resync` | `TestNextOverviewBrowser` (overview-test.js: Resync); `TestNextReplyBrowser` (reply-test.js: activity calls) | no picture: nothing on the page shows it; the test is the evidence | done |
| G4 | Connecting, live, reconnecting, resyncing and offline | `live-stream.md`, `app.js` `renderStream` | `events/stream.ts` `setStatus`; `host.ts` `onStatus`; `organisms/StreamState.tsx` `StreamState` | `TestNextOverviewBrowser` (overview-test.js: live, resync, reconnect, offline and recovery) | [picture](evidence/stream-offline.webp) | done |
| G5 | Live change marked and announced | `app.js` `showFact`, `announce` | `molecules/LiveFact.tsx` `LiveFact`; `live/announce.ts` `announce` | `TestNextOverviewBrowser` (branch highlight and polite announcement) | [picture](evidence/header-branch-live.webp) | done |
| G6 | Untrusted text displayed as text Every source of text that others wrote uses the one rule of row G7. | `app.js` `element`; `timeline.js` `element` | `OverviewPage.tsx` `Attention`; `organisms/Timeline.tsx` (React text nodes); `atoms/Marked.tsx` `Untrusted` | `TestNextReplyBrowser` (hostile worker text); `TestNextTimelineBrowser` (hostile subject); `TestNextPanelsBrowser` (markup and hidden characters in a title) | [picture](evidence/overview-hidden-characters.webp) | done |
| G7 | Hidden characters in untrusted text show as marks: one rule for every screen | `ai-panel.js` | `text/untrusted.ts` `visible`; `atoms/Marked.tsx` `Untrusted` (text as it arrived) and `Marked` (text a reader cleaned); `molecules/LiveRows.tsx` `Fact` `untrusted`; used in `Timeline.tsx`, `ActivityPanel.tsx`, `OverviewPage.tsx`, `HarnessesScreen.tsx`, `InstalledPlugins.tsx` and the AI views | `TestNextPanelsBrowser` (panels-test.js: a title with a written-out and a raw hidden character); `TestNextAIFullPanel`, `TestNextAIDelegate` (marks in cards) | [picture](evidence/overview-hidden-characters.webp) | done |
| G8 | Works under the daemon's content security policy (same-origin files only), the stream's worker file included | `server.go` | `console/vite.config.ts` | `TestNextConsoleBrowser` | no picture: nothing on the page shows it; the test is the evidence | done |
| G9 | System, light and dark appearance remembered and applied before paint | `appearance.js` | `console/public/assets/appearance.js`; `sdk/ui/part.ts` `storedAppearance`, `choose`; `TopBar.tsx` `TopBar` | `TestNextConsoleBrowser` (next-test.js: menu, storage, before paint) | [picture](evidence/appearance-menu.webp) | done |
| G10 | Page address selects screen; back and forward | `app.js` navigation | `pages/ConsolePage.tsx` `fromHash`; `part.ts` `go` | `TestNextConsoleBrowser` (next-test.js: rail, back and forward) | no picture: nothing on the page shows it; the test is the evidence | done |
| G11 | Keyboard use, heading focus, labels on every control | `live-stream.md` Accessibility | `pages/ConsolePage.tsx` `ConsolePage`; `OverviewPage.tsx` `ReplyForm` | `TestNextConsoleBrowser` (heading focus); `TestNextReplyBrowser` (reply label); `TestNextOverviewBrowser` (Resync focus); `TestNextConsoleBrowser` (every rail entry has a name and moves the focus to its page's heading, all eight pages); `TestNextUIReviewBrowser` (rules `name` and `order` of the audit: every control has a name and focus follows reading order, on every page state) | no picture | done |
| G12 | Empty, loading and error states for every panel | `live-stream.md` Empty and error states | `OverviewPage.tsx` `OverviewPage`, `Attention`; `ApprovalsPanel.tsx`, `ActivityPanel.tsx`, `Timeline.tsx`; `screens/overview/live.ts` `streamNote` | `TestNextPanelsBrowser`, `TestNextTimelineBrowser` (waiting, offline and empty); `TestNextPluginsBrowser`, `TestNextHarnessesBrowser`, `TestNextAIFullPanel`, `TestNextAIFullDraft`, `TestNextAIDelegate`, `TestNextAICompare` (waiting, empty and offline of each page or view); `TestNextAIHistory`, `TestNextAIReport` (waiting and empty; these views have no stream note of their own, the AI page's note above them covers offline); `TestNextSettingsFullBrowser` (waiting, offline with the last values kept, recovery) | no picture | done |
| G13 | Copy buttons report success or failure | `app.js` `copyText`; `timeline.js` `copyID` | `ConnectionScreen.tsx` `copyText`; `organisms/Timeline.tsx` `copyID`; `molecules/LiveRows.tsx`; `molecules/ai/parts.tsx` | `TestNextConsoleBrowser` (next-test.js: command copy feedback); `TestNextTimelineBrowser` (Copy ID copied and refused); `TestNextPluginsBrowser` and `TestNextHarnessesBrowser` (command copy, refused copy explained); `TestNextAIFullDraft`, `TestNextAIDelegate` (AI copy buttons). These cover the four places that copy: `ConnectionScreen.tsx`, `Timeline.tsx`, `molecules/LiveRows.tsx`, `molecules/ai/parts.tsx` | no picture | done |
| G14 | The UI review audit passes on every screen. The same rules (`testdata/review/audit.js`) and the same page states as the original, in light, dark and forced colours at 1280 and 1440 pixels. The console is desktop only by Ryan's decision of 2026-12-05, so phone and tablet widths are out of scope. The original's Configuration scene is the Files and Flow pages here; its handoff scene is dropped with the Handoff screen (see Handoff below). | `ui_review_browser_test.go` | `console.css` tap targets, light `--text-subtle`; `sdk/diagram/organisms/Diagram.tsx` `--dg-zoom` | `TestNextUIReviewBrowser` (`testdata/next/review-matrix.js`), no findings | no picture | done |

## Example pages

Ryan decided on 2026-12-04 to hide the React-only example pages until they show real
data. The console that `agentflow ui` serves has no SDK page, no Components page, no
example plugin and no plugin creator: not in the rail, the command palette or the bottom
dock. `TestNextConsoleBrowser` checks this. Their source stays in `console/src/`, and the
demo build (`vite build --mode demo`) still has them for its browser tests. Each comes
back when the row it belongs to is built on real data.

## Sign-in and connection

| ID | Feature | Original | React code | Test | Screenshot | Status |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | Opening screen while connecting | `index.html` `#connection` | `ConnectionScreen.tsx` `ConnectionScreen` | `TestNextConsoleBrowser` (a load with a session: the screen says it is opening, shows no message and no reconnect help, and the console under it is inert until the checkout arrives) | no picture: the phase lasts until the first answer | done |
| C2 | Accept a session from the launch link; keep it for this tab | `app.js` `acceptSession` | `host.ts` `takeLaunch`, `accept` | `TestNextConsoleBrowser` (next-test.js: launch removed from URL, tab session) | no picture: nothing on the page shows it; the test is the evidence | done |
| C3 | Remembered browser grant; resume a session without a new link | `app.js` `rememberGrant`, `resumeSession` | `host.ts` `rememberGrant`, `resume` | `TestNextConsoleBrowser` (next-test.js: grant renews session) | no picture: nothing on the page shows it; the test is the evidence | done |
| C4 | Session renewal and expiry returns to opening screen | `app.js` `renewSession`, `expireSession` | `host.ts` `renew`, `expire`; `ConnectionScreen.tsx` `ConnectionScreen` | `TestNextConsoleBrowser` (next-test.js: renewal, expiry, focus) | [picture](evidence/connection-expired.webp) | done |
| C5 | Reconnect help: prompt, command and copy feedback | `app.js` `copyText`; `#copy-prompt`, `#copy-command` | `ConnectionScreen.tsx` `ConnectionScreen`, `copyText` | `TestNextConsoleBrowser` (next-test.js: both copies and feedback) | [picture](evidence/connection-reconnect.webp) | done |
| C6 | Retry button after a load failure | `app.js` `loadState`; `#connection-retry` | `ConnectionScreen.tsx` `ConnectionScreen`; `host.ts` `retry` | `TestNextConsoleBrowser` (next-test.js: failed load and retry) | [picture](evidence/connection-retry.webp) | done |
| C7 | Staged edits listed on the opening screen, each with a download of its text; the terminal command says it resumes them | `app.js` `restoreDrafts`; `#reconnect-drafts` | `organisms/ConnectionScreen.tsx` `StagedEdits`, `Instructions`, `downloadText` | `TestNextFlowFieldsBrowser` (flow-fields-test.js: the session ends with a staged edit) | [picture](evidence/connection-staged-edits.webp) | done |
| C8 | Workspace picker: list worktrees and open one. The React picker is its own page at `/_agentflow/next/` on a clone's address; each worktree opens in the React console, and the address's fragment goes with it. Since R1 the picker is at the clone's plain address, its files are under `/assets/`, and `/_agentflow/next/` redirects there for good. | `workspace-picker.html`, `workspace-picker.js` | `pages/PickerPage.tsx` `PickerPage`; `picker/worktrees.ts` `readWorktrees`, `loadWorktrees`; `src/picker.tsx`; `vite.picker.config.ts`; `daemon_picker.go` `nextPicker` | `TestNextPickerBrowser` (picker-test.js: the original's checks, no grant, the link); `TestBareCloneWorktreePickerRequiresBrowserGrant` (the routes) | [picture](evidence/picker-worktrees.webp) | done |
| C9 | Commander capability kept per tab and sent on activity and reply | `app.js` `setCommanderContext`, `request` | `host.ts` `setCommander`, `request` | `TestNextReplyBrowser` (reply-test.js: tab storage, headers, no stray requests) | no picture: nothing on the page shows it; the test is the evidence | done |

## Shell

| ID | Feature | Original | React code | Test | Screenshot | Status |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | Rail with carried-over screens and the two counts the original had (Plugins, AI sessions). No screen links to the original console any more. | `index.html` nav | `part.ts` `REAL_VIEWS`; `Rail.tsx` `Rail`; `screens/part.tsx` `usePluginAttention`, `useAiAttention` | `TestNextConsoleBrowser` (next-test.js: rail); `TestNextPluginsBrowser`, `TestNextAIFullPanel` (the counts) | [Plugins](evidence/plugins-rail.webp), [AI sessions](evidence/ai-rail-count.webp) | done |
| S2 | Repository and branch in header | `app.js` `renderRepository` | `TopBar.tsx` `TopBar`, `RealBranch` | `TestNextConsoleBrowser` (repository); `TestNextOverviewBrowser` (live branch) | [picture](evidence/header-branch-live.webp) | done |
| S3 | The "New console" link of the original shell. `#nav-next` is the original console's link to the React console (`next/`), not a link to an item that needs attention, as this row said before. The React console is the page that link opens, so it has nothing to build; the link goes away with the original console. | `index.html` `#nav-next` | not applicable | none needed | no picture | not applicable |
| S4 | Appearance menu with System, Light and Dark | `index.html` `#appearance`; `appearance.js` | `TopBar.tsx` `TopBar`; `sdk/ui/part.ts` `choose` | `TestNextConsoleBrowser` (next-test.js: choices and storage) | [picture](evidence/appearance-menu.webp) | done |
| S5 | Resync reloads checkout and stream | `app.js` `loadState`; `#refresh` | `StreamState.tsx` `StreamState`; `host.ts` `resync` | `TestNextOverviewBrowser` (overview-test.js: fresh cursor and live recovery) | no picture: nothing on the page shows it; the test is the evidence | done |
| S6 | Tab control: the tab attaches, acknowledges and follows a navigation sent to it A save or publication in progress, and a draft or staged edit the browser could not store, block the navigation: Settings and the configuration editor each register a navigation guard. The reason is announced once and stays on the page in a line under the top bar (`#navigation-note`) until a navigation is followed or the reader dismisses it. | `tab-navigation.js`; `app.js` `navigateTab` | `navigation/tabs.ts` `consoleTabs`; `navigation/guard.ts` `navigationBlock`, `draftGuard`; `host.ts` `navigate`, `navigationNote`; `organisms/NavigationNote.tsx` | `TestNextTabsFlowBrowser`, `TestNextTabsDraftBrowser` (a staged edit the browser could not store) (tabs-test.js, after tab-flow-test.js), `TestNextTabsBrowser` | no picture | done |
| S7 | A tab that leaves tells the console | `tab-navigation.js`, `POST api/tabs/leave` | `navigation/tabs.ts` `stop`; `host.ts` `onHide`, `showConnection` | `TestNextTabsFlowBrowser` (leave with keepalive, reattach) | no picture: nothing on the page shows it; the test is the evidence | done |
| S8 | Configuration changed on disk: the checkout reloads, or a notice asks to save or discard pending edits first | `app.js` `configChangedOnDisk` | `host.ts` `onDelta`; `sdk/config/real.ts` `protect`; `RealSaveDialog.tsx` `hold` | `TestNextFlowConfigChangeBrowser` (flow-config-change-test.js: notice over a pending edit, reload after it is cleared) | [picture](evidence/files-changed-on-disk.webp) | done |

## Overview

Approvals, activity and timeline are typed React panels (`organisms/ApprovalsPanel.tsx`, `ActivityPanel.tsx`, `Timeline.tsx`) over pure view models in `screens/overview/`, each registered through the `console.overview.panel` seam. The original's reader functions are exercised through the page, not directly. The flow editor’s bottom dock and inspector remain visible on every page.

| ID | Feature | Original | React code | Test | Screenshot | Status |
| --- | --- | --- | --- | --- | --- | --- |
| O1 | Checkout facts, working state and git operation | `app.js` `checkoutFacts` | `live/overview.ts` `checkoutFacts`; `OverviewPage.tsx` `Checkout` | `TestNextOverviewBrowser` (overview-test.js: changes, clean state, rebase) | [picture](evidence/overview-checkout.webp) | done |
| O2 | Needs attention list | `app.js` `checkoutAttention`, `renderActivity` | `live/overview.ts` `checkoutAttention`; `OverviewPage.tsx` `Attention` | `TestNextOverviewBrowser` (configuration problems and worktree changes); `TestNextReplyBrowser` (worker request) | [picture](evidence/overview-attention.webp) | done |
| O3 | Approvals rows, count, state marks and countdowns | `live-panels.js` `createPanels`, `updateApproval`, `tick` | `organisms/ApprovalsPanel.tsx` `ApprovalsPanel`; `screens/overview/panels-model.ts` `approvalsModel`, `approvalRow`, `tickChanges` | `TestNextPanelsBrowser` (panels-test.js: pending, countdown, expiry and outcomes) | [picture](evidence/overview-approvals.webp) | done |
| O4 | Why a reply approval is needed | `app.js` `approvalExplanation` | `live/overview.ts` `approvalExplanation`; `OverviewPage.tsx` `ReplyForm` | `TestNextReplyBrowser` (reply-test.js: policy and reason) | [picture](evidence/overview-reply.webp) | done |
| O5 | One readiness tag per pull request | `live-panels.js` `pullReadiness` | `panels-model.ts` `pullReadiness`; `organisms/ActivityPanel.tsx` | `TestNextPanelsBrowser` (panels-test.js: ready and draft) | [picture](evidence/overview-activity.webp) | done |
| O6 | Activity live rows and announcements. The repository brief was shown only on the Handoff screen, which Ryan dropped on 2026-12-04 (see Handoff below), so it is not rebuilt. | `live-panels.js` `showActivity`, `activityChanges` | `organisms/ActivityPanel.tsx` `ActivityPanel`; `panels-model.ts` `activityModel`, `activityChanges` | `TestNextPanelsBrowser` (panels-test.js: rows and announcements) | [picture](evidence/overview-activity.webp) | done |
| O7 | Reply to an agent. The original's `replyForm` takes text only and has no option picker, so none is built. | `app.js` `replyForm` | `OverviewPage.tsx` `ReplyForm` | `TestNextReplyBrowser` (reply-test.js: review, edit, confirm and delivery) | [picture](evidence/overview-reply.webp) | done |
| O8 | Timeline operations, states and failure codes | `timeline.js` `createTimeline`, `codeText` | `organisms/Timeline.tsx` `Timeline`; `screens/overview/timeline-model.ts` `timelineModel`, `STATE_VIEWS`, `codeText` | `TestNextTimelineBrowser` (timeline-test.js: applied, waiting, failure and unknown) | [picture](evidence/overview-timeline.webp) | done |
| O9 | Timeline filters, reset and more | `timeline.js` `matches`, `refilter` | `timeline-model.ts` `matches`, `controls`, `summary`; `Timeline.tsx` | `TestNextTimelineBrowser` (timeline-test.js: filters, reset and pagination) | [picture](evidence/overview-timeline.webp) | done |
| O10a | Show in Approvals | `timeline.js` `showApproval` | `Timeline.tsx`; `screens/overview/part.tsx` `showApproval`; `ApprovalsPanel.tsx` | `TestNextTimelineBrowser` (timeline-test.js: jump and focus) | [picture](evidence/overview-timeline-approval.webp) | done |
| O10b | Copy operation ID | `timeline.js` `copyID` | `organisms/Timeline.tsx` `copyID` | `TestNextTimelineBrowser` (timeline-test.js: the ID is copied and announced; a refused copy is announced) | no picture | done |
| O11 | Timeline links to branch, pull request, commit, document and release. An AI session ID is text, as in the original. | `timeline.js` `linkLabel`, `buildLink`; `ai-history.md` Usage in Timeline | `timeline-model.ts` `linkLabel`, `outbound`, `usageText` | `TestNextTimelineBrowser` (timeline-test.js: commit, branch, task, PR, document, release and unsafe URL) | [picture](evidence/overview-timeline.webp) | done |
| O12a | Timeline plugin annotations | `timeline.js` `buildAnnotation`; `plugins.md` | `Timeline.tsx` `AnnotationRow`; `timeline-model.ts` `timelineModel` | `TestNextPluginsBrowser` (screens-plugins.js: notes under their operation, unsafe text and links, live note, damaged input) | [picture](evidence/overview-timeline-notes.webp) | done |
| O12b | Timeline AI usage | `timeline.js` `usageOf`, `usageText`; `ai-history.md` | `timeline-model.ts` `usageOf`, `usageText` | `TestNextAIHistory` (ai-history-test.js: usage line, damaged figures) | [picture](evidence/overview-timeline-usage.webp) | done |
| O13 | Provider roles and link to manage | `app.js` `checkoutRoles`, `renderOverview` | `OverviewPage.tsx` `Roles` | `TestNextOverviewBrowser` (overview-test.js: role table and links) | [picture](evidence/overview-roles.webp) | done |

## Settings

| ID | Feature | Original | React code | Test | Screenshot | Status |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | One control per catalog field, by widget kind | `settings-widgets.js` | `screens/settings/part.tsx` seam `console.settings.widget`, `BUILT_IN`; `molecules/settings/controls.tsx`, `TableControl.tsx` | `TestNextSettingsFullBrowser` | [picture](evidence/settings-controls.webp) | done |
| T2 | Field row: label, help, source layer, modified mark, reset | `settings.js` | `organisms/settings/SettingsFields.tsx` `SettingsRow`; `screens/settings/view.ts` `rowView` | `TestNextSettingsFullBrowser` | [picture](evidence/settings-row.webp) | done |
| T3 | Search, "modified only", "advanced", clear, show all, groups | `#settings-tools` | `organisms/settings/SettingsFields.tsx` `Tools`; `screens/settings/controller.ts` `filter`, `passes`; `view.ts` `groupsView` | `TestNextSettingsFullBrowser` | [picture](evidence/settings-filters.webp) | done |
| T4 | Edits are checked as you type (preview) and problems show on the field | `POST api/settings/preview` | `screens/settings/controller.ts` `edit`, `schedulePreview`, `runPreview`; `organisms/settings/use.tsx` `Diagnostics` | `TestNextSettingsFullBrowser` | [picture](evidence/settings-edit-warning.webp) | done |
| T5 | Switching a provider | `settings.md` | `organisms/settings/SettingsFields.tsx` `SwitchPanel`; `screens/settings/controller.ts` `reconcile` | `TestNextSettingsFullBrowser` | [picture](evidence/settings-provider-switch.webp) | done |
| T6 | Save bar: count, discard, open review | `#settings-discard`, `#settings-review-open` | `organisms/settings/SettingsBar.tsx`; `screens/settings/view.ts` `barView`; part commands `review`, `discard` | `TestNextSettingsFullBrowser` | [picture](evidence/settings-bar.webp) | done |
| T7 | Review dialog: diff, commit title, task, save | `#settings-review` | `organisms/settings/SettingsReview.tsx`; `screens/settings/view.ts` `reviewView`; `controller.ts` `submit` | `TestNextSettingsFullBrowser` | [picture](evidence/settings-review.webp) | done |
| T8 | Undo the last save, or skip undo | `#settings-undo`, `POST api/settings/undo` | `screens/settings/controller.ts` `undo`; part command `undo`; `organisms/settings/SettingsBar.tsx` | `TestNextSettingsFullBrowser` | [picture](evidence/settings-last-save.webp) | done |
| T9 | Outside edits: current values change live under an open draft | `settings.md` | `screens/settings/controller.ts` `show`, `keep`, `take`; `organisms/settings/SettingsFields.tsx` `SettingsRow` | `TestNextSettingsFullBrowser` | [picture](evidence/settings-conflict.webp) | done |
| T10 | The draft survives a reload | `settings.js` storage | `screens/settings/controller.ts` `persist`, `restore` | `TestNextSettingsFullBrowser` | [picture](evidence/settings-reloaded-draft.webp) | done |
| T11 | Checkout connections: check and show results | `#check-connections` | `organisms/SettingsPage.tsx` `Connections`; `screens/settings/model.ts` `readReadiness` | `TestNextSettingsConnectionsAndRetryBrowser` | [picture](evidence/settings-connections.webp) | done |
| T12 | Catalog load failure and retry | `#settings-retry` | `screens/settings/controller.ts` `loadCatalog`; `screens/settings/view.ts` `statusView` | `TestNextSettingsConnectionsAndRetryBrowser` | [picture](evidence/settings-catalog-error.webp) | done |

## Plugins

| ID | Feature | Original | React code | Test | Screenshot | Status |
| --- | --- | --- | --- | --- | --- | --- |
| P1 | One card per plugin with its state | `plugins.js` | `organisms/InstalledPlugins.tsx` `PluginCard`; `screens/plugins/model.ts` `pluginsModel`, `STATE_VIEWS` | `TestNextPluginsBrowser` | [picture](evidence/plugins-card.webp) | done |
| P2 | All plugin states, including held and failed | `plugins.md` "States" | `screens/plugins/model.ts` `STATE_VIEWS`, `DETAILS`, `detail`; `InstalledPlugins.tsx` (held notice: [picture](evidence/plugins-held.webp)) | `TestNextPluginsBrowser` | [picture](evidence/plugins-failed.webp) | done |
| P3 | A plugin's write waits for approval | `plugins.md` | `model.ts` `pluginApprovals`; `InstalledPlugins.tsx` `WaitingRow` | `TestNextPluginsBrowser` | [picture](evidence/plugins-approval.webp) | done |
| P4 | Failed deliveries of plugins no longer installed | `#plugins-orphans` | `InstalledPlugins.tsx` `LetterRow`; `model.ts` `orphanName` | `TestNextPluginsBrowser` | [picture](evidence/plugins-orphans.webp) | done |
| P5 | Add a plugin: terminal commands with copy | `#plugins-add-title` | `InstalledPlugins.tsx`; `molecules/LiveRows.tsx` `CommandBox` | `TestNextPluginsBrowser` | [picture](evidence/plugins-add.webp) | done |
| P6 | Rail entry count | `plugins.md` | `model.ts` `attention`; `InstalledPlugins.tsx` `usePluginAttention`; `organisms/Rail.tsx` | `TestNextPluginsBrowser` | [picture](evidence/plugins-rail.webp) | done |
| P7 | Link from a plugin to its Settings field | `destination.go` | `model.ts` `settingsRoute`; `InstalledPlugins.tsx` `PluginCard` | `TestNextPluginsBrowser` | [picture](evidence/plugins-settings-link.webp) | done |

## Harnesses

| ID | Feature | Original | React code | Test | Screenshot | Status |
| --- | --- | --- | --- | --- | --- | --- |
| H1 | Detection header with last check time | `harnesses.js` | `organisms/HarnessesScreen.tsx` `HarnessesScreen`; `screens/harnesses/model.ts` `harnessesModel`, `registryText` | `TestNextHarnessesBrowser` | [picture](evidence/harnesses-header.webp) | done |
| H2 | Ready and Needs attention groups with counts | `harnesses.js` | `organisms/HarnessesScreen.tsx` `place`; `screens/harnesses/model.ts` `ready` | `TestNextHarnessesBrowser` | [picture](evidence/harnesses-ready.webp) | done |
| H3 | One card per harness, all states | `harnesses.md` "States" | `organisms/HarnessesScreen.tsx` `HarnessCard`; `screens/harnesses/model.ts` `view`, `KIND_VIEWS`, `fixSentence` | `TestNextHarnessesBrowser` | [picture](evidence/harnesses-attention.webp) | done |
| H4 | Sign-in state: signed out is different from not known | `harnesses.md` | `organisms/HarnessesScreen.tsx` `MethodRow`; `screens/harnesses/model.ts` `authView`, `signsIn` | `TestNextHarnessesBrowser` | [picture](evidence/harnesses-signed-out.webp) | done |
| H5 | Harnesses that were not probed | `#harnesses-skipped` | `organisms/HarnessesScreen.tsx`; `screens/harnesses/model.ts` `skipReason` | `TestNextHarnessesBrowser` | [picture](evidence/harnesses-header.webp) | done |
| H6 | Probe now | `#harnesses-probe`, `POST api/harnesses/probe` | `screens/harnesses/part.ts` command `probe`; `screens/harnesses/model.ts` `busy`, `probeStatus` | `TestNextHarnessesBrowser` | [picture](evidence/harnesses-probe.webp) | done |
| H7 | Check again when the window comes back into view | `POST api/harnesses/check` | `screens/harnesses/part.ts` command `check`; `organisms/HarnessesScreen.tsx` | `TestNextHarnessesBrowser` | no picture: nothing on the page shows it; the test is the evidence | done |
| H8 | Empty state: no harness on PATH | `#harnesses-empty` | `organisms/HarnessesScreen.tsx` | `TestNextHarnessesBrowser` | [picture](evidence/harnesses-empty.webp) | done |

## AI sessions

| ID | Feature | Original | React code | Test | Screenshot | Status |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | Session list with states, and the rail counts the requests that wait **Note, not a gap:** this holds in the console that `agentflow ui` serves. In the demo on example data the rail counts only after the AI sessions page was opened once. | `ai-panel.js` | `organisms/ai/SessionsView.tsx` `Row`; `screens/ai/sessions.ts` `SessionsController`; `screens/part.tsx` `useAiAttention` | `TestNextAIFullPanel` (list, rail count on this page and on another) | [list](evidence/ai-sessions-list.webp), [rail](evidence/ai-rail-count.webp) | done |
| A2 | Selected session: prompt, plan, live message stream, commands, changed files, totals | `ai-panel.js` | `organisms/ai/SessionsView.tsx`; `molecules/ai/stream.tsx`; `screens/ai/sessions.ts` `sessionBlocks` | `TestNextAIFullPanel` | [plan](evidence/ai-session-plan.webp), [stream](evidence/ai-session-stream.webp), [commands](evidence/ai-session-commands.webp), [changed files](evidence/ai-session-ended.webp), [totals](evidence/ai-session-totals.webp) | done |
| A3 | Turns, the queue and the ceiling | `ai-panel.md` | `organisms/ai/SessionsView.tsx` `BlockBody`; `screens/ai/sessions.ts` `sessionBlocks`, `raisedTurn`, `limitsText`, `turnsText` | `TestNextAITurns` | [turns](evidence/ai-turns.webp), [limits and queue](evidence/ai-turns-facts.webp) | done |
| A4 | Permission cards: write shows its change, command shows what it starts, link shows where it leads | `ai-panel.js` | `molecules/ai/AskBody.tsx` `ResolvedBody`, `OwnToolBody`; `organisms/ai/SessionsView.tsx` `AskItem`; `console.ai.ask` seam (`screens/ai/part.tsx` `aiAskSeam`, `askBody`) | `TestNextAIFullPanel`, `TestNextAIPhase11`; `TestNextExtensionPointsBrowser` (a registered card kind) | [write](evidence/ai-ask-write.webp), [command](evidence/ai-ask-command.webp), [link](evidence/ai-ask-link.webp), [own tool](evidence/ai-ask-own-tool.webp) | done |
| A5 | Permission cards: why it asks, whole request, no answer by accident | `ai-panel.md` | `organisms/ai/SessionsView.tsx` `AskItem` (change read to its end); `molecules/ai/useStandStill.ts`; `screens/ai/sessions.ts` `answer` | `TestNextAIFullPanel`, `TestNextAIPhase11` | [card with its clock and buttons](evidence/ai-ask-write.webp) | done |
| A6 | Answer a request | `POST api/ai/respond` | `screens/ai/part.tsx` command `respond`; `screens/ai/sessions.ts` `answer` | `TestNextAIFullPanel` | [answer sent](evidence/ai-ask-sent.webp) | done |
| A7 | Cancel a session with confirmation | `#ai-cancel-open`, `POST api/ai/cancel` | `molecules/ai/Canceller.tsx`; `screens/ai/cancel.ts` `CancelFlow`; `screens/ai/sessions.ts` `cancelOf` | `TestNextAIFullPanel`, `TestNextAIPhase11`, `TestNextAITurns` | [picture](evidence/ai-cancel-question.webp) | done |
| A8 | "Latest" button and scroll that follows new output | `#ai-latest` | `organisms/ai/SessionsView.tsx` `Stream`; `molecules/ai/useFollow.ts` | `TestNextAIFullPanel` | [picture](evidence/ai-stream-latest.webp) | done |
| A9 | Whose text it is: person, console or agent | `ai-panel.md` phase 11 | `molecules/ai/stream.tsx` `PromptBox`, `AgentData`; `screens/ai/stream.ts` `promptAuthor` | `TestNextAIPhase11` | [turns](evidence/ai-whose-text.webp), [first prompt](evidence/ai-prompt.webp) | done |
| A10 | Start a session in a terminal: commands with copy | `#ai-start-title` | `organisms/ai/SessionsView.tsx`; `molecules/ai/parts.tsx` `Command` | `TestNextAIFullPanel` | [picture](evidence/ai-start.webp) | done |
| A11 | Draft with AI: features, compose, list of what would be sent, send, discard. The demo answers on example data (`screens/ai/demo.ts`). | `ai-draft.js` | `organisms/ai/DraftView.tsx`; `molecules/ai/Manifest.tsx`; `screens/ai/draft.ts` `DraftController` | `TestNextAIFullDraft`, `TestNextAIRouteConfirm`; demo test `draft` | [list](evidence/ai-draft-confirm.webp), [a session that Send starts](evidence/ai-draft-start.webp) | done |
| A12 | Drafts list, a draft that starts a session, candidates, cancel. The demo answers on example data (`screens/ai/demo.ts`). | `ai-draft.js` | `organisms/ai/DraftView.tsx`; `molecules/ai/Written.tsx`; `screens/ai/draft.ts` `DraftController` | `TestNextAIFullDraft`, `TestNextAIRouteConfirm`; demo test `draft` | [drafts](evidence/ai-draft-item.webp), [a session that Send starts](evidence/ai-draft-start.webp) | done |
| A13 | Delegated sessions: list, selected one, waiting requests, commands, cancel | `ai-delegate.js` | `organisms/ai/DelegateView.tsx`; `molecules/ai/stream.tsx`, `useFollow.ts`, `useStandStill.ts`, `Canceller.tsx`; `screens/ai/delegate.ts` `DelegateController`; `screens/ai/stream.ts` `streamBlocks` | `TestNextAIDelegate` | [picture](evidence/ai-delegate.webp) | done |
| A14 | Compares: list, runs side by side, diffs, test results, cancel | `ai-compare.js` | `organisms/ai/CompareView.tsx`; `molecules/ai/Canceller.tsx`; `screens/ai/compare.ts` `CompareController`; `screens/ai/cancel.ts` `CancelFlow`; `screens/ai/part.tsx` command `cancel` | `TestNextAICompare` | [picture](evidence/ai-compare.webp) | done |
| A15 | Reports: standup, end of day, CI triage; request and show | `ai-report.js` | `organisms/ai/ReportView.tsx`; `molecules/ai/Written.tsx`; `screens/ai/report.ts` `ReportController`, `reportState` | `TestNextAIReport` | [notes](evidence/ai-report-notes.webp), [triage](evidence/ai-report-triage.webp) | done |
| A16 | History: filters, list, selected entry, "more", resume commands **Note, not a gap:** the original's test file also checked the Timeline; here `TestNextTimelineBrowser` does that. | `ai-history.js` | `organisms/ai/HistoryView.tsx`; `screens/ai/history.ts` `HistoryController`; `screens/ai/history-model.ts` | `TestNextAIHistory` | [picture](evidence/ai-history.webp) | done |
| A17 | Usage **Note, not a gap:** the original's test file also checked the Timeline; here `TestNextTimelineBrowser` does that. | `ai-history.js` | `organisms/ai/UsageView.tsx`; `screens/ai/history.ts` `UsageController`, `totals` | `TestNextAIHistory` | [picture](evidence/ai-usage.webp) | done |
| A18 | Jump buttons between the views | `#ai-*-jump` | `screens/ai/part.tsx`: each view's `Jump` in the `console.ai.view` seam; `AiPage.tsx` draws them | `TestNextAIHistory`, `TestNextAIReport`, `TestNextAIDelegate`, `TestNextAICompare`; `TestNextExtensionPointsBrowser` (a registered view and its jump) | [picture](evidence/ai-jumps.webp) | done |
| A19 | A link to a Settings group opens that group in the React Settings page | `ai-draft.js`, `ai-compare.js` `settingsRoute` | `screens/ai/part.tsx` `links.settingsRoute` | `TestNextAIFullDraft`, `TestNextAICompare` (the address `#settings?group=ai`) | no picture: nothing on the page shows it; the test is the evidence | done |

## Configuration

Ryan decided on 2026-12-04 that the flow editor replaces the original Configuration
editor. The original fields and source editor are not rebuilt. The flow editor must do
what the original did for a reader: change a real file, preview it and publish it.

| ID | Feature | Original | React code | Test | Screenshot | Status |
| --- | --- | --- | --- | --- | --- | --- |
| F1 | Open any repository configuration file in the flow editor | `#file` | `organisms/FlowCanvas.tsx` `FlowCanvas`; `organisms/RealFilesPage.tsx` `RealFilesPage` | `TestNextFlowBrowser`, `TestNextFlowStatesBrowser` | [picture](evidence/flow-editor.webp) | done |
| F2 | Change any value the original could change (set, add, remove, reset) **Note, not a gap:** the original had no diagram. Diagram branch and pipeline actions without corresponding repository fields are refused; actual file keys remain editable in Files. | `document-editor.js`, `typed-editor.js` | `sdk/config/real.ts` `realConfig.edit`; `organisms/RealFilesPage.tsx` `Values`; `organisms/ConfigField.tsx` `ConfigField` | `TestNextFlowBrowser`, `TestNextFlowFieldsBrowser`, `TestNextFlowTypedBrowser` | [picture](evidence/flow-edit-staged.webp) | done |
| F3 | See the file's source text for the change | `#source` | `organisms/RealFilesPage.tsx` `RealFilesPage` | `TestNextFlowFieldsBrowser` | [picture](evidence/files-source-staged.webp) | done |
| F4 | Staged edits survive a reload and can be recovered Text that is typed and not staged yet survives too: JSON that does not parse, a property name without its Add. | `app.js` `storeDrafts`, `restoreDrafts` | `sdk/config/real.ts` `realConfig`; `screens/flow/unstaged.ts` `unstaged` (Memento) | `TestNextFlowFieldsBrowser`, `TestNextFlowConfigChangeBrowser` | [picture](evidence/files-staged-after-reload.webp) | done |
| F5 | Commit title, task reference and delivery choice | `#commit-title`, `#task-ref`, `#delivery` | `organisms/RealSaveDialog.tsx` `RealSaveDialog` | `TestNextFlowBrowser` (flow-test.js: title, task reference, delivery, the requests sent, the patch and its download, both source texts, Back to edit, the receipt), `TestNextFlowFailureBrowser` | [picture](evidence/flow-save-dialog.webp) | done |
| F6 | Preview: readiness, patch, source diff, download the patch | `POST api/preview`, `#download-patch` | `organisms/RealSaveDialog.tsx` `preview` | `TestNextFlowBrowser` (flow-test.js: title, task reference, delivery, the requests sent, the patch and its download, both source texts, Back to edit, the receipt), `TestNextFlowFailureBrowser` | [picture](evidence/flow-review.webp) | done |
| F7 | Publish, or go back to edit **Note, not a gap:** the original could not undo a file publication either; the engine keeps no journal for one, and `api/settings/undo` is for Settings. The receipt names the file and the title that were published. | `POST api/publish` | `organisms/RealSaveDialog.tsx` `publish` | `TestNextFlowBrowser` (flow-test.js: title, task reference, delivery, the requests sent, the patch and its download, both source texts, Back to edit, the receipt), `TestNextFlowFailureBrowser` | [picture](evidence/flow-published.webp) | done |
| F8 | Autonomy: show the rule that applies and inspect it. Inspection opens the React Settings page at Autonomy. | `autonomy.go` | `organisms/RealSaveDialog.tsx` `approvalExplanation` | `TestNextFlowBrowser` (the link `#autonomy`) | [picture](evidence/flow-review.webp) | done |

## Handoff

Ryan decided on 2026-12-04 to drop the Handoff screen and its repository brief with the
Copy brief button. They are not rebuilt, and their code goes when the original is removed.

## Desktop only

Ryan decided on 2026-12-05 that the React console is desktop only. It runs on a
developer's machine, where the repository is cloned. The smallest supported window is
1280 pixels wide. Tests and the UI review audit run at 1280 and 1440 pixels.

Removed with that decision: the phone and tablet layouts (every `max-width` media query
in `console.css` and `ui.css`), the size modes and the phone's read-only mode in the
shell, the phone tab bar, and the phone variants of the diagram controls and the lens
switch. The original console's own tests are unchanged.

Checks removed, because they tested only a phone or tablet layout:

| Check | Where it was |
| --- | --- |
| Tablet suite at 900 pixels: "Tablet: full editing, panels float over the graph" and "Tablet: edit a setting, then undo", plus its repeats of the desktop tests `load`, `trunk`, `gitflow`, `cidry`, `job`, `theme` | `console/scripts/browser-tests.cjs` |
| Phone suite at 390 pixels: "Phone: view and review only, nothing scrolls sideways", "Phone: tap a step, its settings open read-only in a sheet", "Phone: the bottom navigation switches to the pipeline" | `console/scripts/browser-tests.cjs` |
| P9.5, second half: four compare runs wrap at 768 pixels. The check that they stand in one row at 1440 stays | `testdata/next/ai-compare-test.js` |
| P8.5: at 360 pixels the list of files left out is not a scroll box | `testdata/next/ai-full-draft-test.js` |
| UI review audit at 360 and 768 pixels | `testdata/next/review-matrix.js` |

Checks moved from 360 to 1280 pixels: R.4, the command a person approves wraps
(`screens-plugins.js`), and B.11, the plan's rows (`ai-phase11-test.js`).

The check that Allow once waits again when a change stops fitting its box
(`ai-phase11-test.js`) now narrows the card, not the window. No test uses a window
narrower than 1280 pixels.

## Removal

Done on 2026-12-05, after every row above was `done`.

| ID | Step | Status |
| --- | --- | --- |
| R1 | React is the only console served; `next/` redirects to the root | done |
| R2 | Delete `internal/webui/static` | done |
| R3 | Delete Go code that only served the original, and move its browser tests to React | done |
| R4 | Update `README.md` and `docs/design/ui/` | done |

What R1 changed for a reader:

- The console is at the worktree's address, for example `/w/agentflow/`. The address it had
  beside the original, `next/`, and everything below it redirect there for good (308), with
  the query kept. The picker is at the clone's address; `/_agentflow/next/` redirects to it.
- `agentflow ui --screen NAME` and `agentflow_ui_open` open `overview`, `settings`,
  `providers` (with a role, that role's group), `autonomy`, `plugins`, `harnesses`, `ai`
  and `configuration`. Another name, such as `handoff`, opens Overview with a note on the
  page and from the command. A name that is not lowercase letters, digits, `-` and `_` is
  refused.
- A provider role stays in the address (`#providers?role=task_management`) after a launch
  and after a navigation sent to the tab, and the reconnect command names it. The original
  did this; the React console had dropped the role.
- The Files page shows the configuration policy of a value (locked, allowed values,
  append only, pattern), as the original editor did. The daemon enforces it either way.
- A launch for Providers or Autonomy on a new page keeps its address. Before, the page
  that was drawn first replaced it with `#settings`.

### Checks moved before their test was deleted

| Check | From | To |
| --- | --- | --- |
| A launch ticket that is not valid is refused with its message; a spent link in a tab that has a session keeps the session | `connection-test.js` | `testdata/next/next-test.js` |
| Without a session the reconnect help names the provider role, in the chat request and in `agentflow ui --screen providers --role ROLE` | `connection-test.js` | `testdata/next/connection-test.js` (`TestNextConnectionBrowser`) |
| A launch and a navigation sent to the tab keep the role in the address; Autonomy opens at `#autonomy`; a background request leaves the screen alone | `connection-test.js`, `tab-flow-test.js` | `testdata/next/connection-test.js` |
| The Commander grant stays in the tab and in its worktree; a navigation clears the worker requests, says to use Resync, and keeps the grant; an ended Commander session drops the grant and keeps the console | `connection-test.js` | `testdata/next/connection-test.js` |
| A new launch from Agent Commander restores the grant; a launch without one drops another actor's grant; both keep the staged draft and the page | `connection-test.js` | `testdata/next/connection-test.js` |
| The tab moves between `/w/first/` and `/w/second/` through the real tab hub; sessions, grants and drafts are not shared; the draft is still there after the move back and after a reload | `connection-test.js` | `testdata/next/connection-test.js` |
| A draft of a file that changed on disk is kept and cannot be previewed or published | `connection-test.js` | `testdata/next/connection-test.js` |
| The rail's count of waiting AI requests is hidden at zero, hidden after the session ends, and "1" for one request | `ai/ai-test.js` | `testdata/next/ai-full-panel-test.js` |
| The Autonomy link is marked as the open group, and the rail keeps Settings current | `settings/settings-test.js` | `testdata/next/screens-settings-full.js` |
| A map key named `__proto__` is kept as the map's own key | `typed-editor-test.js` | `testdata/next/screens-settings-full.js` |
| Timeline readers: a missing or damaged state, origins, failure codes, step labels, link labels | `timeline-test.js` (`AgentflowTimeline`) | `testdata/next/timeline-test.js` (the same global, from `organisms/Timeline.tsx`) |
| A locked value cannot be edited; an allow list limits the choices; a pattern and an append-only list are stated | `typed-editor-test.js` | `testdata/next/flow-typed-test.js` |
| Every screen is event driven: a live state has a projection, a topic and a reader; a screen reads only over the stream; a timer never fetches; one stream | `panel_events_test.go` on `static/` (`TestEveryUIPanelIsEventDriven`, `testdata/panels/`) | `console_events_test.go` on `console/src` (`TestEveryConsoleScreenIsEventDriven`, `TestConsoleEventScan`) |
| `harnesses`, `plugins` and every other screen are destinations with their command and fragment; a role is accepted on Providers only | `TestHarnessesDestination`, `TestPluginsDestination` | `TestConsoleDestination` (`open_test.go`), with `TestConsoleScreensMatchThePage` |
| The picker's routes on a clone's address | `TestBareCloneWorktreePickerRequiresBrowserGrant` at `/_agentflow/next/` | the same test at `/` and `/assets/`, with the redirects |
| The review audit on every page, in three colour schemes | `TestUIReviewBrowser` (`review/matrix.js`) | `TestNextUIReviewBrowser` (`next/review-matrix.js`), which was already there |

Every other check of a deleted test had a React counterpart already, named in the rows
above (the `TestNext…` tests).

### Checks dropped

| Check | Why |
| --- | --- |
| Every `*Demo` server test (`TestSettingsDemo`, `TestPluginsDemo`, `TestHarnessesDemo`, `TestAIDemo`, `TestAIDraftDemo`, `TestAITurnsDemo`, `TestAIPhase9Demo`, `TestAIPhase10Demo`) | They served the original console on example data for a person to look at. The demo scripts stay: `TestNextUIReviewBrowser` fills the pages with them. |
| The UI review audit and every other check at 360 and 768 pixels | Desktop only (see above). |
| The Handoff screen: its brief, Copy brief, its live lines | The screen is dropped (see above). The `handoff` field of the activity state is still sent and still tested in Go. |
| The typed and document editors of the old Configuration screen: per-item list controls, the modes of a nullable value, the `nonnegative` integer rule, restoring a multi-line value, the `document-*` controls, the commit title across a reload, `workspace-save-error` | The flow editor and the Files page replace that editor. A structured value is edited as JSON on the Files page (`flow-typed-test.js`), and Settings has its own list and map controls (`screens-settings-full.js`). |
| Markup checks of the original page: `a[data-page]` links, `#main`, the navigation's `aria-current` on links | The React shell has a rail of buttons; `TestNextConsoleBrowser` and `TestNextTabsBrowser` check it. |
| `TestEventWorkerHasOneOriginWidePath`: one event worker file for the origin at `/_agentflow/event-worker.js` | Not carried over, and a real difference: the React console loads `assets/event-worker.js` under each worktree's address, so two worktrees of one clone run two workers. `TestNextEventStreamBrowser` checks the worker itself. |
| `TestWorkspacePickerBrowser` and `review/picker-test.js` | The original picker is gone; `TestNextPickerBrowser` has its checks. |
| The link between the two consoles, and the notice "This is the new console" | There is one console. `next-test.js` checks that no such link is drawn. |
