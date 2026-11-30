# Phase 11 UI review

A review of every console page, for phase 11 of the ACP platform program (lane 11.4). The
contract is in the [ADR](../../knowledge/engineering/decisions/event-driven-platform.md),
section "Phase 11", "11.4 Full UI review".

Each finding is marked **fixed** or **deferred**, with the reason. The review lands in
several pull requests. The table in "Status" says which part each one covers.

## Status

| Part | State |
| --- | --- |
| The review matrix and the audit rules, run on every page | done (this pull request) |
| Findings of the audit rules | fixed (this pull request), listed per page below |
| V.1, the operation-ID hint | fixed (this pull request) |
| The UI items P8.5, P9.1 to P9.6, B.11, B.12, A.1, A.2 and #119.7, each with a browser-test assertion | open: the next pull request |
| The wave 3 items: the write-diff box, `held`, `daemon_restarted`, `ambiguous_name`, harness announcements, two test flakes | open: the last pull request, except the new-tab flake (changed here, E.4) |
| A written design review of each page beyond the audit rules | open: the last pull request |

## How the pages are checked

`TestUIReviewBrowser` (`internal/webui/ui_review_browser_test.go`) opens each page in
headless Chrome, filled by the page's demo script, and audits it in nine cells: 360, 768
and 1440 CSS pixels wide, each in light, dark and forced colours. CI runs it with the
other browser tests.

The test sets the width and the colours through Chrome's debugging socket
(`internal/webui/cdp_browser_test.go`), with no new dependency. Each cell first proves
that Chrome applied it: the window's width, the theme and the `forced-colors` media query
must be what the cell asked for. A cell that Chrome ignored fails the test. Each page must
also be the one shown, with content, before it is audited.

`TestUIReviewAuditFindsEachRule` runs the audit on a page that breaks every rule once
(`testdata/review/broken.html`). A rule that stops finding anything fails there.

### The rules

The rules are in `internal/webui/testdata/review/audit.js`. They read what is shown at the
time: a closed disclosure's content is not checked.

| Rule | What fails | What the rule leaves out |
| --- | --- | --- |
| `name` | A shown control with no accessible name: no `aria-labelledby`, `aria-label`, label, text or `title`. A placeholder is not a name. | Whether the name is a good one. |
| `live` | An element with `role="status"`, `role="alert"` or `role="log"`, shown or hidden, that does not also state `aria-live`. | Whether a region that changes should be a live region. The review reads that page by page. |
| `order` | A positive `tabindex`. A control that comes later in focus order but sits wholly above the one before it without being in a later column, or wholly left of it on the same line. | Controls scrolled out of their list. |
| `target` | A shown control smaller than 24 by 24 CSS pixels. A checkbox or radio button counts with its label. | A link inside a sentence, which WCAG 2.5.8 exempts. This is the one exemption from the contract's "at least 24 by 24". |
| `contrast` | Text with less than 4.5:1 against the colour behind it, in light and dark. Large text gets no lower limit. | Forced colours, where the system sets the colours. Disabled controls. Text over a picture or gradient. Hover and focus states. |
| `overflow` | A page wider than its window. | Boxes that scroll sideways on purpose, such as a command line. |

### What the matrix does not show

- Chrome's emulation turns the `forced-colors` media query on, so the pages' forced-colours
  rules apply. It does not repaint the page in a system palette. A person has not looked
  at the pages in Windows High Contrast.
- No screen reader was run. The rules check names and live regions, not what a screen
  reader says.
- A page is audited in the states its demo script shows. States that only a test file
  builds are not in the matrix yet.

### Pages and their demo states

| Page | Demo script | States in the matrix |
| --- | --- | --- |
| Reconnect screen | `testdata/review/reconnect-demo.js` | no session |
| Workspace picker | `testdata/review/picker-demo.js` | two worktrees, one with a right-to-left name; a browser the console does not remember |
| Overview, with Approvals, Activity and Timeline | `testdata/plugins/demo.js`, `testdata/ai-history/demo.js` | a plugin's waiting approval, two pull requests, an issue, a commit and a refused hook, two operations with plugin notes, an operation with usage |
| Configuration, Handoff | `testdata/plugins/demo.js` | the fixture checkout |
| Settings, Providers, Autonomy | `testdata/settings/demo.js` | the fixture catalog |
| Plugins | `testdata/plugins/demo.js` | four plugins; none; the host not running |
| Harnesses | `testdata/harnesses/demo.js` | eight harnesses; none; automatic probes off |
| AI: sessions | `testdata/ai/demo.js`, `testdata/ai-turns/demo.js` | two open requests; an ended session; follow-up turns; a raised ceiling |
| AI: drafts | `testdata/ai-draft/demo.js` | five features and four drafts; a draft started without a question |
| AI: delegate and compare | `testdata/ai-delegate/demo.js` | four of each; one compare of four harnesses |
| AI: reports, history and usage | `testdata/ai-history/demo.js` | filled; empty |

