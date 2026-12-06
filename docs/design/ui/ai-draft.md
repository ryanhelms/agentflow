# The draft view

The draft view is the **Draft with AI** panel at the top of the AI sessions page (`#ai`).
In it you request a draft, read what would be sent, send it, and read the candidates. It
applies nothing. The contract is in the
[ADR](../../knowledge/engineering/decisions/event-driven-platform.md), section "Phase 8":
"AI projection and console routes" gives the state and the requests, "draft review UI" the
states, and "owner decisions" the three rules below. The view follows
[live stream patterns](live-stream.md) and the look of the [AI sessions page](ai-panel.md).

| File | Holds |
| --- | --- |
| `console/src/console/organisms/ai/DraftView.tsx` | the view (`#ai-draft`): the features, the request, the drafts and the candidates |
| `console/src/console/molecules/ai/Manifest.tsx` | the list of what would be sent, and the confirm step of a route |
| `console/src/console/screens/ai/draft-model.ts` | the readers, the states and their words, the shell quoting |
| `console/src/console/screens/ai/draft.ts` | `DraftController`: the three requests, the time to send, the selection and what is announced |
| `console/src/console/screens/ai/written.ts`, `console/src/console/molecules/ai/Written.tsx` | `readWritten()` and `Written`: a report, a summary and findings in a draft's result |
| `console/src/console/screens/ai/part.tsx` | the mount lines: it creates the controller as `drafts` and registers the view |
| `console/src/console/organisms/AiPage.tsx` | feeds the view the `ai` state, the stream's state and the page change |
| `console/src/console/classic.css` | every rule of the view (`ai-draft-`), tokens only |

## Three rules from the owner

| Rule | How the view keeps it |
| --- | --- |
| The console starts drafts and applies nothing | No button applies a draft. Each candidate shows its command to copy into a terminal |
| Your click on the list of what will be sent is the confirmation | Nothing is sent to get the list. The list is one box, in the warning tone, that takes focus. **Send** is its last control |
| Nothing is sent for a feature without a harness | A feature that is off has no **Draft** button. It says why, and links to the AI settings |

## Everything shown comes from the stream

The features and the drafts are `AIState.Features` and `AIState.Drafts` of the repository's
`ai` state (`internal/webui/projection_ai_state.go`). Nothing polls. The view sends three
requests:

| Request | When | Body | Answer |
| --- | --- | --- | --- |
| `POST api/ai/draft` | **Show what would be sent** | `{"feature", "input"}` | `200 {"confirm", "manifest"}`, or `202 {}` when your autonomy settings start drafts without asking |
| `POST api/ai/draft/confirm` | **Send** | `{"confirm"}` | `202 {}` |
| `POST api/ai/cancel` | **Cancel draft** | `{"session"}` | `202 {}` |

Only the first answer carries data: the manifest, which lists what would be sent and never
holds it. The draft itself always arrives over the stream. The page never sees a confirm
token or a prompt.

A refused request answers `409 {"code", "message", "fix"}`. The view shows "Nothing was
sent.", then the console's message and fix, as text.

## Model and repository text is never trusted

The drafted text comes from a model that anything it read can steer. Paths, task titles,
template headings and review text come from the repository and from other people. So:

- All of it is set with `textContent`. Nothing is read as HTML, Markdown is shown as its
  source, and no address becomes a link.
- It sits in a box of its own. The model's words are in a dashed box under **Written by the
  model. Agentflow checked its form, not whether it is right or true.** Names from the
  repository are in a bordered code box. Text in a box cannot pass for a heading, a button
  or a note of the page, and a long text scrolls inside its box.
- Agentflow's own words (headings, labels, state names, the command) never contain it,
  except the command, where it is quoted (below).
- A hidden character that Agentflow wrote as `<U+XXXX>` is drawn as a mark, as on the
  permission cards. One that arrives as itself shows as `�`, and that text is not offered
  to copy.

The helpers that clean text are those of `console/src/console/text/untrusted.ts`, which the
sessions view uses too, so both views treat hidden characters the same way.

## The features

