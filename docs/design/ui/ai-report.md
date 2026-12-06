# The reports view

The reports view is the **Reports** panel on the AI sessions page (`#ai`), below the
compares and above the [history](ai-history.md). It shows the drafts of the three report
features: a standup summary, end-of-day notes and a CI failure triage. In it you read and
copy a report, copy the command that posts the notes, and see where a CI triage's work
went. It requests nothing, posts nothing and changes no file. The contract is in the
[ADR](../../knowledge/engineering/decisions/event-driven-platform.md), section "Phase
10B": "report features" and "CI triage" give the results, "views" what the view offers.
The view follows [live stream patterns](live-stream.md), shares its parts with the
[delegated-session view](ai-delegate.md), and reads drafts as the
[draft view](ai-draft.md) does.

| File | Holds |
| --- | --- |
| `console/src/console/organisms/ai/ReportView.tsx` | the view (`#ai-report`) |
| `console/src/console/screens/ai/report.ts` | `ReportController`: the list and the selection |
| `console/src/console/screens/ai/written.ts` | `readWritten()`, which reads a report, a summary and findings; the three feature IDs with their names |
| `console/src/console/molecules/ai/Written.tsx` | `Written`, which draws them, here and in a draft's result |
| `console/src/console/screens/ai/draft-model.ts` | the feature names, the part names and the `eod.post` operation; a draft's result keeps what `readWritten()` returns |
| `console/src/console/screens/ai/part.tsx` | the mount lines: it creates the controller as `reports`, registers the view and its jump button, and gives it the links that open a draft or a session |
| `console/src/console/organisms/AiPage.tsx` | feeds the view the `ai` state, after the draft view |
| `console/src/console/classic.css` | every rule of the view (`ai-report-`), tokens only |

## Four rules the view keeps

| Rule | How the view keeps it |
| --- | --- |
| A report is requested and cancelled in one place | The view has no **Draft**, no **Cancel** and no input. Its lead has a **Draft with AI** button that moves to the draft view |
| Nothing is posted from here | End-of-day notes come with the command to copy. "Nothing is posted until you run it. This page runs nothing." |
| Agentflow applies no fix | A CI triage shows what the session that received the work changed. The view changes no file and offers no command that does |
| A report is the model's text | It sits in a dashed box under "Written by the model. Agentflow checked its form, not whether it is right or true.", as text, and nothing in it is a link |

## Everything shown comes from the stream

The reports are the entries of `AIState.Drafts` whose `feature` is `standup`, `eod` or
`ci`, read with the draft view's reader. From `ai.Draft` the view reads `report`,
`summary`, `findings`, `candidates` and `issues`; from `AIDraft` the state, the `route`
and the `turn`. For a CI triage it also reads `changed_files` of the session in
`AIState.Sessions` that received the work, or the count in `AIState.History` when the
page no longer lists that session. Nothing polls and nothing is sent.

## The list and the states

Reports come newest first, at most 20, as the drafts do. The view chooses a report only
when you have none: the first one being written, else the newest. The states and tags are
the draft view's (Starting, Writing, Ready to read, Not usable, Failed, Cancelled). The
draft view announces a draft that starts or changes state, so this view announces
nothing.

A row shows the report's name, its state, "Requested by you at" and the time (or "by an agent"),
the harness and the branch. A report that a session's turn wrote reads "Written by turn 2
of a session" instead: the stream gives who started the session and when, not who asked
for the turn, so the row names no requester and no time.

## The selected report

| Part, top to bottom | Shows |
| --- | --- |
| Heading, tag, one sentence | "Standup summary", "End-of-day notes" or "CI failure triage", the state and what it means |
| While it is written | "The report shows here when the harness has written it. To cancel it, use the draft under Draft with AI." |
| Warnings | the draft's own warnings |
| **Written by the model. …** | the report, or the summary and the findings, or the notes (below) |
| **What Agentflow did not use** | the issues of the draft |
| **Where the work went** | the route (below) |
| Facts | who requested it, the harness, the branch, the times |
| Last line | "What this draft sent, its warnings and, when the answer was not usable, the model's answer are under Draft with AI." and **Show the draft** |

Each part is drawn again only when what it shows changed: the notice and warnings, what
the model wrote, the route, the changed files and the facts are each a component of
their own in `ReportView.tsx`. So a session that
keeps changing files does not move the focus or the scroll position of a finding's detail,
and a change to the route leaves the list of files where it is. When the list of files
changes while you are in it, focus and the scroll position stay in the new list.

### What the model wrote

| Feature | Shows |
| --- | --- |
| Standup | **Report**: its size, **Copy text** and the text in a box that scrolls and takes focus |
| End-of-day notes | each note under "Note for KEY" with **Copy text**; then "To post the notes, copy this command and run it in bash, zsh or fish", the candidate's command quoted as in the draft view, **Copy command** and what running it does |
| CI failure triage | **Summary**, then "3 findings": for each its severity, its title, "In `path`, line 14" or "About the change as a whole", and its detail |

- A severity is **High** (`--bad`), **Medium** (`--warn`), **Low** (`--info`) or **Note**
  (neutral), with the tag's mark, so it never depends on colour alone. One this console
  does not know reads **Unknown severity**.
- A text with a hidden character shows it as `�` and is not offered to copy. A text is
  prose: it wraps and is set in the page's face, not as code.