To look at a page yourself, set `AGENTFLOW_TEST_SCREENSHOTS` to a folder and run
`TestUIReviewBrowser`: it writes one picture per page and cell.

## Findings

### Every page

| # | Finding | State |
| --- | --- | --- |
| E.1 | Twenty status and alert regions had a role but no `aria-live`. Support for the role alone varies between screen readers. | **fixed**: each states `aria-live="polite"`, or `assertive` for the typed editor's error. |
| E.2 | The count on the Plugins and AI sessions rail entries had 3.0:1 in the light theme: midnight text on the light theme's dark amber. | **fixed**: the rail is midnight in both themes, so the count keeps one amber, the new token `--on-dark-warn` (10.9:1). |
| E.3 | Disclosure summaries were 18 to 21 pixels high. | **fixed**: 24 pixels or more, by padding. |
| E.4 | CI saw a browser test fail while opening its tab ("context deadline exceeded"). Not reproduced here. | **changed, not confirmed**: the test opens a blank tab, retries that step, then sends the tab to the fixture once. |
| E.5 | A browser test's tab did not always count as focused, so a check that waits for a focus event could fail (seen in `TestSettingsBrowser`). | **fixed**: every browser test's tab is told that it has focus. |
| E.6 | The console did not subscribe to `ai.draft.*` events, so a finished draft reached the page only with a later event (found by lane 11.3). | **fixed**: `liveTopics` has `*/*/ai.draft.**`; `live-overview-test.js` asserts the topic list. |
| E.7 | `TestAIBrowser` read the announcement of an ended session in the same frame as its state text and could fail with an empty announcement. | **fixed**: the test waits for the announcement. |

### Workspace picker

| # | Finding | State |
| --- | --- | --- |
| W.1 | The worktree list was an unstyled bulleted list, and each link was 17 pixels high. | **fixed**: one row per worktree; the whole row is the link. |
| W.2 | A right-to-left folder name could reorder the path around it. | **fixed**: the path is isolated (`<bdi>`). |

### Overview, Approvals, Activity and Timeline

| # | Finding | State |
| --- | --- | --- |
| O.1 | The provider role buttons, **Manage**, **Copy ID**, a plugin note's link and the titles of pull requests and issues were 16 to 21 pixels high. | **fixed** |
| O.2 | V.1: the operation-ID hint named only `audit.log`, which now rotates. | **fixed**: the hint and [live-stream.md](live-stream.md) name `audit.log.1` and say that older lines are deleted. `timeline-test.js` asserts it. |

### Settings, Providers and Autonomy

| # | Finding | State |
| --- | --- | --- |
| S.1 | The links under a field, such as **Inherit**, were 21 pixels high. | **fixed** |

### Configuration

| # | Finding | State |
| --- | --- | --- |
| C.1 | The **Browse** button of a property was 20 pixels wide, and the **Line N** link 18 pixels high. | **fixed** |

### Plugins

| # | Finding | State |
| --- | --- | --- |
| P.1 | At 360 pixels a waiting approval's command made the whole page 565 pixels wide. | **fixed**: the command scrolls inside its own box. |

### Harnesses

| # | Finding | State |
| --- | --- | --- |
| H.1 | The **N need attention** link, a fix's link and the skipped-entries summary were 15 to 20 pixels high. | **fixed** |

### AI

| # | Finding | State |
| --- | --- | --- |
| A.1 | The "Further down this page" links, **Draft with AI**, the control that opens a long quoted text, and a feature's settings link were 18 to 20 pixels high. | **fixed** |

| A.2 | A compare whose record Agentflow refuses (state `invalid`, sent by the console from #298 on) read as "Unknown state. Update Agentflow." | **fixed**: the tag is **Invalid record**; the page names the reason code, says that nothing acts on the compare, and shows no run, no cancel, no test and no command. `ai-compare-test.js` asserts it. Not in the matrix: no demo state has one yet. |

The reconnect screen and the Handoff page had no finding from the rules.
