# The history and usage views

**History** and **Usage** are the last two panels on the AI sessions page (`#ai`), below
the [reports](ai-report.md). History lists the ended sessions and drafts Agentflow still keeps for this
repository. In it you find one, open it, or copy the command that continues it. Usage is a
table of what the ended sessions used, for each feature and harness. The Timeline on the
Overview page shows the usage of one session on the operation that started it. None of
the three sends a request. The contract is in the
[ADR](../../knowledge/engineering/decisions/event-driven-platform.md), section "Phase
10B": "AI projection additions" gives the state, "views" what each view offers, "usage"
the labels, and "history" what is kept. The views follow
[live stream patterns](live-stream.md) and share their parts with the
[delegated-session view](ai-delegate.md).

| File | Holds |
| --- | --- |
| `console/src/console/organisms/ai/HistoryView.tsx` | History (`#ai-history`): the filters, the list, the selected entry |
| `console/src/console/organisms/ai/UsageView.tsx` | Usage (`#ai-history-usage`): the usage table |
| `console/src/console/screens/ai/history-model.ts` | the readers of both views |
| `console/src/console/screens/ai/history.ts` | `HistoryController` and `UsageController`: the filters, the pages of the list, the selection |
| `console/src/console/molecules/ai/parts.tsx` | marked text, a command to copy |
| `console/src/console/screens/ai/part.tsx` | the mount lines: it creates the controllers as `history` and `usage`, registers the views and their jump buttons, and gives History the links that open a session or a draft |
| `console/src/console/organisms/AiPage.tsx` | feeds both views the `ai` state, after the views History opens a session or a draft in |
| `console/src/console/classic.css` | every rule of both views (`ai-history-`) and of the usage line (`timeline-usage`), tokens only |
| `console/src/console/organisms/Timeline.tsx` | the usage line of an operation (`timeline-usage`) |

## Four rules the views keep

| Rule | How the views keep it |
| --- | --- |
| The console resumes nothing | No resume button. A resumable session shows `agentflow ai resume <id> "PROMPT"` to copy, with what the command does |
| Nothing here deletes | No button removes an entry. The lead says that only retention removes a kept session |
| The page searches no transcript | **Find** looks only at what is listed. The panel ends with `agentflow ai history --grep "TEXT"` to copy |
| Cost is the harness's own figure | It is shown for each currency, never added across currencies, and labelled "as reported, may count resumed sessions twice" |

## Everything shown comes from the stream

| View | Reads |
| --- | --- |
| History | `AIState.History` (`AIHistoryEntry`); `AIState.Sessions` and `AIState.Drafts` only to know what the page can open |
| Usage | `AIState.Usage` (`AIUsageSummary`, its rows and their `AICost`) |
| Timeline | `TimelineOperation.Usage`: `session`, `harness`, `code`, `duration_ms`, `context_used`, `context_size`, `cost_reported`, `cost_amount`, `cost_currency` |

Nothing polls and nothing is sent. The stream's topics do not change: the `ai` state
follows `ai.session.**`, which a draft publishes too.

## Names, branches and prompts are never trusted

- A harness's name, a branch and the start of a prompt are set with `textContent`.
  Markup in them shows as text, and no address becomes a link.
- A harness's name is shown without emoji, so no name can put a mark beside a state.
- The start of a prompt sits in a box of its own, under "The start of the prompt, as
  plain text. … Nothing in it is a link."
- **No command holds any of it.** The commands hold only Agentflow's words, an ID of a
  fixed form (`ais_` and 32 hex digits) and the placeholders `"PROMPT"` and `"TEXT"`.
  What you type into **Find** filters the list and never reaches a command.
- A cost is read only as a number that is not negative with a currency code of three
  capital letters. Anything else reads as no cost.

## History

### The filters

| Control | Narrows to |
| --- | --- |
| **Kind** | Sessions (`ai run`), Drafts, Delegated sessions, Compare runs |
| **Harness** | one harness of the kept entries |
| **How it ended** | one end code, named as the session list names it: "Stopped (limit_idle)" |
| **Find** | entries whose ID, title, harness, branch, end code or start of the prompt hold the text; plain text, without regard to case, at most 256 characters |