- The names a screen reader hears keep the feature's capitals: "Summary of the CI failure
  triage, written by the model", "Report of the standup summary".
- A text longer than 16 KiB is cut, never inside a character, and says so: its size reads
  "16.0 KiB shown", the line under it "This page shows the first 16.0 KiB of this text and
  cut the rest. A copy holds only the part shown.", and the button **Copy the part shown**.
  A finding's detail that was cut has the same first sentence.
- The command that posts the notes is offered only when the candidate's operation is
  `eod.post` and its words are `agentflow eod post` followed only by `KEY=NOTE` words
  (see "A candidate" in the [draft view](ai-draft.md)): a `--yes` among them would accept
  the command's confirmation.
- On Windows, or when the candidate has issues, its command is not that one, or the page
  cannot show the whole command, no command is offered here: the line points to the
  draft, which says why.
- At most 50 findings are shown; the view says how many findings it left out ("and 2 more
  findings that this page does not show."). An entry without a title is no finding: it is
  not shown and not counted.

### Where the work went

| `route.target` | It ran as | Said about it |
| --- | --- | --- |
| `draft` | A fresh draft session | "It ran in an empty folder with no tools, so it could not change files." |
| `session` | A turn of this worktree's session | "The session already running in this worktree received it as its next turn. That session has the worktree's files and terminals.", the turn and the session ID |
| `new` | A new session in this worktree | "Agentflow started a session for it. That session asks you before every write and command." and the session ID |

- A report that a session you started wrote carries the draft view's warning: "This
  session uses your allow rules. The data in this request was written by others and can
  make it write without asking." When that session asks first by now, it reads "This turn
  ran under your allow rules, before the session began to ask first. …" or, when the page
  cannot tell, "This turn may have run under your allow rules. …".
- A report that a session received (`route.target` other than `draft`) reads in no state
  "Nothing has been applied." or "in an empty folder", as a draft session's does. Ready, it
  reads "The draft is ready. Read it before you rely on it. This page applied nothing, but
  the session that received the work may have changed files. See where the work went,
  below."; while it is written, "The session that received the work is writing the draft.
  This page applies nothing, but the session that received the work may change files. See
  where the work went, below." The words are `stateView()`'s of the draft view (the table
  in "A report, a summary and findings" of [ai-draft.md](ai-draft.md)), which says the same
  of a CI triage that a session received.
- **Show the session** opens that session in the stream view when the page lists it.
- **Files the session changed** (CI triage only):

| Case | The part shows |
| --- | --- |
| A draft session | "None: a draft session cannot change files." |
| The page lists the session | "2 files changed in the worktree so far." (or "when the session ended"), "The list is the whole session's, not only this turn's. Agentflow did not check the changes.", and the paths in a box that scrolls |
| Only the history has it | the count, and `agentflow ai status <id>` to copy |
| Neither | "This page does not list that session." and the same command |

## The same report in the draft view

The draft view lists these drafts too: it is where they are requested, sent and
cancelled. Its result draws the report, the summary and the findings with the same
`parts()`, above the candidates, and no longer reads "The draft has no candidate." for a
draft that has a report. A ready report is announced as "Standup summary draft: ready to
read, a report" or "…, 3 findings", not as "0 candidates". The three features have cards with **Draft** like the others,
with the hint as their only input.

## Page states

| Case | The view shows |
| --- | --- |
| Before the first state | nothing; the page reads "Waiting for live updates…" |
| No report | "No standup summary, end-of-day notes or CI failure triage has been drafted in this repository yet, or none is kept any longer." |
| A daemon that sends no drafts | "This console's daemon does not show reports. Update Agentflow, then stop the console and open it again with agentflow ui.", as History and Usage say, and not "No … has been drafted" |
| Offline, reconnecting, resyncing | the last values; the top bar's indicator alone says it |
| A report that is no longer kept | the view moves to another one; focus goes to the panel's heading |

## Accessibility

- The panel is a section named by its `h2`. The list is a list of buttons; the selected
  row has `aria-current="true"`. The selected report is an `article` named by its `h3`;
  its parts have `h4`.
- The findings are an ordered list named "Findings of the CI failure triage". Each text
  box takes focus, so the keyboard can scroll it, and has a name that says whose text it
  is.
- Focus moves only where you asked: to the report you chose, to the draft or the session
  you opened. It leaves a part that went away for the panel's heading.
- Light and dark share one set of rules, on tokens only. Forced colours keep every
  border.
- The console is desktop only: its window is at least 1280 px wide.

## Tests and the fixture

`go test ./internal/webui -run TestNextAIReport` runs
`testdata/next/ai-report-test.js` in a browser (set `AGENTFLOW_TEST_CHROME`) against
a scripted stream. It covers the reader, the empty view, a daemon that sends no drafts,
the three features in the draft view's cards, a standup's report with hostile text and a
hidden character, a report the page cut, the notes and their quoted command, a command
with a flag among its words, Windows, a CI triage's findings and every severity, entries
that are no findings, more findings than the page shows, each route, the words of every
state of work a session received, the allow-rules warning, the changed files in each
case, that a change to the files or to the route keeps focus and scroll position in the
other parts, a turn's row, the same report in the draft view, a draft that is not usable,
a report that is no longer kept, and that the view sends nothing. No test starts a harness, a session or a draft. The fixture for a design review
is the one of the [history view](ai-history.md): `testdata/ai-history/demo.js`.