One card for each feature of the state, in its order.

| State | Tag | The card shows |
| --- | --- | --- |
| `available` | Ready | what the draft is for, "Its harness is Claude Agent." and **Draft** |
| `feature_off` | Off | "Off. No harness is chosen for this feature, so nothing can be sent for it.", the fix and **Open the AI settings** |
| `not_ready`, `repo_disabled`, `feature_off_account` | Not ready | the reason in words, the fix and the link |
| a code this console does not know | Not ready | "Not available. Reason code `<code>`." and the fix |

A state without `features` reads "This console's daemon does not offer drafts." An empty
list reads "This build of Agentflow has no draft feature yet."

## Asking for a draft

**Draft** opens the request under the cards and moves focus to its heading.

| Feature | Inputs |
| --- | --- |
| Commit message, PR title and body, Acceptance-criteria check, Standup summary, End-of-day notes, CI failure triage | the hint |
| Ticket | the description (required, at most 16,384 bytes) and the hint. Agentflow uses your default task template |
| Review replies | one thread ID (optional; empty means every open thread) and the hint |

The hint is optional, at most 2,048 bytes. Both limits are counted in bytes as you type.
**Show what would be sent** asks the console for the list. The text under the inputs says
that nothing is sent until you choose **Send**, and that a draft starts at once when your
autonomy settings run `ai.draft` without asking. In that case the view says so, and the
draft's own **What this draft sent** holds the list.

## The list of what would be sent

The list is the one place where you let data leave the computer, so it is built to be read
before it is answered. It is a box with a thick border in the warning tone. From top to
bottom:

| Part | Shows |
| --- | --- |
| Heading and lead | **Read what would be sent**. "Nothing has been sent yet. This is everything a commit message draft would send from this computer. Send starts the draft. Discard sends nothing." |
| **Where it goes** | the harness with its ID and version, the program, "The harness passes it to its model provider. The provider and the harness may keep it, under their own terms.", the worktree, the branch, the time limit, and what happens if a part changes |
| What is held back | one sentence, before the table: "4 files are left out: the path is sent, the content is not. 2 values that look like tokens are replaced with [redacted]. 1 part is cut to fit." |
| **What would be sent** | a table: each part, where it is from and its size. Under a part's name: how much was cut, how many values were replaced, and each file left out with its reason |
| Items | when the draft has targets: their names, as text from the task, the template or reviewers |
| Your hint, your description | your own words in full, as they are sent: hidden characters written out and secrets redacted |
| **Never sent, by any draft** | the fixed list, closed |
| **Prompt fingerprint** | the prompt's SHA-256, closed |
| Time, buttons, status | "Send within 4 min 54 s. After that, nothing is sent.", **Discard** and **Send to Claude Agent** |

- **Discard** and **Send** have the same weight and sit at opposite ends.
- **Send answers only when it has stood still for 1.2 s.** A click on a button that just
  appeared or moved does nothing and reads "The button just appeared. Read the list, then
  choose again." The view looks where the button is once a second, so a move that is over
  refuses nothing.
- When the five minutes run out, the view says so once, **Send** goes away, **Discard**
  reads **Back to the request**, and focus moves there if it was on **Send**.
- **Send** is absent, and the box says why, when the page cannot show every part (a part
  without a size or a name, more than 32 parts, no harness, no confirmation), and when the
  five minutes ran out.
- **Discard** returns to the request with your inputs. The console's confirmation expires
  by itself.
- If the context changed since you saw the list, the console sends nothing
  (`operation_changed`). The view returns to the request with its message, and your inputs
  are still there.
- While live updates are offline: "You can still send, but the draft shows here only when
  they return."

After **Send** the view reads "Sent to Claude Agent. The draft appears under Drafts when it
starts." The draft arrives over the stream, is selected, and takes focus if focus was
still on the panel's heading.

## The drafts

Drafts come newest first, at most 20, in a list like the session list. The view chooses a
draft only when you have none: the first one that still runs, else the newest. A live
update never changes the draft you are reading.