- The line under the filters says what Find looks at and that it does not search what a
  session said.
- **Clear filters** shows once a filter is set. It moves focus to **Kind**.
- A filter is never dropped by a live update. When no kept entry has the chosen harness
  or end code any more, the value stays an option while it is chosen, and the list reads
  that nothing matches.
- One harness ID that the entries give two names is one option, under the ID.
- The count reads "9 ended sessions and drafts kept." or "The filters show 2 of 9 kept."
  A change of filter is announced once you pause, not for every letter. The count line
  itself is not a live region, so a kept entry that arrives is not announced. When the
  state holds more than the 500 entries the page lists, it reads "The 500 newest ended
  sessions and drafts are listed. 120 older ones are kept and not listed here."
- Filters that match nothing read "No kept session or draft matches these filters."

### The list

Entries come newest first, twelve at a time; **Show 12 more** adds the next page and
moves focus to its first row. A row shows the title, how it ended, when, the harness,
the start of the prompt on one line and the branch.

| Kind | Title |
| --- | --- |
| an `ai run` session | Session |
| `draft` | the feature and "draft": "Commit message draft", "Standup summary draft" |
| `delegate` | Delegated session |
| `compare` | Compare run |
| a kind this console does not know | Session of an unknown kind |

The tag is the session list's: Finished, Stopped, Refused, Cancelled, Failed, or Ended
for a code this console does not know. The view chooses an entry only when you have none,
or when yours is filtered out or no longer kept: then the first one listed. A live update
never changes the entry you are reading, and the page it is on stays shown.

### The selected entry

| Part, top to bottom | Shows |
| --- | --- |
| Heading, tag, one sentence | the title, how it ended and what that means |
| **Read it** | how to read the session (below) |
| **Continue it** | the resume command, or why there is none (below) |
| **Start of the prompt** | what the state carries of it (the projection sends the first 200 bytes), as text; absent for a draft |
| Facts | the ID, the kind, the harness, who started it, the branch, the times, how long it ran, the end code, the number of changed files, whether the transcript is kept |

**Read it**

| Case | The part shows |
| --- | --- |
| The session is one of the sessions this page lists | "Its stream is on this page, under Sessions." and **Show the session**, which opens it in the stream view. Without a transcript: "… The stream there may be empty." |
| The draft is one of the drafts this page lists | "Its result is on this page, under Draft with AI." and **Show the draft**. Without a transcript: "… The draft's result is kept apart from it." |
| Not listed, and the transcript is not kept | "Its transcript is not kept: retention removed it, or ai.sessions.keep_transcripts is off. What is listed here is all that remains." |
| Any other | "This page shows the stream of the newest sessions only." and `agentflow ai status <id>` to copy |

The page lists at most 20 sessions with their stream, so most kept entries are read in a
terminal.

**Continue it**

| Case | The part shows |
| --- | --- |
| `resumable` and an `ai run` session | `agentflow ai resume <id> "PROMPT"` and: "Put your prompt in place of PROMPT. The command starts a new session that asks the harness to reload this conversation, and it asks you to confirm first. Agentflow checks the worktree, the branch and the harness then: this page read only the record. This page resumes nothing." |
| A draft | "A draft cannot be resumed. Request a new draft instead." |
| A delegated session, a compare run | that it cannot be resumed |
| An `ai run` session that is not `resumable` | "Agentflow kept no harness session ID for this session, so the harness cannot reload its conversation." |
| `resumed_by`, `resumes` | "A newer session already continues it:" or "It continues an earlier session:", the ID, and **Show it in this list** when that session is kept |

**Show it in this list** clears the filters when they hide that session.

## Usage

The summary reads "61 sessions ended since Oct 30." The table has one row for each
feature and harness, in the order of the state, and a last row **All rows** when there is
more than one.

