# React console migration checklist

This list names every feature of the original console (`internal/webui/static`). The
original is removed only when every row is checked with evidence.

**Status: first draft.** Rows marked `built` were checked against the React preview on 2026-12-04; they still need a screenshot or have a gap named in the row. Rows come from the page markup, the scripts, the design notes
in `docs/design/ui/` and the browser tests. Each row is read against the script again
before its React work starts, and split when it hides more than one behaviour.

## How a row gets checked

A row is checked when all of these are filled in:

1. **React code**: the file and line that does it in `console/src/`.
2. **Test**: a passing test by name (a Vitest unit test, or a Go browser test in
   `internal/webui`).
3. **Screenshot**: a picture or a browser test for anything a reader sees or clicks.
   Rows marked "no picture" need only code and a test.

Status values: `todo`, `built` (code exists, evidence missing), `done` (all evidence).

## Rules that apply to every screen

| ID | Feature | Original | React code | Test | Screenshot | Status |
| --- | --- | --- | --- | --- | --- | --- |
| G1 | One shared event stream per browser (SharedWorker, with a single-tab fallback) | `event-worker.js` | `console/src/console/events/stream.ts` `createHub`, `connect`; `events/worker.ts`; `host.ts` `connect` | `TestNextEventStreamBrowser`, `TestNextConsoleBrowser` | no picture | done |
| G2 | The stream is read with `fetch`, so the session key stays in a header | `event-worker.js` | `console/src/console/events/stream.ts` `run` | `TestNextEventStreamBrowser` | no picture | done |
| G3 | Every value shown arrives over the stream; nothing polls | all scripts | | | no picture | todo |
| G4 | Connection states: connecting, live, reconnecting, resync after lost events **Gap:** the stream reader's states are tested; on the page only "live" and "signed out" are, and there is no picture. | `live-stream.md`, `app.js` | `console/src/console/events/stream.ts` `setStatus`; `host.ts` `onStatus` | `TestNextEventStreamBrowser`, `TestNextConsoleBrowser` |  | built |
| G5 | A live change is marked and announced to screen readers | `live-stream.md` | | | | todo |
| G6 | Text from agents, plugins, models and the repository is shown as text, never as markup | all scripts | | | no picture | todo |
| G7 | Hidden characters in untrusted text show as marks | `ai-panel.js` | | | | todo |
| G8 | Works under the daemon's content security policy (same-origin files only), the stream's worker file included | `server.go` | `console/vite.config.ts` | `TestNextConsoleBrowser` | no picture | built |
| G9 | Light, dark and system appearance, set before first paint and remembered **Gap:** React follows the system and switches light and dark; the choice is not remembered, "system" cannot be chosen again, and nothing is set before first paint. | `appearance.js` | `console/src/sdk/ui/part.ts` `systemTheme`, `toggleTheme`; tokens in `console/src/console/console.css` | `theme` in `console/scripts/browser-tests.cjs` (example data) | | built |
| G10 | Page address (`#page`) selects the screen; back and forward work | `app.js` | | | | todo |
| G11 | Keyboard use, focus moves to the new heading, labels on every control | each design note, "Accessibility" | | | | todo |
| G12 | Empty, loading and error state for every panel | each design note, "Page states" | | | | todo |
| G13 | Copy buttons report success or failure | all scripts | | | | todo |
| G14 | The UI review audit passes on every screen | `ui_review_browser_test.go` | | | no picture | todo |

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
| C1 | Opening screen while the console connects | `index.html` `#connection` | | | | todo |
| C2 | Accept a session from the launch link; keep it for this tab **Gap:** React reads a kept session but does not accept one from the launch link. | `app.js` `acceptSession` | `console/src/console/host.ts` `setup` |  | no picture | todo |
| C3 | Remembered browser grant; resume a session without a new link | `app.js` `rememberGrant`, `resumeSession` | `console/src/console/host.ts` `resume` | `TestNextConsoleBrowser` | no picture | built |
| C4 | Session renewal and expiry; an expired session returns to the opening screen | `app.js` `renewSession`, `expireSession` | | | | todo |
| C5 | Reconnect help: prompt for Agent Commander, terminal command, both with copy | `#copy-prompt`, `#copy-command` | | | | todo |
| C6 | Retry button | `#connection-retry` | | | | todo |
| C7 | Staged edits found in this tab are listed on the opening screen | `#reconnect-drafts` | | | | todo |
| C8 | Workspace picker: list worktrees and open one | `workspace-picker.html`, `workspace-picker.js` | | | | todo |
| C9 | Agent Commander context is kept for the tab and sent only in the attach header | `app.js` `setCommanderContext` | | | no picture | todo |