| State | Tag | Tone | You can |
| --- | --- | --- | --- |
| `starting` | Starting | `--info` | **Cancel draft** (a draft session only) |
| `running` | Writing | `--info` | **Cancel draft** (a draft session only) |
| `cancelling` | Cancelling | `--warn` | wait |
| `ready` | Ready to read | `--ok` | read each candidate, copy its text or its command |
| `invalid` | Not usable | `--warn` | read the issues and the model's answer, copy the answer |
| `failed` | Failed | `--bad` | read the reason, **Request a new draft** |
| `cancelled` | Cancelled | neutral | **Request a new draft** |
| a state this console does not know | Unknown state | neutral | read the reason code |

A failed draft says why in words, for example "The harness needs a sign-in." Add a row to
`failures` in `screens/ai/draft-model.ts` when a lane adds a code; an unknown one shows as "Reason code
`<code>`."

**Cancel draft** sends at once: a draft session changes nothing, so there is no second
question.

**A draft a session's turn wrote** (phase 10A, `turn` above 0, route `session`) is
different. It is listed only once it is written, so it is never starting or running here,
and it has no **Cancel draft**: the only cancel is the session's, which stops every turn.
The session that wrote it has the worktree's files and terminals, so "a draft changes
nothing" does not hold for that turn: the draft text applies nothing, but the session
could have acted during the turn. Its route box says where it ran and whose allow rules
applied; see "Turns, the queue and the ceiling" in [ai-panel.md](ai-panel.md). The same
section describes the box **Where this draft would run** that the confirm step shows above
**Send** when the console's answer carries a route and a warning.

Every draft shows who requested it, the harness, the worktree, the branch, the times, its
ID, and a closed **What this draft sent** with the same list as above. It also shows the
draft's warnings, and "The harness asked 2 times for a file, a command or a tool. A draft
gets none, so Agentflow refused."

## A draft that starts a session

A draft routed to a new session (`route.target` `new`, phase 10B) starts a session that
has the worktree's files and can run commands. The answer of `POST api/ai/draft` then
carries `start`, the session's plan (`aisession.Plan`). The confirm step shows it in the
box **Where this draft would run**, under **The session that Send starts**, with the facts
`agentflow ai draft` prints in a terminal before it asks (`printStart`) and every other
field of the plan.

| Part | Shows |
| --- | --- |
| Lead of the step | "Nothing has been sent yet. Send starts a new session in this worktree, not only a draft: that session can change files and run commands. …" |
| Warning, first | "Warning: these control files changed. The harness loads them when it starts, before it asks you anything. Read them first." and each path |
| Session, Ceiling | "A new session in this worktree. Every write and command asks you." when the ceiling is `confirm`; otherwise "The plan does not say that every write and command asks you." |
| Program, Arguments | the path and each argument, one per line |
| Home | "A separate, empty home folder." or "Your own home folder, so the harness uses your sign-in." |
| Variables | the names the harness gets; never a value |
| Sign-in variables passed to the harness | the names, when there are any |
| MCP | "Agentflow's read-only tools.", "None (`mcp_skipped`)" or "None." |
| The rest | harness and version, configured command, identity, worktree, branch, who starts it, limits, foreground or background, the session it continues, the start of the prompt |
| A field this console does not know | "Also in the plan: NAME" with its value as JSON text, and "Update Agentflow to read them in words." |

- **Send** reads "Start a session and send to Claude Agent".
- Every value is text. A hidden character that Agentflow wrote as `<U+XXXX>` is drawn as a
  mark.
- The page offers no **Send** when it cannot show what the session may use:
  - `start` is missing for a `new` route: "The console did not say what the new session
    may use, so this page cannot start it. Run agentflow ai draft FEATURE in a terminal
    instead: it shows the session before it asks you."
  - a value has a hidden character that is not marked, is not text, a list is too long, or
    the plan names no program: "This page cannot show all of what the new session may use
    as it is (marked �), so it cannot start it. Run agentflow ai draft FEATURE in a
    terminal instead."
- The announcement of the step says that Send starts a session, how many control files
  changed, and why Send is not offered.