| Column | Shows |
| --- | --- |
| Feature | Session, Resumed session, Second opinion, Delegated session, Compare run, or a draft feature ("Commit message draft"); a feature this console does not know keeps its ID |
| Harness | the name and the ID |
| Sessions | how many ended |
| Did not end well | `failed`: the sessions that ended with any code other than `end_turn` or `cancelled`; a note under the table states the rule |
| Time | `duration_ms`, as "5 h 12 min" or "47 min 00 s" |
| Cost, as reported | one line for each currency: "18.42 USD from 12 of 14 sessions"; "None reported" |

Four notes stand under the table; cost and context use are in the contract's words:

- **Did not end well**: "The sessions that ended with any code other than `end_turn` (the
  harness finished its turn) or `cancelled`. The answer is not judged: a draft that was
  not usable and ended with `end_turn` is not counted."
- **Time**: how long the sessions ran, added up.
- **Cost**: "as reported, may count resumed sessions twice"; Agentflow does not check it,
  adds no currencies together and never stops a session over cost.
- **Context use**: how much of its context window a harness last reported for one
  session, not tokens spent. `AIUsageRow` carries no context use, so the table has no
  such column: the note links to the Timeline, which shows it for each session.

## Usage in the Timeline

An operation whose `usage` is set shows one more line, in the muted tone of the
harness's own figures:

> AI session ais_… on harness claude-acp ran for 14 min 00 s (end code end_turn). Context use:
> 86,400 of 200,000 (43%), as the harness last reported it, not tokens spent. Cost: 1.87
> USD, as the harness reported it.

The session ID is text, not a link. The harness is its ID, and only an ID of the fixed
form (lower-case letters, digits and hyphens) is shown; any other is left out. A cost
above 1,000,000,000 reads as none, here and in the table, and a time stops at 100,000
hours. Without a context figure the sentence about it is
absent; without a reported cost the line ends "Cost: none reported."

## Page states

| Case | The views show |
| --- | --- |
| Before the first state | nothing; the page reads "Waiting for live updates…" |
| A daemon that sends no history or no usage | "This console's daemon does not show the history." or "… does not show usage.", with how to update |
| Nothing kept | "No session or draft of this repository has ended yet, or none is kept any longer." |
| Nothing used | "No session of this repository has ended since Oct 30." |
| Usage without a start, as a daemon without the usage ledger sends it | "No usage is recorded for this repository yet." |
| Offline, reconnecting, resyncing | the last values; the top bar's indicator alone says it. Nothing here goes on running, so no part says the page may be behind |
| An entry that is no longer kept | the view moves to the first one listed; focus goes to the panel's heading |

## Accessibility

- Each panel is a section named by its `h2`. The list is a list of buttons; the selected
  row has `aria-current="true"`. The selected entry is an `article` named by its `h3`,
  and its parts have `h4`.
- The filters are a form named "Filter the history", with a label on every control. It
  submits nothing, and it is hidden while nothing is kept.
- The usage table has a caption, column headers and a row header for each feature. Its
  box takes focus, so the keyboard can scroll it sideways when it is wider than its box, and is named
  "Usage table".
- Announced through `#live-announcer`: the count after a change of filter. A kept entry
  or a usage figure is never announced: nothing in them waits for you.
- Focus moves only where you asked: to the entry you chose, to the first new row after
  **Show more**, to **Kind** after **Clear filters**. It leaves a control that went away
  for the panel's heading.
- State never depends on colour alone. Light and dark share one set of rules, on tokens
  only. Forced colours keep every border.
- The console is desktop only: its window is at least 1280 px wide.

## Tests and the fixture

`go test ./internal/webui -run TestNextAIHistory` runs
`testdata/next/ai-history-test.js` in a browser (set `AGENTFLOW_TEST_CHROME`)
against a scripted stream. It covers the readers, every kind of entry, the filters and
what is announced, the pages of the list, a session and a draft opened in their views, the
resume command and each reason there is none, hostile names and prompts, text typed into
Find, a live update, an entry that is no longer kept, the usage table with two
currencies and a damaged cost, the timeline's usage line, and that the views send
nothing. No test starts a harness or a session or reads a session store.

`testdata/ai-history/demo.js` writes the frames for the UI review
(`TestNextUIReviewBrowser`, pages `ai-history` and `ai-history-empty`), which audits the
views at 1280 and 1440 px.
