# Phase 11 UI review

A review of every console page, for phase 11 of the ACP platform program (lane 11.4). The
contract is in the [ADR](../../knowledge/engineering/decisions/event-driven-platform.md),
section "Phase 11", "11.4 Full UI review".

This is a record of the review as it was done. The console's pages have since been rebuilt
from the React source in `console/`, the Handoff page is removed, the flow editor and the
Files page replace the Configuration editor, and the console is desktop only (a window at
least 1280 pixels wide). The findings, "Page by page" and "Deferred" keep the pages, files,
test names and widths (360 and 768 pixels) of the time of the review. "How the pages are
checked" describes the checks as they run now.

Each finding is marked **fixed** or **deferred**, with the reason. The review lands in
several pull requests. The table in "Status" says which part each one covers.

## Status

| Part | State |
| --- | --- |
| The review matrix and the audit rules, run on every page | done (#299) |
| Findings of the audit rules | fixed (#299), listed per page below |
| V.1, the operation-ID hint | fixed (#299) |
| The UI items P8.5, P9.1 to P9.6, B.11, B.12, A.1, A.2 and #119.7, each with a browser-test assertion | fixed (#301), listed under "The UI items" |
| Findings of the design review of #299 | fixed or noted (#301), listed under "From the design review of #299" |
| The wave 3 items: the write-diff box, `held`, `daemon_restarted`, `ambiguous_name`, harness announcements, two test flakes | fixed (#301), listed under "The wave 3 items" |
| A written design review of each page beyond the audit rules | done (#301), under "Page by page" |
| What is left | listed under "Deferred" |

## How the pages are checked

`TestNextUIReviewBrowser` (`internal/webui/next_browser_test.go`; the pages are listed in
`reviewPages` in `internal/webui/ui_review_browser_test.go`) opens each page in headless
Chrome, filled by the page's demo script, and audits it in six cells: 1280 and 1440 CSS
pixels wide, each in light, dark and forced colours. The review itself ran nine cells: 360,
768 and 1440 pixels. CI runs the test with the other browser tests.

The test sets the width and the colours through Chrome's debugging socket
(`internal/webui/cdp_browser_test.go`), with no new dependency. Each cell first proves
that Chrome applied it: the window's width, the theme and the `forced-colors` media query
must be what the cell asked for. A cell that Chrome ignored fails the test. Each page must
also be the one shown, with content, before it is audited.

`TestUIReviewAuditFindsEachRule` runs the audit on a page that breaks every rule once
(`testdata/review/broken.html`). A rule that stops finding anything fails there.

### The rules

The rules are in `internal/webui/testdata/review/audit.js`. They read what is shown at the
time: a closed disclosure's content is not checked. While a modal dialog is open they read
the dialog only, because the page behind it cannot be reached.

| Rule | What fails | What the rule leaves out |
| --- | --- | --- |
| `name` | A shown control with no accessible name: no `aria-labelledby`, `aria-label`, label, text or `title`. A placeholder is not a name. | Whether the name is a good one. |
| `live` | An element with `role="status"` or `role="log"`, shown or hidden, that does not also state `aria-live`. | An alert: it is assertive by its role, and stating `aria-live` too can make a screen reader say it twice. Whether a region that changes should be a live region: the review reads that page by page. |
| `order` | A positive `tabindex`. A control that comes later in focus order but sits wholly above the one before it without being in a later column, or wholly left of it on the same line. | Controls scrolled out of their list. Controls in a bar that sticks to the window's edge, whose place depends on the scroll position. |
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
| Configuration (the flow editor), Files | `testdata/plugins/demo.js` | the fixture checkout |
| Settings, Providers, Autonomy | `testdata/settings/demo.js` | the fixture catalog; one staged edit with "Review and save" open |
| Plugins | `testdata/plugins/demo.js` | four plugins; none; the host not running; `config.yml` unreadable with a request the daemon's restart left behind |
| Harnesses | `testdata/harnesses/demo.js` | nine harnesses, one with a shared program name; none; automatic probes off |
| AI: sessions | `testdata/ai/demo.js`, `testdata/ai-turns/demo.js` | two open requests; an ended session; follow-up turns; a raised ceiling |
| AI: drafts | `testdata/ai-draft/demo.js` | five features and four drafts; a draft started without a question |
| AI: delegate and compare | `testdata/ai-delegate/demo.js` | four of each and two invalid compare records; one compare of four harnesses |
| AI: reports, history and usage | `testdata/ai-history/demo.js` | filled; empty |

To look at a page yourself, set `AGENTFLOW_TEST_SCREENSHOTS` to a folder and run
`TestNextUIReviewBrowser`: it writes one picture per page and cell.

## Findings

### Every page

| # | Finding | State |
| --- | --- | --- |
| E.1 | Twenty status regions had a role but no `aria-live`. Support for the role alone varies between screen readers. | **fixed**: each states `aria-live="polite"`. The typed editor's error is an alert and states none (see R.5). |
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

## The UI items

Each item has an assertion in a browser test, named in the last column.

| Item | Finding | What changed | Assertion |
| --- | --- | --- | --- |
| P9.1 | In a session's stream the agent's message looked like any other line, so it could imitate a note of Agentflow. | The agent's words stand in a container of their own (`.ai-agent-data`): a dashed line at the start, as on a permission card, and the words "The agent wrote". That covers messages, thoughts, a tool call's description, a mode's name, an unknown update and the plan. No note of Agentflow has a dashed line. The hint above the stream says so. | `ai/ai-test.js` |
| P9.2 | A tool call's title kept its emoji, which could pass for a mark of the console. | The title is the agent's data, on one line beside Agentflow's tags. An emoji in it is written "[emoji]", as on a permission card. The same holds for a mode's name. A message keeps its emoji: it is free text inside the agent's container. | `ai/ai-phase11-test.js` |
| P9.3 | A right-to-left name could reorder the text beside it. | A name (harness, session, plugin, repository, run) has `dir="auto"`. A path, branch, ID or command (`code`) is isolated and reads left to right. The picker's paths are `<bdi dir="ltr">`. **Deferred:** a name inside a sentence of the page, such as an announcement, is not isolated; those sentences are compared as plain text in many tests, and announcements are spoken, not drawn. | `ai/ai-phase11-test.js`, `review/picker-test.js` |
| P9.4 | "Cancel sent" stayed for ever when the session did not stop. | After 10 s without a stop the page says "The session has not stopped yet" and offers **Send the cancel again**, which asks first as before. The delegate and compare views share the change. | `ai/ai-phase11-test.js` (the sessions page only) |
| P9.5 | Four compare runs wrapped two by two at 1440 pixels. | From 85 rem on, three or four runs stand in one row. | `ai-compare/ai-compare-test.js` |
| P9.6 | The glance table did not say which run acted without asking; nothing was announced; a run's two tags sat apart. | The table has an **Asked first** column. A run that starts to act without asking is announced once, on every page. The two tags are one group. | `ai-compare/ai-compare-test.js` |
| P8.5 | Draft view: the files left out were a scroll box in a third of a narrow screen. | They have a row of their own, as wide as the table. Below 38 rem the list does not scroll by itself. | `ai-draft/ai-draft-test.js` |
| P8.5 | The note "started without a question" vanished when the draft appeared. | The note moves to the draft and stays there. | `ai-draft/ai-draft-test.js` |
| P8.5 | Nothing said how to read a part's text before Send. | A sentence under the list says that the list shows no text, and where to read each kind of part. **Deferred:** showing the text itself. The console is not sent the text of the parts. | `ai-draft/ai-draft-test.js` |
| P8.5 | The page jumped after Send. | The line that says what happened is scrolled into view. | `ai-draft/ai-draft-test.js` |
| P8.5 | The command box showed the model's words like Agentflow's. | Each word of the command that carries the model's text has a dashed underline, and a sentence says so. | `ai-draft/ai-draft-test.js` |
| P8.5 | Small tap targets. | Fixed with the audit findings (A.1). | `TestUIReviewBrowser` |
| A.1, B.12 | A turn did not say who asked for it, and its number was counted, not stored. | A turn's heading is followed by "Asked by you.", "Asked by an agent." or "Asked from this console.". The stored turn number is used, so a stream whose start is cut keeps its numbers. | `ai/ai-phase11-test.js` |
| A.2 | The draft view waited an hour for a queued turn that was dropped. | The stream shows "Never ran: Turn N was queued and never ran", with the reason and who asked. The draft view stops waiting at once and says that no draft was written. | `ai-turns/ai-route-confirm-test.js` |
| B.11 | The plan and Reports were not reviewed at narrow widths or for a screen reader. | The plan at 360 pixels: each row says its state in words, the list is named and counted, nothing overflows; its text is marked as the agent's. Reports are in the review matrix at 360 pixels. No screen reader was run. | `ai/ai-phase11-test.js`, `TestUIReviewBrowser` |
| #119.7 | Harnesses: two sign-in commands for one task. | When the card's fix gives the sign-in command Agentflow checked, a terminal method points to it and shows no second command. | `harnesses/harnesses-test.js` |
| #119.7 | Sign-in method wording. | The kind reads "A terminal command" or "Inside the harness"; the sentences are shorter. | `harnesses/harnesses-test.js` |
| #119.7 | "agentflow" and "Agentflow" in one sentence style. | The page writes the product's name with a capital where Agentflow's own fix text has it in lower case before a verb. The text itself comes from Go and is shared with the command line, which lane 11.4 does not own. | `harnesses/harnesses-test.js` |
| #119.7 | A problem row ended in a bare code. | The row ends "Reason code CODE.". | `harnesses/harnesses-test.js` |
| #119.7 | Forced colours. | A state mark keeps its fill in forced colours (`forced-color-adjust: none`, drawn in the text colour), so ready, signed out and not known differ without colour. The harness icon keeps its strokes. This holds for every state mark of the console. | `harnesses/harnesses-test.js` |

## From the design review of #299

| # | Finding | State |
| --- | --- | --- |
| R.1 | The picker's `<bdi>` reordered a path whose first folder is right-to-left. | **fixed**: `<bdi dir="ltr">`; the fixture has such a path; `review/picker-test.js` asserts it. |
| R.2 | Settings chips: after Enter the used name stayed offered until the field got focus again. The test's tab focus hid it. | **fixed**: the offered names are read again after every add and remove; `settings-test.js` focuses the field first. |
| R.3 | Invalid compare: `outside_worktree_root` did not say what to do, a malformed code read as none, and the lead was heavy. | **fixed** |
| R.4 | Plugins at 360 pixels: the approval command scrolled, so a person could approve what they had not read. | **fixed**: the command wraps. |
| R.5 | `role="alert"` with `aria-live="assertive"` on the typed editor's error may be spoken twice. | **fixed**: the error states only its role, and the `live` rule leaves alerts out. |
| R.6 | The Settings "Review and save" dialog is not audited. | **fixed** (#301): the settings demo has a view with the dialog open, and the matrix audits it in all nine cells. No finding. |
| R.7 | The Timeline hint writes "agentflow" where the page writes "Agentflow". | **fixed** (#301); `timeline-test.js` asserts it. |
| R.8 | The picker's heading sits close to the list. | **fixed** (#301): more room between the heading, the line under it and the list. |

## From the design review of #301

| # | Finding | State |
| --- | --- | --- |
| S.1 | P9.1 and P9.2 were fixed in the sessions stream only. The delegated session's stream has its own renderer. | **fixed**: it draws the agent's words as the sessions page does, and its hint says the same. `ai-delegate/ai-delegate-test.js` asserts it. |
| S.2 | A turn's prompt was a plain box, while the hint said every other line is Agentflow's. | **fixed**: a prompt stands in a box that says who wrote it; an agent's prompt has the agent's dashed line; the hint names prompts. `ai/ai-phase11-test.js`. |
| S.3 | P8.5: the command's marks missed a text that starts with "-", and marked "commit" for a text "it". | **fixed**: a word is marked when it is one of the model's texts, whole, or `KEY=TEXT` with one. The sentence under the box says that other words can carry the model's text too. The console is not told which words the model wrote. `ai-draft/ai-draft-test.js`. |
| S.4 | One sentence went to a status line and to the announcer (the late cancel, the dropped turn). | **fixed**: the status line says it, once. The assertions moved to the status line. |
| S.5 | "Keep it running" forgot that a cancel was sent; the second question did not say why it was asked. | **fixed**: the offer stays, and the question starts "The first cancel has not stopped it." |
| S.6 | "Asked first: Yes" for a run that never started. | **fixed**: "Did not start". |
| S.7 | `dir="auto"` on a block heading right-aligned a right-to-left name. | **fixed**: the direction is on the name's own inline element. |
| S.8 | The "Invalid record" tag had 4.49:1 in the dark theme. | **fixed**: the dark theme's `--bad` is lighter (4.6:1 or more as tag text on every dark surface). |
| S.9 | Two right-to-left folders in a row were drawn swapped in the picker. | **fixed** in the picker: each folder is isolated. **Deferred** for paths elsewhere, which are set as one text in many places. |
| S.10 | Every terminal sign-in method said the same line, and a broken one no longer said so. | **fixed**: a method whose command broke a rule says so, then points to the command above. |
| S.11 | The left-out files list was a Tab stop below 38 rem, where it does not scroll. | **fixed**; not asserted, because the fixture has four files and the list scrolls from six. |
| S.12 | Names inside sentences, such as the "Send to NAME" button. | **deferred**, as P9.3 says. |
| S.14 | A prompt's box named who asked for the turn as its writer: a draft asked from a terminal read "You wrote this prompt." over text Agentflow built. | **fixed**: the box names who wrote the text. Draft work reads "Agentflow built this prompt for a draft", whoever asked: a routed turn, a session started for a draft, and every request from the console. A person's follow-up turn that is not known to be draft work reads "You asked for this turn. If it is draft work, Agentflow built this prompt from data that others wrote." `ai-turns/ai-turns-test.js` and `ai/ai-phase11-test.js` assert each case, and that the first prompt follows turn 1's stored requester. |
| S.15 | The delegated view's Task box was unmarked for a delegation an agent started. | **fixed**: it is the same box as on the sessions page. |
| S.16 | The delegate view had no assertion for the written-out emoji, the agent's container on a thought, a mode, an unknown update and a tool call whose details are gone, or the late cancel. | **fixed**: `ai-delegate/ai-delegate-test.js`. |
| S.17 | The sessions page forgot a sent cancel when another session was looked at. | **fixed**: the cancel's state is kept per session. `ai/ai-phase11-test.js`. |
| S.18 | `TestAIPhase10Views` failed about 1 run in 5: "the request counter does not count a request". | **fixed**: the browser keeps 250 resource entries by default, and the test's own polling of the fixture could fill them before the probe, which was then dropped. The buffer is enlarged at the top of each checks file, and the check waits for the probe's own entry. 40 runs in a row passed. |
| S.19 | A session started for draft work from a terminal read "You wrote this prompt." while it ran: the drafts list names it only once its draft is written. | **fixed**: the projection sends the session's feature (`AISession.feature`, the one Go change of this lane, granted by the coordinator), and a session with a feature has Agentflow's author line. A browser fixture with no drafts entry asserts it, running and cancelled; `TestAIStateSessionFeature` asserts the projection. |
| S.20 | Allow once on a write remembered that a change fitted its box. After the window got narrow the same change scrolled, and Allow once still worked. | **fixed**: only scrolling to the end is remembered. A change that fits is measured again on every render and on a resize. Asserted from 1440 to 360 pixels. |
| S.21 | The delegated Task box read "You wrote this prompt." over the words Agentflow adds. | **fixed**: "You gave this task. Agentflow added the words in square brackets at its start." |
| S.13 | CI: Chrome's first start took the fixture's whole 30 s, so opening the tab failed. | **changed**: Chrome's start has its own allowance of 90 s, apart from the fixture's limit, and the test takes the page Chrome already has instead of making a tab. Not reproduced locally. |


## The wave 3 items

| # | Finding | State |
| --- | --- | --- |
| W3.1 | A write's change scrolls in its box while **Allow once** works, so a person could allow lines they had not seen. | **fixed**: Allow once waits until the box was scrolled to its end, and a line under the box says how many lines are still below. A change that fits is not held back. Nothing is cut or hidden; the box takes focus, so the keyboard scrolls it. **Reject** never waits. `ai/ai-phase11-test.js` asserts it. |
| W3.2 | The Plugins page did not show `held` (#288). | **fixed**: a notice in Agentflow's words; what Agentflow reported, which can quote `config.yml`, as data in a box of its own; no card says "Enabled" or "Turned off", and none offers "Enable in Settings". The state is announced first, when it begins and when it ends. `plugins/plugins-test.js` asserts it. |
| W3.3 | Approvals did not show `daemon_restarted` (#288). | **fixed**: the plugin's card and the Approvals panel say that approving runs nothing, call the command what it is (it refuses and cancels the request), tag the row "Daemon restarted", and do not count the request as waiting. `plugins/plugins-test.js` asserts it. |
| W3.4 | Harnesses had no text of its own for `ambiguous_name` (#287). | **fixed**; `harnesses/harnesses-test.js` asserts it. |
| W3.5 | "Harness detection stopped" could be folded into "and N more changes". | **fixed**: it is said first. `harnesses/harnesses-test.js` asserts it. |
| W3.6 | `TestAIBrowser`: "operating the filters changed the address or made a request" failed at times. | **changed, not reproduced**: the check counted every finished request of the tab, also the test's own requests to the fixture and the event stream connecting again. It now counts the page's other requests only and names any it finds. |
| W3.7 | CI: `TestAIPhase11Browser` read an announcement in the step that saw the page change. | **fixed** in #301: the line is said by its status line, and the test reads it there. |
| W3.8 | On a permission card the agent's description was cut at 600 characters, its option names at 200, an emoji was replaced, and a long description was folded to two lines behind "Show all" (a rule of #257). | **fixed**: both are shown whole and as they are, like the command line, with each hidden character the host marked drawn as a mark. A request whose description or option name the page cannot show as it is cannot be allowed here. Checked against the projection of #302 (whole text, line breaks as marks, a megabyte long). `ai/ai-test.js` and `ai/ai-phase11-test.js` assert it, the second with a description over 1,000 characters, a marked hidden character and a tail that must be on screen. |
| W3.9 | With a restarted request, the card's heading still read "Waiting for your approval", and the summary counted plugins as "turned off" while `config.yml` could not be read. | **fixed**; `plugins/plugins-test.js` asserts both. |

## Page by page

What a person sees, beyond the rules. Read from pictures of the review matrix (`AGENTFLOW_TEST_SCREENSHOTS`) at 360, 768 and 1440 pixels. The pictures looked at are named per page; the other cells were checked by the rules only.

| Page | Looked at | Notes |
| --- | --- | --- |
| Reconnect screen | dark 768 | Two ways to open the console, each with one command and one Copy button. Nothing to change. |
| Workspace picker | light and dark 360 | Was an unstyled list (W.1, W.2, R.1, R.8). Now one row per worktree; long paths wrap. |
| Overview | light 1440, forced 360, light 360 with Activity | The checkout card, Needs attention, Approvals, Activity, Timeline and Provider roles keep one column at 360 pixels without a sideways scroll. A plugin's approve command wraps in the narrow panel. Nothing more to change. |
| Activity and Approvals | light 360 | Each pull request and issue says its state in words beside the mark. Row titles were small targets (O.1). |
| Timeline | light 1440 and 360 | The hint is long after V.1, but it is the only place that says where an ID can be found. Kept. |
| Settings | light 1440; "Review and save" at light 1440 and dark 360 | Label, help, source and key on the left, the control on the right. The dialog lists each change with its old and new value and names where it is saved. Nothing to change. |
| Providers, Autonomy | rules only | Not looked at. See "Deferred". |
| Configuration | rules only | See "Deferred". |
| Handoff | light 768 | One brief and one Copy button. Nothing to change. |
| Plugins | light 360; `config.yml` unreadable with a restarted request at light 1440 | The risk notice comes first, then one card per plugin with state, what it adds, what it may do and counters. With `config.yml` unreadable a card offered "Enable in Settings" although nobody knew whether it was enabled: **fixed** (W3.2). |
| Harnesses | dark 1440, light 360 | Cards are grouped Ready and Needs attention, and each fix stands above the sign-in details. The #119.7 items are fixed. |
| AI: sessions | light 360 and dark 1440 with two open requests; light 1440 with follow-up turns | A request card states what Agentflow checked and what the agent claims in separate boxes. At 360 pixels Reject and Allow once stack with room between them, which keeps a thumb from hitting the wrong one. The stream now marks the agent's words (P9.1). |
| AI: drafts | rules only | Not looked at beyond the rules; the P8.5 changes are checked by their test. See "Deferred". |
| AI: delegate | rules only | Not looked at. See "Deferred". |
| AI: compare | four runs at light 1440 | Four runs in one row are narrow (about 270 pixels each): paths and IDs wrap to three lines, and a diff scrolls sideways in its box. Readable; the glance table above carries the comparison. Kept. |
| AI: reports | empty state at light 768; a CI triage open at light 1440 | The Reports, History and Usage panels touched the panel above with no gap: **fixed**, every panel of the AI page keeps the same distance (seen at 1440). A triage shows its summary and findings in the model's dashed box, each finding with its level in words. Nothing more to change. |
| AI: history, usage | empty state at light 768 | The filled views were not looked at. See "Deferred". |

## Deferred

Each with its reason, for the ledger.

| Item | Reason |
| --- | --- |
| Forced colours in a real system palette (Windows High Contrast) | Chrome's emulation turns the media query on but does not repaint. It needs a person on Windows. |
| A screen reader pass (B.11 and every page) | No screen reader can be run from a test. The rules check names, live regions and focus order only. |
| P9.3: names inside sentences of the page, such as announcements | Many tests compare those sentences as plain text, and announcements are spoken, not drawn. Names that are their own element are isolated. |
| P8.5: showing a part's text before Send | The console is not sent the text of the parts. It needs a projection or route change outside this lane. The page names where to read each part. |
| #119.7: the lower-case "agentflow" in fix text at its source | The text is in `internal/harness/fix.go`, shared with the command line. The page capitalises it before a fixed list of verbs; a new verb would stay lower-case. |
| Contrast of hover and focus states, disabled controls and text over gradients | The rule reads the page at rest. |
| States that only a test file builds (for example a hostile harness, a failed save) | The matrix audits the demo states. Each such state is asserted in its page's own test, not at nine sizes. |
| A look at Providers, Autonomy, the drafts list, the delegate view and the filled History and Usage views | They pass the rules in all nine cells and their own tests. A person's look at them was not done in this lane. |
| P8.5: an Agentflow word of the command that equals a model text is underlined too | A mark means "this word is one of the model's texts". When the model writes a text that is also a fixed word of the command, the two cannot be told apart without knowing which words the model wrote. |
| A person's follow-up turn while it runs: the box cannot say yet whether it is draft work | A routed draft is listed only once its draft is written. Until then the box says so. Telling it earlier needs a flag on the prompt item in the projection. A session started for a draft is known at once: the projection sends its feature. |
| The Configuration page beyond the rules | Its editor (`document-editor.css`) uses older, hard-coded sizes instead of the tokens. It passes the rules; moving it to the tokens changes every measure of the page and wants its own review. |
| The shared canceller's "Send the cancel again" on the delegate and compare views | The code is shared with the sessions page, where it is asserted. A test of its own would wait another 10 s in each view. |
| E.4, W3.6: two CI flakes | Changed on a likely cause, never reproduced. If either returns, the new messages name the request or the step. |