`TestNextAIRouteConfirm` (`testdata/next/ai-route-confirm-test.js`) covers a `new`
route without `start`, a plan with every field and a changed control file with hostile
text, plans the page cannot show, and a plan without a `confirm` ceiling.

## A report, a summary and findings

Three features write a report instead of, or beside, candidates (phase 10B): **Standup
summary** (one text), **End-of-day notes** (one `eod.post` candidate, shown as any other
candidate) and **CI failure triage** (a summary and findings). The draft's result shows
the report, the summary and the findings above the candidates, in the same dashed box
under **Written by the model. …**, drawn by `Written` of
`molecules/ai/Written.tsx`, so they read as in the [reports view](ai-report.md). Such a draft
does not read "The draft has no candidate.", and it is announced as "Standup summary
draft: ready to read, a report" or "…, 3 findings".

A CI failure triage that a session received (`route.target` other than `draft`) never
reads "Nothing has been applied." or "in an empty folder": the session that got the
failure data has the worktree's files. `stateView()` words every state by the route:

| State | A draft session's | A CI triage a session received |
| --- | --- | --- |
| `starting` | "Agentflow is starting the harness in an empty folder." | "The work waits for its turn in the session that received it." (route `new`: "Agentflow is starting a session in this worktree for the work.") and the *may* sentence |
| `running` | "The harness is writing the draft. Nothing is applied when it finishes." | "The session that received the work is writing the draft." and the *may* sentence |
| `ready` | "The draft is ready. Read it before you use it. Nothing has been applied." | "The draft is ready. Read it before you rely on it." and the *did* sentence |
| `invalid` | "… Nothing has been applied." | the same first sentence and the *did* sentence |
| `cancelled` | "The draft was cancelled. Nothing was applied." | "The draft was cancelled." and the *did* sentence |
| `cancelling`, `failed`, unknown | the state's sentence | the same and the *did* sentence |

- The *may* sentence: "This page applies nothing, but the session that received the work
  may change files."
- The *did* sentence: "This page applied nothing, but the session that received the work
  may have changed files."
- A draft of another feature that a session received keeps the draft session's words in
  this view. The [reports view](ai-report.md) uses the routed words for all three report
  features.

## A candidate

| Part, top to bottom | Shows | Whose words |
| --- | --- | --- |
| Heading | "Commit message", "Review reply", … | Agentflow's |
| For | the thread, criterion or section it is for | the repository's or a reviewer's |
| **Written by the model. …** | each drafted field: its name, its size, **Copy text** and the text in a box that scrolls and takes focus | the model's |
| **Look at this before you use it** | the warnings: a mention, a link | Agentflow's |
| **To use it, copy this command and run it in bash, zsh or fish** | the command, **Copy command**, and what running it does (below) | Agentflow's |