## Shell

| ID | Feature | Original | React code | Test | Screenshot | Status |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | Rail with every screen that carries over and counts on entries that need attention | `index.html` nav | | | | todo |
| S2 | Repository and branch in the header | `app.js` `renderRepository` | `console/src/console/host.ts` `overview` | `TestNextConsoleBrowser` |  | built |
| S3 | "Next" link to the item that needs attention | `#nav-next` | | | | todo |
| S4 | Appearance menu **Gap:** React has one light and dark switch in the rail, not a menu with System. | `#appearance` | `console/src/console/organisms/Rail.tsx` | `theme` in `console/scripts/browser-tests.cjs` (example data) | | built |
| S5 | Refresh button | `#refresh` | | | | todo |
| S6 | Tab control: the tab attaches, acknowledges and follows a navigation sent to it | `tab-navigation.js` | | | | todo |
| S7 | A tab that leaves tells the console | `tab-navigation.js`, `POST api/tabs/leave` | | | no picture | todo |
| S8 | Notice when configuration changed on disk | `app.js` `configChangedOnDisk` | | | | todo |

## Overview

| ID | Feature | Original | React code | Test | Screenshot | Status |
| --- | --- | --- | --- | --- | --- | --- |
| O1 | Checkout facts, working state and git operation in progress | `app.js` `checkoutFacts` | | | | todo |
| O2 | Needs attention list | `app.js` `checkoutAttention` | | | | todo |
| O3 | Approvals panel: rows, count, state marks, countdowns | `live-panels.js` | | | | todo |
| O4 | Approvals: why an approval is needed | `app.js` `approvalExplanation` | | | | todo |
| O5 | One readiness tag per pull request | `live-panels.js` | | | | todo |
| O6 | Activity panel: live rows and announcements | `live-panels.js` | | | | todo |
| O7 | Activity: reply to an agent, choose an option | `app.js` `replyForm`, `POST api/reply` | | | | todo |
| O8 | Timeline: one operation per row, states and failure codes | `timeline.js` | | | | todo |
| O9 | Timeline filters (worktree, state, origin), reset, "more" | `#timeline-filters` | | | | todo |
| O10 | Timeline: "Show in Approvals" and copy an ID | `timeline.js` | | | | todo |
| O11 | Timeline: links to branch, pull request, commit, document, session | `timeline.js` | | | | todo |
| O12 | Timeline: plugin annotations and AI usage | `plugins.md`, `ai-history.md` | | | | todo |
| O13 | Provider roles panel with a link to manage them | `app.js` `checkoutRoles` | | | | todo |

## Settings

| ID | Feature | Original | React code | Test | Screenshot | Status |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | One control per catalog field, by widget kind | `settings-widgets.js` | | | | todo |
| T2 | Field row: label, help, source layer, modified mark, reset | `settings.js` | | | | todo |
| T3 | Search, "modified only", "advanced", clear, show all, groups | `#settings-tools` | | | | todo |
| T4 | Edits are checked as you type (preview) and problems show on the field | `POST api/settings/preview` | | | | todo |
| T5 | Switching a provider | `settings.md` | | | | todo |
| T6 | Save bar: count, discard, open review | `#settings-discard`, `#settings-review-open` | | | | todo |
| T7 | Review dialog: diff, commit title, task, save | `#settings-review` | | | | todo |
| T8 | Undo the last save, or skip undo | `#settings-undo`, `POST api/settings/undo` | | | | todo |
| T9 | Outside edits: current values change live under an open draft | `settings.md` | | | | todo |
| T10 | The draft survives a reload | `settings.js` storage | | | | todo |
| T11 | Checkout connections: check and show results | `#check-connections` | | | | todo |
| T12 | Catalog load failure and retry | `#settings-retry` | | | | todo |

## Plugins

| ID | Feature | Original | React code | Test | Screenshot | Status |
| --- | --- | --- | --- | --- | --- | --- |
| P1 | One card per plugin with its state | `plugins.js` | | | | todo |
| P2 | All plugin states, including held and failed | `plugins.md` "States" | | | | todo |
| P3 | A plugin's write waits for approval | `plugins.md` | | | | todo |
| P4 | Failed deliveries of plugins no longer installed | `#plugins-orphans` | | | | todo |
| P5 | Add a plugin: terminal commands with copy | `#plugins-add-title` | | | | todo |
| P6 | Rail entry count | `plugins.md` | | | | todo |
| P7 | Link from a plugin to its Settings field | `destination.go` | | | | todo |