- **The command** is the candidate's `cli`, quoted for bash, zsh and fish. A word of plain
  characters is written as it is, unless it starts with `=` or `%`, which zsh and fish
  expand. Any other word is written in pieces: text in single quotes, and each run of
  single quotes and backslashes in double quotes with the backslash doubled (`'` becomes
  `"'"`, `\` becomes `"\\"`). No quote or backslash is left inside single quotes, because
  fish reads `\'` and `\\` there as escapes. So `$(…)`, backticks, line breaks and
  `x\'; touch p; echo '` in the drafted text stay text in all three shells.
- **On Windows no command is offered.** PowerShell and cmd read quotes in other ways, and
  PowerShell takes curly quotes as quote marks, so no line is safe to paste. The card says
  so and shows the command's form, for example `agentflow commit --prepare -m MESSAGE`.
  **Copy text** stays on each field.
- **What running it does** is worded for the operation. `commit.prepare` and `pr.prepare`:
  "This command only prepares: it shows what it would do and changes nothing." Every other
  operation: "This command runs under your autonomy settings, and may act without asking
  you first." Both end with "This page runs nothing."
- The command is not offered when the candidate has issues: **Agentflow does not offer this
  candidate** lists them. A text Agentflow took out reads "Agentflow took this text out."
- The command is also not offered when the page cannot show all of it as it is: a first
  word that is not `agentflow`, more than 64 words or 70,000 characters, or a hidden
  character. The card then shows `agentflow ai status <id>` to read the draft in a terminal.
- An `eod.post` candidate's command is offered only when its words are `agentflow eod
  post` followed only by `KEY=NOTE` words, each with a Jira issue key and a note.
  `agentflow eod post` reads a flag anywhere among its words, and `--yes` accepts its
  confirmation; a key starts with a letter, so no such word is a flag. Otherwise the card
  reads "The command Agentflow sent for this candidate is not agentflow eod post with only
  KEY=NOTE words, so this console does not offer it." and shows `agentflow ai status <id>`.
- What the model reported and Agentflow did not make a candidate of (a criterion that is
  not met) is listed after the candidates.

## Page states

| Case | The view shows |
| --- | --- |
| Before the first state | nothing; the page reads "Waiting for live updates…" |
| No draft yet | the features and "No draft has been requested in this repository yet." |
| Offline with values | the last values. The list and a draft that still runs say that the page may be behind |
| A draft that is no longer kept | the view moves to another draft; focus goes to the panel's heading |
| A feature that goes away while you fill in its request | the request closes and the view says so |

## Accessibility

- The panel is a section named by its `h2`. The features are a list; each card has an `h3`.
  The request, the list and the selected draft are named by their `h3`; a draft's parts
  have `h4` and a candidate `h5`.
- Focus follows what you asked for: the request's heading after **Draft**, the list's
  heading after **Show what would be sent**, the feature's button after **Close**, the
  draft's heading when you choose a draft. Focus never moves by itself, except from the
  panel's heading to the draft you just sent.
- The table of parts has a caption, column headers and a row header for each part.
- Status lines are `role="status"`. Announced through `#live-announcer`: the list ("Nothing
  has been sent yet. Read what this draft would send, then choose Send or Discard."), a
  draft that started and a change of state. A draft you sent from this page is announced
  on every page when it finishes.
- Text boxes that scroll take focus and have a name. Every action is a `button`.
- State never depends on colour alone. Light and dark share one set of rules, on tokens
  only. Forced colours keep every border.
- The console is desktop only: its window is at least 1280 px wide.

## How the view is fed

The `ai` part (`screens/ai/part.tsx`) creates the view's controller as `drafts`. The page
(`organisms/AiPage.tsx`) calls the part's `show` with each `ai` state, `status` with the
stream's state and `tick` when the page comes into view or leaves it; the part passes
each on to `drafts`. A draft publishes every
`ai.session.*` event, and the host writes the result before the session ends, so the `ai`
state that follows `ai.session.ended` holds it.

## Tests and the fixture

`go test ./internal/webui -run TestNextAIFullDraft` runs
`testdata/next/ai-full-draft-test.js` in a browser (set `AGENTFLOW_TEST_CHROME`) against a scripted stream and fake endpoints. It
covers the readers, the shell quoting (each line is read back by a real bash, zsh and fish
when they are installed, as arguments of `printf`), Windows, the end of the time to send, each feature state, the request and its limits,
refusals, the list and what can be sent, a button that just appeared, Discard, a manifest
that changed, a draft that starts at once, Cancel, the candidates with hostile text, every
draft state, a lost connection, and that the page sends nothing but the three requests. No
test starts a harness, a session or a draft.

`testdata/ai-draft/demo.js` writes the frames for the UI review
(`TestNextUIReviewBrowser`, pages `ai-drafts` and `ai-drafts-auto`), which audits the view
at 1280 and 1440 px. It answers **Send** and **Cancel draft**.

## Phase 11 changes

- The files left out of a part have a table row of their own under the part.
- Under the list, before Send: where to read each kind of part, because the list shows no text.
- After Send the status line is scrolled into view.
- A draft that started without a question keeps that note on the draft.
- In the command to copy, each word that carries the model's text has a dashed underline.
- A queued turn that the session dropped ends the wait at once: "The queued turn never ran".