## Harnesses

| ID | Feature | Original | React code | Test | Screenshot | Status |
| --- | --- | --- | --- | --- | --- | --- |
| H1 | Detection header with last check time | `harnesses.js` | | | | todo |
| H2 | Ready and Needs attention groups with counts | `harnesses.js` | | | | todo |
| H3 | One card per harness, all states | `harnesses.md` "States" | | | | todo |
| H4 | Sign-in state: signed out is different from not known | `harnesses.md` | | | | todo |
| H5 | Harnesses that were not probed | `#harnesses-skipped` | | | | todo |
| H6 | Probe now | `#harnesses-probe`, `POST api/harnesses/probe` | | | | todo |
| H7 | Check again when the window comes back into view | `POST api/harnesses/check` | | | no picture | todo |
| H8 | Empty state: no harness on PATH | `#harnesses-empty` | | | | todo |

## AI sessions

| ID | Feature | Original | React code | Test | Screenshot | Status |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | Session list with states | `ai-panel.js` | | | | todo |
| A2 | Selected session: prompt, plan, live message stream, commands, changed files, totals | `ai-panel.js` | | | | todo |
| A3 | Turns, the queue and the ceiling | `ai-panel.md` | | | | todo |
| A4 | Permission cards: write shows its change, command shows what it starts, link shows where it leads | `ai-panel.js` | | | | todo |
| A5 | Permission cards: why it asks, whole request, no answer by accident | `ai-panel.md` | | | | todo |
| A6 | Answer a request | `POST api/ai/respond` | | | | todo |
| A7 | Cancel a session with confirmation | `#ai-cancel-open`, `POST api/ai/cancel` | | | | todo |
| A8 | "Latest" button and scroll that follows new output | `#ai-latest` | | | | todo |
| A9 | Whose text it is: person, console or agent | `ai-panel.md` phase 11 | | | | todo |
| A10 | Start a session in a terminal: commands with copy | `#ai-start-title` | | | | todo |
| A11 | Draft with AI: features, compose, list of what would be sent, send, discard | `ai-draft.js` | | | | todo |
| A12 | Drafts list, a draft that starts a session, candidates, cancel | `ai-draft.js` | | | | todo |
| A13 | Delegated sessions: list, selected one, waiting requests, commands, cancel | `ai-delegate.js` | | | | todo |
| A14 | Compares: list, runs side by side, diffs, test results, cancel | `ai-compare.js` | | | | todo |
| A15 | Reports: standup, end of day, CI triage; request and show | `ai-report.js` | | | | todo |
| A16 | History: filters, list, selected entry, "more", resume commands | `ai-history.js` | | | | todo |
| A17 | Usage | `ai-history.js` | | | | todo |
| A18 | Jump buttons between the views | `#ai-*-jump` | | | | todo |

## Configuration

Ryan decided on 2026-12-04 that the flow editor replaces the original Configuration
editor. The original fields and source editor are not rebuilt. The flow editor must do
what the original did for a reader: change a real file, preview it and publish it.

| ID | Feature | Original | React code | Test | Screenshot | Status |
| --- | --- | --- | --- | --- | --- | --- |
| F1 | Open any repository configuration file in the flow editor | `#file` | | | | todo |
| F2 | Change any value the original could change (set, add, remove, reset) | `document-editor.js`, `typed-editor.js` | | | | todo |
| F3 | See the file's source text for the change | `#source` | | | | todo |
| F4 | Staged edits survive a reload and can be recovered | `app.js` `storeDrafts`, `restoreDrafts` | | | | todo |
| F5 | Commit title, task reference and delivery choice | `#commit-title`, `#task-ref`, `#delivery` | | | | todo |
| F6 | Preview: readiness, patch, source diff, download the patch | `POST api/preview`, `#download-patch` | | | | todo |
| F7 | Publish, or go back to edit | `POST api/publish` | | | | todo |
| F8 | Autonomy: show the rule that applies and inspect it | `autonomy.go` | | | | todo |

## Handoff

Ryan decided on 2026-12-04 to drop the Handoff screen. It is not rebuilt, and its code
goes when the original is removed.

## Removal

Done only when every row above is `done`.

| ID | Step | Status |
| --- | --- | --- |
| R1 | React is the only console served; `next/` redirects to the root | todo |
| R2 | Delete `internal/webui/static` | todo |
| R3 | Delete Go code that only served the original, and move its browser tests to React | todo |
| R4 | Update `README.md` and `docs/design/ui/` | todo |
